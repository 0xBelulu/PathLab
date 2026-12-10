"use client";

import Image from "next/image";
import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import { StudioSectionHeader, useStudioSection } from "@/components/favorites/studio-section-header";
import { Disclosure } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { defaultUserAvatar, UserAvatar, useUserAvatar } from "@/components/ui/user-avatar";
import { startPaperReveal } from "@/lib/client/motion";
import {
  groupChatIdentityForPrompt, groupChatName, groupChatMemberLimit, groupChatMentionAt, groupChatMinimumMembers,
  groupChatMessageLimit as messageLimit, groupChatSpeechLimit, groupChatStages,
  type GroupChatCorrection, type GroupChatIdentityProcess, type GroupChatListItem, type GroupChatMember, type GroupChatMention, type GroupChatMessage,
  type GroupChatPerson, type GroupChatRoom, type GroupChatThought, type GroupChatTrace,
} from "@/lib/group-chat";
import { splitGraphemes } from "@/lib/text-graphemes";
import { elapsedLabel } from "@/lib/client/call-utils";
import { formatCost, formatTokens } from "@/lib/client/usage-stats";

export function Avatar({ src }: { src: string }) {
  return <Image className="group-chat-avatar" src={src} unoptimized loading="eager" alt="" width={64} height={64} />;
}

function chatPreview(text: string, limit: number) {
  const characters = splitGraphemes(text.trim().replace(/\s+/gu, " "));
  if (characters.length <= limit) return characters.join("");
  const prefix = characters.slice(0, limit - 1).join("");
  const sentence = /^.{27,}[。！？!?]+[」』”’）]?/u.exec(prefix)?.[0];
  return sentence ?? prefix.trimEnd() + "…";
}

function LongChatMessage({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <p>{expanded ? text : chatPreview(text, 72)}</p>
    <button type="button" className="text-button group-chat-expand-message" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起全文" : "展开全文"}</button>
  </>;
}

function useCollectionReveal(ref: RefObject<HTMLElement | null>, ready: boolean) {
  const initial = useRef(ready);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!ready) {
      initial.current = false;
      delete element?.dataset.deferred;
      return;
    }
    if (initial.current) return;
    initial.current = true;
    if (element) element.dataset.deferred = "true";
    return startPaperReveal(element);
  }, [ready, ref]);
}

export function GroupChatSurface({ showDescription, actions, children }: {
  showDescription?: boolean; actions?: ReactNode; children: ReactNode;
}) {
  const studio = useStudioSection();
  const headingId = useId();
  const headingRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (studio) return;
    return startPaperReveal(headingRef.current);
  }, [studio]);
  if (studio) {
    return <section className="group-chat is-studio" aria-labelledby={studio.titleId}>
      <StudioSectionHeader
        kicker="01 · 实验"
        title="分身群聊"
        subtitle={showDescription ? "从看过的经历里选几位分身，坐下来聊几句。" : undefined}
        compact={!showDescription}
      >
        {actions}
      </StudioSectionHeader>
      {children}
    </section>;
  }
  return <section className="group-chat" aria-labelledby={headingId}>
    <header className="group-chat-heading" ref={headingRef}>
      <div><h2 id={headingId}>分身群聊</h2>
        {showDescription && <p>从看过的经历里选几位分身，坐下来聊几句。</p>}
      </div>
      {actions}
    </header>
    {children}
  </section>;
}

