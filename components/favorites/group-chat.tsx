"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ReasoningPicker } from "@/components/agent/model-pickers";
import { DetailDialog, GroupChatPicker, GroupChatRoomView, GroupChatSurface } from "@/components/favorites/group-chat-view";
import { Icon } from "@/components/ui/icons";
import type { useGroupChatIndex } from "@/hooks/use-group-chat-index";
import { api, ApiRequestError, readAgentTurnResult } from "@/lib/client/client-api";
import {
  groupChatCallTimeoutMs, groupChatCandidate, groupChatMemberLimit, groupChatPath, groupChatSpeaker, groupChatStages,
  type GroupChatEvent, type GroupChatIdentityProcess, type GroupChatSettings,
  type GroupChatStage, type GroupChatThought, type LiveGroupChatRoom,
} from "@/lib/group-chat";
import { defaultReasoning, type ModelCatalog, type ModelOptions } from "@/lib/model-options";
import type { ViewedPerson } from "@/lib/revisit";

type Work = { key: string; stage: GroupChatStage; member?: string; round?: string; step?: number };
type Writing = NonNullable<LiveGroupChatRoom["writing"]>;
type TurnProcess = GroupChatIdentityProcess & { sending?: boolean };

function defaultSettings(model: ModelOptions): GroupChatSettings {
  const level = (id: string) => model.reasoningLevels.find((entry) => entry.id === id)?.id ?? defaultReasoning(model)?.id ?? null;
  return { modelId: model.id, levels: { identity: level("high"), speech: level("low") } };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "群聊暂时不可用，请重试。";
}

function nextWork(room: LiveGroupChatRoom, runningRound?: string): Work | undefined {
  const pending = room.members.find(({ identity }) => !identity);
  if (pending) return { key: `identity:${pending.id}`, stage: "identity", member: pending.id };
  const { round } = room;
  if (!round || round.id !== runningRound) return;
  const next = groupChatSpeaker(room, round);
  if (next) return { key: `${round.id}:${round.tried.length}`, stage: "speech",
    member: next.id, round: round.id, step: round.tried.length };
}

