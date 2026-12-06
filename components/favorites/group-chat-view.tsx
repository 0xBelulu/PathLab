"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "@/components/ui/icons";
import {
  groupChatIdentityForPrompt, groupChatName, groupChatMemberLimit, groupChatMentionAt, groupChatMinimumMembers,
  groupChatMessageLimit as messageLimit, groupChatSpeechLimit, groupChatStages,
  type GroupChatListItem, type GroupChatMember, type GroupChatMention, type GroupChatMessage, type GroupChatPerson, type GroupChatRoom,
} from "@/lib/group-chat";
import { splitGraphemes } from "@/lib/text-graphemes";
import { formatCost, formatTokens } from "@/lib/client/usage-stats";

function Avatar({ src }: { src: string }) {
  return <img className="group-chat-avatar" src={src} alt="" width={64} height={64} />;
}

function chatPreview(text: string, limit: number) {
  const characters = splitGraphemes(text.trim().replace(/\s+/gu, " "));
  if (characters.length <= limit) return characters.join("");
  const prefix = characters.slice(0, limit - 1).join("");
  const sentence = /^.{27,}[。！？!?]+[」』”’）]?/u.exec(prefix)?.[0];
  return sentence ?? prefix.trimEnd() + "…";
}

function identitySummary(identity: string) {
  const experience = identity.replace(/^原文经历\r?\n/u, "").split(/\r?\n\s*\r?\n/u)[0];
  return chatPreview(experience || identity, 90);
}