export function GroupChatPicker({ rooms, candidates, selected, caption, location, busy, openingRoomId, canCreate = true, staggeredEntrance = true, guidedPeople, empty, more, confirmButton,
  onToggle, onOpen, onCreate, onDelete }: {
  rooms: GroupChatListItem[];
  candidates: (GroupChatPerson & { available: boolean; paper?: string })[];
  selected: string[];
  caption?: string;
  location: string;
  busy?: boolean;
  openingRoomId?: string;
  canCreate?: boolean;
  staggeredEntrance?: boolean;
  guidedPeople?: readonly string[];
  empty?: ReactNode;
  more?: ReactNode;
  confirmButton: RefObject<HTMLButtonElement | null>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
}) {
  const studio = useStudioSection();
  const revealPicker = staggeredEntrance && !studio;
  const SectionHeading = studio ? "h2" : "h3";
  const [deleting, setDeleting] = useState<string>();
  const [toggled, setToggled] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const candidatesRef = useRef<HTMLDivElement>(null);
  const savedRef = useRef<HTMLElement>(null);
  const peopleHeading = useRef<HTMLHeadingElement>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterDelete = useRef(false);
  const atLimit = selected.length >= groupChatMemberLimit;
  const pendingRoom = rooms.find(({ id }) => id === deleting);
  const openingRoom = rooms.find(({ id }) => id === openingRoomId);
  const seated = selected.flatMap((id) => candidates.find((candidate) => candidate.id === id) ?? []);
  const canStart = canCreate && seated.filter(({ available }) => available).length >= groupChatMinimumMembers;
  useLayoutEffect(() => {
    if (revealPicker) return startPaperReveal(pickerRef.current);
  }, [revealPicker]);
  useCollectionReveal(candidatesRef, revealPicker && candidates.length > 0);
  useCollectionReveal(savedRef, revealPicker && rooms.length > 0);

  useEffect(() => {
    if (!focusAfterDelete.current) return;
    focusAfterDelete.current = false;
    const heading = savedHeading.current ?? peopleHeading.current;
    heading?.focus();
  }, [rooms]);

  function toggleCandidate(id: string) {
    if (!toggled) setToggled(true);
    onToggle(id);
  }

  return <div className="group-chat-picker group-chat-scroll" ref={pickerRef} data-seat-active={toggled || undefined}>
    <div className="group-chat-picker-layout">
      <div>
        <div className="group-chat-section-heading">
          <SectionHeading ref={peopleHeading} tabIndex={-1}>我看过的人</SectionHeading>
          {caption && <span>{caption}</span>}
        </div>
        {!candidates.length && empty}
        <div className="group-chat-candidates" ref={candidatesRef} aria-label={guidedPeople ? "选择示例里的三位成员" : "选择 2 至 4 位成员"} role="group">
          {candidates.map((person, index) => {
            const { id } = person;
            const checked = selected.includes(id);
            const guided = guidedPeople?.includes(id);
            return <button key={id} className="group-chat-person paper-card paper-tone" type="button"
              data-paper={person.paper ?? ["sage", "apricot", "mist", "clay"][index % 4]} aria-pressed={checked}
              data-tutorial-highlight={guided && !checked ? "target" : undefined}
              style={{ "--group-chat-index": index < 8 ? Math.min(index, 5) : 0 } as CSSProperties}
              disabled={busy || !person.available || guided === false || atLimit && !checked}
              onClick={() => toggleCandidate(id)}>
              <Avatar src={person.avatar} />
              <span className="group-chat-person-copy"><strong>{person.name}</strong>
                <span>{person.available ? person.title : "缺少原文材料"}</span></span>
              <span className="group-chat-check"><Icon name={checked ? "check" : "plus"} size={14} /></span>
            </button>;
          })}
        </div>
        {more}
      </div>
      <aside className="group-chat-selection paper-card" aria-label="组群进度" data-ready={canStart || undefined}>
        <div className="group-chat-section-heading">
          <SectionHeading>这张桌子</SectionHeading>
          <span aria-live="polite">
            <span key={toggled ? selected.length : "initial"} className={toggled ? "group-chat-seat-count is-bumping" : "group-chat-seat-count"}>
              {selected.length}
            </span>
            {" / "}{groupChatMemberLimit} 位
          </span>
        </div>
        <div className="group-chat-seats" aria-hidden="true">
          {Array.from({ length: groupChatMemberLimit }, (_, index) => {
            const member = seated[index];
            return member ? <Avatar key={`member-${member.id}`} src={member.avatar} />
              : <span key={`empty-${index}`} style={{ "--seat-index": index } as CSSProperties}><Icon name="user" size={17} /></span>;
          })}
        </div>
        <p className="group-chat-seat-notice" role="status">{
          seated.length ? seated.map(({ name }) => name).join("、") : guidedPeople ? "先选绿框里的三位分身。" : "先选 2–4 位你想一起聊的分身。"}</p>
        <button ref={confirmButton} type="button" className="paper-action group-chat-primary"
          disabled={busy || !canStart}
          data-tutorial-highlight={guidedPeople && canCreate ? "target" : undefined}
          onClick={onCreate}>确认建群<Icon name="arrow" size={16} className="arrow-nudge" /></button>
      </aside>
      {!!rooms.length && <section className="group-chat-saved" ref={savedRef} aria-label="我的群聊">
        <div className="group-chat-section-heading"><SectionHeading ref={savedHeading} tabIndex={-1}>我的群聊</SectionHeading><span>{location}</span></div>
        <p className="visually-hidden" role="status">{openingRoom ? `正在打开「${groupChatName(openingRoom)}」…` : ""}</p>
        <ul>
          {rooms.map((room, index) => {
            const opening = room === openingRoom;
            const name = groupChatName(room);
            return <li key={room.id} className="group-chat-saved-row paper-card" data-opening={opening || undefined}
              style={{ "--group-chat-room-index": Math.min(index, 5) } as CSSProperties}>
              <button type="button" className="group-chat-saved-room" disabled={busy} aria-disabled={opening || undefined}
                onClick={opening ? undefined : () => onOpen(room.id)}>
                <span className="group-chat-avatar-stack" aria-hidden="true">{room.members.map(({ id, avatar }) => <Avatar key={id} src={avatar} />)}</span>
                <strong>{name}</strong>
                <span className="group-chat-saved-meta">
                  <span aria-hidden={opening}>{room.count ? `${room.count} 条消息` : room.ready ? "还没开聊" : "设定待完成"}</span>
                  <span aria-hidden={!opening}>正在打开…</span>
                </span>
                <Icon name="chevron" size={14} className="group-chat-saved-chevron" />
              </button>
              <button type="button" className="paper-action is-quiet group-chat-saved-delete" aria-haspopup="dialog"
                aria-label={`删除「${name}」`} title="删除群聊" disabled={busy} onClick={() => setDeleting(room.id)}>
                <Icon name="trash" size={16} />
              </button>
            </li>;
          })}
        </ul>
      </section>}
    </div>
    {pendingRoom && <DetailDialog title="删除群聊？" description={`「${groupChatName(pendingRoom)}」及其中的聊天记录将被移除。`}
      onClose={() => setDeleting(undefined)}>
      <div className="group-chat-delete-actions">
        <button type="button" className="paper-action" onClick={() => setDeleting(undefined)}>取消</button>
        <button type="button" className="paper-action is-danger" onClick={() => {
          focusAfterDelete.current = true;
          onDelete(pendingRoom.id);
          setDeleting(undefined);
        }}>确认删除</button>
      </div>
    </DetailDialog>}
  </div>;
}

