"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { experienceName, type Experience, type ExperienceCollection, type ExperienceGender } from "@/lib/experiences";
import { Icon } from "./icons";

export function experienceAvatar(sourceRef: string, gender?: ExperienceGender) {
  if (gender === "female") return "/avatars/line-bob.png";
  if (gender !== "male") return "/avatars/line-neutral.svg";
  let hash = 2166136261;
  for (const character of sourceRef) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  return `/avatars/${["line-glasses", "line-waves"][hash % 2]}.png`;
}

function Portrait({ item, className }: { item: Experience; className: string }) {
  return <img className={className} src={experienceAvatar(item.source.ref, item.gender)} alt="" aria-hidden="true"
    loading="lazy" decoding="async" draggable={false} width={128} height={128} />;
}

function PersonCard({ item, index, preview, onPreview, onOpen }: {
  item: Experience; index: number; preview: boolean; onPreview: (active: boolean) => void; onOpen: () => void;
}) {
  const pointer = useRef("mouse");
  const touchArmed = useRef(false);
  const label = experienceName(item);
  const description = item.nickname ? item.personLabel : undefined;
  const previewId = `person-preview-${item.id}`;
  return <button className="person-postcard" type="button" data-preview={preview}
    onPointerDown={(event) => { pointer.current = event.pointerType; }}
    onPointerEnter={(event) => { if (event.pointerType !== "touch") onPreview(true); }}
    onPointerLeave={(event) => {
      if (event.pointerType !== "touch" && !event.currentTarget.matches(":focus-visible")) onPreview(false);
    }}
    onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) onPreview(true); }}
    onBlur={() => { touchArmed.current = false; onPreview(false); }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && preview) {
        event.stopPropagation(); touchArmed.current = false; onPreview(false);
      }
    }}
    onClick={(event) => {
      if (event.detail > 0 && pointer.current === "touch" && (!touchArmed.current || !preview)) {
        touchArmed.current = true; onPreview(true); return;
      }
      touchArmed.current = false;
      onOpen();
    }}
    id={`person-card-${item.id}`} aria-label={`阅读经历：${label}${description ? `，${description}` : ""}`}
    aria-expanded={preview} aria-controls={previewId} aria-describedby={preview ? previewId : undefined}
    style={{ "--card-order": index } as CSSProperties}>
    <span className="postcard-top"><span className="postcard-series">FIELD NOTES</span>
      <span className="postcard-number">{String(index + 1).padStart(2, "0")}</span></span>
    <span className="postcard-content">
      <span className="postcard-front" aria-hidden={preview}>
        <span className="postcard-portrait"><Portrait item={item} className="postcard-avatar" /></span>
        <span className="postcard-title">{label}</span>
        {description && <span className="postcard-description">{description}</span>}
        {Boolean(item.tags?.length) && <span className="postcard-tags">{item.tags!.slice(0, 3).map((tag, tagIndex) => <span key={tagIndex}>{tag}</span>)}</span>}
      </span>
      <span className="postcard-preview" aria-hidden={!preview}>
        <span className="postcard-preview-person"><Portrait item={item} className="postcard-avatar-small" /><span>{label}
          {description && <small>{description}</small>}</span></span>
        <span className="postcard-preview-mark" aria-hidden="true">这一段经历</span>
        <span className="postcard-summary" id={previewId}>{item.summary}</span>
      </span>
    </span>
    <span className="postcard-bottom"><span>{preview ? "读完整经历" : "读这段经历"}</span><Icon name="arrow" size={18} /></span>
  </button>;
}