function LongChatMessage({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <p>{expanded ? text : chatPreview(text, 72)}</p>
    <button type="button" className="text-button group-chat-expand-message" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起全文" : "展开全文"}</button>
  </>;
}

export function GroupChatPicker({ rooms, candidates, selected, caption, location, busy, canCreate = true, empty, more, confirmButton,
  onToggle, onOpen, onCreate, onDelete }: {
  rooms: GroupChatListItem[];
  candidates: (GroupChatPerson & { available: boolean; paper?: string })[];
  selected: string[];
  caption?: string;
  location: string;
  busy?: boolean;
  canCreate?: boolean;
  empty?: ReactNode;
  more?: ReactNode;
  confirmButton: RefObject<HTMLButtonElement | null>;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<string>();
  const peopleHeading = useRef<HTMLHeadingElement>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterDelete = useRef(false);
  const atLimit = selected.length >= groupChatMemberLimit;
  const pendingRoom = rooms.find(({ id }) => id === deleting);
  const seated = selected.flatMap((id) => candidates.find((candidate) => candidate.id === id) ?? []);

  useEffect(() => {
    if (!focusAfterDelete.current) return;
    focusAfterDelete.current = false;
    const heading = savedHeading.current ?? peopleHeading.current;
    heading?.focus();
  }, [rooms]);

  return <div className="group-chat-picker group-chat-scroll">
    <div className="group-chat-picker-layout">
      <div>
        <div className="group-chat-section-heading">
          <h3 ref={peopleHeading} tabIndex={-1}>我看过的人</h3>
          {caption && <span>{caption}</span>}
        </div>
        {!candidates.length && empty}
        <div className="group-chat-candidates" aria-label="选择 2 至 4 位成员" role="group">
          {candidates.map((person, index) => {
            const { id } = person;
            const checked = selected.includes(id);
            return <button key={id} className="group-chat-person paper-card paper-tone" type="button"
              data-paper={person.paper ?? ["sage", "apricot", "mist", "clay"][index % 4]} aria-pressed={checked}
              disabled={busy || !person.available || atLimit && !checked}
              onClick={() => onToggle(id)}>
              <Avatar src={person.avatar} />
              <span className="group-chat-person-copy"><strong>{person.name}</strong>
                <span>{person.available ? person.title : "缺少原文材料"}</span></span>
              <span className="group-chat-check"><Icon name={checked ? "check" : "plus"} size={14} /></span>
            </button>;
          })}
        </div>
        {more}
      </div>
      <aside className="group-chat-selection paper-card" aria-label="组群进度">
        <div className="group-chat-section-heading">
          <h3>这张桌子</h3>
          <span aria-live="polite">{selected.length} / {groupChatMemberLimit} 位</span>
        </div>
        <div className="group-chat-seats" aria-hidden="true">
          {Array.from({ length: groupChatMemberLimit }, (_, index) => {
            const member = seated[index];
            return member ? <Avatar key={member.id} src={member.avatar} /> : <span key={index}><Icon name="user" size={17} /></span>;
          })}
        </div>
        <p className="group-chat-seat-notice" role="status">{
          seated.length ? seated.map(({ name }) => name).join("、") : "先选 2–4 位你想一起聊的分身。"}</p>
        <button ref={confirmButton} type="button" className="paper-action group-chat-primary"
          disabled={busy || !canCreate || seated.filter(({ available }) => available).length < groupChatMinimumMembers}
          onClick={onCreate}>确认建群<Icon name="arrow" size={16} /></button>
      </aside>
    </div>
    {!!rooms.length && <section className="group-chat-saved" aria-label="我的群聊">
      <div className="group-chat-section-heading"><h3 ref={savedHeading} tabIndex={-1}>我的群聊</h3><span>{location}</span></div>
      <ul>
        {rooms.map((room) => <li key={room.id} className="group-chat-saved-row paper-card">
          <button type="button" className="group-chat-saved-room" disabled={busy} onClick={() => onOpen(room.id)}>
            <span className="group-chat-avatar-stack" aria-hidden="true">{room.members.map(({ id, avatar }) => <Avatar key={id} src={avatar} />)}</span>
            <strong>{groupChatName(room)}</strong>
            <span>{room.count ? `${room.count} 条消息` : room.ready ? "还没开聊" : "设定待完成"}</span>
            <Icon name="chevron" size={14} />
          </button>
          <button type="button" className="paper-action is-quiet group-chat-saved-delete" aria-haspopup="dialog"
            aria-label={`删除「${groupChatName(room)}」`} title="删除群聊" disabled={busy} onClick={() => setDeleting(room.id)}>
            <Icon name="trash" size={16} />
          </button>
        </li>)}
      </ul>
    </section>}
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

export function GroupChatRoomView({ room, speaking, writingLevel, identityPreview, openerPreview, previewOptions,
  versions, busy, error, identityError, onRetryIdentity, onBack, onCancel, onStart, onSend, onContinue, onPause, onEdit, onRollback }: {
  room: GroupChatRoom;
  speaking?: string;
  writingLevel?: string;
  identityPreview?: string;
  openerPreview?: string;
  previewOptions?: string[];
  versions?: Record<string, Record<number, string>>;
  busy?: boolean;
  error?: string;
  identityError?: string;
  onRetryIdentity?: () => void;
  onBack: () => void;
  onCancel?: () => void;
  onStart: () => void;
  onSend: (text: string, replyTo?: number) => void | Promise<boolean>;
  onContinue: () => void;
  onPause: () => void;
  onEdit?: (member: GroupChatMember, text: string) => Promise<boolean>;
  onRollback?: (seq: number) => Promise<boolean>;
}) {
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
  const warmupHeading = useRef<HTMLHeadingElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const canChat = room.messages.length > 0;
  const preparedCount = room.members.filter(({ identity }) => identity).length;
  const preparing = preparedCount < room.members.length;
  const writingIdentity = identityPreview !== undefined;
  const writingOpener = openerPreview !== undefined;
  const level = writingLevel ? ` · ${writingLevel}` : "";
  const speakerName = (id: string) => id === "user" ? "你" : room.members.find((member) => member.id === id)?.name ?? "分身";
  const promptId = useId();
  const mentionsId = useId();
  const mentionOptions = mention ? room.members.filter(({ id }) => speakerName(id).includes(mention.query)) : [];
  const selectedMention = mentionOptions[mentionIndex];
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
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
  }, [room.messages.length, preparedCount, identityPreview, identityError]);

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
          insertMention(selectedMention.id, mention);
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
    if (!draft.trim() || busy || submitting.current) return;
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
  return <div className="group-chat-room paper-card">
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
        {!canChat && versions && traceButton}
      </div>
    </header>
    <div className="group-chat-transcript group-chat-scroll" ref={transcript}
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 72;
      }}>
      {canChat ? <div role="log" aria-label="群聊记录" className="group-chat-messages">
        {room.messages.map((message, index) => {
          const { id, speaker, text, replyTo } = message;
          const fromUser = speaker === "user";
          const showQuote = fromUser || replyTo !== room.messages[index - 1]?.id;
          const reply = showQuote && replyTo ? room.messages.find(({ id }) => id === replyTo) : undefined;
          return <article key={id} className="group-chat-message" data-speaker={speaker === "user" ? "user" : "member"}>
            {speaker !== "user" && profileButton(speaker, false, message.identityVersion)}
            <div className="group-chat-message-content">
              <div className="group-chat-message-heading">
                <p className="group-chat-message-name">{speakerName(speaker)}{speaker !== "user" && <span>AI 分身</span>}</p>
                <button type="button" className="group-chat-quote-action" aria-label={`引用${speakerName(speaker)}的消息`}
                  title="引用消息" onClick={() => quoteMessage(message)}><Icon name="quote" size={14} /></button>
                {speaker === "user" && onRollback && <button type="button" className="group-chat-quote-action"
                  aria-label="撤回至此" title="撤回至此" onClick={() => setRollback(message)}><Icon name="undo" size={14} /></button>}
              </div>
              <div className="group-chat-bubble" onContextMenu={(event) => {
                event.preventDefault();
                quoteMessage(message);
              }}>
                {reply && <blockquote><strong>{speakerName(reply.speaker)}</strong> {fromUser ? reply.text : chatPreview(reply.text, 48)}</blockquote>}
                {!fromUser && splitGraphemes(text).length > groupChatSpeechLimit ? <LongChatMessage text={text} /> : <p>{text}</p>}
              </div>
            </div>
          </article>;
        })}
      </div> : room.started ? <div className="group-chat-warmup" aria-labelledby={promptId}>
        <h4 ref={warmupHeading} id={promptId} tabIndex={-1}>{room.openerQuestion ?? "今天想从哪句聊起？"}</h4>
        <p role="status">{writingOpener ? `正在写开场建议${level}，你也可以先写一句。`
          : room.openers?.length ? "挑一句放进输入框，改成自己的话也行。" : "你可以先写一句开场。"}</p>
        <div className="group-chat-openers">
          {(room.openers ?? previewOptions ?? []).map((text, index) => <button key={index} type="button" className="group-chat-opener"
            aria-pressed={draft === text} onClick={() => fillDraft(text, text.length)}>
            <span>{text}</span><Icon name="arrow" size={16} />
          </button>)}
          {writingOpener && <div className="group-chat-opener group-chat-opener-writing" aria-hidden="true">
            <span>{openerPreview}</span>
          </div>}
        </div>
      </div> : <RoomIdentities members={room.members} preparedCount={preparedCount} preview={identityPreview} error={identityError} />}
    </div>
    {!room.started ? <footer className="group-chat-dock group-chat-setup-dock">
      <p className="group-chat-feedback" role="status">{preparing
        ? `已写入 ${preparedCount} / ${room.members.length} 位，${room.members[preparedCount].name}的设定${identityError ? "写入失败" : writingIdentity ? "正在写入" : "待写入"}${level}。`
        : `${room.members.length} 位分身的设定已就绪。`}</p>
      {preparing ? <div className="group-chat-setup-actions">
        {identityError && <button type="button" className="paper-action group-chat-primary" disabled={busy}
          onClick={onRetryIdentity}>重试此人</button>}
        <button type="button" className="paper-action" disabled={busy} onClick={onCancel ?? onBack}>取消建群</button>
      </div> :
        <button type="button" className="paper-action group-chat-primary" disabled={busy} onClick={() => {
          if (transcript.current) transcript.current.scrollTop = 0;
          follow.current = true;
          onStart();
          window.requestAnimationFrame(() => warmupHeading.current?.focus({ preventScroll: true }));
        }}>开始聊天<Icon name="arrow" size={16} /></button>}
    </footer> : <footer className="group-chat-dock">
      {canChat && <div className="group-chat-chat-controls">
        <p className="group-chat-feedback" role="status">{speaking ? <><span className="ink-loader" aria-hidden="true" />{speakerName(speaking)}正在组织语言{level}…</> : "聊到这里，歇一会儿。"}</p>
        <div className="group-chat-chat-actions">
          {traceButton}
          {speaking ? <button type="button" className="paper-action" disabled={busy} onClick={onPause}><Icon name="pause" size={14} />暂停</button> :
            <button type="button" className="paper-action" disabled={busy} onClick={onContinue}><Icon name="comment" size={14} />再聊几句</button>}
        </div>
      </div>}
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
            aria-autocomplete="list" aria-controls={selectedMention ? mentionsId : undefined}
            aria-activedescendant={selectedMention ? `${mentionsId}-${selectedMention.id}` : undefined}
            placeholder={canChat ? "说点什么，或输入 @ 选人…" : "也可以自己写一句开场…"}
            onChange={(event) => { setDraft(event.target.value); refreshMention(event.currentTarget); }}
            onSelect={(event) => refreshMention(event.currentTarget)} onFocus={(event) => refreshMention(event.currentTarget)}
            onBlur={() => { dismissedMention.current = undefined; setMention(undefined); }}
            onCompositionStart={() => { composing.current = true; setMention(undefined); }}
            onCompositionEnd={(event) => { composing.current = false; refreshMention(event.currentTarget); }}
            onKeyDown={handleComposerKey} />
          {mention && selectedMention && <ul className="group-chat-mentions" id={mentionsId} role="listbox" aria-label="选择要提及的成员">
            {mentionOptions.map(({ id }) => <li key={id} id={`${mentionsId}-${id}`} role="option" aria-selected={selectedMention.id === id}
              onMouseDown={(event) => event.preventDefault()} onClick={() => insertMention(id, mention)}>
              <Avatar src={room.members.find((member) => member.id === id)!.avatar} />{speakerName(id)}
            </li>)}
          </ul>}
        </div>
        <button type="submit" className="paper-action group-chat-primary" disabled={busy || !draft.trim()}>
          {canChat ? "发送" : "发送开场"}<Icon name="send" size={15} />
        </button>
      </form>
    </footer>}
    {member && <DetailDialog title={`${member.name} · AI 分身`} avatar={member.avatar} onClose={() => setDetail(undefined)}>
      <h4>{oldIdentity ? `发言时的设定 · 第 ${version} 版` : "当前设定"}</h4>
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
      </form> : <>
        {profileIdentity && <p>{identitySummary(profileIdentity)}</p>}
        {!oldIdentity && (member.version ?? 0) > 1 && <p className="group-chat-feedback">第 {member.version} 版 · 用户编辑</p>}
        {profileIdentity && <details className="group-chat-full-identity">
          <summary>完整设定</summary>
          <p className="group-chat-identity-text">{profileIdentity}</p>
          {member.excerpt && <><h4>示例原文</h4><blockquote>{member.excerpt}</blockquote></>}
        </details>}
        {oldIdentity ? <button type="button" className="paper-action" onClick={() => setVersion(undefined)}>查看当前设定</button>
          : onEdit && <button type="button" className="paper-action" onClick={() => setEditing(profileIdentity ?? member.identity)}>编辑设定</button>}
      </>}
      {member.sourceUrl && <a className="text-button" href={member.sourceUrl} target="_blank" rel="noreferrer">查看知乎原文</a>}
      {room.started && <button type="button" className="paper-action group-chat-detail-mention" onClick={() => {
        mentionMember(member.id);
        setDetail(undefined);
      }}>@{speakerName(member.id)}</button>}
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
          {[...room.attempts].reverse().map(({ id, member, stage, reason, outcome, model, level: effort, usage, costUnits, durationMs, error }) => <li key={id}>
            <div><strong>{[groupChatStages.find((item) => item.id === stage)?.label, member && speakerName(member)].filter(Boolean).join(" · ")}</strong>
              <span>{outcome}</span></div><p>{reason}</p>
            {error && <p>{error}</p>}
            {model && <p>{[model, effort, durationMs !== undefined && `${(durationMs / 1000).toFixed(1)} 秒`].filter(Boolean).join(" · ")}</p>}
            {usage && <p>输入 {formatTokens(usage.input)} · 输出 {formatTokens(usage.output)}{costUnits !== undefined && ` · ${formatCost(costUnits)}`}</p>}
          </li>)}
        </ol>}
    </DetailDialog>}
  </div>;
}

function RoomIdentities({ members, preparedCount, preview, error }: {
  members: GroupChatMember[];
  preparedCount: number;
  preview?: string;
  error?: string;
}) {
  return <section className="group-chat-identities" aria-label="分身设定">
    <h4>分身设定</h4>
    <ol>
      {members.slice(0, preparedCount + 1).map(({ id, name, identity, avatar }) => {
        const writing = !identity && preview !== undefined;
        const failure = !identity && error;
        const text = identity ? identitySummary(identity) : preview;
        return <li key={id}>
          <Avatar src={avatar} />
          <div className="group-chat-identity-note" data-writing={writing || undefined} data-failed={Boolean(failure) || undefined}>
            <div className="group-chat-identity-heading">
              <strong>{name}</strong>
              <span>{identity ? <><Icon name="check" size={13} />已写入</> : failure ? "写入失败" : writing ? "正在写入" : "等待写入"}</span>
            </div>
            {failure ? <p role="alert">{failure}</p> : <p>{text}</p>}
          </div>
        </li>;
      })}
    </ol>
  </section>;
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
