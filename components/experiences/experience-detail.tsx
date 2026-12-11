"use client";

import type { ReactNode } from "react";
import { consultationSourceUrl } from "@/lib/consultation";
import type { Experience, ExperienceGroup, ExperienceRole } from "@/lib/experiences";
import { safeLink } from "@/lib/client/safe-link";
import { Disclosure } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";
import { SafeMarkdown } from "@/components/ui/markdown";
import { BackButton, PersonCard, Portrait, draftPersonKey, type DraftPerson } from "@/components/experiences/experience-cards";
import type { ExperiencePage } from "@/lib/client/experience-view";

function personContextLine(personLabel?: string, identity?: string) {
  const label = personLabel?.trim() ?? "";
  const background = identity?.trim() ?? "";
  if (!label) return background;
  if (!background) return label;
  if (label.includes(background)) return label;
  if (background.includes(label)) return background;
  return `${label} · ${background}`;
}

const experienceStageLabels = { mirror: "当时的经历", solution: "后来的经历" };

function roleKickerLabel(role?: ExperienceRole) {
  if (role === "mirror") return `相似处境 · ${experienceStageLabels.mirror}`;
  if (role === "solution") return experienceStageLabels.solution;
  if (role === "general") return "同路经历";
  return undefined;
}

export function GroupPage({ group, items, draftPeople, pairs, headingRef, onBack, onRead, idPrefix, favoritesEnabled,
  navigationDisabled, highlighted }: {
  group: ExperienceGroup; items: Experience[]; draftPeople?: DraftPerson[]; headingRef: React.RefObject<HTMLHeadingElement | null>;
  pairs: ReadonlyMap<string, Experience>;
  onBack: () => void; onRead: (id: string) => void; idPrefix?: string;
  favoritesEnabled?: boolean;
  navigationDisabled?: (page: ExperiencePage) => boolean; highlighted?: ExperiencePage;
}) {
  return <div className="people-desk group-page">
    <nav className="group-page-nav"><BackButton onBack={onBack} disabled={navigationDisabled?.("overview")}
      highlighted={highlighted === "overview"}>返回类别卡片</BackButton></nav>
    <header className="people-heading"><h1 tabIndex={-1} ref={headingRef}>{group.title}</h1></header>
    <div className="people-shelf-label">
      <span>{items.length} 位当事人</span>
      <span>昵称为代称，头像为插画</span>
    </div>
    <div className="postcard-grid">
      {[
        ...items.map((item) => <PersonCard key={item.id} item={item} role={group.role} paired={pairs.has(item.id)} idPrefix={idPrefix}
          navigationDisabled={navigationDisabled?.(`person:${item.id}`)} highlighted={highlighted === `person:${item.id}`}
          favoritesEnabled={favoritesEnabled} onOpen={() => onRead(item.id)} />),
        ...(draftPeople ?? []).map((item) => <PersonCard key={draftPersonKey(item)} item={item} role={group.role} />),
      ]}
    </div>
  </div>;
}

export function ExperienceDetailContent({ item, headingRef, headingLeading, titleFirst, hasPair, children }: {
  item: Pick<Experience, "title" | "summary" | "sections"> & Partial<Pick<Experience, "relevance">>;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  headingLeading?: ReactNode; titleFirst?: boolean; hasPair?: boolean; children?: ReactNode;
}) {
  return <>
    <header className="letter-heading">
      {!titleFirst && headingLeading}
      <h1 tabIndex={-1} ref={headingRef}>{item.title}</h1>
      {item.summary && <p className="letter-intro">{item.summary}</p>}
      {titleFirst && headingLeading}
    </header>
    {(item.relevance || children) && <div className={hasPair ? "letter-notes has-pair" : "letter-notes"}>
      {item.relevance && <aside className="letter-relevance"><span>为什么找到这段经历</span><p>{item.relevance}</p></aside>}
      {children}
    </div>}
    {item.sections.length > 0 && <>
      <div className="letter-sections-divider" aria-hidden="true"><span>经历脉络</span></div>
      <div className="letter-body" data-single={item.sections.length === 1 || undefined}>{item.sections.map((section, index) => <section key={index}>
        <span className="letter-section-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
        <h2>{section.heading}</h2>
        <div className="letter-markdown"><SafeMarkdown text={section.text} tableClass="note-table" /></div>
      </section>)}</div>
    </>}
  </>;
}

