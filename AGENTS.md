# AGENTS.md

PathLab is a Next.js 16 / React 19 demo of Chinese-language experience discovery. `README.md` is the authoritative product/API guide (including probe request shapes); keep it in sync when behavior changes.

## Commands

Node.js >= 22, npm only (no workspaces), committed `package-lock.json`.

```powershell
npm.cmd ci
npm.cmd exec -- wrangler d1 migrations apply DB --local
npm.cmd run build
npm.cmd run dev -- --ip 127.0.0.1
npm.cmd run typecheck
npm.cmd run check
npm.cmd run coverage
npm.cmd run code-growth
npm.cmd run account -- create <username> [display-name]
npm.cmd run --silent admin:key
npm.cmd run deploy:check
npm.cmd run smoke:probe -- --multi
node scripts/kanshan-sprites.mjs
```

- There is no lint script, ESLint config, or pre-commit hook; `typecheck` is the static gate, so run checks locally. CI (`.github/workflows/test.yml`) runs `check` plus a real `npm run build` on main pushes and PRs, and the `--multi` smoke run on Ubuntu and Windows.
- `npm run build` runs `prebuild` → `scripts/code-growth.mjs`, which snapshots `ts/tsx/css/mjs/sql` line counts for each complete Beijing day and writes `data/code-growth.json` for the about page's 02 growth view. Today's partial day is excluded. Shallow clones keep the committed JSON instead of generating incomplete data; set `fetch-depth: 0` when a job should refresh it.
- `scripts/kanshan-sprites.mjs` regenerates the kanshan mascot animation from the source GIFs in `assets/kanshan/` into one WebP sprite sheet per clip, plus `lib/kanshan-clips.ts` and `app/styles/kanshan-sprites.css` (GIF frame delays are preserved). Run it after replacing a source GIF; runtime never loads GIFs, playback is a composited `steps(1)` transform.
- `smoke:probe` is self-contained. It starts mock LLM and Zhihu APIs, Wrangler Pages and an isolated local D1 under `.next/pathlab-smoke-*`. It uses generated account passwords and loopback only. Fixture SQL goes through `node:sqlite` when available (Wrangler CLI fallback), and the migrated empty D1 is cached under `node_modules/.cache/pathlab-smoke-d1` keyed by migration files plus Wrangler/miniflare versions; delete that directory to force a fresh migration. `SMOKE_TIMING=1` prints phase timings.
- Without flags it runs the single configured model; `--multi` covers DeepSeek, a backup DeepSeek alias, and a generic alias plus the admin approval/usage checks. Run a build before using `--serve` to keep a mock workbench running with temporary account credentials.
- `smoke` targets an already running app and consumes real LLM and Zhihu quota. It reads `PATHLAB_USERNAME` and `PATHLAB_PASSWORD` from the shell or `.env.local`.
- `npm run deploy:check` validates `wrangler.toml` (non-placeholder D1 IDs, `[env.preview]` bindings) and prints the required Pages secret list before deploying.

## Configuration

- Copy `.env.example` to `.dev.vars`. Restart Wrangler after configuration changes. Production and preview each have their own D1 and bindings (`wrangler.toml` top level is production; `[[env.preview.d1_databases]]` is preview — production holds the real D1 IDs; keep the preview binding pointed at its own database).
- `SESSION_SECRET` must be at least 32 characters and differ between production and preview. Generate `ADMIN_ACCESS_KEY` with `npm.cmd run --silent admin:key` separately for each environment. Member applications require approval at `/admin`, or can be provisioned active through the CLI.
- Models are configured as aliases: `LLM_MODELS=deepseek,backup`, then `LLM_DEEPSEEK_*` / `LLM_BACKUP_*` (`API_KEY` and `MODEL` required). `PROFILE` is `generic` or `deepseek`; `NAME`, `BASE_URL`, `TOKEN_LIMIT_FIELD`, `REASONING_LEVELS` are optional. The legacy single-model `LLM_*` config still works when `LLM_MODELS` is empty.
- Credentials stay in Pages Functions. The static frontend may import shared types from `lib/`. Keep `lib/server/**` imports inside the Functions entry points and server modules.

## Architecture

