"use client";

import { useEffect, useRef, useState } from "react";
import { GroupChatPicker, GroupChatRoomView } from "@/components/favorites/group-chat-view";
import { Icon } from "@/components/ui/icons";
import { kanshanAvatarSrc } from "@/lib/person-avatars";
import { groupChatMemberLimit } from "@/lib/group-chat";
import {
  activeDemoRoom, demoPeople, demoPersonIds, demoRoomOpeners,
  interruptDemoRound, nextDemoOpener, nextDemoSpeaker, readDemoArchive, replaceDemoRoom, sendDemoMessage, stepDemoRound,
  writeDemoIdentity, writeDemoOpener, type DemoPersonId, type DemoRoom, type DemoState,
} from "@/lib/client/group-chat-demo";

const demoCandidates = demoPersonIds.map((id) => {
  const { name, title, avatar, excerpt, paper } = demoPeople[id];
  return { id, name, title, avatar: kanshanAvatarSrc(avatar), excerpt, paper, available: true };
});
const demoDirectory = Object.fromEntries(demoCandidates.map((person) => [person.id, person]));
const demoMembers = (room: DemoRoom) => room.members.map((member) => ({ ...demoDirectory[member.id], ...member }));

export function GroupChatDemo({ storageScope = "guest", ephemeral }: { storageScope?: string; ephemeral?: boolean }) {
  const storageKey = `pathlab:group-chat-demo:v1:${storageScope}`;
  const [state, setState] = useState<DemoState>();
  const [selected, setSelected] = useState<DemoPersonId[]>([]);
  const nextId = useRef(0);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const rooms = state?.rooms;
  const activeId = state?.activeId;
  const round = state?.round;
  const preparation = state?.preparation;
  const room = preparation?.room ?? (state && activeDemoRoom(state));
  const pendingOpenerRoomId = room && nextDemoOpener(room) ? room.id : undefined;
  const openerIndex = room?.openers?.length;
  const visibleOpenerLength = state?.visibleOpenerLength ?? 0;

  useEffect(() => { setState(ephemeral ? { rooms: [] } : readDemoArchive(storageKey)); }, [ephemeral, storageKey]);
  useEffect(() => {
    if (ephemeral || !rooms) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ rooms, activeId })); }
    catch { /* 本地存储不可用时仍可在当前页面体验。 */ }
  }, [ephemeral, rooms, activeId, storageKey]);
  useEffect(() => {
    if (!round) return;
    const timer = window.setTimeout(() => setState((current) => current && stepDemoRound(current, round.id)), 1100);
    return () => window.clearTimeout(timer);
  }, [round]);
  useEffect(() => {
    if (!preparation) return;
    const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = preparation.room.id;
    const timer = window.setTimeout(() => setState((current) => current && writeDemoIdentity(current, id, animate)),
      animate ? 110 : 650);
    return () => window.clearTimeout(timer);
  }, [preparation]);
  useEffect(() => {
    if (!pendingOpenerRoomId || openerIndex === undefined) return;
    const animate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = animate && visibleOpenerLength ? 95 : 480;
    const timer = window.setTimeout(() => setState((current) => current &&
      writeDemoOpener(current, pendingOpenerRoomId, openerIndex, animate)), delay);
    return () => window.clearTimeout(timer);
  }, [openerIndex, pendingOpenerRoomId, visibleOpenerLength]);

  function showRoom(id?: string) {
    if (preparation) window.requestAnimationFrame(() => confirmButton.current?.focus({ preventScroll: true }));
    else setSelected([]);
    setState((current) => current && {
      ...interruptDemoRound(current, "离开本群，已中断"), activeId: id, preparation: undefined, visibleOpenerLength: undefined,
    });
  }

  function toggleMember(id: DemoPersonId) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) :
      current.length < groupChatMemberLimit ? [...current, id] : current);
  }

  function createRoom() {
    const id = `${Date.now()}-${++nextId.current}`;
    const members = selected.map((id) => ({ id, identity: "" }));
    const created: DemoRoom = { id, members, started: false, messages: [], attempts: [] };
    setState((current) => current && !current.preparation ? { ...current, preparation: { room: created, visibleLength: 0 } } : current);
  }

  function deleteRoom(id: string) {
    setState((current) => {
      if (!current) return current;
      const remaining = current.rooms.filter((room) => room.id !== id);
      return current.activeId === id ? { rooms: remaining } : { ...current, rooms: remaining };
    });
  }

  function startChat() {
    setState((current) => {
      const active = current && activeDemoRoom(current);
      return current && active && !active.started ? replaceDemoRoom(current, { ...active, started: true, openers: [] }) : current;
    });
  }

  function send(text: string, replyTo?: number) {
    const id = String(++nextId.current);
    setState((current) => current && sendDemoMessage(current, text, id, replyTo));
  }

  function continueChat() {
    const id = String(++nextId.current);
    setState((current) => current && !current.round ? { ...current, round: { id, tried: [] } } : current);
  }

  const speaking = room && round ? nextDemoSpeaker(room, round)?.id : undefined;

  return <section className="group-chat" aria-labelledby="group-chat-title">
    <header className="group-chat-heading">
      <div>
        <h2 id="group-chat-title">分身群聊</h2>
        {!room && <p>从看过的经历里选几位分身，坐下来聊几句。</p>}
      </div>
      <span className="group-chat-local"><Icon name="lock" size={13} />本地小样</span>
    </header>
    {!state ? <p className="group-chat-feedback" role="status">正在打开…</p> : room ?
      <GroupChatRoomView key={room.id} room={{ ...room, members: demoMembers(room),
        openers: room.started ? room.openers ?? demoRoomOpeners(room) : undefined,
        attempts: room.attempts.map((entry, index) => ({ ...entry, id: String(index), stage: "speech", model: "" })),
      }} speaking={speaking} identityPreview={preparation
        ? demoPeople[room.members.find(({ identity }) => !identity)!.id].identity.slice(0, preparation.visibleLength) : undefined}
        openerPreview={room && nextDemoOpener(room)?.slice(0, visibleOpenerLength)} onBack={() => showRoom()}
        onStart={startChat} onSend={send} onContinue={continueChat}
        onPause={() => setState((current) => current && interruptDemoRound(current, "你暂停了这段对话"))} /> :
      <GroupChatPicker rooms={state.rooms.map((room) => ({ id: room.id, members: demoMembers(room),
        ready: true, count: room.messages.length }))} candidates={demoCandidates} selected={selected}
        caption="示例经历" location={ephemeral ? "本次演示" : "保存在本浏览器"} confirmButton={confirmButton}
        onToggle={(id) => toggleMember(id as DemoPersonId)} onOpen={showRoom} onCreate={createRoom} onDelete={deleteRoom} />}
  </section>;
}
