import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { z } from "zod";

// ── Commits ────────────────────────────────────────────────────────────────
// A GitHub commit pulled from the tracked repo (stuffy-man/forge). The AI
// analyzes the commit message + changed files and proposes next steps.
//
// Lifecycle (status):
//   pulled     → commit fetched from GitHub, analysis not yet run
//   analyzing  → AI analysis in progress
//   analyzed   → AI assessment + next steps ready, awaiting human reviewer
//   closed     → human reviewer has acted on all proposed next steps
//   error      → AI analysis failed (can be retried)
export const commits = sqliteTable("commits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // GitHub commit SHA (unique per repo).
  sha: text("sha").notNull().unique(),
  repo: text("repo").notNull().default("stuffy-man/forge"),
  branch: text("branch").notNull().default("master"),
  message: text("message").notNull(),
  author: text("author").notNull().default("Stuffy"),
  // ISO timestamp of the commit (from GitHub).
  committedAt: text("committed_at").notNull(),
  htmlUrl: text("html_url"),
  // JSON-encoded array of changed files: [{name,status,additions,deletions}]
  files: text("files").notNull().default("[]"),
  additions: integer("additions").notNull().default(0),
  deletions: integer("deletions").notNull().default(0),
  status: text("status").notNull().default("pulled"),
  // AI's overall assessment (narrative, plain text).
  assessment: text("assessment"),
  // AI's read on momentum: on-track | needs-attention | at-risk
  health: text("health"),
  // AI's 0-100 progress/quality score.
  score: integer("score"),
  errorMessage: text("error_message"),
  createdAt: integer("created_at").notNull(),
  analyzedAt: integer("analyzed_at"),
});

// ── Next steps ───────────────────────────────────────────────────────────────
// Concrete, actionable next steps the AI proposes from a commit. Each is framed
// as a ready-to-file GitHub issue (title + body). The human reviewer acts on
// each one; approved/edited ones can be pushed to GitHub as real issues.
//
// decision:
//   pending   → reviewer has not acted
//   approved  → reviewer accepts the AI proposal as-is
//   edited    → reviewer accepts a modified version (decidedTitle/decidedBody)
//   rejected  → reviewer declines the proposal
export const nextSteps = sqliteTable("next_steps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  commitId: integer("commit_id").notNull(),
  // category: feature | fix | refactor | test | docs | chore | risk
  category: text("category").notNull().default("feature"),
  // priority: high | medium | low
  priority: text("priority").notNull().default("medium"),
  // Proposed issue title.
  title: text("title").notNull(),
  // Proposed issue body (markdown).
  body: text("body").notNull(),
  // Why the AI proposed it.
  rationale: text("rationale"),
  decision: text("decision").notNull().default("pending"),
  // If reviewer edited, the final accepted title/body live here.
  decidedTitle: text("decided_title"),
  decidedBody: text("decided_body"),
  reviewerNote: text("reviewer_note"),
  // GitHub issue created from this next step.
  issueNumber: integer("issue_number"),
  issueUrl: text("issue_url"),
  sortOrder: integer("sort_order").notNull().default(0),
});

// Note: insert schemas for commits/nextSteps are produced internally by the
// backend (from GitHub + AI), not from user form input, so no createInsertSchema.

// Reviewer decision on a single next step.
export const decideNextStepSchema = z.object({
  decision: z.enum(["pending", "approved", "edited", "rejected"]),
  decidedTitle: z.string().optional().nullable(),
  decidedBody: z.string().optional().nullable(),
  reviewerNote: z.string().optional().nullable(),
});

export type Commit = typeof commits.$inferSelect;
export type NextStep = typeof nextSteps.$inferSelect;
export type DecideNextStep = z.infer<typeof decideNextStepSchema>;

export type CommitFile = {
  name: string;
  status: string;
  additions: number;
  deletions: number;
};

// Composite returned by the API for the detail views.
export type CommitWithNextSteps = Commit & {
  nextSteps: NextStep[];
};

// ── Settings ─────────────────────────────────────────────────────────────────
// Single-row settings store. We persist the JSON blob in a `value` column on
// row id=1. Secrets (llmApiKey, githubToken) are encrypted at rest by the
// server before insert and decrypted on read.
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const llmProviderEnum = z.enum([
  "anthropic",
  "openai",
  "perplexity",
  "custom_openai",
]);
export type LlmProvider = z.infer<typeof llmProviderEnum>;

// Default system prompt — mirrors the original ai-reviewer SYSTEM constant so
// existing behavior is preserved when the user hasn't customized it.
export const DEFAULT_SYSTEM_PROMPT = `You are a senior staff engineer and technical lead for "Forge", a multi-company AI holding console (React + TypeScript + Tailwind, role/workspace based product).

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

// Full settings shape used by both server and client. Secrets are strings here;
// at-rest encryption is the storage layer's job.
export const settingsSchema = z.object({
  llmProvider: llmProviderEnum.default("anthropic"),
  llmApiKey: z.string().default(""),
  llmBaseUrl: z.string().default(""), // empty = provider default
  llmModel: z.string().default("claude-sonnet-4-5"),
  forgeRepo: z.string().default("stuffy-man/forge"),
  forgeBranch: z.string().default("master"),
  githubToken: z.string().default(""), // empty = use ambient gh auth
  systemPrompt: z.string().default(DEFAULT_SYSTEM_PROMPT),
  autoPullEnabled: z.boolean().default(false),
  autoPullCron: z.string().default("0 * * * *"), // hourly
});
export type Settings = z.infer<typeof settingsSchema>;

// PUT payload: any subset; secrets may be the sentinel "__unchanged__" to mean
// "keep what's already stored". Anything omitted is left alone.
export const SECRET_UNCHANGED = "__unchanged__";
export const settingsUpdateSchema = settingsSchema.partial();
export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

// Masked view returned to the frontend (never includes raw secrets).
export type SettingsMasked = Omit<Settings, "llmApiKey" | "githubToken"> & {
  llmApiKeyMasked: string; // e.g. "sk-…abc" or "" if unset
  githubTokenMasked: string;
  llmApiKeySet: boolean;
  githubTokenSet: boolean;
};

// Test-connection request: a candidate (unsaved) settings subset for the LLM
// fields, used to verify a key/model before saving. If a secret field is the
// sentinel, the server substitutes the currently-saved one.
export const testConnectionSchema = z.object({
  llmProvider: llmProviderEnum,
  llmApiKey: z.string(),
  llmBaseUrl: z.string().optional().default(""),
  llmModel: z.string(),
});
export type TestConnectionInput = z.infer<typeof testConnectionSchema>;