export function ExperienceAuthorFooter({ item, opening, openError, onOpenExploration, onConsult, highlightConsult }: {
  item: Experience;
  opening: boolean;
  openError: string;
  onOpenExploration: () => void;
  onConsult?: () => void;
  highlightConsult?: boolean;
}) {
  const sourceHref = safeLink(item.source.url);
  const author = item.source.author || "知乎分享者";
  return <footer className="revisit-author-foot" aria-label="原文作者与延伸入口">
    <div className="revisit-author-main">
      <div className="revisit-author-meta">
        <span className="revisit-author-label">原文作者</span>
        {sourceHref ? <a className="revisit-author-name is-link" href={sourceHref} target="_blank" rel="noreferrer"
          title={item.source.title ? `前往知乎查看 ${author} 的原分享：${item.source.title}` : `前往知乎查看 ${author} 的原分享`}>
          <span>{author}</span>
          <Icon name="external" size={13} />
        </a> : <strong className="revisit-author-name">{author}</strong>}
      </div>
      <div className="revisit-reach-actions">
        {onConsult && <button type="button" className="paper-action is-primary revisit-consult-action" aria-haspopup="dialog" onClick={onConsult}
          data-tutorial-highlight={highlightConsult ? "target" : undefined}>
          <Icon name="edit" size={14} /><span>写消息给作者</span>
        </button>}
        <button type="button" className="revisit-reach-action" disabled={opening} onClick={onOpenExploration}>
          <Icon name="compass" size={15} />
          <span>{opening ? "正在打开…" : "回到原探索"}</span>
          <Icon name="arrow" size={14} className="arrow-nudge" />
        </button>
        {sourceHref && <a className="revisit-reach-action is-toned" href={sourceHref} target="_blank" rel="noreferrer"
          title={item.source.title || undefined}>
          <Icon name="external" size={15} />
          <span>查看知乎原文</span>
          <Icon name="arrow" size={14} className="arrow-nudge" />
        </a>}
      </div>
    </div>
    {openError && <p className="favorite-status revisit-reach-error" role="status">{openError}</p>}
  </footer>;
}

