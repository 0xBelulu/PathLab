# AGENTS.md

PathLab is a Next.js 16 / React 19 demo of Chinese-language experience discovery, with legacy decision-simulation histories. `README.md` is the authoritative product/API guide (including probe request shapes); keep it in sync when behavior changes.

## Commands

Node.js >= 22, npm only (no workspaces), committed `package-lock.json`.

```powershell
npm.cmd ci
npm.cmd exec -- wrangler d1 migrations apply DB --local
npm.cmd run build
npm.cmd run dev -- --ip 127.0.0.1
npm.cmd run typecheck
npm.cmd run check
npm.cmd run test:canvas
npm.cmd run coverage
npm.cmd run account -- create <username> [display-name]
npm.cmd run --silent admin:key
npm.cmd run deploy:check
npm.cmd run smoke:probe -- --experiences --multi
npm.cmd run smoke:probe -- --simulation --multi
```

- There is no lint script, ESLint config, or pre-commit hook; `typecheck` is the static gate, so run checks locally. CI (`.github/workflows/test.yml`) runs `check` plus a real `npm run build` on main pushes and PRs, and the three `smoke:probe` combinations on Ubuntu and Windows.
- `smoke:probe` is self-contained. It starts mock LLM and Zhihu APIs, Wrangler Pages and an isolated local D1 under `.next/pathlab-smoke-*`. It uses generated account passwords and loopback only.
- Without flags, `smoke:probe` exercises the legacy research flow. Use `--experiences` for the current card product and `--simulation` for old preview compatibility. `--multi` covers DeepSeek and Spark. Run a build before using `--serve` to keep a mock workbench running with temporary account credentials.
- `smoke` targets an already running app and consumes real LLM and Zhihu quota. It reads `PATHLAB_USERNAME` and `PATHLAB_PASSWORD` from the shell or `.env.local`.
- `npm run deploy:check` validates `wrangler.toml` (non-placeholder D1 IDs, `[env.preview]` bindings) and prints the required Pages secret list before deploying.

## Configuration

- Copy `.env.example` to `.dev.vars`. Restart Wrangler after configuration changes. Production and preview each have their own D1 and bindings (`wrangler.toml` top level is production; `[[env.preview.d1_databases]]` is preview — both hold placeholder IDs until `wrangler d1 create` fills them).
- `SESSION_SECRET` must be at least 32 characters and differ between production and preview. Generate `ADMIN_ACCESS_KEY` with `npm.cmd run --silent admin:key` separately for each environment. Member applications require approval at `/admin`, or can be provisioned active through the CLI.
- Models are configured as aliases: `LLM_MODELS=deepseek,spark`, then `LLM_DEEPSEEK_*` / `LLM_SPARK_*` (`API_KEY` and `MODEL` required). `PROFILE` is `generic`, `deepseek`, or `spark`; `NAME`, `BASE_URL`, `TOKEN_LIMIT_FIELD`, `REASONING_LEVELS` are optional. The legacy single-model `LLM_*` config still works when `LLM_MODELS` is empty.
- Credentials stay in Pages Functions. The static frontend may import shared types from `lib/`. Keep `lib/server/**` imports inside the Functions entry points and server modules.

## Architecture

- The Next.js App Router builds a static shell. Pages Functions route `/api/*` to handlers under `lib/server/routes/`. Conversation APIs use the account from the signed `pathlab_session` cookie.
- `/admin` shows application review and D1 usage summaries. The shared backend key signs in through `/api/admin/session` and uses a separate Cookie scoped to `/api/admin`. Accepted new probe turns are counted in `operations`. Model usage is independent of conversation history and uses a unique ID per upstream call. Account approval and usage tracking do not set a model spending cap.
- `app/workbench.tsx` is the client shell. `experience-gallery.tsx` renders current person postcards and saved details. `simulation-workspace.tsx` renders old simulations; `research-workspace.tsx` + `idea-canvas.tsx` are the legacy research UI. `client-api.ts` parses probe NDJSON.
- `lib/server/agent/` is the agent runtime:
  - `run.ts`: model/tool loop, max 8 model calls per legacy/simulation run and 20 per experiences run; streams `probe-events`.
  - `conversations.ts` and `conversation-store.ts`: conversation types, account-scoped D1 history, runtime checkpoints and operation leases.
  - `simulation.ts`: prompts, tool schemas, simulation state; `simulation-jobs.ts`: branch expansion, Zhihu search, comparison.
  - `experiences.ts`: current finding prompt, read/edit tools, source-bound cards and details. `nickname` is an LLM-generated reading alias, separate from the original author handle; `personLabel` is its source-grounded explanation; `tags` are up to three facts. Optional `gender` normalizes to male/female/unknown without rejecting empty or unknown values. Shared client types are in `lib/experiences.ts`; older records can omit presentation fields. Outlines and follow-up context retain nicknames and IDs for user references.
  - `canvas.ts`: legacy line-numbered canvas editing.
