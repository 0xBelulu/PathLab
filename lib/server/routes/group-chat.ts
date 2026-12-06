import { randomUUID } from "node:crypto";
import {
  groupChatCallTimeoutMs, groupChatMemberLimit, groupChatMessageLimit, groupChatMinimumMembers, groupChatSpeaker, groupChatStages,
  groupChatTargets, groupChatThoughtPreview, type GroupChatEvent, type GroupChatIdentityProcess, type GroupChatSettings,
  type GroupChatSource, type GroupChatStage,
} from "@/lib/group-chat";
import { isDeepSeekFlash, readModelUsage } from "@/lib/model-usage";
import { organizeGroupChatIdentity, writeGroupChatSpeech, type GroupChatRun } from "../agent/group-chat";
import { serverEnvironment } from "../environment";
import {
  GroupChatStore, groupChatChanged, groupChatTrace, interruptGroupChat, publicGroupChat, type ChatLease, type ChatMessage, type SavedGroupChat,
} from "../group-chat-store";
import { ApiError, asRecord, errorResponse, guard, json, ndjson, readJson, requiredText } from "../http";
import { llmOptions, llmSettings } from "../llm";
import { selectedReasoning } from "../llm-profiles";
import { limit } from "../rate-limit";
import { requireAccount } from "../session";

function operationId(value: unknown) {
  if (typeof value !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/u.test(value)) {
    throw new ApiError(400, "invalid_input", "操作编号无效。");
  }
  return value;
}

function sequence(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(400, "invalid_input", "消息编号无效。");
  }
  return value;
}

function sumKnown(before?: number, current?: number) {
  return before === undefined && current === undefined ? undefined : (before ?? 0) + (current ?? 0);
}

function groupChatCatalog() {
  const catalog = llmOptions(true);
  return catalog.models.length ? catalog : { ...catalog, error: "群聊需要配置可计费的 DeepSeek Flash 模型。" };
}

function groupChatModel(id: unknown) {
  const model = llmSettings(id);
  if (!isDeepSeekFlash(model.model)) throw new ApiError(400, "invalid_model", "群聊需要使用可计费的 DeepSeek Flash。");
  return model;
}

function roomSettings(input: unknown, existingModel?: string): GroupChatSettings {
  const object = asRecord(input);
  const catalog = groupChatCatalog();
  const modelId = existingModel ?? object?.modelId ?? catalog.defaultId;
  if (!catalog.models.some(({ id }) => id === modelId)) {
    throw new ApiError(400, "invalid_model", "请选择一个可用的群聊模型。");
  }
  const model = groupChatModel(modelId);
  const levels = asRecord(object?.levels);
  const selections = Object.fromEntries(groupChatStages.map(({ id }) => {
    const preferred = id === "identity" ? "high" : "low";
    const fallback = model.profile.reasoningLevels.some((level) => level.id === preferred) ? preferred : undefined;
    return [id, selectedReasoning(model.profile, levels?.[id] ?? fallback)?.id ?? null];
  })) as GroupChatSettings["levels"];
  return { modelId: model.id, levels: selections };
}

export function GET(request: Request) {
  return guard(async () => {
    const account = await requireAccount(request);
    const store = new GroupChatStore(serverEnvironment().DB, account.id);
    const params = new URL(request.url).searchParams;
    const id = params.get("id");
    const seq = params.get("message");
    if (seq !== null) return json(await store.speechThought(operationId(id), sequence(Number(seq))));
    if (id) return json(publicGroupChat(await store.read(operationId(id))));
    return json({ rooms: await store.list(), catalog: groupChatCatalog() });
  });
}

function streamRun(request: Request, run: (signal: AbortSignal, emit: (event: GroupChatEvent) => void) => Promise<SavedGroupChat>) {
  const controller = new AbortController();
  const connection = AbortSignal.any([request.signal, controller.signal]);
  const deadline = AbortSignal.timeout(groupChatCallTimeoutMs - 5_000);
  const signal = AbortSignal.any([connection, deadline]);
  const encoder = new TextEncoder();
  return ndjson(new ReadableStream<Uint8Array>({
    async start(stream) {
      const emit = (event?: GroupChatEvent) => {
        if (!connection.aborted) stream.enqueue(encoder.encode(event ? JSON.stringify(event) + "\n" : "\n"));
      };
      const keepalive = setInterval(emit, 10_000);
      try {
        emit();
        const room = await run(signal, emit);
        emit({ type: "group-chat.end", room: publicGroupChat(room) });
      } catch (error) {
        if (!connection.aborted) {
          const response = errorResponse(deadline.aborted
            ? new ApiError(504, "group_chat_timeout", "这次生成等待超时，请重试。") : error);
          const { error: detail } = await response.json() as { error: Extract<GroupChatEvent, { type: "group-chat.error" }>["error"] };
          emit({ type: "group-chat.error", status: response.status, error: detail });
        }
      } finally {
        clearInterval(keepalive);
        if (!controller.signal.aborted) stream.close();
      }
    },
    cancel() { controller.abort(); },
  }));
}