function ExperienceDetail({ item, onBack, headingRef }: {
  item: Experience; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  return <article className="experience-letter">
    <nav className="letter-nav"><button className="text-button" type="button" onClick={onBack}>
      <span className="back-arrow"><Icon name="arrow" size={16} /></span>返回人物卡片
    </button><a href={item.source.url} target="_blank" rel="noreferrer">知乎原文 <Icon name="external" size={13} /></a></nav>
    <header className="letter-heading">
      <p className="letter-kicker">ONE PERSON, ONE EXPERIENCE</p>
      <div className="letter-person"><Portrait item={item} className="letter-avatar" />
        <div>{item.nickname && <p className="letter-nickname">{item.nickname}<span>阅读昵称</span></p>}
          {item.nickname && item.personLabel && <p className="letter-person-description">{item.personLabel}</p>}
          <p className="letter-author">原文作者：{item.source.author || "知乎分享者"}
            {item.identity && <span>{item.identity}</span>}</p></div></div>
      <h1 tabIndex={-1} ref={headingRef}>{item.title}</h1>
      <p className="letter-intro">{item.summary}</p>
    </header>
    <aside className="letter-relevance"><span>为什么找到这段经历</span><p>{item.relevance}</p></aside>
    <div className="letter-body">{item.sections.map((section, index) => <section key={index}>
      <span className="letter-section-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <h2>{section.heading}</h2><p>{section.text}</p>
    </section>)}</div>
    <footer className="letter-source">
      <p>整理自知乎分享，内容以来源实际交代的经历为限。</p>
      <a href={item.source.url} target="_blank" rel="noreferrer">{item.source.title} <Icon name="external" size={13} /></a>
      <details><summary>查看来源摘录</summary><p>{item.source.excerpt}</p></details>
    </footer>
  </article>;
}

export function ExperienceGallery({ collection, running, failed }: {
  collection: ExperienceCollection; running: boolean; failed: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [previewId, setPreviewId] = useState<string>();
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnId = useRef<string | undefined>(undefined);
  const shelfScroll = useRef(0);
  const selected = collection.items.find(({ id }) => id === selectedId);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: selected ? 0 : shelfScroll.current });
    if (selected) headingRef.current?.focus({ preventScroll: true });
    else if (returnId.current) document.getElementById(`person-card-${returnId.current}`)?.focus({ preventScroll: true });
  }, [selected?.id]);

  return <section className="people-workspace" ref={scrollRef} aria-label="人物经历">
    {selected ? <ExperienceDetail item={selected} headingRef={headingRef} onBack={() => {
      returnId.current = selected.id;
      setSelectedId(undefined);
    }} /> : <div className="people-desk">
      <header className="people-heading">
        <p className="people-kicker">LIVES, BEFORE ADVICE</p>
        <h1>你可能想了解<span className="people-heading-colon">：</span></h1>
        <p className="people-subtitle">一些走过相似处境的人，和他们真实发生过的后来。</p>
        <details className="people-query"><summary><Icon name="search" size={13} />从你的问题出发<span>展开</span></summary><p>{collection.query}</p></details>
      </header>
      <div className="people-shelf-label"><span>寄给此刻的你</span><span className="people-shelf-meta"><span className="people-avatar-note">昵称为代称，头像为插画</span><span role="status">
        {running ? <><span className="people-search-dot" />正在寻找{collection.items.length ? ` · 已找到 ${collection.items.length} 段` : ""}</>
          : collection.items.length ? `${collection.items.length} 段经历 · 整理自知乎` : failed ? "寻找暂未完成" : "暂未找到合适的亲历"}
      </span></span></div>
      <div className="postcard-grid">{collection.items.map((item, index) => <PersonCard key={item.id} item={item}
        index={index} preview={previewId === item.id}
        onPreview={(active) => setPreviewId((current) => active ? item.id : current === item.id ? undefined : current)}
        onOpen={() => {
          shelfScroll.current = scrollRef.current?.scrollTop ?? 0;
          setPreviewId(undefined);
          setSelectedId(item.id);
        }} />)}
        {running && !collection.items.length && [0, 1, 2].map((index) => <div className="postcard-placeholder" key={index} aria-hidden="true">
          <span className="postcard-number">FIELD NOTES / …</span><span className="placeholder-line" /><span className="placeholder-line" /><span className="placeholder-line" />
          <p>{["正在寻找有相似处境的人", "读一读他们真正经历了什么", "把值得看的经历带回来"][index]}</p>
        </div>)}
      </div>
      {!running && !collection.items.length && <div className="people-empty"><Icon name="search" size={30} />
        <h2>{failed ? "这次寻找还没完成" : "还没有找到值得递给你的经历"}</h2>
        <p>{failed ? "已保存检索进度，可以在对话中继续尝试。" : "可以补充一个具体条件，或换个说法再找找。"}</p>
      </div>}
      {collection.items.length > 0 && <p className="people-footnote"><span className="people-hover-hint">悬浮或聚焦名片，先读一小段；点开，慢慢看完整经历。</span><span className="people-touch-hint">轻触名片先读摘要，再点一次阅读完整经历。</span></p>}
    </div>}
  </section>;
}