- The Next.js App Router builds a static shell. Pages Functions route `/api/*` to handlers under `lib/server/routes/`. Conversation APIs use the account from the signed `pathlab_session` cookie.
- `/admin` shows application review and D1 usage summaries. The shared backend key signs in through `/api/admin/session` and uses a separate Cookie scoped to `/api/admin`. Accepted new probe turns are counted in `operations`. Model usage is independent of conversation history and uses a unique ID per upstream call. Each active account gets its own DeepSeek Flash budget in `daily-budget.ts` (`DAILY_MODEL_BUDGET_CNY`, default CNY 3 per day, reset at midnight Beijing time). `GET /api/quota` exposes the signed-in account's remaining percentage and reset time.
- `app/` holds only routes and static assets: `layout.tsx`, `page.tsx`, `admin/page.tsx`, `fonts.ts`, `fonts/`, `styles/`, `icon.svg`. Client code lives in three sibling trees, imported through the `@/` alias:
  - `components/` — React components grouped by feature: `ui/` (icons, disclosure, kanshan), `auth/`, `workbench/` (shell, composer panel, history panel, sidebar, tabs, inline call, conversation body), `experiences/`, `canvas/`, `atlas/`, `agent/` (trace inspector, model call, pickers, debug panel), `replay/`, `about/` (field-notes page, changelog and git-generated growth chart).
  - `lib/client/` — browser-side state and pure logic, no React: `chat-state.ts` (reducer), `call-utils.ts`, `client-api.ts` (probe NDJSON), `local-history.ts`, `context-assembly.ts`, `usage-stats.ts`, `replay-player.ts`, `model-preferences.ts`, `debug-probe.ts`, `canvas-questions.ts`, `markdown-cjk.ts`, `safe-link.ts`, `examples.ts`, `motion.ts`.
  - `hooks/` — reusable React hooks: `use-replay.ts`, `use-history-sync.ts` (exploration list and offline delete queue), `question-values.ts`.
- `components/workbench/workbench.tsx` is the client shell: it owns the turn stream, section navigation and composer wiring. `components/workbench/composer-panel.tsx` holds the input area; `components/workbench/inline-call.tsx` renders one model/tool call; `components/workbench/conversation-body.tsx` renders assistant messages and the process disclosure. `components/experiences/experience-gallery.tsx` renders person postcards and saved details; `components/canvas/questions-form.tsx` holds the question form; `lib/client/safe-link.ts` is the link guard.
- `lib/server/agent/` is the agent runtime:
  - `run.ts`: model/tool loop, max 20 model calls per run; streams `probe-events`. `model-call.ts` reserves Flash quota for the calling account before the upstream request and records per-account usage afterward.
  - `conversations.ts` and `conversation-store.ts`: conversation types, account-scoped D1 history, runtime checkpoints and operation leases.
  - `canvas-interactions.ts` / `thoughts.ts` / `continuations.ts` / `experience-layout.ts` handle canvas submissions and edits.
  - `experiences.ts`: current finding prompt, read/edit tools, source-bound cards and details. `nickname` is an LLM-generated reading alias, separate from the original author handle; `personLabel` is its source-grounded explanation; `tags` are up to three facts. Optional `gender` normalizes to male/female/unknown without rejecting empty or unknown values. Shared client types are in `lib/experiences.ts`; older records can omit presentation fields. Outlines and follow-up context retain nicknames and IDs for user references.
  - The experiences prompt and `edit_canvas` description instruct the model to send the canvas edit on its own. In a later reply, it may point users to a new card after the corresponding entry in `changes` reports `status: "success"` and the latest `【画布状态】` lists the card. Preview, rejected and skipped results leave the corresponding content unwritten. Without a reliable source-bound firsthand account, the model can explain what it found or write a Thought.
  - There is a single flow. New UI chats send `mode: "experiences"` on the first `/api/probe` (later turns omit mode and use the stored conversation kind). The main agent uses `search_zhihu`, `search_web`, `read_canvas`, and `edit_canvas`. `search_zhihu` finds firsthand accounts for person cards. Their `sourceRef` binding requires Zhihu results and preserves authors, URLs and untruncated provider ContentText. `search_web` checks public facts, recent developments and official policies before responding or writing a Thought, including on the first turn. New model requests append the current Beijing date (`YYYY-MM-DD`) to the system prompt and keep the same bytes across calls and handoffs on the same Beijing day. Historical `offer_continuation` calls remain readable in the UI, replay, and shared process. Clicking a card reads saved details without a model call.
  - Empty-canvas explorations open with a full-width Thought (inspiration/branching) unless the user explicitly asks for firsthand stories first. From turn two onward, full-width horizontal `questions` align deliverable scope/expectations using a grouped card (`title?` + `1–3` `items`, presented as a Scheme B single-question pager with directional slide animation, `270ms` `single_choice` auto-advance, and skip support, synced with 1 sidebar card and 1 scrollable staging entry, kept sparing and not on turn 1), while `Thought` opens ideas and `continuations` closes deliverable turns with 1–3 honest directions. Legacy single-question records, snapshots, shares, replays, and `canvasToolVersion` `undefined`/`1` batches remain directly compatible without migration. Answered questions remain read-only while unanswered alignment questions can be updated or removed via `edit_canvas`. Durable requests and tool batches saved before tool contract versioning retain the archived execution path (`offer_continuation`, legacy single `request`, `layout.rows`). Newly assembled requests use the current contract (`canvasToolVersion: 2`). Later turns add cards incrementally at the end, keep earlier experiences and submitted receipts, and order each dual-layer delivery with `mirror` before `solution`. From turn two, deliverables and any continuation invitation go into the same `edit_canvas` call. `continuations` supports one new card per turn with 1–3 `directions`, `ref` in `layout.place`, and the usual write modes. A committed new continuation removes old pending cards and preserves all submitted continuation receipts.
