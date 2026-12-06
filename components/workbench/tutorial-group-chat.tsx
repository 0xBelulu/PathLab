"use client";

import { useEffect, useRef, useState } from "react";
import type { RevisitSection } from "@/components/favorites/favorites-panel";
import { GroupChatPicker, GroupChatRoomView, GroupChatSurface, type GroupChatComposerHandle, type GroupChatComposerTarget } from "@/components/favorites/group-chat-view";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { playDebugProbe, type DebugFrame } from "@/lib/client/debug-probe";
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

export function useGroupChatTutorial({ onComplete }: { onComplete: () => void }) {
  const [phase, setPhase] = useState<Phase>("choose");
  const [selected, setSelected] = useState<string[]>([]);
  const [room, setRoom] = useState<GroupChatRoom>();
  const [active, setActive] = useState<{ work: Work; process: Process }>();
  const [composerTarget, setComposerTarget] = useState<GroupChatComposerTarget>();
  const confirmButton = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<GroupChatComposerHandle>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const controller = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => { controller.current?.abort(); }, []);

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
  const step = phase === "choose" && picked ? "picked"
    : phase === "mention" && composerTarget === "mention" ? "pick-mention"
    : phase === "prompt" && composerTarget === "send" ? "send" : phase;
  const note = {
    choose: {
      chapter: "第 1 步 · 选人入座",
      title: "挑三位不同处境的人坐一桌",
      paragraphs: [
        "读过几段经历后，可以把走过不同路的人拉到同一张桌子上聊聊，让彼此的前提撞一撞。",
        "点选绿框里的米春、阿砚和杨毅——一位种地写日记，一位拆解「热爱」，一位卡在策划创意里。",
      ],
    },
    picked: {
      chapter: "第 1 步 · 选人入座",
      title: "三位都入座了，确认建群",
      paragraphs: [
        "右侧「这张桌子」已经坐齐米春、阿砚和杨毅。建群后不会立刻乱聊，系统会先按顺序把三位的原文整理成各自的分身设定。",
        "点高亮的「确认建群」，看看设定怎么写出来。",
      ],
    },
    writing: {
      chapter: "第 2 步 · 立好分身",
      title: "正按原文依次写分身设定",
      paragraphs: [
        "为了不靠编造凑热闹，系统会逐位对照原文，写清两半：「原文经历」只记可核对的事实，「AI 演绎」写明说话习惯与在意的事。",
        "可以留意「正在工作」里的思考和「写入分身设定」过程。",
      ],
    },
    ready: {
      chapter: "第 2 步 · 立好分身",
      title: "三位设定已写好，准备开聊",
      paragraphs: [
        "米春在意被看见、爱说「带劲」；阿砚爱拆概念；杨毅习惯把「策略」和「创意」拆开谈。",
        "可以展开「已工作」回看刚才怎么提炼，或点右上头像看完整设定；准备好后点高亮的「开始聊天」。",
      ],
    },
    greetings: {
      chapter: "第 3 步 · 同桌碰撞",
      title: "听他们先聊一圈、彼此接茬",
      paragraphs: [
        "分身会按入群顺序依次打招呼，而且会接着前面人的话往下接。",
        "留意阿砚怎么抓着米春说的「带劲」追问，杨毅又怎么顺着「熬四小时」聊到自己卡住。打完招呼就轮到你插话了。",
      ],
    },
    mention: {
      chapter: "第 3 步 · 同桌碰撞",
      title: "招呼打完了，用 @ 只叫一位接着问",
      paragraphs: [
        "刚才一圈聊下来，阿砚和杨毅把话题带到了「熬」和「卡住」，而米春开头说的「拍豆角照片配字挺带劲」还没展开。",
        "群里用 @ 明确点名时，只有被点到的分身会接话。点下方「输入 @」（或在输入框敲 @）唤出名单。",
      ],
    },
    "pick-mention": {
      chapter: "第 3 步 · 同桌碰撞",
      title: "从名单里点名米春",
      paragraphs: [
        "群成员名单已经按当前输入列出来了（平时也能用方向键切换，或右键分身头像直接点名）。",
        "点绿框里的「米春」，把问话对象定下来。",
      ],
    },
    prompt: {
      chapter: "第 3 步 · 同桌碰撞",
      title: "顺着她的话追问一个细节",
      paragraphs: [
        "输入框已经带上 @米春 。我想接着她昨晚拍豆角的事往下问：那天要是没拍照片，还会不会想写下来？",
        "点下方「填入追问」（也可以自己照着这句输入），把问题接在后面。",
      ],
    },
    send: {
      chapter: "第 3 步 · 同桌碰撞",
      title: "把这句追问发到群里",
      paragraphs: [
        "问的是她「拍照与写流水账」的真实习惯。点输入框旁高亮的「发送」，看看只有米春会怎么回答。",
      ],
    },
    reply: {
      chapter: "第 3 步 · 同桌碰撞",
      title: "米春正顺着自己的经历组织回答",
      paragraphs: [
        "这次只唤醒了被 @ 的米春（可以展开「正在工作」看唤醒原因和思考）。她会守着自己原文里的体验来答，不替别人代言。",
      ],
    },
    complete: {
      chapter: "分身群聊 · 已完成",
      title: "一桌不同处境的对话先聊到这里",
      paragraphs: [
        "米春答得很实在：「图在那儿，字才有处落」。你可以展开她发言上方的「已工作」回看思考，或点头像查看与微调设定。",
        "完成教程后，随时能在「工作室 → 分身群聊」里从自己看过的人中拉一桌开聊（还能右键消息引用、控制思考档位）。",
      ],
    },
  }[step];

  const composing = phase === "mention" || phase === "prompt";
  const hasProgress = selected.length > 0 || Boolean(room);
  const surface = <GroupChatSurface showDescription={!room} actions={<span className="group-chat-local">录制示例 · 不消耗额度</span>}>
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
  </GroupChatSurface>;

  function renderNote({ open, section }: { open: boolean; section: RevisitSection }) {
    if (!open) {
      return <TutorialNote pageKey="entry-studio" chapter="第 1 步 · 找到入口"
        title={hasProgress ? "回到「工作室」继续分身群聊" : "先去「工作室」进入分身群聊"}
        targetSelector='[data-tutorial-highlight]:not(:disabled)'>
        <p>读过几段不同处境的经历后，如果想把他们拉到同一张桌子上聊聊，入口在顶栏「工作室」的实验栏目里。</p>
        <p>点顶栏高亮的「工作室」，去看看分身群聊在哪里。</p>
      </TutorialNote>;
    }
    if (section !== "group-chat") {
      return <TutorialNote pageKey="entry-section" chapter="第 1 步 · 找到入口"
        title={hasProgress ? "打开「实验」回到分身群聊" : "打开「实验」下的分身群聊"}
        targetSelector="[data-tutorial-highlight]:not(:disabled), [data-tutorial-note='studio-directory']">
        <p>「工作室」除了在「档案」里收着收藏、看过的人和信稿，下面「实验」一栏还放着「分身群聊」，可以请看过的人坐在一起聊。</p>
        <p>点目录里高亮的「分身群聊」。</p>
      </TutorialNote>;
    }
    return <TutorialNote chapter={note.chapter} title={note.title} completed={step === "complete"} headingRef={heading} pageKey={step}
      targetSelector='[data-tutorial-highlight="target"]'
      actions={step === "mention" ? <button type="button" className="tutorial-action" onClick={() => composerRef.current?.fill("@")}>输入 @</button>
        : step === "prompt" ? <button type="button" className="tutorial-action" onClick={() => composerRef.current?.fill(followUp.message.text)}>填入追问</button>
        : step === "complete" ? <button type="button" className="tutorial-action" onClick={onComplete}><Icon name="check" size={15} />完成教程</button> : undefined}>
      {note.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
    </TutorialNote>;
  }

  return { surface, renderNote };
}