export function GroupChat({ accountId, connected, indexState, people, loadingPeople, peopleError, onRefreshPeople, onLoadMore,
  loadingMore, preferredModelId, onModelUse }: {
  accountId: string; connected: boolean; indexState: ReturnType<typeof useGroupChatIndex>;
  people: ViewedPerson[]; loadingPeople: boolean; peopleError: string;
  onRefreshPeople: () => void; onLoadMore?: () => void; loadingMore?: boolean; preferredModelId?: string; onModelUse?: () => void;
}) {
  const { index, error: indexError, refresh: refreshIndex, updateRooms } = indexState;
  const [room, setRoom] = useState<LiveGroupChatRoom>();
  const [selected, setSelected] = useState<string[]>([]);
  const [draftSettings, setDraftSettings] = useState<GroupChatSettings>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runningRound, setRunningRound] = useState<string>();
  const [writing, setWriting] = useState<Writing>();
  const [turnProcess, setTurnProcess] = useState<TurnProcess>();
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<{ key: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const [roomRead, setRoomRead] = useState<{ id: string; error?: string }>();
  const confirmButton = useRef<HTMLButtonElement>(null);
  const roomRef = useRef<LiveGroupChatRoom | undefined>(undefined);
  const activeCall = useRef<AbortController | undefined>(undefined);
  const pendingOpen = useRef<{ id: string; controller: AbortController } | undefined>(undefined);
  const pendingMutation = useRef(false);
  const createAttempt = useRef<{ key: string; id: string } | undefined>(undefined);
  const sendAttempt = useRef<{ key: string; id: string } | undefined>(undefined);
  const catalog = index?.catalog;
  const defaultModel = catalog?.models.find(({ id }) => id === preferredModelId) ??
    catalog?.models.find(({ id }) => id === catalog.defaultId) ?? catalog?.models[0];
  const settings = room?.settings ?? draftSettings ?? (defaultModel && defaultSettings(defaultModel));
  const model = catalog?.models.find(({ id }) => id === settings?.modelId);
  const task = room && nextWork(room, runningRound);
  const stageError = blocked?.key === task?.key ? blocked?.message : undefined;
  const identityError = task?.stage === "identity" ? stageError : undefined;
  const writingNow = writing ?? room?.writing;
  const visibleWriting = writingNow?.stage;
  const stage = task?.stage ?? (room?.started ? "speech" : "identity");
  const stageLabel = groupChatStages.find(({ id }) => id === stage)?.label;
  const level = model?.reasoningLevels.find(({ id }) => id === settings?.levels[stage])?.label;

  function receive(next: LiveGroupChatRoom) {
    if (roomRef.current?.id !== next.id || roomRef.current.revision > next.revision) return;
    roomRef.current = next;
    setRoom(next);
    updateRooms((rooms) => [{ id: next.id, members: next.members,
      ready: next.members.every(({ identity }) => identity), count: next.messages.length },
    ...rooms.filter(({ id }) => id !== next.id)]);
  }

  function display(next?: LiveGroupChatRoom) {
    roomRef.current = next;
    setRoom(next);
    if (next) receive(next);
    const work = next && nextWork(next);
    const last = next?.attempts.at(-1);
    const failed = work && last?.outcome === "生成失败" && last.stage === work.stage && last.member === work.member;
    setBlocked(failed ? { key: work.key, message: last.error ?? "上次生成失败，请重试。" } : undefined);
    setRunningRound(undefined);
  }

  useEffect(() => () => { activeCall.current?.abort(); activeCall.current = undefined; }, []);
  useEffect(() => () => pendingOpen.current?.controller.abort(), [connected]);

  function cancelCall() {
    const controller = activeCall.current;
    activeCall.current = undefined;
    controller?.abort();
    setWriting(undefined);
    setTurnProcess(undefined);
  }

  function requestRoom(id: string, signal?: AbortSignal) {
    return api<LiveGroupChatRoom>(`${groupChatPath}?id=${encodeURIComponent(id)}`, undefined, "GET", accountId, { signal });
  }

  async function openRoom(id: string) {
    if (!connected || pendingMutation.current || pendingOpen.current?.id === id) return;
    pendingOpen.current?.controller.abort();
    const controller = new AbortController();
    pendingOpen.current = { id, controller };
    setRoomRead({ id });
    setError("");

    let failure: string | undefined;
    try {
      const next = await requestRoom(id, controller.signal);
      if (!controller.signal.aborted) display(next);
    } catch (error) {
      if (!controller.signal.aborted) failure = errorMessage(error);
    } finally {
      if (pendingOpen.current?.controller === controller) {
        pendingOpen.current = undefined;
        setRoomRead(failure ? { id, error: failure } : undefined);
      }
    }
  }

  const requestStage = useEffectEvent(async (id: string, work: Work) => {
    if (activeCall.current || pendingMutation.current || roomRef.current?.id !== id) return;
    const controller = new AbortController();
    activeCall.current = controller;
    setError("");
    setWriting({ stage: work.stage, member: work.member, level });
    setTurnProcess(undefined);
    try {
      const updated = await readAgentTurnResult<GroupChatEvent, LiveGroupChatRoom>(
        groupChatPath, { id, action: work.stage, member: work.member, round: work.round, step: work.step }, accountId, {
          timeoutMs: groupChatCallTimeoutMs, errorPrefix: "group_chat", signal: controller.signal,
          onEvent(event) {
            if (controller.signal.aborted) return;
            if (event.type === "group-chat.end") return event.room;
            if (event.type === "group-chat.error") throw new ApiRequestError(event.status, event.error.code, event.error.message);
            if (event.type === "group-chat.running") setWriting(event.writing);
            if (event.type === "group-chat.thought") setTurnProcess((current) => ({
              ...current, thought: (current?.thought ?? "") + event.text, thoughtTruncated: event.truncated,
            }));
            if (event.type === "group-chat.identity-write") {
              setTurnProcess((current) => ({ ...current, write: event.write }));
            }
            if (event.type === "group-chat.speech-sending") {
              setTurnProcess((current) => ({ ...current, sending: true }));
            }
            if (event.type === "group-chat.correction") {
              setTurnProcess((current) => ({ ...current, sending: false, correction: event.correction }));
            }
          },
        },
      );
      if (!controller.signal.aborted) receive(updated);
    } catch (error) {
      if (controller.signal.aborted || roomRef.current?.id !== id) return;
      try {
        const updated = await requestRoom(id, controller.signal);
        if (controller.signal.aborted) return;
        receive(updated);
        if (nextWork(updated, runningRound)?.key !== work.key || updated.writing) return;
      } catch { if (controller.signal.aborted) return; }
      setBlocked({ key: work.key, message: errorMessage(error) });
    } finally {
      if (activeCall.current === controller) {
        activeCall.current = undefined;
        setWriting(undefined);
        setTurnProcess(undefined);
      }
      onModelUse?.();
    }
  });

  const roomId = room?.id;
  const taskKey = task?.key;
  const taskStage = task?.stage;
  const taskMember = task?.member;
  const taskRound = task?.round;
  const taskStep = task?.step;
  useEffect(() => {
    if (!connected || !roomId || !taskKey || !taskStage || busy || writingNow || blocked?.key === taskKey) return;
    const timer = window.setTimeout(() => { void requestStage(roomId, {
      key: taskKey, stage: taskStage, member: taskMember, round: taskRound, step: taskStep,
    }); }, taskStage === "speech" ? 650 : 0);
    return () => window.clearTimeout(timer);
  }, [blocked, busy, connected, roomId, taskKey, taskMember, taskRound, taskStage, taskStep, writingNow]);

  const syncRoom = useEffectEvent(async (id: string, signal: AbortSignal) => {
    try { receive(await requestRoom(id, signal)); }
    catch (error) { if (!signal.aborted) setError(errorMessage(error)); }
  });
  const waitingForOtherDevice = Boolean(room?.writing && !writing);
  useEffect(() => {
    if (!roomId || !waitingForOtherDevice || !connected) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => { void syncRoom(roomId, controller.signal); }, 2000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [connected, roomId, waitingForOtherDevice]);

  async function mutate<T>(run: () => Promise<T>, done: (value: T) => void) {
    if (pendingMutation.current) return false;
    pendingOpen.current?.controller.abort();
    pendingOpen.current = undefined;
    setRoomRead(undefined);
    pendingMutation.current = true;
    setBusy(true);
    setError("");
    try { done(await run()); return true; }
    catch (error) { setError(errorMessage(error)); return false; }
    finally { pendingMutation.current = false; setBusy(false); }
  }

  function action(id: string, name: string, fields: object = {}) {
    return api<LiveGroupChatRoom>(groupChatPath, { id, action: name, ...fields }, "POST", accountId);
  }

  function changeRoom(name: string, fields: object = {}, interrupt = false) {
    const current = roomRef.current;
    if (!current || pendingMutation.current) return Promise.resolve(false);
    if (interrupt) cancelCall();
    return mutate(() => action(current.id, name, fields), (updated) => {
      receive(updated);
      if (name !== "settings") setBlocked(undefined);
      if (name !== "settings") setRunningRound(updated.round?.id);
    });
  }

  async function leaveRoom() {
    const current = roomRef.current;
    cancelCall();
    display();
    if (current?.members.every(({ identity }) => identity)) setSelected([]);
    if (current?.round) {
      try { await action(current.id, "pause"); }
      catch (error) { setError(errorMessage(error)); }
    }
  }

  function remove(id: string) {
    if (roomRef.current?.id === id && !pendingMutation.current) cancelCall();
    return mutate(() => action(id, "delete"), () => {
      if (roomRef.current?.id === id) {
        display();
        window.requestAnimationFrame(() => confirmButton.current?.focus());
      }
      updateRooms((rooms) => rooms.filter((entry) => entry.id !== id));
    });
  }

  const candidates = people.map(groupChatCandidate);
  const modelReady = Boolean(settings && model);

  function toggle(id: string) {
    setSelected((current) => {
      if (current.includes(id)) return current.filter((entry) => entry !== id);
      const source = candidates.find((person) => person.id === id)?.source;
      return current.length < groupChatMemberLimit && !candidates.some((person) =>
        current.includes(person.id) && person.source.personKey === source?.personKey) ? [...current, id] : current;
    });
  }

  function create() {
    if (!modelReady) return;
    const people = selected.flatMap((id) => {
      const candidate = candidates.find((entry) => entry.id === id && entry.available);
      return candidate ? [candidate.source] : [];
    });
    const key = JSON.stringify({ settings, people });
    const attempt = createAttempt.current?.key === key ? createAttempt.current : { key, id: crypto.randomUUID() };
    createAttempt.current = attempt;
    void mutate(() => action(attempt.id, "create", { people, settings }), (created) => {
      createAttempt.current = undefined;
      display(created);
    });
  }

  async function send(text: string, replyTo?: number) {
    const key = JSON.stringify([roomId, text, replyTo]);
    const attempt = sendAttempt.current?.key === key ? sendAttempt.current : { key, id: crypto.randomUUID() };
    sendAttempt.current = attempt;
    const sent = await changeRoom("send", { text, replyTo, operation: attempt.id }, true);
    if (sent) sendAttempt.current = undefined;
    return sent;
  }

  async function saveSettings(next: GroupChatSettings) {
    if (room) return changeRoom("settings", { settings: next });
    setDraftSettings(next);
    return true;
  }

  const notice = error || (!room && (roomRead?.error || indexError || peopleError || catalog?.error));
  const settingsAction = settings && catalog ? (
    <button type="button" className="paper-action group-chat-effort" aria-haspopup="dialog"
      onClick={() => setSettingsOpen(true)} aria-label={`思考强度 · ${stageLabel}${level ? " · " + level : ""}`}>
      <Icon name="thinking" size={16} /><span>{stageLabel}{level && ` · ${level}`}</span>
    </button>
  ) : !index && !indexError && <span className="group-chat-feedback group-chat-index-status" role="status">正在读取群聊…</span>;

  return <GroupChatSurface showDescription={!room} actions={connected && settingsAction}>
    {!connected ? <p className="group-chat-feedback" role="status">联网后可以打开你的群聊。</p> : <>
      {notice && <div className="group-chat-notice" role="alert">
        <span>{notice}</span>
        <button type="button" className="paper-action" disabled={busy} onClick={() => {
          setError("");
          if (room) setBlocked(undefined);
          else if (roomRead?.error) void openRoom(roomRead.id);
          else { onRefreshPeople(); void refreshIndex(); }
        }}>重试</button>
      </div>}
      {room ? <GroupChatRoomView key={room.id} room={room} versions={room.versions} busy={busy} error={error}
        speaking={visibleWriting === "speech" ? writingNow?.member : !stageError && task?.stage === "speech" ? task.member : undefined}
        speechError={stageError && task?.stage === "speech" ? { member: task.member, message: stageError } : undefined}
        writingLevel={writingNow?.level ?? level}
        identityWriting={visibleWriting === "identity"}
        identityProcess={visibleWriting === "identity" ? turnProcess : undefined}
        activeSpeech={writingNow?.stage === "speech" && writingNow.id && writingNow.member ? {
          ...turnProcess, id: writingNow.id, speaker: writingNow.member, reason: writingNow.reason,
        } : undefined}
        loadSpeechThought={(seq, signal) => api<GroupChatThought>(
          `${groupChatPath}?id=${encodeURIComponent(room.id)}&message=${seq}`, undefined, "GET", accountId, { signal },
        )}
        identityError={identityError} onRetryIdentity={() => setBlocked(undefined)}
        onBack={() => { void leaveRoom(); }} onCancel={() => { void remove(room.id); }}
        onStart={() => { void changeRoom("start"); }} onSend={send}
        onContinue={() => {
          if (room.round) { setBlocked(undefined); setRunningRound(room.round.id); }
          else void changeRoom("continue", { operation: crypto.randomUUID() });
        }}
        onPause={() => { void changeRoom("pause", {}, true); }}
        onEdit={(member, text) => changeRoom("edit", { member: member.id, version: member.version, text }, true)}
        onRollback={(seq) => changeRoom("rollback", { seq }, true)} /> :
        <GroupChatPicker rooms={index?.rooms ?? []} candidates={candidates} selected={selected} location="账号内可见" staggeredEntrance={false}
          openingRoomId={roomRead?.error ? undefined : roomRead?.id}
          busy={busy} canCreate={modelReady} confirmButton={confirmButton} onToggle={toggle} onCreate={create}
          onOpen={(id) => { void openRoom(id); }} onDelete={(id) => { void remove(id); }}
          empty={!peopleError && <p className="group-chat-feedback" role="status">{loadingPeople ? "正在读取看过的人…" : "打开人物经历后，这里就会出现可选的人。"}</p>}
          more={onLoadMore && <button type="button" className="paper-action group-chat-more" disabled={loadingMore}
            onClick={onLoadMore}>{loadingMore ? "正在加载…" : "加载更多"}</button>} />}
    </>}
    {settingsOpen && settings && catalog && <SettingsDialog initial={settings} catalog={catalog} busy={busy} error={error}
      locked={Boolean(room)} onClose={() => setSettingsOpen(false)} onSave={saveSettings} />}
  </GroupChatSurface>;
}

function SettingsDialog({ initial, catalog, busy, locked, error, onClose, onSave }: {
  initial: GroupChatSettings; catalog: ModelCatalog; busy: boolean; locked: boolean;
  onClose: () => void; onSave: (settings: GroupChatSettings) => Promise<boolean>;
  error?: string;
}) {
  const [draft, setDraft] = useState(initial);
  const model = catalog.models.find(({ id }) => id === draft.modelId);
  return <DetailDialog title="群聊思考强度" onClose={onClose}>
    <form className="group-chat-settings" onSubmit={async (event) => {
      event.preventDefault();
      if (await onSave(draft)) onClose();
    }}>
      {locked || catalog.models.length < 2 ? <div className="group-chat-settings-model">
        <span>模型</span><strong>{model?.name ?? "暂不可用"}</strong>
      </div> : <label className="group-chat-settings-model">
        <span>模型</span><select value={draft.modelId} disabled={busy} onChange={(event) => {
          const entry = catalog.models.find(({ id }) => id === event.target.value);
          if (entry) setDraft(defaultSettings(entry));
        }}>{catalog.models.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
      </label>}
      {model?.reasoningLevels.length ? <div className="group-chat-setting-stages" role="group" aria-label="各环节的思考强度">
        {groupChatStages.map(({ id, label }) => <ReasoningPicker key={id} options={model} disabled={busy}
          inlineLabel={label} value={draft.levels[id]}
          onChange={(next) => setDraft((current) => ({ ...current, levels: { ...current.levels, [id]: next } }))} />)}
      </div> : <p className="group-chat-feedback">当前模型没有可调的思考档位。</p>}
      <div className="group-chat-settings-footer">
        <p className="group-chat-feedback">保存后，下次调用起生效。用量计入账号额度。</p>
        {error && <p role="alert">{error}</p>}
        <div className="group-chat-settings-actions">
          <button type="button" className="paper-action is-quiet" onClick={onClose}>取消</button>
          <button type="submit" className="paper-action group-chat-primary" disabled={busy || !model}>保存</button>
        </div>
      </div>
    </form>
  </DetailDialog>;
}
