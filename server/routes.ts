import type { Express } from "express";
import type { Server } from "node:http";
import { storage } from "./storage";
import { analyzeCommit } from "./ai-reviewer";
import {
  fetchLatestCommit,
  createIssue,
  labelForCategory,
  REPO,
  BRANCH,
} from "./github";
import { decideNextStepSchema } from "@shared/schema";

// Run the AI analysis for a commit in the background and persist the result.
async function runAnalysis(id: number) {
  try {
    await storage.setStatus(id, "analyzing");
    const commit = await storage.getCommit(id);
    if (!commit) return;
    const analysis = await analyzeCommit({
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
    });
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
  // Repo config (used by the frontend header).
  app.get("/api/config", (_req, res) => {
    res.json({ repo: REPO, branch: BRANCH });
  });

  // ── Commit side ──────────────────────────────────────────────────────────
  // Pull the latest commit from GitHub. If it's new, persist it and kick off
  // AI analysis. Returns the (possibly already-known) commit row.
  app.post("/api/commits/pull-latest", async (_req, res) => {
    try {
      const latest = await fetchLatestCommit();
      const existing = await storage.findCommitBySha(latest.sha);
      if (existing) {
        const full = await storage.getCommit(existing.id);
        return res.json({ commit: full, isNew: false });
      }
      const created = await storage.createCommit(latest);
      // Analyze immediately using the freshly fetched patch.
      runAnalysisWithPatch(created.id, latest);
      const full = await storage.getCommit(created.id);
      res.status(201).json({ commit: full, isNew: true });
    } catch (err: any) {
      console.error("pull-latest failed", err);
      res.status(400).json({ message: err?.message || "Failed to pull latest commit." });
    }
  });

  // Analyze using a freshly fetched commit (with patch). Used right after pull.
  async function runAnalysisWithPatch(id: number, fetched: any) {
    try {
      await storage.setStatus(id, "analyzing");
      const analysis = await analyzeCommit(fetched);
      await storage.applyAnalysis(id, analysis);
    } catch (err: any) {
      console.error("AI analysis failed for commit", id, err);
      await storage.setError(id, err?.message || "AI analysis failed.");
    }
  }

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
