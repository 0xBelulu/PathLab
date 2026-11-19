"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { experienceName, type Experience, type ExperienceBlockRef, type ExperienceCollection, type ExperienceGender, type ExperienceGroup } from "@/lib/experiences";
import { CanvasExperimentCard, CanvasQuestionCard, type CanvasInteractionProps } from "./canvas-interactions";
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

function GroupCard({ group, items, position, onOpen }: { group: ExperienceGroup; items: Experience[]; position: number; onOpen: () => void }) {
  const previewId = useId();
  const phrases = group.title.split(/(?<=[，；。！？])(?=[^，；。！？])/u);
  const previews = items.slice(0, 2).map(({ id, nickname, personLabel, tags, title, summary }) => ({
    id, nickname,
    clue: [personLabel, ...(tags ?? []), title, summary]
      .find((text) => text && text !== group.title && text !== nickname) ?? title,
  }));
  return <button className="postcard group-postcard" type="button" id={"category-" + group.id}
    data-paper={position % 3} data-tilt={position % 4 === 3 ? "left" : undefined}
    aria-label={group.title + "，" + items.length + " 位"} aria-describedby={previews.length ? previewId : undefined} onClick={onOpen}>
    <span className="group-card-body">
      <span className="group-card-preview-slot">
        <span className="group-card-portraits" aria-hidden="true">
          {items.map((item) => <Portrait key={item.id} item={item} className="group-card-portrait" />)}
        </span>
        {!!previews.length && <>
          <span className="group-card-preview" aria-hidden="true">
            {previews.map(({ id, nickname, clue }) => <span className="group-card-preview-row" key={id}>
              {nickname && <strong>{nickname}</strong>}
              <span>{clue}</span>
            </span>)}
          </span>
          <span id={previewId} hidden>{previews.map(({ nickname, clue }) => nickname ? `${nickname}，${clue}` : clue).join("。")}</span>
        </>}
      </span>
      <span className="group-card-title">{phrases.map((phrase, index) => <span key={index}>{phrase}</span>)}</span>
    </span>
    <span className="postcard-footer">
      <span className="group-card-count">{items.length} 位</span>
      <span className="group-card-link">看看谁走过 <Icon name="arrow" size={17} /></span>
    </span>
  </button>;
}

