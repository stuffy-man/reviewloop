import { commits, nextSteps } from "@shared/schema";
import type {
  Commit,
  NextStep,
  CommitWithNextSteps,
} from "@shared/schema";
import type { FetchedCommit } from "./github";
import type { AiAnalysisResult } from "./ai-reviewer";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq, desc, asc } from "drizzle-orm";

const sqlite = new Database("data.db");
sqlite.pragma("journal_mode = WAL");

// Create tables if they don't exist (the prototype has no migration step).
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS commits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha TEXT NOT NULL UNIQUE,
    repo TEXT NOT NULL DEFAULT 'stuffy-man/forge',
    branch TEXT NOT NULL DEFAULT 'master',
    message TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'Stuffy',
    committed_at TEXT NOT NULL,
    html_url TEXT,
    files TEXT NOT NULL DEFAULT '[]',
    additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pulled',
    assessment TEXT,
    health TEXT,
    score INTEGER,
    error_message TEXT,
    created_at INTEGER NOT NULL,
    analyzed_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS next_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    commit_id INTEGER NOT NULL,
    category TEXT NOT NULL DEFAULT 'feature',
    priority TEXT NOT NULL DEFAULT 'medium',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    rationale TEXT,
    decision TEXT NOT NULL DEFAULT 'pending',
    decided_title TEXT,
    decided_body TEXT,
    reviewer_note TEXT,
    issue_number INTEGER,
    issue_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
`);

export const db = drizzle(sqlite);

export interface IStorage {
  findCommitBySha(sha: string): Promise<Commit | undefined>;
  createCommit(c: FetchedCommit): Promise<Commit>;
  listCommits(): Promise<CommitWithNextSteps[]>;
  getCommit(id: number): Promise<CommitWithNextSteps | undefined>;
  setStatus(id: number, status: string): Promise<void>;
  applyAnalysis(id: number, analysis: AiAnalysisResult): Promise<void>;
  setError(id: number, message: string): Promise<void>;
  resetForAnalysis(id: number): Promise<void>;
  getNextStep(id: number): Promise<NextStep | undefined>;
  decideNextStep(
    id: number,
    decision: string,
    decidedTitle: string | null,
    decidedBody: string | null,
    reviewerNote: string | null,
  ): Promise<NextStep | undefined>;
  attachIssue(id: number, issueNumber: number, issueUrl: string): Promise<NextStep | undefined>;
}

export class DatabaseStorage implements IStorage {
  async findCommitBySha(sha: string): Promise<Commit | undefined> {
    return db.select().from(commits).where(eq(commits.sha, sha)).get();
  }

  async createCommit(c: FetchedCommit): Promise<Commit> {
    return db
      .insert(commits)
      .values({
        sha: c.sha,
        message: c.message,
        author: c.author,
        committedAt: c.committedAt,
        htmlUrl: c.htmlUrl,
        files: JSON.stringify(c.files),
        additions: c.additions,
        deletions: c.deletions,
        status: "pulled",
        createdAt: Date.now(),
      })
      .returning()
      .get();
  }

  async listCommits(): Promise<CommitWithNextSteps[]> {
    const rows = db.select().from(commits).orderBy(desc(commits.createdAt)).all();
    return rows.map((c) => ({
      ...c,
      nextSteps: db
        .select()
        .from(nextSteps)
        .where(eq(nextSteps.commitId, c.id))
        .orderBy(asc(nextSteps.sortOrder))
        .all(),
    }));
  }

  async getCommit(id: number): Promise<CommitWithNextSteps | undefined> {
    const c = db.select().from(commits).where(eq(commits.id, id)).get();
    if (!c) return undefined;
    const steps = db
      .select()
      .from(nextSteps)
      .where(eq(nextSteps.commitId, id))
      .orderBy(asc(nextSteps.sortOrder))
      .all();
    return { ...c, nextSteps: steps };
  }

  async setStatus(id: number, status: string): Promise<void> {
    db.update(commits).set({ status }).where(eq(commits.id, id)).run();
  }

  async resetForAnalysis(id: number): Promise<void> {
    db.delete(nextSteps).where(eq(nextSteps.commitId, id)).run();
    db.update(commits)
      .set({
        status: "analyzing",
        assessment: null,
        health: null,
        score: null,
        errorMessage: null,
        analyzedAt: null,
      })
      .where(eq(commits.id, id))
      .run();
  }

  async applyAnalysis(id: number, analysis: AiAnalysisResult): Promise<void> {
    db.update(commits)
      .set({
        status: "analyzed",
        assessment: analysis.assessment,
        health: analysis.health,
        score: analysis.score,
        errorMessage: null,
        analyzedAt: Date.now(),
      })
      .where(eq(commits.id, id))
      .run();

    analysis.nextSteps.forEach((s, i) => {
      db.insert(nextSteps)
        .values({
          commitId: id,
          category: s.category || "feature",
          priority: s.priority || "medium",
          title: s.title,
          body: s.body,
          rationale: s.rationale ?? null,
          decision: "pending",
          sortOrder: i,
        })
        .run();
    });
  }

  async setError(id: number, message: string): Promise<void> {
    db.update(commits)
      .set({ status: "error", errorMessage: message })
      .where(eq(commits.id, id))
      .run();
  }

  async getNextStep(id: number): Promise<NextStep | undefined> {
    return db.select().from(nextSteps).where(eq(nextSteps.id, id)).get();
  }

  async decideNextStep(
    id: number,
    decision: string,
    decidedTitle: string | null,
    decidedBody: string | null,
    reviewerNote: string | null,
  ): Promise<NextStep | undefined> {
    db.update(nextSteps)
      .set({
        decision,
        decidedTitle: decidedTitle ?? null,
        decidedBody: decidedBody ?? null,
        reviewerNote: reviewerNote ?? null,
      })
      .where(eq(nextSteps.id, id))
      .run();
    const updated = db.select().from(nextSteps).where(eq(nextSteps.id, id)).get();

    // Close the commit once every next step has a non-pending decision.
    if (updated) {
      const siblings = db
        .select()
        .from(nextSteps)
        .where(eq(nextSteps.commitId, updated.commitId))
        .all();
      const allDecided =
        siblings.length > 0 && siblings.every((s) => s.decision !== "pending");
      db.update(commits)
        .set({ status: allDecided ? "closed" : "analyzed" })
        .where(eq(commits.id, updated.commitId))
        .run();
    }
    return updated;
  }

  async attachIssue(
    id: number,
    issueNumber: number,
    issueUrl: string,
  ): Promise<NextStep | undefined> {
    db.update(nextSteps)
      .set({ issueNumber, issueUrl })
      .where(eq(nextSteps.id, id))
      .run();
    return db.select().from(nextSteps).where(eq(nextSteps.id, id)).get();
  }
}

export const storage = new DatabaseStorage();
