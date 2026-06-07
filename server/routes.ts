import type { Express } from "express";
import type { Server } from "node:http";
import { storage } from "./storage";
import { analyzeCommit, pingProvider } from "./ai-reviewer";
import {
  fetchLatestCommit,
  createIssue,
  labelForCategory,
  pingRepo,
} from "./github";
import {
  decideNextStepSchema,
  settingsUpdateSchema,
  testConnectionSchema,
  SECRET_UNCHANGED,
} from "@shared/schema";
import {
  getSettings,
  saveSettings,
  maskedView,
} from "./settings-store";
import { applyAutoPullSchedule } from "./auto-pull";

// Run the AI analysis for a commit in the background and persist the result.
async function runAnalysis(id: number) {
  try {
    await storage.setStatus(id, "analyzing");
    const commit = await storage.getCommit(id);
    if (!commit) return;
    const analysis = await analyzeCommit(
      {
        sha: commit.sha,
        message: commit.message,
        author: commit.author,
        committedAt: commit.committedAt,
        htmlUrl: commit.htmlUrl || "",
        files: JSON.parse(commit.files || "[]"),
        additions: commit.additions,
        deletions: commit.deletions,
        // Patch isn't persisted; analysis works from message + file list on re-runs.
        patch: "",
      },
      getSettings(),
    );
    await storage.applyAnalysis(id, analysis);
  } catch (err: any) {
    console.error("AI analysis failed for commit", id, err);
    await storage.setError(id, err?.message || "AI analysis failed.");
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  // Repo config (used by the frontend header). Reads from the live settings
  // store so changes from /settings show up without a restart.
  app.get("/api/config", (_req, res) => {
    const s = getSettings();
    res.json({ repo: s.forgeRepo, branch: s.forgeBranch });
  });

  // ── Settings ──────────────────────────────────────────────────────────────
  // Settings returned to the frontend are always masked. Writes encrypt
  // secrets at rest. The sentinel SECRET_UNCHANGED keeps the existing secret.
  app.get("/api/settings", (_req, res) => {
    res.json(maskedView(getSettings()));
  });

  app.put("/api/settings", (req, res) => {
    const parsed = settingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: parsed.error.errors[0]?.message || "Invalid settings payload.",
      });
    }
    try {
      const next = saveSettings(parsed.data);
      // Side-effects: if autoPull settings changed, (re)schedule the cron.
      applyAutoPullSchedule(next, () => runPullLatest().catch((e) => console.error("auto-pull failed", e)));
      res.json(maskedView(next));
    } catch (err: any) {
      console.error("settings save failed", err);
      res.status(400).json({ message: err?.message || "Failed to save settings." });
    }
  });

  // Test the LLM provider with the supplied (unsaved) credentials. Secrets may
  // be the SECRET_UNCHANGED sentinel — in which case we substitute the saved one.
  app.post("/api/settings/test-connection", async (req, res) => {
    const parsed = testConnectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        message: parsed.error.errors[0]?.message || "Invalid test payload.",
      });
    }
    const saved = getSettings();
    const candidate = {
      ...parsed.data,
      llmApiKey:
        parsed.data.llmApiKey === SECRET_UNCHANGED
          ? saved.llmApiKey
          : parsed.data.llmApiKey,
      llmBaseUrl: parsed.data.llmBaseUrl || "",
    };
    const result = await pingProvider(candidate);
    res.json(result);
  });

  // Test that the configured GitHub repo is reachable with the active token.
  app.post("/api/settings/test-github", async (_req, res) => {
    const result = await pingRepo();
    res.json(result);
  });

  // ── Commit side ──────────────────────────────────────────────────────────
  // Shared pull-latest implementation, used by both the HTTP route and the
  // auto-pull cron job. Returns the persisted commit row + whether it was new.
  async function runPullLatest(): Promise<{ commit: any; isNew: boolean }> {
    const latest = await fetchLatestCommit();
    const existing = await storage.findCommitBySha(latest.sha);
    if (existing) {
      const full = await storage.getCommit(existing.id);
      return { commit: full, isNew: false };
    }
    const created = await storage.createCommit(latest);
    runAnalysisWithPatch(created.id, latest);
    const full = await storage.getCommit(created.id);
    return { commit: full, isNew: true };
  }

  // Pull the latest commit from GitHub. If it's new, persist it and kick off
  // AI analysis. Returns the (possibly already-known) commit row.
  app.post("/api/commits/pull-latest", async (_req, res) => {
    try {
      const result = await runPullLatest();
      res.status(result.isNew ? 201 : 200).json(result);
    } catch (err: any) {
      console.error("pull-latest failed", err);
      res.status(400).json({ message: err?.message || "Failed to pull latest commit." });
    }
  });

  // Analyze using a freshly fetched commit (with patch). Used right after pull.
  async function runAnalysisWithPatch(id: number, fetched: any) {
    try {
      await storage.setStatus(id, "analyzing");
      const analysis = await analyzeCommit(fetched, getSettings());
      await storage.applyAnalysis(id, analysis);
    } catch (err: any) {
      console.error("AI analysis failed for commit", id, err);
      await storage.setError(id, err?.message || "AI analysis failed.");
    }
  }

  // Apply the initial auto-pull schedule on boot (idempotent).
  applyAutoPullSchedule(getSettings(), () => runPullLatest().catch((e) => console.error("auto-pull failed", e)));

  // List all pulled commits (newest first) with their next steps.
  app.get("/api/commits", async (_req, res) => {
    const list = await storage.listCommits();
    res.json(list);
  });

  // Get one commit with its next steps.
  app.get("/api/commits/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: "Bad id" });
    const commit = await storage.getCommit(id);
    if (!commit) return res.status(404).json({ message: "Not found" });
    res.json(commit);
  });

  // Re-run the AI analysis (e.g. after an error).
  app.post("/api/commits/:id/reanalyze", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: "Bad id" });
    const commit = await storage.getCommit(id);
    if (!commit) return res.status(404).json({ message: "Not found" });
    await storage.resetForAnalysis(id);
    runAnalysis(id);
    res.json({ ok: true });
  });

  // ── Reviewer side ──────────────────────────────────────────────────────────
  // Approve / edit / reject a single AI-proposed next step.
  app.patch("/api/next-steps/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: "Bad id" });
    const parsed = decideNextStepSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message || "Invalid input" });
    }
    const existing = await storage.getNextStep(id);
    if (!existing) return res.status(404).json({ message: "Not found" });

    const { decision } = parsed.data;
    let decidedTitle = parsed.data.decidedTitle ?? null;
    let decidedBody = parsed.data.decidedBody ?? null;
    if (decision === "edited") {
      if (!decidedTitle || !decidedTitle.trim()) {
        return res.status(400).json({ message: "Edited decision requires a title." });
      }
      if (!decidedBody || !decidedBody.trim()) decidedBody = existing.body;
    }
    if (decision === "approved") {
      // Approving keeps the original AI title/body as the accepted version.
      if (!decidedTitle) decidedTitle = existing.title;
      if (!decidedBody) decidedBody = existing.body;
    }
    const updated = await storage.decideNextStep(
      id,
      decision,
      decidedTitle,
      decidedBody,
      parsed.data.reviewerNote ?? null,
    );
    res.json(updated);
  });

  // Create a real GitHub issue from an approved/edited next step.
  app.post("/api/next-steps/:id/create-issue", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: "Bad id" });
    const step = await storage.getNextStep(id);
    if (!step) return res.status(404).json({ message: "Not found" });
    if (step.issueNumber) {
      return res.status(409).json({ message: "Issue already created.", issueUrl: step.issueUrl });
    }
    if (step.decision === "rejected" || step.decision === "pending") {
      return res.status(400).json({ message: "Approve or edit this next step before creating an issue." });
    }
    const title = step.decidedTitle?.trim() || step.title;
    const baseBody = step.decidedBody?.trim() || step.body;
    const footer = `\n\n---\n_Proposed by AI from a Forge commit, reviewed by a human via Forge Commit Loop._`;
    try {
      const { number, url } = await createIssue(
        title,
        baseBody + footer,
        labelForCategory(step.category),
      );
      const updated = await storage.attachIssue(id, number, url);
      res.status(201).json(updated);
    } catch (err: any) {
      console.error("create-issue failed", err);
      res.status(400).json({ message: err?.message || "Failed to create issue." });
    }
  });

  return httpServer;
}