- Old simulation/canvas conversations are not readable anymore: `conversation-store.ts` filters them out of the list (a `LIKE '%"experiences"%'` guard over the `state` section) and rejects `load()` with 404 `conversation_legacy`. Do not reintroduce per-mode rendering branches.
- The browser reads IndexedDB first and syncs the account history from D1. The service worker caches the public shell for offline startup. D1 stores full history and durable checkpoints. Search cache and rate limits are per isolate.
- Name cards show a short reading nickname, explanation and tags. Fictional avatars from `public/avatars/` match the optional gender hint (male: short-hair variants, female: bob, unknown/missing: neutral SVG), then remain stable by source ref. Hover/focus reveals the summary in place; touch devices preview while the card is pressed (`:active` rules under `@media (hover: none)` in `experiences.css`). Raw author handles belong in detail attribution. PNG and SVG avatar assets are included in the offline shell cache.
- Current tool previews are readable: searches show links, reads show people, and edits show named actions and confirmed outcomes from server `changes` receipts. Receipts retain labels after deletion and actual changed fields. Raw JSON is available by expanding a context segment in Agent status; there is no separate call log.
- Probe endpoints return NDJSON. `run.start` carries `conversationId`/`runId`; canvas submissions (`canvasAction`: answer/thought/experiment/continuation) start a new turn through the same `POST /api/probe`; `DELETE` with `conversationId`/`runId` stops a run. In `/api/probe`, all events except `experiences.update` are archived for replay. Collections are stored separately in D1 state.
- Each conversation accepts one operation at a time; accepted new turns are counted in `operations.submitted_at`.
- User-facing copy and agent prompts are Chinese (`zh-CN`); keep new strings consistent with that.

## Provider quirks

- `lib/server/llm-profiles.ts` owns the differences: DeepSeek uses `reasoning_effort`, must receive earlier `reasoning_content`, and can emit tool calls as DSML text — `deepseek-calls.ts` strips the markup for streaming display and the run rejects the turn with `llm_tool_format`, then retries once with a corrective user message. Experiences runs omit `max_tokens`/`max_completion_tokens` entirely (provider default budget per call).
- When a run switches models, earlier turns from other models are reduced to user messages and final assistant text; tool calls/reasoning stay only for the originating model. Do not flatten this history.
- `zhihu.ts` caches searches for 5 minutes and coalesces identical in-flight requests; `Cache-Control: no-cache` forces fresh results and does not join an older in-flight query.

## Test gotchas

- `scripts/helpers/transpile.mjs` is the shared require harness for the three ts-loading test files (alias rewrite + transpile, keeping c8 coverage on source paths). Route tests load modules through `loadRoute` with per-import mocks; new imports in a route need a matching mock entry.
- `npm run build` wipes `.next`, where smoke keeps its temp projects — always run smoke after a build, not before.
- `scripts/probe-smoke.mjs` copies Functions, server code, migrations and Wrangler configuration into an isolated test project. It uses the production static output for `--serve`.
- Fixtures assert exact prompt prefixes, tool lists, event shapes, and text. Prompt/tool/API changes usually require fixture updates, and `npm run smoke:probe -- --multi` is the acceptance check. `experiences-fixture.mjs` covers card CRUD, source binding, long content, progressive updates, replay, admin usage totals and persistence; `deletion-fixture.mjs` and `recovery-fixture.mjs` cover delete/resume/crash semantics on experiences conversations.