async function runStage(store: GroupChatStore, id: string, stage: GroupChatStage, input: Record<string, unknown>,
  owner: string, signal: AbortSignal, emit: (event: GroupChatEvent) => void) {
  const token = randomUUID();
  const room = await store.change(id, (saved) => {
    const { state } = saved;
    let member: string | undefined;
    let reason: string;
    if (stage === "identity") {
      member = state.members.find(({ history }) => !history.length)?.id;
      if (!member || member !== input.member) return;
      reason = "按选人顺序整理";
    } else {
      const { round } = state;
      if (!round || round.id !== input.round || round.tried.length !== input.step) return;
      const next = groupChatSpeaker(publicGroupChat(saved), round);
      if (!next) return { state: { ...state, round: undefined } };
      ({ id: member, reason } = next);
    }
    if (state.lease && state.lease.stage !== "warmup" && state.lease.expiresAt > Date.now()) throw groupChatChanged();
    signal.throwIfAborted();
    const settings = groupChatModel(state.settings.modelId);
    const reasoning = selectedReasoning(settings.profile, state.settings.levels[stage] ?? undefined);
    const lease: ChatLease = { id: token, stage, member, expiresAt: Date.now() + groupChatCallTimeoutMs,
      trace: { id: token, stage, member, reason, model: settings.name, level: reasoning?.label, outcome: "正在生成" } };
    return { state: { ...state, lease, ...(state.lease && {
      attempts: groupChatTrace(state, { ...state.lease.trace, outcome: "已中断" }),
    }) } };
  });
  const lease = room.state.lease;
  if (lease?.id !== token) return room;
  const trace = { ...lease.trace };
  const process: GroupChatIdentityProcess = {};
  if (stage === "identity") trace.process = process;
  try {
    emit({ type: "group-chat.running", writing: {
      stage, member: lease.member, level: trace.level, id: token, reason: trace.reason,
    } });
    limit("group-chat:" + owner, 90, 60);
    const settings = groupChatModel(room.state.settings.modelId);
    const reasoning = selectedReasoning(settings.profile, room.state.settings.levels[stage] ?? undefined);
    let separateThought = false;
    const run: GroupChatRun = { settings, reasoning, signal, owner,
      publish(event) {
        if (event.type === "group-chat.identity-write") process.write = event.write;
        if (event.type === "group-chat.correction") process.correction = event.correction;
        emit(event);
      },
      publishStream({ update }) {
        if (update.kind !== "reasoning" || process.thoughtTruncated) return;
        const before = process.thought ?? "";
        const preview = groupChatThoughtPreview(before + (separateThought ? "\n\n" : "") + update.text);
        separateThought = false;
        Object.assign(process, preview);
        emit({ type: "group-chat.thought", text: preview.thought.slice(before.length), truncated: preview.thoughtTruncated });
      },
      emit(event) {
        if (event.type === "model.start") {
          trace.modelCalls = (trace.modelCalls ?? 0) + 1;
          separateThought = Boolean(process.thought);
        }
        if (event.type === "model.finish") {
          trace.durationMs = sumKnown(trace.durationMs, event.durationMs);
          const usage = readModelUsage(event.output, event.cache);
          if (usage) trace.usage = {
            input: sumKnown(trace.usage?.input, usage.input), output: sumKnown(trace.usage?.output, usage.output),
            hit: sumKnown(trace.usage?.hit, usage.hit), miss: sumKnown(trace.usage?.miss, usage.miss),
          };
          trace.costUnits = sumKnown(trace.costUnits, event.cost?.units);
        }
        if (stage === "speech" && event.type === "tool.start" && event.name === "send_message") {
          emit({ type: "group-chat.speech-sending" });
        }
      },
    };
    if (stage === "identity") {
      const member = room.state.members.find(({ id: memberId }) => memberId === lease.member)!;
      const { item } = await store.source(member.source);
      let committed = room;
      await organizeGroupChatIdentity(run, item, member.name, async (experience, voice) => {
        const identity = `原文经历\n${experience}\n\nAI 演绎\n${voice}`;
        const write = { status: "saved", experience, voice } as const;
        committed = await store.change(id, ({ state }) => {
          if (state.lease?.id !== token) throw groupChatChanged();
          signal.throwIfAborted();
          return { state: { ...state, lease: undefined, attempts: groupChatTrace(state,
            { ...trace, process: { ...process, write }, outcome: "已写入" }),
          members: state.members.map((entry) => entry.id === member.id ? { ...entry, history: [identity] } : entry) } };
        });
        run.publish({ type: "group-chat.identity-write", write });
      });
      return committed;
    }
    const member = lease.member!;
    const { message, replay } = await writeGroupChatSpeech(run, room, member, await store.replay(room, member));
    return await store.change(id, (saved) => {
      const { state } = saved;
      if (state.lease?.id !== token || !state.round) return;
      signal.throwIfAborted();
      const published = { ...message, id: state.nextSeq, speaker: member,
        work: { id: token, reason: trace.reason, durationMs: trace.durationMs, correction: process.correction,
          thinkingEnabled: reasoning && reasoning.id !== "off" },
        identityVersion: state.members.find(({ id }) => id === member)?.history.length };
      const round = { ...state.round, tried: [...state.round.tried, member] };
      const next = groupChatSpeaker(publicGroupChat({ ...saved, messages: [...saved.messages, published] }), round);
      return { append: { message: published, replay }, state: { ...state, lease: undefined,
        nextSeq: state.nextSeq + 1, round: next ? round : undefined,
        attempts: groupChatTrace(state, { ...trace, outcome: "发了一条",
          ...(process.correction && { process: { correction: process.correction } }) }) } };
    });
  } catch (error) {
    try {
      await store.change(id, ({ state }) => state.lease?.id === token ? { state: { ...state, lease: undefined,
        attempts: groupChatTrace(state, { ...trace, outcome: signal.aborted ? "已中断" : "生成失败",
          process,
          error: !signal.aborted && error instanceof ApiError ? error.message : undefined }) } } : undefined);
    } catch (cleanup) {
      if (!(cleanup instanceof ApiError) || cleanup.code !== "group_chat_missing") console.error("group chat cleanup failed", cleanup);
    }
    throw error;
  }
}

