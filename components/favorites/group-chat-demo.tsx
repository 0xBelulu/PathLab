"use client";

import { useEffect, useRef, useState } from "react";
import { GroupChatPicker, GroupChatRoomView, GroupChatSurface } from "@/components/favorites/group-chat-view";
import { Icon } from "@/components/ui/icons";
import { kanshanAvatarSrc } from "@/lib/person-avatars";
import { groupChatMemberLimit } from "@/lib/group-chat";
import {
  activeDemoRoom, demoPeople, demoPersonIds,
  interruptDemoRound, nextDemoSpeaker, readDemoArchive, replaceDemoRoom, sendDemoMessage, stepDemoRound,
  writeDemoIdentity, type DemoPersonId, type DemoRoom, type DemoState,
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
  const pendingIdentity = preparation?.room.members.find(({ identity }) => !identity);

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

  function showRoom(id?: string) {
    if (preparation) window.requestAnimationFrame(() => confirmButton.current?.focus({ preventScroll: true }));
    else setSelected([]);
    setState((current) => current && {
      ...interruptDemoRound(current, "离开本群，已中断"), activeId: id, preparation: undefined,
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
    const id = String(++nextId.current);
    setState((current) => {
      const active = current && activeDemoRoom(current);
      if (!current || !active || active.started) return current;
      return { ...replaceDemoRoom(current, { ...active, started: true }), round: { id, introducing: true, tried: [] } };
    });
  }

  function send(text: string, replyTo?: number) {
    const id = String(++nextId.current);
    setState((current) => current && sendDemoMessage(current, text, id, replyTo));
  }

  function continueChat() {
    const id = String(++nextId.current);
    setState((current) => current && !current.round && room
      ? { ...current, round: { id, introducing: !room.messages.length || undefined, tried: [] } } : current);
  }

  const nextSpeaker = room && round ? nextDemoSpeaker(room, round) : undefined;

  return <GroupChatSurface showDescription={!room} actions={<span className="group-chat-local"><Icon name="lock" size={13} />本地小样</span>}>
    {!state ? <p className="group-chat-feedback" role="status">正在打开…</p> : room ?
      <GroupChatRoomView key={room.id} room={{ ...room, members: demoMembers(room),
        attempts: room.attempts.map((entry, index) => ({ ...entry, id: String(index), stage: "speech", model: "" })),
      }} speaking={nextSpeaker?.id} activeSpeech={nextSpeaker ? {
        id: `demo:${room.messages.length + 1}`, speaker: nextSpeaker.id, reason: nextSpeaker.reason,
      } : undefined} identityWriting={Boolean(preparation)} identityProcess={preparation && pendingIdentity ? {
        write: { status: "draft", experience: demoPeople[pendingIdentity.id].identity.slice(0, preparation.visibleLength) },
      } : undefined} onBack={() => showRoom()}
        onStart={startChat} onSend={send} onContinue={continueChat}
        onPause={() => setState((current) => current && interruptDemoRound(current, "你暂停了这段对话"))} /> :
      <GroupChatPicker rooms={state.rooms.map((room) => ({ id: room.id, members: demoMembers(room),
        ready: true, count: room.messages.length }))} candidates={demoCandidates} selected={selected}
        caption="示例经历" location={ephemeral ? "本次演示" : "保存在本浏览器"} confirmButton={confirmButton}
        onToggle={(id) => toggleMember(id as DemoPersonId)} onOpen={showRoom} onCreate={createRoom} onDelete={deleteRoom} />}
  </GroupChatSurface>;
}
