# ReviewLoop

Human-in-the-loop AI commit review tool for any GitHub repository.

ReviewLoop pulls the latest commit from a configured GitHub repository, analyzes the diff through a model-agnostic LLM reviewer, and drafts concrete **next steps** formatted as ready-to-file GitHub issues. A human reviews each proposal (approve, edit, or reject) in the web UI and files approved items as real GitHub issues in one click.

```text
commit -> LLM diff analysis -> next-step proposals -> human review -> GitHub issues
```

## Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, shadcn/ui (wouter routing)
- **Backend:** Express, TypeScript
- **Storage:** SQLite (`better-sqlite3` + Drizzle ORM)
- **GitHub integration:** `gh` CLI (ambient auth or per-settings `GH_TOKEN`) for commit pulls and issue creation
- **LLM layer:** model-agnostic analyzer switchable at runtime from Settings:
  - Anthropic (Messages API)
  - OpenAI, Perplexity Sonar, Groq, Ollama, or any OpenAI-compatible chat-completions endpoint
- **Secrets at rest:** API keys and GitHub tokens stored encrypted in SQLite using `AES-256-GCM`
- **Scheduling:** hot-reloadable `node-cron` auto-pull job

## Project Layout

```text
client/                    React frontend (Commits, Reviewer, Settings views)
  src/lib/queryClient.ts   API client (supports optional VITE_API_BASE)
  src/pages/Settings.tsx   Runtime config: provider, key, model, repo, prompt, cron
server/
  index.ts                 Express bootstrap (PORT, default 5000)
  routes.ts                REST API endpoints
  github.ts                gh CLI wrapper (repo / branch / token from settings)
  ai-reviewer.ts           LLM diff analyzer (Anthropic + OpenAI-compatible providers)
  storage.ts               Drizzle/SQLite persistence for commits and next_steps
  settings-store.ts        Encrypt-on-write / decrypt-on-read settings store
  crypto.ts                AES-256-GCM helpers (SECRETS_KEY or local .secrets-key)
  auto-pull.ts             Hot-reloadable node-cron scheduler
  db.ts                    SQLite + Drizzle handle
shared/schema.ts           Drizzle tables (commits, next_steps, settings) + Zod schemas
script/build.ts            Production build (Vite client + esbuild server -> dist/index.cjs)
```

## Prerequisites

- Node.js 20+
- `gh` CLI authenticated for the target repository (or a `GH_TOKEN` entered in Settings)
- An LLM API key (Anthropic, OpenAI, or any OpenAI-compatible provider)

## Configuration

All runtime settings (LLM provider, API key, model, target repo/branch, GitHub token, system prompt, and auto-pull cron) live in the SQLite `settings` table and can be edited from the **Settings** page without restarting the server. Environment variables act as initial defaults:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Express HTTP port |
| `SECRETS_KEY` | auto-generated | 32-byte hex key for AES-256-GCM secret encryption |
| `FORGE_REPO` | `owner/repo` | Initial target GitHub repository (`owner/name`) |
| `FORGE_BRANCH` | `master` | Initial target branch |
| `REVIEW_MODEL` | `claude-sonnet-4-5` | Initial LLM model (infers provider) |
| `ANTHROPIC_API_KEY` | — | Initial key when using Anthropic |
| `OPENAI_API_KEY` | — | Initial key when using OpenAI-compatible endpoints |
| `GH_TOKEN` | — | Optional GitHub token override for `gh` calls |
| `VITE_API_BASE` | `""` | Optional frontend API prefix when behind a reverse proxy |

If `SECRETS_KEY` is omitted, the server generates `.secrets-key` (gitignored, mode `0600`) on first start.

## Run Locally

```bash
npm install
npm run db:push     # initialize SQLite schema (first run only)
npm run dev         # starts Express + Vite dev server on PORT 5000
```

Open `http://localhost:5000`, configure your target repo and LLM credentials under **Settings**, click **Pull latest commit**, and review the proposed next steps before filing them as GitHub issues.

## Production Build

```bash
npm run build       # Vite client -> dist/public ; esbuild server -> dist/index.cjs
npm start           # NODE_ENV=production node dist/index.cjs
```

## API Surface

| Method & Path | Purpose |
| --- | --- |
| `GET /api/config` | Current `{ repo, branch }` from settings |
| `GET /api/settings` | Current settings with secrets masked |
| `PUT /api/settings` | Update settings (`__unchanged__` preserves stored secrets) |
| `POST /api/settings/test-connection` | Lightweight LLM connectivity check with unsaved creds |
| `POST /api/settings/test-github` | Verify target repository reachability |
| `GET /api/commits` | List analyzed commits (newest first) |
| `POST /api/commits/pull-latest` | Pull latest commit and run LLM diff analysis |
| `GET /api/commits/:id` | Single commit with health score, assessment, and next steps |
| `POST /api/commits/:id/reanalyze` | Re-run LLM review for a commit |
| `PATCH /api/next-steps/:id` | Mark proposal as `approved`, `edited`, or `rejected` |
| `POST /api/next-steps/:id/create-issue` | File an approved/edited proposal as a GitHub issue |

Issues can only be filed after a proposal is explicitly `approved` or `edited` (`pending` and `rejected` items are blocked by the route). Filed issues are labeled automatically by category (`fix`/`risk` -> `bug`, `feature`/`refactor` -> `enhancement`).

## License

MIT — see [LICENSE](LICENSE).
