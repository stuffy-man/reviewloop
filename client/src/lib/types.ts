// Mirror of the server-side composite types (kept lightweight for the client).
export type Decision = "pending" | "approved" | "edited" | "rejected";
export type Health = "on-track" | "needs-attention" | "at-risk";
export type Status =
  | "pulled"
  | "analyzing"
  | "analyzed"
  | "closed"
  | "error";

export type Category = "feature" | "fix" | "refactor" | "test" | "docs" | "chore" | "risk";
export type Priority = "high" | "medium" | "low";

export interface CommitFile {
  name: string;
  status: string;
  additions: number;
  deletions: number;
}

export interface NextStep {
  id: number;
  commitId: number;
  category: Category;
  priority: Priority;
  title: string;
  body: string;
  rationale: string | null;
  decision: Decision;
  decidedTitle: string | null;
  decidedBody: string | null;
  reviewerNote: string | null;
  issueNumber: number | null;
  issueUrl: string | null;
  sortOrder: number;
}

export interface Commit {
  id: number;
  sha: string;
  repo: string;
  branch: string;
  message: string;
  author: string;
  committedAt: string;
  htmlUrl: string | null;
  files: string; // JSON-encoded CommitFile[]
  additions: number;
  deletions: number;
  status: Status;
  assessment: string | null;
  health: Health | null;
  score: number | null;
  errorMessage: string | null;
  createdAt: number;
  analyzedAt: number | null;
  nextSteps: NextStep[];
}

export function parseFiles(json: string): CommitFile[] {
  try {
    return JSON.parse(json || "[]");
  } catch {
    return [];
  }
}
