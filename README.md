# ReviewLoop — Forge Commit Loop

AI-assisted commit review for the [Forge](https://github.com/stuffy-man/forge) repository.

ReviewLoop pulls the latest commit from a GitHub repo, runs it through an LLM
that plays "senior staff engineer," and proposes concrete **next steps** framed
as ready-to-file GitHub issues. A human reviews each suggestion (approve / edit /
reject) and, with one click, files the approved ones as real GitHub issues on the
target repo.

```
commit  →  AI analysis  →  next-step proposals  →  human review  →  GitHub issues
```

## Stack

- **Frontend:** React + TypeScript + Vite + Tailwind CSS + shadcn/ui (hash routing via wouter)
- **Backend:** Express + TypeScript
- **Storage:** SQLite via better-sqlite3 + Drizzle ORM
- **GitHub:** the `gh` CLI (authenticated via environment **or** a per-settings `GH_TOKEN`), spawned for commit fetch + issue creation
- **AI:** model-agnostic analyzer with provider switchable from the Settings UI:
  - Anthropic → Messages API
  - OpenAI / Perplexity Sonar / any OpenAI-compatible endpoint → chat-completions
- **Settings store:** single-row SQLite table; API keys and tokens are encrypted at rest with AES-256-GCM

## Project layout

```
client/            React frontend (Commits + Reviewer + Settings views)
  src/lib/queryClient.ts   API base — see "Port binding" below
  src/pages/Settings.tsx   Settings UI: provider, key, model, repo, prompt, cron
server/
  index.ts         Express bootstrap (reads PORT, default 5000)
  routes.ts        REST API
  github.ts        gh CLI wrapper (settings-aware: repo / branch / token)
  ai-reviewer.ts   LLM analysis; Anthropic + OpenAI-compatible providers
  storage.ts       Drizzle/SQLite persistence for commits + next_steps
  settings-store.ts  Settings load/save with encrypt-on-write / decrypt-on-read
  crypto.ts        AES-256-GCM helpers; key loaded from SECRETS_KEY or .secrets-key
  auto-pull.ts     Hot-reloadable node-cron job for scheduled pulls
  db.ts            Shared better-sqlite3 + Drizzle handle
shared/schema.ts   Drizzle tables (commits, next_steps, settings) + Zod schemas
script/build.ts    Build (Vite client + esbuild server → dist/index.cjs)
```

## Prerequisites

- Node.js 20+
- The `gh` CLI, authenticated for the target repo (push + issues scope)
- LLM API credentials available in the environment (Anthropic and/or OpenAI)

## Configuration

All runtime configuration — LLM provider, API key, model, GitHub repo/branch/token,
reviewer system prompt, and the auto-pull cron — lives in the SQLite settings table
and is edited from the **Settings** page in the UI. Environment variables are kept
as fallback defaults so a freshly-cloned deployment still boots:

| Variable             | Default              | Used as fallback for                              |
| -------------------- | -------------------- | ------------------------------------------------- |
| `PORT`               | `5000`               | Express listen port (not a setting)               |
| `SECRETS_KEY`        | auto-generated       | 32-byte hex key for AES-256-GCM secret encryption |
| `FORGE_REPO`         | `stuffy-man/forge`   | Initial `forgeRepo` setting                       |
| `FORGE_BRANCH`       | `master`             | Initial `forgeBranch` setting                     |
| `REVIEW_MODEL`       | `claude-sonnet-4-5`  | Initial `llmModel` (and infers provider)          |
| `ANTHROPIC_API_KEY`  | —                    | Initial `llmApiKey` if `REVIEW_MODEL` is Claude   |
| `OPENAI_API_KEY`     | —                    | Initial `llmApiKey` if `REVIEW_MODEL` is not Claude |
| `GH_TOKEN`           | —                    | Initial `githubToken`                             |
| `NODE_ENV`           | —                    | `development` (tsx dev) / `production` (built bundle) |

If `SECRETS_KEY` is not set, the server writes a fresh one to `.secrets-key`
(gitignored, mode `0600`) on first boot. Persist that file across deploys to keep
encrypted secrets readable.

GitHub auth: if `githubToken` is set in Settings, it is injected as `GH_TOKEN`
for every `gh` subprocess call. Otherwise the CLI falls back to ambient auth
(`gh auth login` state, `GH_ENTERPRISE_TOKEN` / `GH_HOST`, etc.).

## Run locally

```bash
npm install
npm run db:push     # create / migrate the SQLite schema (first run only)
npm run dev         # NODE_ENV=development, tsx server on PORT (default 5000)
```

Open `http://localhost:5000`. Click **Pull latest commit** to fetch the newest
commit from `FORGE_REPO@FORGE_BRANCH` and trigger AI analysis. Switch to the
**Reviewer** view to approve/edit/reject the proposed next steps, then file the
approved ones as GitHub issues.

## Build & run (production)

```bash
npm run build       # Vite client → dist/public ; esbuild server → dist/index.cjs
npm start           # NODE_ENV=production node dist/index.cjs
```

## API surface

| Method + path                              | Purpose                                                  |
| ------------------------------------------ | -------------------------------------------------------- |
| `GET  /api/config`                         | Returns the live `{ repo, branch }` from settings        |
| `GET  /api/settings`                       | Current settings (secrets masked)                        |
| `PUT  /api/settings`                       | Update settings; secrets may use the `__unchanged__` sentinel to keep their stored value |
| `POST /api/settings/test-connection`       | Lightweight LLM ping with the supplied (unsaved) creds   |
| `POST /api/settings/test-github`           | Check that the configured repo is reachable              |
| `GET  /api/commits`                        | List analyzed commits (newest first)                     |
| `POST /api/commits/pull-latest`            | Fetch the latest commit and queue AI analysis            |
| `GET  /api/commits/:id`                    | Single commit with assessment, health, score, steps      |
| `POST /api/commits/:id/reanalyze`          | Re-run AI analysis for a commit                          |
| `PATCH /api/next-steps/:id`                | Decide a next step: `approved` / `edited` / `rejected`   |
| `POST /api/next-steps/:id/create-issue`    | File an approved/edited next step as a GitHub issue      |

A next step must be `approved` or `edited` before an issue can be created;
`pending` / `rejected` steps are rejected by the create-issue route. Created
issues carry a footer noting they were AI-proposed and human-reviewed via
ReviewLoop, and are labeled by category (`fix`/`risk` → `bug`,
`feature`/`refactor` → `enhancement`).

## Deploying in a Perplexity sandbox

The frontend talks to the backend through a port-proxy token in
`client/src/lib/queryClient.ts`:

```ts
const API_BASE = "__PORT_5001__".startsWith("__") ? "" : "__PORT_5001__";
```

`deploy_website` replaces `__PORT_N__` with the proxy path for port `N` at deploy
time. **The token's port must match the port the backend actually listens on.**

- Running ReviewLoop **alone** in a fresh sandbox: use port **5000**, and set the
  token back to `__PORT_5000__`.
- Running **alongside Forge** (which uses 5000): keep this on port **5001** (token
  `__PORT_5001__`) so the two backends don't collide. Start the server with
  `PORT=5001`.

After any change to the token or backend port, rebuild (`npm run build`), restart
the server on the matching port, and redeploy the `dist/public` directory.

## License

Private project. Not for redistribution.