type ActiveSpeech = GroupChatThought & { id: string; speaker: string; reason?: string; sending?: boolean; correction?: GroupChatCorrection };
type LoadSpeechThought = (seq: number, signal: AbortSignal) => Promise<GroupChatThought>;
export type GroupChatComposerHandle = { fill: (text: string) => void };
export type GroupChatComposerTarget = "input" | "mention" | "send";

export function GroupChatRoomView({ room, speaking, activeSpeech, loadSpeechThought, speechError, writingLevel, identityWriting, identityProcess,
  versions, busy, error, identityError, guide, onRetryIdentity, onBack, onCancel, onStart, onSend, onContinue, onPause, onEdit, onRollback }: {
  room: GroupChatRoom;
  speaking?: string;
  activeSpeech?: ActiveSpeech;
  loadSpeechThought?: LoadSpeechThought;
  speechError?: { member?: string; message: string };
  writingLevel?: string;
  identityWriting?: boolean;
  identityProcess?: GroupChatIdentityProcess;
  versions?: Record<string, Record<number, string>>;
  busy?: boolean;
  error?: string;
  identityError?: string;
  guide?: {
    action?: "start" | "mention" | "prompt";
    member: string;
    composerRef?: Ref<GroupChatComposerHandle>;
    readOnly?: boolean;
    onMention: () => void;
    onTargetChange?: (target: GroupChatComposerTarget | undefined) => void;
    canSend: (text: string, replyTo?: number) => boolean;
  };
  onRetryIdentity?: () => void;
  onBack: () => void;
  onCancel?: () => void;
  onStart: () => void;
  onSend: (text: string, replyTo?: number) => boolean | void | Promise<boolean>;
  onContinue?: () => void;
  onPause?: () => void;
  onEdit?: (member: GroupChatMember, text: string) => Promise<boolean>;
  onRollback?: (seq: number) => Promise<boolean>;
}) {
  const userAvatar = useUserAvatar() ?? defaultUserAvatar;
  const [draft, setDraft] = useState("");
  const [quote, setQuote] = useState<GroupChatMessage>();
  const [mention, setMention] = useState<GroupChatMention>();
  const [mentionIndex, setMentionIndex] = useState(0);
  const [detail, setDetail] = useState<string>();
  const [version, setVersion] = useState<number>();
  const [editing, setEditing] = useState<string>();
  const [rollback, setRollback] = useState<GroupChatMessage>();
  const submitting = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | undefined>(undefined);
  const composing = useRef(false);
  const dismissedMention = useRef<GroupChatMention | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const wasStarted = useRef(room.started);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const preparedCount = room.members.filter(({ identity }) => identity).length;
  const preparing = preparedCount < room.members.length;
  const level = writingLevel ? ` · ${writingLevel}` : "";
  const pendingSpeech = activeSpeech?.id !== room.messages.at(-1)?.work?.id ? activeSpeech : undefined;
  const transcriptEntries = pendingSpeech ? [...room.messages, pendingSpeech] : room.messages;
  const speakerName = (id: string) => id === "user" ? "你" : room.members.find((member) => member.id === id)?.name ?? "分身";
  const mentionsId = useId();
  const mentionOptions = mention ? room.members.filter(({ id }) => speakerName(id).includes(mention.query)) : [];
  const selectedMention = mentionOptions[mentionIndex];
  const sendReady = Boolean(draft.trim()) && !busy && (guide?.canSend(draft, quote?.id) ?? true);
  const guideTarget: GroupChatComposerTarget | undefined = guide?.action === "mention"
    ? (selectedMention && mentionOptions.some(({ id }) => id === guide.member) ? "mention" : "input")
    : guide?.action === "prompt" ? (sendReady ? "send" : "input") : undefined;
  const onTargetChange = guide?.onTargetChange;
  useLayoutEffect(() => { onTargetChange?.(guideTarget); }, [guideTarget, onTargetChange]);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => startPaperReveal(roomRef.current), []);
  useLayoutEffect(() => {
    if (room.started && !wasStarted.current) composer.current?.focus({ preventScroll: true });
    wasStarted.current = room.started;
  }, [room.started]);
  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret === undefined) return;
    pendingCaret.current = undefined;
    composer.current?.setSelectionRange(caret, caret);
    composer.current?.focus({ preventScroll: true });
  }, [draft, detail]);
  useLayoutEffect(() => {
    const scroll = transcript.current;
    if (scroll && follow.current) scroll.scrollTop = scroll.scrollHeight;
  }, [room.messages.length, room.started, preparedCount, identityProcess, identityError, pendingSpeech]);

  function refreshMention(input: HTMLTextAreaElement) {
    const candidate = !composing.current && input.selectionStart === input.selectionEnd
      ? groupChatMentionAt(input.value, input.selectionStart) : undefined;
    const dismissed = dismissedMention.current;
    if (candidate && dismissed && candidate.start === dismissed.start && candidate.query === dismissed.query) return;
    dismissedMention.current = undefined;
    if (candidate?.start === mention?.start && candidate?.query === mention?.query) return;
    setMention(candidate);
    setMentionIndex(0);
  }

  function fillDraft(value: string, caret: number) {
    setMention(undefined);
    setMentionIndex(0);
    if (value === draft && !detail) {
      composer.current?.setSelectionRange(caret, caret);
      composer.current?.focus({ preventScroll: true });
      return;
    }
    pendingCaret.current = caret;
    setDraft(value);
  }

  useImperativeHandle(guide?.composerRef, () => ({
    fill(text) {
      fillDraft(text, text.length);
      setQuote(undefined);
      setMention(groupChatMentionAt(text, text.length));
      setMentionIndex(0);
    },
  }));

  function insertMention(id: string, token?: GroupChatMention) {
    const input = composer.current;
    if (!input) return;
    const name = speakerName(id);
    const start = token?.start ?? input.selectionStart;
    const end = token?.end ?? input.selectionEnd;
    const before = draft.slice(0, start);
    const rest = draft.slice(end);
    const completion = token && name.startsWith(token.query) ? name.slice(token.query.length) : "";
    const after = completion && rest.startsWith(completion) ? rest.slice(completion.length) : rest;
    const spacing = !token && before && !/\s$/u.test(before) ? " " : "";
    const prefix = `${before}${spacing}@${name}`;
    const value = `${prefix}${after.startsWith(" ") ? "" : " "}${after}`;
    if (value.length <= messageLimit) fillDraft(value, prefix.length + 1);
  }

  function mentionMember(id: string) {
    const input = composer.current;
    const token = input && input.selectionStart === input.selectionEnd ? groupChatMentionAt(draft, input.selectionStart) : undefined;
    const matching = token && room.members.some((member) => speakerName(member.id).includes(token.query));
    insertMention(id, matching ? token : undefined);
  }

  function selectMention(id: string) {
    insertMention(id, mention);
    if (guide?.action === "mention" && id === guide.member) guide.onMention();
  }

  function quoteMessage(message: GroupChatMessage) {
    setQuote(message);
    setMention(undefined);
    composer.current?.focus({ preventScroll: true });
  }

  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (selectedMention && mention && !event.shiftKey) {
      switch (event.key) {
        case "ArrowDown":
        case "ArrowUp": {
          event.preventDefault();
          const direction = event.key === "ArrowDown" ? 1 : -1;
          setMentionIndex((index) => (index + direction + mentionOptions.length) % mentionOptions.length);
          return;
        }
        case "Tab":
        case "Enter":
          event.preventDefault();
          selectMention(selectedMention.id);
          return;
        case "Escape":
          event.preventDefault();
          event.stopPropagation();
          dismissedMention.current = mention;
          setMention(undefined);
          return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!sendReady || submitting.current) return;
    submitting.current = true;
    follow.current = true;
    try {
      if (await onSend(draft.trim(), quote?.id) === false) return;
      setDraft((current) => current === draft ? "" : current);
      setQuote((current) => current === quote ? undefined : current);
      setMention(undefined);
      composer.current?.focus({ preventScroll: true });
    } finally {
      submitting.current = false;
    }
  }

  function profileButton(id: string, pending = false, messageVersion?: number) {
    const member = room.members.find((entry) => entry.id === id);
    if (!member) return null;
    const { name, avatar } = member;
    return <button key={id} className="group-chat-profile-button" type="button"
      aria-label={pending ? `${name}的设定待完成` : `查看${name}的分身资料`} aria-haspopup={pending ? undefined : "dialog"}
      title={room.started ? `右键 @${name}` : undefined} disabled={pending}
      onClick={() => { setVersion(messageVersion); setEditing(undefined); setDetail(id); }} onContextMenu={room.started ? (event) => {
        event.preventDefault();
        mentionMember(id);
      } : undefined}>
      <Avatar src={avatar} />
    </button>;
  }

  const member = room.members.find(({ id }) => id === detail);
  const oldIdentity = member && version !== undefined && version !== member.version ? versions?.[member.id]?.[version] : undefined;
  const profileIdentity = member && groupChatIdentityForPrompt(oldIdentity ?? member.identity);
  const traceButton = <button type="button" className="paper-action is-quiet" aria-haspopup="dialog" onClick={() => setDetail("trace")}>
    <Icon name="trace" size={14} />执行记录
  </button>;
  return <div className="group-chat-room paper-card" ref={roomRef}>
    <header className="group-chat-room-header">
      <div className="group-chat-room-name">
        <button className="paper-action is-quiet group-chat-back" type="button" onClick={onBack}
          aria-label={preparing && !onCancel ? "取消建群并返回选人" : "返回选人和群聊列表"}>
          <Icon name="chevron" size={15} />
        </button>
        <div><h3 ref={heading} tabIndex={-1}>{groupChatName(room)}</h3><p>{room.members.length} 位 AI 分身和你</p></div>
      </div>
      <div className="group-chat-room-members" aria-label="群成员">
        {room.members.map(({ id, identity }) => profileButton(id, !identity))}
        {(versions || room.started) && traceButton}
      </div>
    </header>
    <div className="group-chat-transcript group-chat-scroll" ref={transcript}
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 72;
      }}>
      {room.started ? <div role="log" aria-label="群聊记录" className="group-chat-messages">
        {transcriptEntries.map((entry, index) => {
          const message = "text" in entry ? entry : undefined;
          const active = "text" in entry ? undefined : entry;
          const { speaker } = entry;
          const replyTo = message?.replyTo;
          const fromUser = speaker === "user";
          const showQuote = fromUser || replyTo !== room.messages[index - 1]?.id;
          const reply = showQuote && replyTo ? room.messages.find(({ id }) => id === replyTo) : undefined;
          return <article key={message?.work?.id ?? entry.id} className="group-chat-message"
            data-speaker={fromUser ? "user" : "member"}>
            {!fromUser && profileButton(speaker, false, message?.identityVersion)}
            <div className="group-chat-message-content">
              <div className="group-chat-message-heading">
                <p className="group-chat-message-name">{speakerName(speaker)}{!fromUser && <span>AI 分身</span>}</p>
                {message && <button type="button" className="group-chat-quote-action" aria-label={`引用${speakerName(speaker)}的消息`}
                  title="引用消息" onClick={() => quoteMessage(message)}><Icon name="quote" size={14} /></button>}
                {fromUser && message && onRollback && <button type="button" className="group-chat-quote-action"
                  aria-label="撤回至此" title="撤回至此" onClick={() => setRollback(message)}><Icon name="undo" size={14} /></button>}
              </div>
              {!fromUser && <SpeechProcessDetails message={message} active={active} loadThought={loadSpeechThought} />}
              {message && <div className="group-chat-bubble" onContextMenu={(event) => {
                event.preventDefault();
                quoteMessage(message);
              }}>
                {reply && <blockquote><strong>{speakerName(reply.speaker)}</strong> {fromUser ? reply.text : chatPreview(reply.text, 48)}</blockquote>}
                {!fromUser && splitGraphemes(message.text).length > groupChatSpeechLimit
                  ? <LongChatMessage text={message.text} /> : <p>{message.text}</p>}
              </div>}
            </div>
            {fromUser && <UserAvatar variant={userAvatar} className="group-chat-user-avatar" />}
          </article>;
        })}
      </div> : <RoomIdentities room={room} preparedCount={preparedCount} writing={identityWriting}
        process={identityProcess} error={identityError} />}
    </div>
    {!room.started ? <footer className="group-chat-dock group-chat-setup-dock">
      <p className="group-chat-feedback" role="status">{preparing
        ? `已写入 ${preparedCount} / ${room.members.length} 位，${room.members[preparedCount].name}的设定${identityError ? "写入失败" : identityWriting ? "正在整理" : "待写入"}${level}。`
        : `${room.members.length} 位分身的设定已就绪。`}</p>
      {preparing ? <div className="group-chat-setup-actions">
        {identityError && <button type="button" className="paper-action group-chat-primary" disabled={busy}
          onClick={onRetryIdentity}>重试此人</button>}
        <button type="button" className="paper-action" disabled={busy} onClick={onCancel ?? onBack}>取消建群</button>
      </div> :
        <button type="button" className="paper-action group-chat-primary" disabled={busy}
          data-tutorial-highlight={guide?.action === "start" ? "target" : undefined} onClick={() => {
          if (transcript.current) transcript.current.scrollTop = 0;
          follow.current = true;
          onStart();
        }}>开始聊天<Icon name="arrow" size={16} className="arrow-nudge" /></button>}
    </footer> : <footer className="group-chat-dock">
      <div className="group-chat-chat-controls">
        {speechError ? <p className="group-chat-feedback group-chat-speech-error" role="alert">
          {speechError.member && `${speakerName(speechError.member)} · `}{speechError.message}
        </p> : <p className="group-chat-feedback" role="status">{speaking ? <><span className="ink-loader" aria-hidden="true" />{speakerName(speaking)}正在输入{level}…</>
          : room.messages.length ? "聊到这里，歇一会儿。" : "分身已入群。"}</p>
        }
        {(speaking ? onPause : onContinue) && <div className="group-chat-chat-actions">
          {speaking ? <button type="button" className="paper-action" disabled={busy} onClick={onPause}><Icon name="pause" size={14} />暂停</button> :
            <button type="button" className="paper-action" disabled={busy} onClick={onContinue}><Icon name="comment" size={14} />
              {speechError ? "重试此人" : room.messages.length ? "再聊几句" : "让他们打个招呼"}</button>}
        </div>}
      </div>
      <form className="group-chat-composer" onSubmit={submit}>
        {quote && <div className="group-chat-draft-quote" role="group" aria-label="引用消息">
          <Icon name="quote" size={15} />
          <div><strong>引用 {speakerName(quote.speaker)}</strong><p>{quote.text}</p></div>
          <button type="button" className="paper-action is-quiet" aria-label="移除引用" onClick={() => {
            setQuote(undefined);
            composer.current?.focus({ preventScroll: true });
          }}><Icon name="close" size={15} /></button>
        </div>}
        <div className="group-chat-composer-editor">
          <textarea ref={composer} value={draft} maxLength={messageLimit} rows={2} aria-label="群聊消息"
            readOnly={guide?.readOnly} data-tutorial-highlight={guideTarget === "input" ? "target" : undefined}
            aria-autocomplete="list" aria-controls={selectedMention ? mentionsId : undefined}
            aria-activedescendant={selectedMention ? `${mentionsId}-${selectedMention.id}` : undefined}
            placeholder="说点什么，或输入 @ 选人…"
            onChange={(event) => { setDraft(event.target.value); refreshMention(event.currentTarget); }}
            onSelect={(event) => refreshMention(event.currentTarget)} onFocus={(event) => refreshMention(event.currentTarget)}
            onBlur={() => { dismissedMention.current = undefined; setMention(undefined); }}
            onCompositionStart={() => { composing.current = true; setMention(undefined); }}
            onCompositionEnd={(event) => { composing.current = false; refreshMention(event.currentTarget); }}
            onKeyDown={handleComposerKey} />
          {mention && selectedMention && <ul className="group-chat-mentions" id={mentionsId} role="listbox" aria-label="选择要提及的成员">
            {mentionOptions.map(({ id }) => <li key={id} id={`${mentionsId}-${id}`} role="option" aria-selected={selectedMention.id === id}
              data-tutorial-highlight={guideTarget === "mention" && id === guide?.member ? "target" : undefined}
              onMouseDown={(event) => event.preventDefault()} onClick={() => selectMention(id)}>
              <Avatar src={room.members.find((member) => member.id === id)!.avatar} />{speakerName(id)}
            </li>)}
          </ul>}
        </div>
        <button type="submit" className="paper-action group-chat-primary" disabled={!sendReady}
          data-tutorial-highlight={guideTarget === "send" ? "target" : undefined}>
          发送<Icon name="send" size={15} />
        </button>
      </form>
    </footer>}
    {member && <DetailDialog title={`${member.name} · AI 分身`} avatar={member.avatar} onClose={() => setDetail(undefined)}>
      {editing !== undefined ? <form onSubmit={async (event) => {
        event.preventDefault();
        if (await onEdit?.(member, editing.trim())) setEditing(undefined);
      }}>
        <textarea className="group-chat-identity-editor" aria-label="编辑分身设定" value={editing} maxLength={4000}
          rows={9} onChange={(event) => setEditing(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <div className="group-chat-chat-actions">
          <button type="button" className="paper-action" onClick={() => setEditing(undefined)}>取消编辑</button>
          <button type="submit" className="paper-action group-chat-primary"
            disabled={busy || !editing.trim() || editing.trim() === profileIdentity}>保存设定</button>
        </div>
      </form> : <div key={oldIdentity ? version : "current"} className="group-chat-profile-content group-chat-scroll"
        role="region" aria-label="分身设定" tabIndex={0}>
        {oldIdentity && <h4>发言时的设定 · 第 {version} 版</h4>}
        {profileIdentity && <p className="group-chat-identity-text">{profileIdentity}</p>}
        {!oldIdentity && (member.version ?? 0) > 1 && <p className="group-chat-feedback">第 {member.version} 版 · 用户编辑</p>}
        {member.excerpt && <><h4>示例原文</h4><blockquote>{member.excerpt}</blockquote></>}
      </div>}
      <div className="group-chat-profile-actions">
        {editing === undefined && (oldIdentity
          ? <button type="button" className="paper-action" onClick={() => setVersion(undefined)}>查看当前设定</button>
          : onEdit && <button type="button" className="paper-action" onClick={() => setEditing(profileIdentity ?? member.identity)}>编辑设定</button>)}
        {member.sourceUrl && <a className="text-button" href={member.sourceUrl} target="_blank" rel="noreferrer">查看知乎原文</a>}
        {room.started && <button type="button" className="paper-action" onClick={() => {
          mentionMember(member.id);
          setDetail(undefined);
        }}>@{speakerName(member.id)}</button>}
      </div>
    </DetailDialog>}
    {rollback && <DetailDialog title="撤回至此？"
      description="这条消息及之后的聊天会被移除。这句原话将回到输入框，分身也会恢复当时的设定。"
      onClose={() => setRollback(undefined)}>
      <div className="group-chat-delete-actions">
        {error && <p role="alert">{error}</p>}
        <button type="button" className="paper-action" onClick={() => setRollback(undefined)}>取消</button>
        <button type="button" className="paper-action is-danger" disabled={busy} onClick={async () => {
          if (!await onRollback?.(rollback.id)) return;
          fillDraft(rollback.text, rollback.text.length);
          setQuote(room.messages.find(({ id }) => id === rollback.replyTo));
          setRollback(undefined);
        }}>确认撤回</button>
      </div>
    </DetailDialog>}
    {detail === "trace" && <DetailDialog title="执行记录" onClose={() => setDetail(undefined)}>
      {!room.attempts.length ? <p className="group-chat-feedback">还没有完成的尝试。</p> :
        <ol className="group-chat-attempts" reversed>
          {[...room.attempts].reverse().map(({ id, member, stage, reason, outcome, model, level: effort, usage, costUnits, durationMs, modelCalls, error, process }) => <li key={id}>
            <div><strong>{[stage === "warmup" ? "开场建议" : groupChatStages.find((item) => item.id === stage)?.label,
              member && speakerName(member)].filter(Boolean).join(" · ")}</strong>
              <span>{outcome}</span></div><p>{reason}</p>
            {error && <p>{error}</p>}
            {model && <p>{[model, effort, durationMs !== undefined && `${(durationMs / 1000).toFixed(1)} 秒`,
              (modelCalls ?? 0) > 1 && `${modelCalls} 次调用`].filter(Boolean).join(" · ")}</p>}
            {usage && <p>输入 {formatTokens(usage.input)} · 输出 {formatTokens(usage.output)}{costUnits !== undefined && ` · ${formatCost(costUnits)}`}</p>}
            {process && <TurnProcessDetails process={process} durationMs={durationMs}
              mode={outcome === "已写入" || outcome === "发了一条" ? "saved" : "failed"} />}
          </li>)}
        </ol>}
    </DetailDialog>}
  </div>;
}

function RoomIdentities({ room, preparedCount, writing, process, error }: {
  room: GroupChatRoom;
  preparedCount: number;
  writing?: boolean;
  process?: GroupChatIdentityProcess;
  error?: string;
}) {
  const attempts = new Map<string, GroupChatTrace>();
  for (const attempt of room.attempts) {
    if (attempt.stage === "identity" && attempt.member) attempts.set(attempt.member, attempt);
  }
  return <section className="group-chat-identities" aria-label="分身设定">
    <h4>分身设定</h4>
    <ol>
      {room.members.slice(0, preparedCount + 1).map(({ id, name, identity, avatar }) => {
        const active = !identity && writing;
        const failure = !identity && error;
        const attempt = attempts.get(id);
        const visibleProcess = active ? process : (identity || failure) ? attempt?.process : undefined;
        return <li key={id}>
          <Avatar src={avatar} />
          <div className="group-chat-identity-note" data-writing={active || undefined} data-failed={Boolean(failure) || undefined}>
            <div className="group-chat-identity-heading">
              <strong>{name}</strong>
              <span>{identity ? <><Icon name="check" size={13} />已写入</> : failure ? "写入失败" : active ? "正在整理" : "等待写入"}</span>
            </div>
            {visibleProcess && <TurnProcessDetails process={visibleProcess} durationMs={attempt?.durationMs}
              mode={active ? "active" : failure ? "failed" : "saved"} showWriteText={!identity} />}
            {identity && <p className="group-chat-identity-text">{groupChatIdentityForPrompt(identity)}</p>}
            {failure && <p role="alert">{failure}</p>}
          </div>
        </li>;
      })}
    </ol>
  </section>;
}

function TurnProcessDetails({ process, mode, durationMs, showWriteText = true }: {
  process: GroupChatIdentityProcess; mode: "active" | "saved" | "failed"; durationMs?: number; showWriteText?: boolean;
}) {
  if (!process.thought && !process.write && !process.correction) return null;
  return <WorkDisclosure mode={mode} durationMs={durationMs}>
    <div className="group-chat-work-process">
      <WorkThought process={process} live={mode === "active" && !process.write} />
      {process.correction && <WorkCorrection correction={process.correction} live={mode === "active"} />}
      {process.write && <div className="group-chat-work-tool">
        <h5><Icon name="trace" size={14} />写入分身设定 <span>{{
          draft: "正在起草", writing: "正在保存", saved: "已保存", failed: "写入失败",
        }[process.write.status]}</span></h5>
        {showWriteText && process.write.experience && <p>{process.write.experience}</p>}
        {showWriteText && process.write.voice && <p>{process.write.voice}</p>}
      </div>}
    </div>
  </WorkDisclosure>;
}

function WorkDisclosure({ mode, durationMs, onExpand, children }: {
  mode: "active" | "saved" | "failed"; durationMs?: number; onExpand?: () => void; children: ReactNode;
}) {
  const defaultOpen = mode === "active";
  const [disclosure, setDisclosure] = useState({ mode, open: defaultOpen });
  const open = disclosure.mode === mode ? disclosure.open : defaultOpen;
  if (disclosure.mode !== mode) setDisclosure({ mode, open });

  const label = mode === "active" ? "正在工作" : mode === "failed" ? "工作过程"
    : durationMs === undefined ? "已工作" : `已工作 ${elapsedLabel(durationMs)}`;
  return <div className="group-chat-work-details">
    <Disclosure label={label} toggleClassName="conversation-process-toggle" open={open}
      onOpenChange={(next) => {
        setDisclosure({ mode, open: next });
        if (next) onExpand?.();
      }}>
      {children}
    </Disclosure>
  </div>;
}

function SpeechProcessDetails({ message, active, loadThought }: {
  message?: GroupChatMessage; active?: ActiveSpeech; loadThought?: LoadSpeechThought;
}) {
  const [thought, setThought] = useState<GroupChatThought>();
  const [loadFailed, setLoadFailed] = useState(false);
  const loading = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => loading.current?.abort(), []);

  async function load() {
    if (!message || !loadThought || loading.current || thought) return;
    const controller = new AbortController();
    loading.current = controller;
    setLoadFailed(false);
    try {
      const result = await loadThought(message.id, controller.signal);
      if (!controller.signal.aborted) setThought(result);
    } catch {
      if (!controller.signal.aborted) setLoadFailed(true);
    } finally {
      if (loading.current === controller) loading.current = undefined;
    }
  }

  const reason = active?.reason ?? message?.work?.reason;
  const correction = active?.correction ?? message?.work?.correction;
  const process = active ?? thought;
  const emptyThought = message?.work?.thinkingEnabled === false ? "这次发言的思考档位为关闭。"
    : message?.work?.thinkingEnabled ? "这次模型没有返回可显示的思考。" : "这条发言没有保存思考内容。";
  return <WorkDisclosure mode={active ? "active" : "saved"} durationMs={message?.work?.durationMs}
    onExpand={() => { void load(); }}>
    <div className="group-chat-work-process">
      {reason && <p className="group-chat-work-note">{reason}</p>}
      {process?.thought && <WorkThought process={process} live={Boolean(active && !active.sending)} />}
      {loadFailed ? <div className="group-chat-work-retry">
        <p role="status">暂时无法读取本次思考。</p>
        <button type="button" className="text-button" onClick={() => { void load(); }}>重试</button>
      </div> : message && !process?.thought && <p className="group-chat-work-note">
        {loadThought ? thought ? emptyThought : "正在读取思考…" : "本地小样的示例发言。"}
      </p>}
      {correction && <WorkCorrection correction={correction} live={Boolean(active && !active.sending)} />}
      {(message || active?.sending) && <div className="group-chat-work-tool">
        <h5><Icon name="trace" size={14} />发送群消息 <span>{message ? "已发送" : "正在发送"}</span></h5>
      </div>}
      {active && !active.thought && !active.sending && <p className="group-chat-work-note">正在准备发言…</p>}
    </div>
  </WorkDisclosure>;
}