- Three flows coexist. New UI chats send `mode: "experiences"` on the first `/api/probe`; `conversation.experiences` uses one main agent with `search_zhihu`, `read_experiences`, `edit_experiences`. Source refs bind authors, URLs and untruncated provider ContentText on the server. Clicking a card reads saved details without a model call. `mode: "simulation"` retains old simulations; omitting mode creates the legacy research flow. Keep old histories readable.
- The browser reads IndexedDB first and syncs the account history from D1. The service worker caches the public shell for offline startup. D1 stores full history and durable checkpoints. Search cache and rate limits are per isolate.
- Name cards show a short reading nickname, explanation and tags. Fictional avatars from `public/avatars/` match the optional gender hint (male: short-hair variants, female: bob, unknown/missing: neutral SVG), then remain stable by source ref. Hover/focus reveals the summary in place; touch devices preview while the card is pressed (`:active` rules under `@media (hover: none)` in `experiences.css`). Raw author handles belong in detail attribution. PNG and SVG avatar assets are included in the offline shell cache.
- Current tool previews are readable: searches show links, reads show people, and edits show named actions and confirmed outcomes from server `changes` receipts. Receipts retain labels after deletion and actual changed fields. Raw JSON stays in Agent status; legacy edit receipts fall back to confirmed counts, never guessed ID/input matches.
- Probe endpoints return NDJSON. `run.start` carries `conversationId`/`runId`; `run.waiting` pauses for legacy answers and is resumed by POSTing `{conversationId, questionId, answers}` to the same `/api/probe`; `DELETE` with `conversationId`/`runId` stops a run. In `/api/probe`, all events except `canvas.update` / `simulation.update` / `experiences.update` are archived for replay. Collections are stored separately in D1 state.
- Each conversation accepts one operation at a time. An expansion uses the choice ID as the child node ID and still runs scene generation alongside Zhihu search.
- User-facing copy and agent prompts are Chinese (`zh-CN`); keep new strings consistent with that.

## Provider quirks

- `lib/server/llm-profiles.ts` owns the differences: DeepSeek uses `max_tokens` and `reasoning_effort`, must receive earlier `reasoning_content`, and can emit legacy canvas tool calls as text that `deepseek-calls.ts` recovers. Spark uses `max_completion_tokens`, `thinking`, rewrites null assistant content to `""`, and reports business errors in a `code` field. Generic uses `max_completion_tokens`.
- When a run switches models, earlier turns from other models are reduced to user messages and final assistant text; tool calls/reasoning stay only for the originating model. Do not flatten this history.
- `zhihu.ts` caches searches for 5 minutes and coalesces identical in-flight requests; `Cache-Control: no-cache` forces fresh results and does not join an older in-flight query.

## Test gotchas

- `test:canvas` tests only `lib/canvas-viewport.ts` and transpiles it via TypeScript because it is dependency-free. It cannot import server/app modules; add a separate `node:test` harness for other code.
- `scripts/helpers/transpile.mjs` is the shared require harness for the three ts-loading test files (alias rewrite + transpile, keeping c8 coverage on source paths). Route tests load modules through `loadRoute` with per-import mocks; new imports in a route need a matching mock entry.
- `npm run build` wipes `.next`, where smoke keeps its temp projects — always run smoke after a build, not before.
- `scripts/probe-smoke.mjs` copies Functions, server code, migrations and Wrangler configuration into an isolated test project. It uses the production static output for `--serve`.
- `scripts/simulation-fixture.mjs` asserts exact prompt prefixes, tool lists, event shapes, and text. Prompt/tool/API changes usually require fixture updates, and `npm run smoke:probe -- --simulation --multi` is the acceptance check.
- `scripts/experiences-fixture.mjs` covers card CRUD, source binding, long content, progressive updates and persistence. Current acceptance is `npm run smoke:probe -- --experiences --multi`; also run the old simulation check when shared runtime changes.
