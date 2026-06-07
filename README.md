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
- **GitHub:** the `gh` CLI (authenticated via environment), spawned for commit fetch + issue creation
- **AI:** model-agnostic analyzer — Anthropic Messages API for `claude_*` models, OpenAI Responses API otherwise

## Project layout

```
client/            React frontend (Commits view + Reviewer view)
  src/lib/queryClient.ts   API base — see "Port binding" below
server/
  index.ts         Express bootstrap (reads PORT, default 5000)
  routes.ts        REST API
  github.ts        gh CLI wrapper: fetch latest commit, create issue
  ai-reviewer.ts   LLM analysis (assessment, health, score, next steps)
  storage.ts       Drizzle/SQLite persistence
shared/schema.ts   Drizzle tables + Zod schemas (single source of truth)
script/build.ts    Build (Vite client + esbuild server → dist/index.cjs)
```

## Prerequisites

- Node.js 20+
- The `gh` CLI, authenticated for the target repo (push + issues scope)
- LLM API credentials available in the environment (Anthropic and/or OpenAI)

## Environment variables

| Variable        | Default              | Purpose                                                        |
| --------------- | -------------------- | -------------------------------------------------------------- |
| `PORT`          | `5000`               | Port the Express server listens on                             |
| `FORGE_REPO`    | `stuffy-man/forge`   | `owner/repo` to pull commits from and file issues against      |
| `FORGE_BRANCH`  | `master`             | Branch to pull the latest commit from                          |
| `REVIEW_MODEL`  | `claude_sonnet_4_6`  | Analysis model. `claude_*` → Anthropic; anything else → OpenAI |
| `NODE_ENV`      | —                    | `development` (tsx dev server) or `production` (built bundle)  |

GitHub auth is read by the `gh` CLI from its own environment (e.g.
`GH_ENTERPRISE_TOKEN` / `GH_HOST`). LLM clients read their credentials from the
environment as well — no keys are hardcoded.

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

| Method + path                        | Purpose                                              |
| ------------------------------------ | ---------------------------------------------------- |
| `GET  /api/config`                   | Returns the configured `{ repo, branch }`            |
| `GET  /api/commits`                  | List analyzed commits (newest first)                 |
| `POST /api/commits/pull-latest`      | Fetch the latest commit and queue AI analysis        |
| `GET  /api/commits/:id`              | Single commit with assessment, health, score, steps  |
| `POST /api/commits/:id/reanalyze`    | Re-run AI analysis for a commit                      |
| `PATCH /api/next-steps/:id`          | Decide a next step: `approved` / `edited` / `rejected` |
| `POST /api/next-steps/:id/create-issue` | File an approved/edited next step as a GitHub issue |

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