function WorkCorrection({ correction, live }: { correction: GroupChatCorrection; live: boolean }) {
  return <div className="group-chat-work-tool group-chat-work-correction">
    <h5><Icon name="info" size={14} />有提示 <span>{live ? "分身正在重试" : "已交给分身重试"}</span></h5>
    <p>{correction.message}</p>
  </div>;
}

function WorkThought({ process: { thought, thoughtTruncated }, live }: {
  process: GroupChatThought; live?: boolean;
}) {
  const thoughtBox = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const box = thoughtBox.current;
    if (live && box && follow.current) box.scrollTop = box.scrollHeight;
  }, [live, thought]);
  if (!thought) return null;
  return <div>
      <h5><Icon name="thinking" size={14} />{live ? "正在思考" : "思考"}</h5>
      <div className="group-chat-thought" ref={thoughtBox} tabIndex={0} aria-label="模型思考"
        onScroll={(event) => {
          const box = event.currentTarget;
          follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 8;
        }}>
        <p>{thought}</p>
      </div>
      {thoughtTruncated && <p className="group-chat-feedback">较长的思考仅保留开头。</p>}
  </div>;
}

export function DetailDialog({ title, avatar, description, onClose, children }: {
  title: string; avatar?: string; description?: string; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog className="group-chat-detail paper-card" ref={dialog} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header>
      {avatar && <Avatar src={avatar} />}
      <h3 id={titleId}>{title}</h3>
      <button type="button" className="paper-action is-quiet" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="group-chat-detail-body">
      {description && <p id={descriptionId}>{description}</p>}
      {children}
    </div>
  </dialog>;
}
