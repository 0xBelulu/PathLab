# AGENTS.md

PathLab is a Next.js 16 / React 19 demo of a Chinese-language decision-simulation app. `README.md` is the authoritative product/API guide (including probe request shapes); keep it in sync when behavior changes.

## Commands

Node.js >= 22, npm only (no workspaces), committed `package-lock.json`.

```powershell
npm.cmd ci
npm.cmd run dev -- --hostname 127.0.0.1
npm.cmd run typecheck
npm.cmd run test:canvas
npm.cmd run smoke:probe -- --simulation --multi
npm.cmd run build
npm.cmd start
```

- There is no lint script, ESLint config, CI, or pre-commit hook; `typecheck` is the static gate, so run checks locally.
- `smoke:probe` is self-contained: it starts a mock LLM + Zhihu server and a temporary Next dev server under `.next/pathlab-smoke-*`. No real keys or network calls. It costs ~1 minute.
- Without flags, `smoke:probe` tests the legacy research flow, not simulation. Use `--simulation` for the current product. `--multi` covers DeepSeek/Spark and implies `--deepseek`. `--serve` leaves the mock app running with a temporary access code for manual UI checks.
- `smoke` is different: the app must already be running, and it makes real LLM/Zhihu calls using `.env.local` (quota is consumed). Pass a URL for a non-default port: `npm.cmd run smoke -- http://127.0.0.1:3001`.

## Configuration

- Copy `.env.example` to `.env.local`; `.env*` is gitignored except the example. Restart after env changes.
- `DEMO_ACCESS_CODE` must be 12–128 chars and `SESSION_SECRET` at least 32; otherwise login is disabled and the landing page shows a setup notice.
- Next.js expands `$` in `.env.local`; write a literal dollar as `\$`.
- Models are configured as aliases: `LLM_MODELS=deepseek,spark`, then `LLM_DEEPSEEK_*` / `LLM_SPARK_*` (`API_KEY` and `MODEL` required). `PROFILE` is `generic`, `deepseek`, or `spark`; `NAME`, `BASE_URL`, `TOKEN_LIMIT_FIELD`, `REASONING_LEVELS` are optional. The legacy single-model `LLM_*` config still works when `LLM_MODELS` is empty.
- Credentials stay server-side. `lib/server/**` imports `server-only`; never import it from a client component. `app/page.tsx` is a server component that passes only the model catalog and readiness flags into the client.

## Architecture

- App Router project with `@/*` mapped to the repo root. `app/api/*/route.ts` are Node route handlers; every API except `/api/session` requires the signed `ideabreaker_session` cookie.
- `app/workbench.tsx` is the client shell. `simulation-workspace.tsx` renders the current simulation; `research-workspace.tsx` + `idea-canvas.tsx` are the legacy research UI. `client-api.ts` parses probe NDJSON.
- `lib/server/agent/` is the agent runtime:
  - `run.ts`: model/tool loop, max 8 model calls per run; streams `probe-events`.
  - `conversations.ts`: process-local conversation store, max 64 conversations, 8h retention.
  - `simulation.ts`: prompts, tool schemas, simulation state; `simulation-jobs.ts`: branch expansion, Zhihu search, comparison.
  - `canvas.ts`: legacy line-numbered canvas editing.
- Two flows coexist and the server dispatches on `conversation.simulation`. New UI chats send `mode: "simulation"` on the first `/api/probe`; omitting it creates the legacy research flow. Old conversations without simulation state still open in the research workspace.
- State is in memory only; the conversation store is attached to `globalThis` to survive Next dev HMR. There is no database: conversations, the 5-minute/128-entry Zhihu cache, and rate limits are lost on process restart, and history belongs to the login session. Re-login loses access to old history.
- Probe endpoints return NDJSON. `run.start` carries `conversationId`/`runId`; `run.waiting` pauses for answers and is resumed by POSTing `{conversationId, questionId, answers}` to the same `/api/probe`; `DELETE` with `conversationId`/`runId` stops a run. In `/api/probe`, all events except `canvas.update` / `simulation.update` are archived for replay.
- Expanding a choice uses the choice ID as the child node ID, generates the scene and searches Zhihu in parallel, and de-duplicates concurrent requests for the same choice. If notes/profile changed mid-flight, the commit is rejected with `context_changed` (409); re-expand against the new context.
- User-facing copy and agent prompts are Chinese (`zh-CN`); keep new strings consistent with that.

## Provider quirks

- `lib/server/llm-profiles.ts` owns the differences: DeepSeek uses `max_tokens` and `reasoning_effort`, must receive earlier `reasoning_content`, and can emit legacy canvas tool calls as text that `deepseek-calls.ts` recovers. Spark uses `max_completion_tokens`, `thinking`, rewrites null assistant content to `""`, and reports business errors in a `code` field. Generic uses `max_completion_tokens`.
- When a run switches models, earlier turns from other models are reduced to user messages and final assistant text; tool calls/reasoning stay only for the originating model. Do not flatten this history.
- `zhihu.ts` caches searches for 5 minutes and coalesces identical in-flight requests; `Cache-Control: no-cache` forces fresh results.

## Test gotchas

- `test:canvas` tests only `lib/canvas-viewport.ts` and transpiles it via TypeScript because it is dependency-free. It cannot import server/app modules; add a separate `node:test` harness for other code.
- `scripts/probe-smoke.mjs` copies only `app/`, `lib/`, `package.json`, and `tsconfig.json` into its temp app. If you add another root runtime/config file, update `startApp()`.
- `scripts/simulation-fixture.mjs` asserts exact prompt prefixes, tool lists, event shapes, and text. Prompt/tool/API changes usually require fixture updates, and `npm run smoke:probe -- --simulation --multi` is the acceptance check.
