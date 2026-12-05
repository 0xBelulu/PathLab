"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { kanshanAvatarSrc } from "@/lib/person-avatars";
import {
  activeDemoRoom, demoMemberLimit, demoMinimumMembers, demoPeople, demoPersonIds, demoRoomName, demoRoomOpeners,
  interruptDemoRound, nextDemoSpeaker, readDemoArchive, replaceDemoRoom, sendDemoMessage, stepDemoRound,
  type DemoMember, type DemoPersonId, type DemoRoom, type DemoState,
} from "@/lib/client/group-chat-demo";

function Avatar({ id }: { id: DemoPersonId }) {
  return <img className="group-chat-avatar" src={kanshanAvatarSrc(demoPeople[id].avatar)}
    alt="" width={64} height={64} />;
}

export function GroupChatDemo({ storageScope = "guest", ephemeral }: { storageScope?: string; ephemeral?: boolean }) {
  const storageKey = `pathlab:group-chat-demo:v1:${storageScope}`;
  const [state, setState] = useState<DemoState>();
  const nextId = useRef(0);
  const rooms = state?.rooms;
  const activeId = state?.activeId;
  const round = state?.round;
  const room = state && activeDemoRoom(state);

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

  function showRoom(id?: string) {
    setState((current) => current && { ...interruptDemoRound(current, "离开本群，已中断"), activeId: id });
  }

  function createRoom(members: DemoMember[]) {
    const id = `${Date.now()}-${++nextId.current}`;
    const created: DemoRoom = { id, members, started: false, messages: [], attempts: [] };
    setState((current) => current && { rooms: [created, ...current.rooms], activeId: id });
  }

  function startChat() {
    setState((current) => {
      const active = current && activeDemoRoom(current);
      return current && active ? replaceDemoRoom(current, { ...active, started: true }) : current;
    });
  }

  function send(text: string) {
    const id = String(++nextId.current);
    setState((current) => current && sendDemoMessage(current, text, id));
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
      <Room key={room.id} room={room} speaking={speaking} onBack={() => showRoom()}
        onStart={startChat} onSend={send} onContinue={continueChat}
        onPause={() => setState((current) => current && interruptDemoRound(current, "你暂停了这段对话"))} /> :
      <Picker rooms={state.rooms} ephemeral={ephemeral} onOpen={showRoom} onCreate={createRoom} />}
  </section>;
}

