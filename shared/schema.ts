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
