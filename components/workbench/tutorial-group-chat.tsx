"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FavoritesPanel } from "@/components/favorites/favorites-panel";
import { GroupChatPicker, GroupChatRoomView, GroupChatSurface, type GroupChatComposerHandle, type GroupChatComposerTarget } from "@/components/favorites/group-chat-view";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { playDebugProbe, type DebugFrame } from "@/lib/client/debug-probe";
import { tutorialAccountId } from "@/lib/client/tutorial";
import { recordedGroupChat } from "@/lib/client/tutorial-scripts/group-chat";
import { type GroupChatIdentityProcess, type GroupChatMember, type GroupChatMessage, type GroupChatRoom, type GroupChatTrace } from "@/lib/group-chat";
import { kanshanAvatarSrc } from "@/lib/person-avatars";

type Identity = { trace: GroupChatTrace & { process: GroupChatIdentityProcess } };
type Speech = { message: GroupChatMessage; trace: GroupChatTrace; thought?: string };
type Work = Identity | Speech;
type Process = GroupChatIdentityProcess & { sending?: boolean };
type Phase = "choose" | "writing" | "ready" | "greetings" | "mention" | "prompt" | "reply" | "complete";

const recording = recordedGroupChat as {
  members: GroupChatMember[];
  identities: Identity[];
  introductions: Speech[];
  followUp: { member: string; message: GroupChatMessage; reply: Speech };
};
const { members, identities, introductions, followUp } = recording;
const memberIds = members.map(({ id }) => id);
const [michun, ayan, yangyi] = members;
const candidates = [
  { id: "aguan", name: "阿观", title: "他四年前的结果是对的，只是没人能解读", avatar: kanshanAvatarSrc("beanie") },
  { id: "xiaozhong", name: "小钟", title: "被抢发之后，她选择往下做", avatar: kanshanAvatarSrc("headphones") },
  { id: "azhuang", name: "阿庄", title: "他把那次经历变成了带组的方式", avatar: kanshanAvatarSrc("glasses") },
  michun, yangyi, ayan,
].map((person) => ({ ...person, available: true }));

function workFrames(work: Work, reduced: boolean): DebugFrame<Process>[] {
  const identity = "message" in work ? undefined : work.trace.process;
  const thought = "message" in work ? work.thought : identity?.thought;
  const chunks = thought?.match(reduced ? /[\s\S]+/u : /[\s\S]{1,160}/gu) ?? [];
  const spacing = reduced ? 25 : 170;
  const frames: DebugFrame<Process>[] = chunks.map((_, index) => ({ at: index * spacing, event: {
    thought: chunks.slice(0, index + 1).join(""), thoughtTruncated: identity?.thoughtTruncated,
  } }));
  const at = Math.max(1, chunks.length) * spacing;
  const write = identity?.write;
  if (write) {
    frames.push({ at, event: { thought, write: { ...write, status: "draft" } } });
    frames.push({ at: at + spacing, event: { thought, thoughtTruncated: identity.thoughtTruncated,
      write: { ...write, status: "writing" } } });
  } else {
    frames.push({ at, event: { thought, sending: true } });
  }
  return frames;
}

function comparablePrompt(value: string) {
  return value.trim().replace(/\s+/gu, "").replace(/[？?。]+$/u, "");
}