function Picker({ rooms, ephemeral, onOpen, onCreate }: {
  rooms: DemoRoom[];
  ephemeral?: boolean;
  onOpen: (id: string) => void;
  onCreate: (members: DemoMember[]) => void;
}) {
  const [selected, setSelected] = useState<DemoPersonId[]>([]);
  const [prepared, setPrepared] = useState<DemoMember[]>();
  const create = useRef(onCreate);
  useLayoutEffect(() => { create.current = onCreate; }, [onCreate]);
  const preparing = prepared !== undefined;
  const progress = prepared?.length ?? 0;
  const next = preparing ? selected[progress] : undefined;
  const atLimit = selected.length >= demoMemberLimit;

  useEffect(() => {
    if (!next || !prepared) return;
    const timer = window.setTimeout(() => {
      const members = [...prepared, { id: next, identity: demoPeople[next].identity }];
      if (members.length === selected.length) create.current(members);
      else setPrepared(members);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [next, prepared, selected.length]);

  function toggle(id: DemoPersonId) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) :
      current.length < demoMemberLimit ? [...current, id] : current);
  }

  return <div className="group-chat-picker group-chat-scroll">
    <div className="group-chat-picker-layout">
      <div>
        <div className="group-chat-section-heading">
          <h3>我看过的人</h3>
          <span>示例经历</span>
        </div>
        <div className="group-chat-candidates" aria-label="选择 2 至 4 位成员" role="group">
          {demoPersonIds.map((id) => {
            const person = demoPeople[id];
            const checked = selected.includes(id);
            return <button key={id} className="group-chat-person paper-card paper-tone" type="button"
              data-paper={person.paper} aria-pressed={checked} disabled={preparing || (atLimit && !checked)}
              onClick={() => toggle(id)}>
              <Avatar id={id} />
              <span className="group-chat-person-copy"><strong>{person.name}</strong><span>{person.title}</span></span>
              <span className="group-chat-check"><Icon name={checked ? "check" : "plus"} size={14} /></span>
            </button>;
          })}
        </div>
      </div>
      <aside className="group-chat-selection paper-card" aria-label="组群进度">
        <div className="group-chat-section-heading">
          <h3>{preparing ? "正在建群" : "这张桌子"}</h3>
          <span aria-live="polite">{selected.length} / {demoMemberLimit} 位</span>
        </div>
        <div className="group-chat-seats" aria-hidden="true">
          {Array.from({ length: demoMemberLimit }, (_, index) => {
            const id = selected[index];
            return id ? <Avatar key={id} id={id} /> : <span key={index}><Icon name="user" size={17} /></span>;
          })}
        </div>
        <p className="group-chat-seat-notice" role="status">{next ?
          `正在整理${demoPeople[next].name}的设定（${progress + 1}/${selected.length}）…` :
          selected.length ? selected.map((id) => demoPeople[id].name).join("、") : "先选 2–4 位你想一起聊的分身。"}</p>
        {prepared ? <button type="button" className="paper-action" onClick={() => setPrepared(undefined)}>取消建群</button> :
          <button type="button" className="paper-action group-chat-primary" disabled={selected.length < demoMinimumMembers}
            onClick={() => setPrepared([])}>确认建群<Icon name="arrow" size={16} /></button>}
      </aside>
    </div>
    {!!rooms.length && <section className="group-chat-saved" aria-label="我的群聊">
      <div className="group-chat-section-heading"><h3>我的群聊</h3><span>{ephemeral ? "本次演示" : "保存在本浏览器"}</span></div>
      <ul>
        {rooms.map((room) => <li key={room.id}>
          <button type="button" className="group-chat-saved-room paper-card" onClick={() => onOpen(room.id)}>
            <span className="group-chat-avatar-stack" aria-hidden="true">{room.members.map(({ id }) => <Avatar key={id} id={id} />)}</span>
            <strong>{demoRoomName(room)}</strong>
            <span>{room.messages.length ? `${room.messages.length} 条消息` : "还没开聊"}</span>
            <Icon name="chevron" size={14} />
          </button>
        </li>)}
      </ul>
    </section>}
  </div>;
}