export function POST(request: Request) {
  return guard(async () => {
    const account = await requireAccount(request);
    const input = await readJson(request);
    const id = operationId(input.id);
    const store = new GroupChatStore(serverEnvironment().DB, account.id);
    const { action } = input;
    if (action === "create") {
      if (!Array.isArray(input.people) || input.people.length < groupChatMinimumMembers || input.people.length > groupChatMemberLimit) {
        throw new ApiError(400, "invalid_input", "请选择 2–4 位分身。");
      }
      const sources = input.people.map((value): GroupChatSource => {
        const entry = asRecord(value);
        return { conversationId: requiredText(entry?.conversationId, 64, "探索编号"),
          personKey: requiredText(entry?.personKey, 280, "人物编号") };
      });
      return json(publicGroupChat(await store.create(id, sources, roomSettings(input.settings))));
    }
    if (action === "identity" || action === "speech") {
      return streamRun(request, (signal, preview) => runStage(store, id, action, input, account.id, signal, preview));
    }
    const result = await store.change(id, (room) => {
      const { state, messages } = room;
      switch (action) {
        case "start":
          if (state.started) return;
          if (state.members.some(({ history }) => !history.length)) throw groupChatChanged();
          return { state: { ...state, started: true, round: { id: randomUUID(), introducing: true, tried: [] } } };
        case "settings":
          return { state: { ...state, settings: roomSettings(input.settings, state.settings.modelId) } };
        case "pause":
          return state.round || state.lease ? { state: interruptGroupChat(state) } : undefined;
        case "continue":
          if (!state.started || state.round) return;
          return { state: { ...state, round: { id: operationId(input.operation), introducing: !messages.length || undefined, tried: [] } } };
        case "send": {
          if (!state.started) throw groupChatChanged();
          const operation = operationId(input.operation);
          if (messages.some((entry) => entry.operation === operation)) return;
          const text = requiredText(input.text, groupChatMessageLimit, "消息");
          const reply = input.replyTo === undefined ? undefined : messages.find(({ id }) => id === input.replyTo);
          if (input.replyTo !== undefined && !reply) throw groupChatChanged();
          const targets = groupChatTargets(publicGroupChat(room), text);
          const message: ChatMessage = { id: state.nextSeq, speaker: "user", text, replyTo: reply?.id, operation,
            versions: Object.fromEntries(state.members.map(({ id, history }) => [id, history.length])) };
          return { append: { message }, state: { ...interruptGroupChat(state), nextSeq: state.nextSeq + 1,
            round: { id: operation, tried: [], targets: targets.length ? targets : undefined,
              preferred: reply && reply.speaker !== "user" ? reply.speaker : undefined } } };
        }
        case "edit": {
          const member = state.members.find(({ id: memberId }) => memberId === input.member);
          if (!member?.history.length || member.history.length !== input.version) throw groupChatChanged();
          const text = requiredText(input.text, 4000, "分身设定");
          if (text === member.history.at(-1)) return;
          return { state: { ...interruptGroupChat(state), members: state.members.map((entry) => entry.id === member.id
            ? { ...entry, history: [...entry.history, text] } : entry) } };
        }
        case "rollback": {
          const seq = sequence(input.seq);
          const message = messages.find(({ id }) => id === seq);
          if (message?.speaker !== "user" || !message.versions) throw groupChatChanged();
          const versions = message.versions;
          return { removeFrom: seq, state: { ...interruptGroupChat(state),
            members: state.members.map((member) => ({ ...member, history: member.history.slice(0, versions[member.id]) })) } };
        }
        case "delete":
          return { state: null };
        default:
          throw new ApiError(400, "invalid_input", "未知的群聊操作。");
      }
    });
    return action === "delete" ? json({ ok: true }) : json(publicGroupChat(result));
  });
}
