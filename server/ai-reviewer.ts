import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import type { FetchedCommit } from "./github";

// ── Model-agnostic AI analyzer ───────────────────────────────────────────────
// The analysis engine is not tied to any one provider. Set REVIEW_MODEL to any
// supported model name and the correct client/API is chosen automatically:
//   - Anthropic models (claude_*)  → Messages API
//   - everything else (gpt_*, etc) → OpenAI Responses API
// Both clients read their credentials from the environment (injected at server
// start). Default is a Claude model; override freely via REVIEW_MODEL.
const MODEL = process.env.REVIEW_MODEL || "claude_sonnet_4_6";

function isAnthropicModel(model: string): boolean {
  return /^claude/i.test(model);
}

const SYSTEM = `You are a senior staff engineer and technical lead for "Forge", a multi-company AI holding console (React + TypeScript + Tailwind, role/workspace based product).

You are given a single GIT COMMIT from the Forge repository: its message, the list of changed files, and a (possibly truncated) diff. Your job is to understand what just shipped and propose the most valuable NEXT STEPS — framed as ready-to-file GitHub issues a human can approve, edit, or reject.

Produce:
1. A concise ASSESSMENT (2-4 sentences): what this commit accomplished and where it leaves the project. Be specific and grounded in the actual changes — no fluff.
2. A HEALTH read: one of "on-track" (good momentum, clear direction), "needs-attention" (works but has gaps/debt to address soon), or "at-risk" (something here could cause real problems).
3. A SCORE 0-100 for the quality and completeness of what shipped in this commit.
4. A list of 3-6 concrete NEXT STEPS. Each must be a discrete, actionable piece of work that follows naturally from this commit — something the project should do next. Each is phrased as a fileable GitHub issue.

Each next step has:
- category: one of feature, fix, refactor, test, docs, chore, risk
- priority: high, medium, or low
- title: a short imperative issue title (e.g. "Add empty-state for the next-steps list")
- body: a clear issue body in markdown — context, what to do, and acceptance criteria. 3-8 lines.
- rationale: 1-2 sentences on why this is the right next step given the commit

Be honest and high-signal. Propose work that genuinely moves Forge forward, not busywork. Ground every suggestion in what the commit actually changed.`;

interface RawNextStep {
  category?: string;
  priority?: string;
  title: string;
  body?: string;
  rationale?: string;
}

interface RawAnalysis {
  assessment: string;
  health: string;
  score: number;
  nextSteps: RawNextStep[];
}

export interface AiAnalysisResult {
  assessment: string;
  health: string;
  score: number;
  nextSteps: {
    category: string;
    priority: string;
    title: string;
    body: string;
    rationale: string;
  }[];
}

function buildInput(c: FetchedCommit): string {
  const fileList = c.files
    .map((f) => `- ${f.name} (${f.status}, +${f.additions}/-${f.deletions})`)
    .join("\n");
  const parts = [
    `# Commit ${c.sha.slice(0, 8)} by ${c.author}`,
    `Date: ${c.committedAt}`,
    ``,
    `## Commit message`,
    c.message,
    ``,
    `## Changed files (${c.files.length}, +${c.additions}/-${c.deletions})`,
    fileList || "(no file metadata)",
  ];
  if (c.patch && c.patch.trim()) {
    parts.push(``, `## Diff (may be truncated)`, "```diff", c.patch.trim(), "```");
  }
  parts.push(
    ``,
    `Return ONLY a JSON object matching this exact shape (no markdown fences, no commentary):`,
    `{"assessment": string, "health": "on-track"|"needs-attention"|"at-risk", "score": number, "nextSteps": [{"category": string, "priority": "high"|"medium"|"low", "title": string, "body": string, "rationale": string}]}`,
  );
  return parts.join("\n");
}

function coerce(raw: RawAnalysis): AiAnalysisResult {
  const allowedHealth = ["on-track", "needs-attention", "at-risk"];
  const health = allowedHealth.includes(raw.health) ? raw.health : "needs-attention";
  let score = Math.round(Number(raw.score));
  if (!Number.isFinite(score)) score = 70;
  score = Math.max(0, Math.min(100, score));
  const allowedCat = ["feature", "fix", "refactor", "test", "docs", "chore", "risk"];
  const nextSteps = (raw.nextSteps || [])
    .filter((s) => s && typeof s.title === "string" && s.title.trim())
    .map((s) => ({
      category: allowedCat.includes((s.category || "").toLowerCase())
        ? (s.category as string).toLowerCase()
        : "feature",
      priority: ["high", "medium", "low"].includes((s.priority || "").toLowerCase())
        ? (s.priority as string).toLowerCase()
        : "medium",
      title: s.title.trim(),
      body: (s.body || "").trim() || s.title.trim(),
      rationale: (s.rationale || "").trim(),
    }));
  return {
    assessment: (raw.assessment || "").trim() || "No assessment returned.",
    health,
    score,
    nextSteps,
  };
}

function extractJson(text: string): RawAnalysis {
  let t = text.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) t = t.slice(start, end + 1);
  return JSON.parse(t) as RawAnalysis;
}

// ── Provider calls ───────────────────────────────────────────────────────────
async function callOpenAI(model: string, input: string): Promise<string> {
  const client = new OpenAI();
  const response = await client.responses.create({
    model,
    input: [
      { role: "system", content: SYSTEM },
      { role: "user", content: input },
    ],
  });
  const outputText =
    (response as any).output_text ??
    (() => {
      const out = (response as any).output;
      if (Array.isArray(out)) {
        return out
          .flatMap((item: any) => item?.content ?? [])
          .map((c: any) => c?.text ?? "")
          .join("");
      }
      return "";
    })();
  return outputText || "";
}

async function callAnthropic(model: string, input: string): Promise<string> {
  const client = new Anthropic();
  const message = await client.messages.create({
    model,
    max_tokens: 3072,
    system: SYSTEM,
    messages: [{ role: "user", content: input }],
  });
  return (message.content || [])
    .map((block: any) => (block?.type === "text" ? block.text : ""))
    .join("");
}

export async function analyzeCommit(c: FetchedCommit): Promise<AiAnalysisResult> {
  const input = buildInput(c);
  const outputText = isAnthropicModel(MODEL)
    ? await callAnthropic(MODEL, input)
    : await callOpenAI(MODEL, input);

  if (!outputText || !outputText.trim()) {
    throw new Error("AI returned an empty response.");
  }

  const raw = extractJson(outputText);
  return coerce(raw);
}