export function ExperienceDetail({ item, role, groupTitle, pairedPerson, onReadPair, onBack, headingRef, favoritesEnabled, saveAction, onConsult, backDisabled,
  highlightBack, highlightPair, compact }: {
  item: Experience; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
  role?: ExperienceRole; groupTitle?: string; pairedPerson?: Experience; onReadPair?: () => void;
  favoritesEnabled?: boolean;
  saveAction?: ReactNode; onConsult?: () => void; backDisabled?: boolean; highlightBack?: boolean; highlightPair?: boolean;
  compact?: boolean;
}) {
  // 与搜索预览一致过滤非 http(s)/带凭证的链接；离线本机记录可被改写。
  const sourceHref = safeLink(item.source.url);
  const author = item.source.author || "知乎分享者";
  const excerpt = item.source.excerpt?.trim() ?? "";
  const canConsult = Boolean(onConsult && item.source.author?.trim() && consultationSourceUrl(item.source.url));
  const roleLabel = roleKickerLabel(role);
  const context = personContextLine(item.nickname ? item.personLabel : undefined, item.identity);
  const pairStageLabel = experienceStageLabels[role === "mirror" ? "solution" : "mirror"];
  const pairActionLabel = role === "mirror" ? "继续读" : "回看";
  return <article className="experience-letter" data-role={role} data-compact-reader={compact || undefined}
    data-favorite-quote={favoritesEnabled ? `person:${item.id}` : undefined}>
    <nav className="letter-nav">
      <BackButton onBack={onBack} disabled={backDisabled} highlighted={highlightBack}>返回人物卡片</BackButton>
      {(canConsult || saveAction) && <div className="letter-nav-actions">
        {canConsult && <button type="button" className="paper-action is-primary letter-consult-action"
          aria-haspopup="dialog" aria-label="写消息给作者" onClick={onConsult}>
          <Icon name="edit" size={14} /><span>{compact ? "写信" : "写消息给作者"}</span>
        </button>}
        {saveAction}
      </div>}
    </nav>
    <ExperienceDetailContent item={item} headingRef={headingRef} titleFirst={compact} hasPair={Boolean(pairedPerson)} headingLeading={<>
      {(roleLabel || groupTitle) && <div className="letter-folio">
        {roleLabel && <span className="letter-role-kicker">{roleLabel}</span>}
        {groupTitle && <span className="letter-group-crumb">类别：{groupTitle}</span>}
      </div>}
      <div className="letter-person">
        <Portrait item={item} className="letter-avatar" />
        <div className="letter-person-meta">
          {item.nickname && <p className="letter-nickname">{item.nickname}<span className="letter-alias">阅读代称</span></p>}
          {context && <p className="letter-person-description">{context}</p>}
          {!!item.tags?.length && <div className="letter-tags" aria-label="事实标签">
            {item.tags.map((tag) => <span key={tag}>{tag}</span>)}
          </div>}
          <p className="letter-author">原文作者：{author}</p>
        </div>
      </div>
    </>}>
      {pairedPerson && <button type="button" className="letter-pair" data-role={role} onClick={onReadPair} disabled={!onReadPair}
        data-tutorial-highlight={highlightPair ? "target" : undefined}
        aria-label={`${pairActionLabel}${pairStageLabel}：${pairedPerson.title}`}>
        <span className="letter-pair-tape" aria-hidden="true" />
        <span className="letter-pair-head">
          <span className="letter-pair-kicker"><i aria-hidden="true" />{pairStageLabel}</span>
          <span className="letter-pair-link">{pairActionLabel} <Icon name="arrow" size={14} className="arrow-nudge" /></span>
        </span>
        <strong className="letter-pair-title">{pairedPerson.title}</strong>
        <span className="letter-pair-summary">{pairedPerson.summary}</span>
      </button>}
    </ExperienceDetailContent>
    <footer className="letter-source" aria-label="来源与摘录">
      <div className="letter-source-head">
        <div className="letter-source-meta">
          <p className="letter-source-note"><Icon name="document" size={13} /><span>整理自知乎分享，内容以来源实际交代的经历为限。</span></p>
          <div className="letter-source-title">
            {sourceHref ? <a className="letter-source-link" href={sourceHref} target="_blank" rel="noreferrer">{item.source.title} <Icon name="external" size={13} /></a>
              : <span>{item.source.title}</span>}
          </div>
          <p className="letter-source-author">原文作者：{author}</p>
        </div>
        {canConsult && <div className="letter-source-actions">
          <button type="button" className="paper-action is-primary letter-consult-action"
            aria-haspopup="dialog" onClick={onConsult}>
            <Icon name="edit" size={14} /><span>写消息给作者</span>
          </button>
        </div>}
      </div>
      {excerpt && <div className="letter-excerpt">
        <Disclosure toggleClassName="letter-excerpt-toggle" label={<>
          <span>查看来源摘录</span>
          <span className="letter-excerpt-meta">（约 {Array.from(excerpt).length} 字）</span>
        </>}>
          <div className="letter-excerpt-body"><p>{excerpt}</p></div>
        </Disclosure>
      </div>}
    </footer>
  </article>;
}