function Room({ room, speaking, onBack, onStart, onSend, onContinue, onPause }: {
  room: DemoRoom;
  speaking?: DemoPersonId;
  onBack: () => void;
  onStart: () => void;
  onSend: (text: string) => void;
  onContinue: () => void;
  onPause: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [detail, setDetail] = useState<DemoPersonId | "trace">();
  const composer = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const canChat = room.messages.length > 0;
  const promptId = useId();
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const scroll = transcript.current;
    if (scroll && follow.current) scroll.scrollTop = scroll.scrollHeight;
  }, [room.messages.length]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    follow.current = true;
    onSend(draft.trim());
    setDraft("");
    composer.current?.focus({ preventScroll: true });
  }

  const member = room.members.find(({ id }) => id === detail);
  return <div className="group-chat-room paper-card">
    <header className="group-chat-room-header">
      <div className="group-chat-room-name">
        <button className="paper-action is-quiet group-chat-back" type="button" onClick={onBack} aria-label="返回选人和群聊列表">
          <Icon name="chevron" size={15} />
        </button>
        <div><h3 ref={heading} tabIndex={-1}>{demoRoomName(room)}</h3><p>{room.members.length} 位 AI 分身和你</p></div>
      </div>
      <div className="group-chat-room-members" aria-label="群成员">
        {room.members.map(({ id }) => <button key={id} className="group-chat-profile-button" type="button"
          aria-label={`查看${demoPeople[id].name}的分身资料`} aria-haspopup="dialog" onClick={() => setDetail(id)}>
          <Avatar id={id} />
        </button>)}
      </div>
    </header>
    <div className="group-chat-transcript group-chat-scroll" ref={transcript}
      onScroll={(event) => {
        const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 72;
      }}>
      {canChat ? <div role="log" aria-label="群聊记录" className="group-chat-messages">
        {room.messages.map(({ id, speaker, text, replyTo }) => {
          const reply = replyTo && room.messages[replyTo - 1];
          return <article key={id} className="group-chat-message" data-speaker={speaker === "user" ? "user" : "member"}>
            {speaker !== "user" && <button className="group-chat-profile-button" type="button"
              aria-label={`查看${demoPeople[speaker].name}的分身资料`} aria-haspopup="dialog" onClick={() => setDetail(speaker)}>
              <Avatar id={speaker} />
            </button>}
            <div className="group-chat-message-content">
              <p className="group-chat-message-name">{speaker === "user" ? "你" : <>{demoPeople[speaker].name}<span>AI 分身</span></>}</p>
              <div className="group-chat-bubble">
                {reply && <blockquote><strong>{reply.speaker === "user" ? "你" : demoPeople[reply.speaker].name}</strong> {reply.text}</blockquote>}
                <p>{text}</p>
              </div>
            </div>
          </article>;
        })}
      </div> : room.started ? <div className="group-chat-warmup" aria-labelledby={promptId}>
        <h4 id={promptId}>今天想从哪句聊起？</h4>
        <p>挑一句放进输入框，改成自己的话也行。</p>
        <div className="group-chat-openers">
          {demoRoomOpeners(room).map((text) => <button key={text} type="button" className="group-chat-opener"
            aria-pressed={draft === text} onClick={() => { setDraft(text); composer.current?.focus({ preventScroll: true }); }}>
            <span>{text}</span><Icon name="arrow" size={16} />
          </button>)}
        </div>
      </div> : <div className="group-chat-ready">
        <div className="group-chat-ready-avatars" aria-hidden="true">{room.members.map(({ id }) => <Avatar key={id} id={id} />)}</div>
        <h4>人齐了，等你开口</h4>
        <p>可以聊你在意的事，也可以从他们的经历问起。</p>
        <button type="button" className="paper-action group-chat-primary" onClick={onStart}>开始聊天<Icon name="arrow" size={16} /></button>
      </div>}
    </div>
    {room.started && <footer className="group-chat-dock">
      {canChat && <div className="group-chat-chat-controls">
        <p className="group-chat-feedback" role="status">{speaking ? <><span className="ink-loader" aria-hidden="true" />{demoPeople[speaking].name}正在组织语言…</> : "聊到这里，歇一会儿。"}</p>
        <div className="group-chat-chat-actions">
          <button type="button" className="paper-action is-quiet" aria-haspopup="dialog" onClick={() => setDetail("trace")}>
            <Icon name="trace" size={14} />执行记录
          </button>
          {speaking ? <button type="button" className="paper-action" onClick={onPause}><Icon name="pause" size={14} />暂停</button> :
            <button type="button" className="paper-action" onClick={onContinue}><Icon name="comment" size={14} />再聊几句</button>}
        </div>
      </div>}
      <form className="group-chat-composer" onSubmit={submit}>
        <textarea ref={composer} value={draft} maxLength={1000} rows={2} aria-label="群聊消息"
          placeholder={canChat ? "说点什么，或用 @称呼 点名…" : "也可以自己写一句开场…"}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }} />
        <button type="submit" className="paper-action group-chat-primary" disabled={!draft.trim()}>
          {canChat ? "发送" : "发送开场"}<Icon name="send" size={15} />
        </button>
      </form>
    </footer>}
    {member && <DetailDialog title={`${demoPeople[member.id].name} · AI 分身`} avatar={member.id} onClose={() => setDetail(undefined)}>
      <h4>当前设定</h4><p>{member.identity}</p>
      <h4>示例原文</h4><blockquote>{demoPeople[member.id].excerpt}</blockquote>
      <p className="group-chat-feedback">这段经历为小样虚构。</p>
    </DetailDialog>}
    {detail === "trace" && <DetailDialog title="执行记录" onClose={() => setDetail(undefined)}>
      {!room.attempts.length ? <p className="group-chat-feedback">还没有完成的尝试。</p> :
        <ol className="group-chat-attempts" reversed>
          {[...room.attempts].reverse().map(({ member, reason, outcome }, index) => <li key={room.attempts.length - index}>
            <div><strong>{demoPeople[member].name}</strong><span>{outcome}</span></div><p>{reason}</p>
          </li>)}
        </ol>}
    </DetailDialog>}
  </div>;
}

function DetailDialog({ title, avatar, onClose, children }: {
  title: string; avatar?: DemoPersonId; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog className="group-chat-detail paper-card" ref={dialog} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header>
      {avatar && <Avatar id={avatar} />}
      <h3 id={titleId}>{title}</h3>
      <button type="button" className="paper-action is-quiet" aria-label="关闭" onClick={onClose}><Icon name="close" /></button>
    </header>
    <div className="group-chat-detail-body">{children}</div>
  </dialog>;
}
