# AGENTS.md

PathLab is a Next.js 16 / React 19 demo of a Chinese-language decision-simulation app. `README.md` is the authoritative product/API guide (including probe request shapes); keep it in sync when behavior changes.

## Commands

Node.js >= 22, npm only (no workspaces), committed `package-lock.json`.

```powershell
npm.cmd ci
npm.cmd exec -- wrangler d1 migrations apply DB --local
npm.cmd run build
npm.cmd run dev -- --ip 127.0.0.1
npm.cmd run typecheck
npm.cmd run test:canvas
npm.cmd run smoke:probe -- --simulation --multi
```

- There is no lint script, ESLint config, CI, or pre-commit hook; `typecheck` is the static gate, so run checks locally.
- `smoke:probe` is self-contained. It starts mock LLM and Zhihu APIs, Wrangler Pages and an isolated local D1 under `.next/pathlab-smoke-*`. It uses generated keys and loopback only.
- Without flags, `smoke:probe` exercises the legacy research flow. Use `--simulation` for the current product. `--multi` covers DeepSeek and Spark. Run a build before using `--serve` to keep a mock workbench running with a temporary personal key.
- `smoke` targets an already running app and consumes real LLM and Zhihu quota. It reads `PATHLAB_ACCESS_KEY` from the shell or `.env.local`.

## Configuration

- Copy `.env.example` to `.dev.vars`. Restart Wrangler after configuration changes. Production and preview each have their own D1 and bindings.
- `SESSION_SECRET` must be at least 32 characters. Provision personal keys with `npm.cmd run account -- create <name>`.
- Models are configured as aliases: `LLM_MODELS=deepseek,spark`, then `LLM_DEEPSEEK_*` / `LLM_SPARK_*` (`API_KEY` and `MODEL` required). `PROFILE` is `generic`, `deepseek`, or `spark`; `NAME`, `BASE_URL`, `TOKEN_LIMIT_FIELD`, `REASONING_LEVELS` are optional. The legacy single-model `LLM_*` config still works when `LLM_MODELS` is empty.
- Credentials stay in Pages Functions. The static frontend may import shared types from `lib/`. Keep `lib/server/**` imports inside the Functions entry points and server modules.

## Architecture

- The Next.js App Router builds a static shell. Pages Functions route `/api/*` to handlers under `lib/server/routes/`. Conversation APIs use the account from the signed `pathlab_session` cookie.
- `app/workbench.tsx` is the client shell. `simulation-workspace.tsx` renders the current simulation; `research-workspace.tsx` + `idea-canvas.tsx` are the legacy research UI. `client-api.ts` parses probe NDJSON.
- `lib/server/agent/` is the agent runtime:
  - `run.ts`: model/tool loop, max 8 model calls per run; streams `probe-events`.
  - `conversations.ts` and `conversation-store.ts`: conversation types, account-scoped D1 history, runtime checkpoints and operation leases.
  - `simulation.ts`: prompts, tool schemas, simulation state; `simulation-jobs.ts`: branch expansion, Zhihu search, comparison.
  - `canvas.ts`: legacy line-numbered canvas editing.
- Two flows coexist and the server dispatches on `conversation.simulation`. New UI chats send `mode: "simulation"` on the first `/api/probe`; omitting it creates the legacy research flow. Old conversations without simulation state still open in the research workspace.
- The browser reads IndexedDB first and syncs the account history from D1. The service worker caches the public shell for offline startup. D1 stores full history and durable checkpoints. Search cache and rate limits are per isolate.
- Probe endpoints return NDJSON. `run.start` carries `conversationId`/`runId`; `run.waiting` pauses for answers and is resumed by POSTing `{conversationId, questionId, answers}` to the same `/api/probe`; `DELETE` with `conversationId`/`runId` stops a run. In `/api/probe`, all events except `canvas.update` / `simulation.update` are archived for replay.
- Each conversation accepts one operation at a time. An expansion uses the choice ID as the child node ID and still runs scene generation alongside Zhihu search.
- User-facing copy and agent prompts are Chinese (`zh-CN`); keep new strings consistent with that.

## Provider quirks

- `lib/server/llm-profiles.ts` owns the differences: DeepSeek uses `max_tokens` and `reasoning_effort`, must receive earlier `reasoning_content`, and can emit legacy canvas tool calls as text that `deepseek-calls.ts` recovers. Spark uses `max_completion_tokens`, `thinking`, rewrites null assistant content to `""`, and reports business errors in a `code` field. Generic uses `max_completion_tokens`.
- When a run switches models, earlier turns from other models are reduced to user messages and final assistant text; tool calls/reasoning stay only for the originating model. Do not flatten this history.
- `zhihu.ts` caches searches for 5 minutes and coalesces identical in-flight requests; `Cache-Control: no-cache` forces fresh results.

## Test gotchas

- `test:canvas` tests only `lib/canvas-viewport.ts` and transpiles it via TypeScript because it is dependency-free. It cannot import server/app modules; add a separate `node:test` harness for other code.
- `scripts/probe-smoke.mjs` copies Functions, server code, migrations and Wrangler configuration into an isolated test project. It uses the production static output for `--serve`.
- `scripts/simulation-fixture.mjs` asserts exact prompt prefixes, tool lists, event shapes, and text. Prompt/tool/API changes usually require fixture updates, and `npm run smoke:probe -- --simulation --multi` is the acceptance check.
