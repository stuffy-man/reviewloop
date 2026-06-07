import { spawn } from "child_process";
import type { CommitFile } from "@shared/schema";

export const REPO = process.env.FORGE_REPO || "stuffy-man/forge";
export const BRANCH = process.env.FORGE_BRANCH || "master";

// Run a `gh` CLI command. The GitHub credential is injected as env vars
// (GH_HOST, GH_ENTERPRISE_TOKEN) when the server is started with
// api_credentials=["github"], so `gh` is authenticated automatically.
// Uses spawn so we can reliably write `input` to stdin and close it.
function gh(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("gh", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`gh ${args.join(" ")} failed: ${stderr.trim() || `exit ${code}`}`));
    });
    // Always close stdin; write input first if provided.
    if (input) child.stdin.write(input);
    child.stdin.end();
  });
}

export type FetchedCommit = {
  sha: string;
  message: string;
  author: string;
  committedAt: string;
  htmlUrl: string;
  files: CommitFile[];
  additions: number;
  deletions: number;
  // Truncated patch text for the AI to reason about (capped to keep prompt small).
  patch: string;
};

// Fetch the latest commit on the tracked branch, including changed files.
export async function fetchLatestCommit(): Promise<FetchedCommit> {
  const raw = await gh([
    "api",
    `/repos/${REPO}/commits/${BRANCH}`,
    "-H",
    "Accept: application/vnd.github+json",
  ]);
  const data = JSON.parse(raw);
  return normalizeCommit(data);
}

// Fetch a specific commit by SHA.
export async function fetchCommit(sha: string): Promise<FetchedCommit> {
  const raw = await gh(["api", `/repos/${REPO}/commits/${sha}`]);
  return normalizeCommit(JSON.parse(raw));
}

function normalizeCommit(data: any): FetchedCommit {
  const files: CommitFile[] = (data.files || []).map((f: any) => ({
    name: f.filename,
    status: f.status,
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
  }));
  // Build a compact patch summary, capped so the LLM prompt stays small.
  let patch = "";
  for (const f of data.files || []) {
    if (!f.patch) continue;
    const chunk = `\n# ${f.filename} (${f.status})\n${f.patch}\n`;
    if (patch.length + chunk.length > 12000) {
      patch += `\n# ...(diff truncated)\n`;
      break;
    }
    patch += chunk;
  }
  return {
    sha: data.sha,
    message: data.commit?.message || "",
    author: data.commit?.author?.name || data.author?.login || "unknown",
    committedAt: data.commit?.author?.date || new Date().toISOString(),
    htmlUrl: data.html_url || "",
    files,
    additions: data.stats?.additions ?? 0,
    deletions: data.stats?.deletions ?? 0,
    patch,
  };
}

// Create a GitHub issue and return its number + URL.
export async function createIssue(
  title: string,
  body: string,
  labels: string[] = [],
): Promise<{ number: number; url: string }> {
  const payload: Record<string, unknown> = { title, body };
  if (labels.length) payload.labels = labels;
  const raw = await gh(
    [
      "api",
      `/repos/${REPO}/issues`,
      "-X",
      "POST",
      "--input",
      "-",
    ],
    JSON.stringify(payload),
  );
  const data = JSON.parse(raw);
  return { number: data.number, url: data.html_url };
}

// Map a next-step category to a sensible GitHub label (must exist in repo).
export function labelForCategory(category: string): string[] {
  switch (category) {
    case "fix":
    case "risk":
      return ["bug"];
    case "feature":
    case "refactor":
      return ["enhancement"];
    default:
      return [];
  }
}