export function GroupChatTutorial({ header, onExit }: { header: ReactNode; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>("choose");
  const [selected, setSelected] = useState<string[]>([]);
  const [room, setRoom] = useState<GroupChatRoom>();
  const [active, setActive] = useState<{ work: Work; process: Process }>();
  const [composerTarget, setComposerTarget] = useState<GroupChatComposerTarget>();
  const confirmButton = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<GroupChatComposerHandle>(null);
  const studioHeading = useRef<HTMLHeadingElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const controller = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => { controller.current?.abort(); };
  }, []);

  async function play(work: readonly Work[], next: Phase) {
    if (controller.current) return;
    const run = new AbortController();
    controller.current = run;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      for (const entry of work) {
        setActive({ work: entry, process: {} });
        const result = await playDebugProbe(workFrames(entry, motion), run.signal, (process) => setActive({ work: entry, process }));
        if (result === "aborted") return;
        // 留出一个短帧展示工具正在执行，再落下已保存或已发送的回执。
        const receipt = await playDebugProbe([{ at: motion ? 30 : 320, event: entry }], run.signal, (saved) => {
          setRoom((current) => current && { ...current, attempts: [...current.attempts, saved.trace],
            ...("message" in saved ? { messages: [...current.messages, saved.message] }
              : { members: current.members.map((person) => person.id === saved.trace.member
                ? members.find(({ id }) => id === person.id)! : person) }),
          });
          setActive(undefined);
        });
        if (receipt === "aborted") return;
      }
      setPhase(next);
    } finally {
      if (controller.current === run) controller.current = undefined;
    }
  }

  function reset() {
    controller.current?.abort();
    controller.current = undefined;
    setActive(undefined);
    setRoom(undefined);
    setSelected([]);
    setPhase("choose");
    heading.current?.focus({ preventScroll: true });
  }

  const picked = selected.length === memberIds.length;
  function create() {
    if (!picked || controller.current) return;
    setRoom({ id: "tutorial-group-chat", members: members.map((member) => ({ ...member, identity: "", version: undefined })),
      started: false, messages: [], attempts: [] });
    setPhase("writing");
    void play(identities, "ready");
  }

  function canSend(value: string, replyTo?: number) {
    return phase === "prompt" && replyTo === undefined &&
      comparablePrompt(value) === comparablePrompt(followUp.message.text);
  }

  const activeSpeech = active && "message" in active.work ? {
    ...active.process, id: active.work.trace.id, speaker: active.work.message.speaker, reason: active.work.trace.reason,
  } : undefined;
  const step = phase === "mention" && composerTarget === "mention" ? "pick-mention"
    : phase === "prompt" && composerTarget === "send" ? "send" : phase;
  const [title, hint] = {
    choose: picked ? ["确认建群", "三位都选好了，点「确认建群」。"] : ["选三位分身", "点绿框里的米春、阿砚和杨毅。"],
    writing: ["正在写入分身设定", "系统从各自的原文里整理经历和说话方式。三份设定会依次写入，写完后才开始聊天。"],
    ready: ["分身设定已就绪", "可以展开「已工作」回看怎么写入，再点「开始聊天」。"],
    greetings: ["听听他们怎么开场", "三位分身依次打招呼，也可以接上一位的话。"],
    mention: ["点名米春", "点「输入 @」打开群成员名单。"],
    "pick-mention": ["从名单里选米春", "点绿框里的米春。"],
    prompt: ["接着问一句", "点「填入追问」，把录制里的问题接在 @米春 后面。"],
    send: ["把这句发到群里", "点输入框旁的「发送」，看看米春怎么接话。"],
    reply: ["等米春接话", "被点名的米春会接着回答你的问题。"],
    complete: ["分身群聊体验已完成", "可以展开米春发言上方的「已工作」，回看这次发送。"],
  }[step];

  const composing = phase === "mention" || phase === "prompt";
  const lesson = <>
      <GroupChatSurface showDescription={!room} actions={<span className="group-chat-local">录制示例 · 不消耗额度</span>}>
        {room ? <GroupChatRoomView room={room} writingLevel={active?.work.trace.level}
          identityWriting={phase === "writing"} identityProcess={activeSpeech ? undefined : active?.process}
          speaking={activeSpeech?.speaker} activeSpeech={activeSpeech}
          loadSpeechThought={async (seq) => ({ thought: [...introductions, followUp.reply].find(({ message }) => message.id === seq)?.thought })}
          guide={{ action: phase === "ready" ? "start" : phase === "mention" ? "mention" : composing ? "prompt" : undefined,
            readOnly: !composing, composerRef, member: followUp.member, onMention: () => setPhase("prompt"),
            onTargetChange: setComposerTarget, canSend }}
          onBack={reset} onStart={() => {
            if (phase !== "ready") return;
            setRoom({ ...room, started: true });
            setPhase("greetings");
            void play(introductions, "mention");
          }} onSend={(value, replyTo) => {
            if (!canSend(value, replyTo) || controller.current) return false;
            setRoom({ ...room, messages: [...room.messages, { ...followUp.message, text: value }] });
            setPhase("reply");
            void play([followUp.reply], "complete");
            return true;
          }} /> :
          <GroupChatPicker rooms={[]} candidates={candidates} selected={memberIds.filter((id) => selected.includes(id))}
            location="本次演示" confirmButton={confirmButton} canCreate={picked} guidedPeople={memberIds}
            onToggle={(id) => setSelected((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id])}
            onCreate={create} onOpen={() => {}} onDelete={() => {}} />}
      </GroupChatSurface>
      <TutorialNote chapter="分身群聊" title={title} headingRef={heading} pageKey={title}
        targetSelector='[data-tutorial-highlight="target"]'
        actions={step === "mention" ? <button type="button" className="tutorial-action" onClick={() => composerRef.current?.fill("@")}>输入 @</button>
          : step === "prompt" ? <button type="button" className="tutorial-action" onClick={() => composerRef.current?.fill(followUp.message.text)}>填入追问</button>
          : step === "complete" ? <button type="button" className="tutorial-action" onClick={onExit}>完成教程</button> : undefined}>
        <p>{hint}</p>
      </TutorialNote>
  </>;

  return <div className="workbench paper-desk tutorial-workbench" data-tutorial-scope="" data-tutorial-chapter="group-chat">
    {header}
    <div className="workbench-layout">
      <FavoritesPanel accountId={tutorialAccountId} connected={false} ephemeral entries={[]} loading={false} error=""
        headingRef={studioHeading} section="group-chat" lockSection onSection={() => {}} peopleView=""
        onOpenExploration={() => {}} onRemove={async () => {}} groupChat={lesson} />
    </div>
  </div>;
}