function PersonCard({ item, onOpen }: { item: Experience; onOpen: () => void }) {
  const name = experienceName(item);
  return <button className="postcard person-postcard" type="button" id={"person-" + item.id}
    aria-label={"阅读" + name + "的经历" + (item.personLabel ? "，" + item.personLabel : "")} onClick={onOpen}>
    <span className="person-postcard-content">
      <span className="person-postcard-front">
        <Portrait item={item} className="person-postcard-avatar" />
        <strong className="person-postcard-name">{name}</strong>
        {item.nickname && item.personLabel && <span className="person-postcard-label">{item.personLabel}</span>}
        {!!item.tags?.length && <span className="person-postcard-tags">{item.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>}
      </span>
      <span className="person-postcard-preview">
        <span className="person-preview-byline">
          <Portrait item={item} className="person-preview-avatar" />
          <span>{name}{item.nickname && item.personLabel && <small>{item.personLabel}</small>}</span>
        </span>
        <span className="person-postcard-summary">{item.summary}</span>
      </span>
    </span>
    <span className="postcard-footer">读这段经历 <Icon name="arrow" size={17} /></span>
  </button>;
}

function BackButton({ onBack, children }: { onBack: () => void; children: React.ReactNode }) {
  return <button className="text-button" type="button" onClick={onBack}>
    <span className="back-arrow"><Icon name="arrow" size={16} /></span>{children}
  </button>;
}

function GroupPage({ group, items, headingRef, onBack, onRead }: {
  group: ExperienceGroup; items: Experience[]; headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void; onRead: (id: string) => void;
}) {
  return <div className="people-desk group-page">
    <nav className="group-page-nav"><BackButton onBack={onBack}>返回类别卡片</BackButton></nav>
    <header className="people-heading"><h1 tabIndex={-1} ref={headingRef}>{group.title}</h1></header>
    <div className="people-shelf-label">
      <span>{items.length} 位当事人</span>
      <span>昵称为代称，头像为插画</span>
    </div>
    <div className="postcard-grid">
      {items.map((item) => <PersonCard key={item.id} item={item} onOpen={() => onRead(item.id)} />)}
    </div>
  </div>;
}

function ExperienceDetail({ item, onBack, headingRef }: {
  item: Experience; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  return <article className="experience-letter">
    <nav className="letter-nav"><BackButton onBack={onBack}>返回人物卡片</BackButton>
      <a href={item.source.url} target="_blank" rel="noreferrer">知乎原文 <Icon name="external" size={13} /></a></nav>
    <header className="letter-heading">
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

export function ExperienceGallery({
  collection, running, failed, canInteract, waitingQuestion, questionJump, activeInteraction, interactionError, submitting, onSubmit, onSkip,
}: {
  collection: ExperienceCollection; running: boolean; failed: boolean; canInteract: boolean;
  waitingQuestion?: string; questionJump: number; activeInteraction?: string; interactionError: string; submitting: boolean;
  onSubmit: CanvasInteractionProps["onSubmit"]; onSkip: () => void;
}) {
  const [groupId, setGroupId] = useState<string>();
  const [personId, setPersonId] = useState<string>();
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | undefined>(undefined);
  const positions = useRef(new Map<string, number>());
  const groups = collection.groups ?? [];
  const questions = collection.questions ?? [];
  const experiments = collection.experiments ?? [];
  const hasInteractions = questions.length > 0 || experiments.length > 0;
  const group = groups.find(({ id }) => id === groupId);
  const person = collection.items.find((item) => item.id === personId && item.groupId === group?.id);
  const page = person ? "person-" + person.id : group ? "category-" + group.id : "categories";
  const lastPage = useRef(page);
  const lastQuestionJump = useRef(questionJump);

  useLayoutEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    const container = scrollRef.current;
    if (!container) return;
    container.scrollTop = positions.current.get(page) ?? 0;
    const trigger = returnFocus.current && document.getElementById(returnFocus.current);
    (trigger || headingRef.current)?.focus({ preventScroll: true });
    returnFocus.current = undefined;
  }, [page]);

  useLayoutEffect(() => {
    if (!waitingQuestion || questionJump === lastQuestionJump.current) return;
    if (page !== "categories") {
      setPersonId(undefined);
      setGroupId(undefined);
      return;
    }
    lastQuestionJump.current = questionJump;
    document.getElementById("canvas-question-" + waitingQuestion)?.focus();
  }, [page, questionJump, waitingQuestion]);

  function interactionProps(id: string): CanvasInteractionProps {
    return {
      disabled: !canInteract || Boolean(waitingQuestion && waitingQuestion !== id),
      submitting: submitting && activeInteraction === id, error: activeInteraction === id ? interactionError : "", onSubmit,
    };
  }

  function rememberPosition() {
    positions.current.set(page, scrollRef.current?.scrollTop ?? 0);
  }

  const rows = collection.layout?.rows ?? [];
  const assigned = new Set(rows.flatMap((row) => "full" in row ? [row.full] : row.columns.flat()));
  const blocks = new Map<ExperienceBlockRef | "paths", ReactNode>();
  const defaultCards: ReactNode[] = [], defaultPaths: ReactNode[] = [], defaultExperiments: ReactNode[] = [];
  for (const question of questions) {
    const ref = `question:${question.id}` as const;
    const card = <CanvasQuestionCard key={ref} question={question} {...interactionProps(question.id)}
      onSkip={waitingQuestion === question.id ? onSkip : undefined} />;
    blocks.set(ref, card);
    if (!assigned.has(ref)) defaultCards.push(card);
  }
  groups.forEach((category, index) => {
    const ref = `path:${category.id}` as const;
    const card = <GroupCard key={ref} group={category} position={index}
      items={collection.items.filter(({ groupId }) => groupId === category.id)}
      onOpen={() => {
        rememberPosition();
        positions.current.delete("category-" + category.id);
        setPersonId(undefined);
        setGroupId(category.id);
      }} />;
    blocks.set(ref, card);
    if (!assigned.has(ref)) defaultPaths.push(card);
  });
  for (const experiment of experiments) {
    const ref = `experiment:${experiment.id}` as const;
    const card = <CanvasExperimentCard key={ref + "/" + experiment.version} experiment={experiment} {...interactionProps(experiment.id)} />;
    blocks.set(ref, card);
    if (!assigned.has(ref)) defaultExperiments.push(card);
  }
  if (assigned.has("paths") && defaultPaths.length) {
    blocks.set("paths", <section key="paths" className="postcard-grid canvas-path-group" aria-label="他们走过的路">{defaultPaths}</section>);
  } else defaultCards.push(...defaultPaths);

  const showSkeleton = running && !groups.length && !hasInteractions;
  const firstPathRow = rows.findIndex((row) => "columns" in row && row.columns.flat().some(
    (ref) => (ref === "paths" || ref.startsWith("path:")) && blocks.has(ref),
  ));
  const showDefaultPathLabel = firstPathRow < 0 && (groups.length > 0 || !hasInteractions);
  const pathLabel = <header className="people-shelf-label canvas-shelf-label">
    <h2>他们走过的路</h2>
    <span role="status">{running ? <><span className="people-search-dot" />正在寻找</>
      : groups.length ? "整理自知乎" : failed ? "寻找暂未完成" : "暂未找到合适的亲历"}</span>
  </header>;
  const arranged = rows.map((row, index) => {
    if ("full" in row) return blocks.get(row.full);
    const columns = row.columns.map((column) => column.map((ref) => blocks.get(ref)).filter(Boolean)).filter((column) => column.length);
    return columns.length > 0 && <div key={index}>
      {index === firstPathRow && pathLabel}
      <div className="canvas-layout-row" data-columns={columns.length}>
        {columns.map((column, index) => <div className="canvas-layout-column" key={index}>{column}</div>)}
      </div>
    </div>;
  });

  return <section className="people-workspace" ref={scrollRef} aria-label="探索画布">
    {person ? <ExperienceDetail item={person} headingRef={headingRef} onBack={() => {
      returnFocus.current = "person-" + person.id;
      setPersonId(undefined);
    }} /> : group ? <GroupPage group={group} items={collection.items.filter((item) => item.groupId === group.id)}
      headingRef={headingRef} onBack={() => {
        returnFocus.current = "category-" + group.id;
        setGroupId(undefined);
      }} onRead={(id) => {
        rememberPosition();
        positions.current.delete("person-" + id);
        setPersonId(id);
      }} /> : null}
    <div className="people-desk" hidden={page !== "categories"}>
      <header className="people-heading">
        <h1 tabIndex={-1} ref={page === "categories" ? headingRef : undefined}>探索画布</h1>
        <details className="people-query"><summary><Icon name="search" size={15} />从你的问题出发</summary><p>{collection.query}</p></details>
      </header>
      <div className="canvas-board">
        {arranged}
        {(showDefaultPathLabel || defaultCards.length > 0 || showSkeleton) && <div>
          {showDefaultPathLabel && pathLabel}
          {(defaultCards.length > 0 || showSkeleton) && <div className="postcard-grid canvas-card-grid">
            {defaultCards}
            {showSkeleton && [0, 1, 2].map((index) => <div className="group-placeholder" key={index} aria-hidden="true"><span /><span /></div>)}
          </div>}
        </div>}
        {defaultExperiments}
      </div>
      {!hasInteractions && !running && !groups.length && <div className="people-empty"><Icon name="search" size={30} />
        <h2>{failed ? "这次寻找还没完成" : "还没有找到值得递给你的经历"}</h2>
        <p>{failed ? "已保存检索进度，可以在对话中继续尝试。" : "可以补充一个具体条件，或换个说法再找找。"}</p>
      </div>}
    </div>
  </section>;
}
