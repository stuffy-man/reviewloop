import { spawn } from "child_process";
import type { CommitFile, Settings } from "@shared/schema";
import { getSettings } from "./settings-store";

// Legacy env-var exports kept for any older import sites; new code should read
// repo/branch from getSettings() instead. These reflect env-only defaults.
export const REPO = process.env.FORGE_REPO || "stuffy-man/forge";
export const BRANCH = process.env.FORGE_BRANCH || "master";

// Resolve effective repo/branch/token. Settings win over env; if no per-settings
// token is set we fall through to ambient `gh` auth (works in the dev sandbox
// where `gh` is pre-authenticated via api_credentials=["github"]).
function effective(): { repo: string; branch: string; token: string } {
  const s: Settings = getSettings();
  return {
    repo: s.forgeRepo || REPO,
    branch: s.forgeBranch || BRANCH,
    token: s.githubToken || "",
  };
}

// Run a `gh` CLI command. If a settings-level GH_TOKEN is configured we inject
// it into the child env (gh honors GH_TOKEN). Otherwise the child inherits
// ambient auth (GH_HOST / GH_ENTERPRISE_TOKEN already in process.env, or the
// user's local `gh auth login` state).
function gh(args: string[], input?: string): Promise<string> {
  const { token } = effective();
  return new Promise((resolve, reject) => {
    const childEnv = { ...process.env };
    if (token) {
      childEnv.GH_TOKEN = token;
      // gh prefers GH_TOKEN; drop GH_ENTERPRISE_TOKEN so it doesn't shadow us
      // for the public github.com host.
      delete childEnv.GH_ENTERPRISE_TOKEN;
    }
    const child = spawn("gh", args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: childEnv,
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

// Fetch the latest commit on the configured tracked branch.
export async function fetchLatestCommit(): Promise<FetchedCommit> {
  const { repo, branch } = effective();
  const raw = await gh([
    "api",
    `/repos/${repo}/commits/${branch}`,
    "-H",
    "Accept: application/vnd.github+json",
  ]);
  return normalizeCommit(JSON.parse(raw));
}

// Fetch a specific commit by SHA.
export async function fetchCommit(sha: string): Promise<FetchedCommit> {
  const { repo } = effective();
  const raw = await gh([
    "api",
    `/repos/${repo}/commits/${sha}`,
    "-H",
    "Accept: application/vnd.github+json",
  ]);
  return normalizeCommit(JSON.parse(raw));
}

function normalizeCommit(data: any): FetchedCommit {
  const files: CommitFile[] = (data.files || []).map((f: any) => ({
    name: f.filename,
    status: f.status,
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
  }));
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

// Create a GitHub issue on the configured repo and return its number + URL.
export async function createIssue(
  title: string,
  body: string,
  labels: string[] = [],
): Promise<{ number: number; url: string }> {
  const { repo } = effective();
  const payload: Record<string, unknown> = { title, body };
  if (labels.length) payload.labels = labels;
  const raw = await gh(
    ["api", `/repos/${repo}/issues`, "-X", "POST", "--input", "-"],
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

// Lightweight reachability check used by the settings page: confirms the
// configured repo is visible with the active gh credentials.
export async function pingRepo(): Promise<{ ok: boolean; message: string }> {
  try {
    const { repo } = effective();
    const raw = await gh(["api", `/repos/${repo}`]);
    const data = JSON.parse(raw);
    return { ok: true, message: `Reachable: ${data.full_name} (private=${data.private})` };
  } catch (err: any) {
    return { ok: false, message: err?.message || String(err) };
  }
}
