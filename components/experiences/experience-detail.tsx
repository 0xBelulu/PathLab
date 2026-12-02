"use client";

import type { ReactNode } from "react";
import { experienceName, type Experience, type ExperienceGroup, type ExperienceRole } from "@/lib/experiences";
import { safeLink } from "@/lib/client/safe-link";
import { Icon } from "@/components/ui/icons";
import { BackButton, PersonCard, Portrait, draftPersonKey, type DraftPerson } from "@/components/experiences/experience-cards";
import type { ExperiencePage } from "@/lib/client/experience-view";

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

export function ExperienceDetail({ item, role, pairedPerson, onReadPair, onBack, headingRef, favoritesEnabled, saveAction, backDisabled, highlightBack,
  highlightPair, revisit }: {
  item: Experience; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
  role?: ExperienceRole; pairedPerson?: Experience; onReadPair?: () => void;
  favoritesEnabled?: boolean;
  saveAction?: ReactNode; backDisabled?: boolean; highlightBack?: boolean; highlightPair?: boolean;
  revisit?: { backLabel?: string; phases?: ReactNode; openExploration: ReactNode };
}) {
  // 与搜索预览一致过滤非 http(s)/带凭证的链接；离线本机记录可被改写。
  const sourceHref = safeLink(item.source.url);
  const pairActionLabel = pairedPerson && (role === "mirror"
    ? `看看 ${experienceName(pairedPerson)} 是怎么走出来的`
    : `回看 ${experienceName(pairedPerson)} 当时的处境`);
  const backLabel = revisit ? revisit.backLabel : "返回人物卡片";
  return <article className="experience-letter" data-favorite-quote={favoritesEnabled ? `person:${item.id}` : undefined}>
    {(backLabel || saveAction) && <nav className="letter-nav">
      {backLabel && <BackButton onBack={onBack} disabled={backDisabled} highlighted={highlightBack}>{backLabel}</BackButton>}
      {saveAction}
    </nav>}
    <header className="letter-heading">
      <div className="letter-person"><Portrait item={item} className="letter-avatar" />
        <div>{item.nickname && <p className="letter-nickname">{item.nickname}<span>阅读昵称</span></p>}
          {item.nickname && item.personLabel && <p className="letter-person-description">{item.personLabel}</p>}
          <p className="letter-author">原文作者：{item.source.author || "知乎分享者"}
            {item.identity && <span>{item.identity}</span>}</p></div></div>
      {revisit?.phases}
      <h1 tabIndex={-1} ref={headingRef}>{item.title}</h1>
      <p className="letter-intro">{item.summary}</p>
    </header>
    <div className={pairedPerson ? "letter-notes has-pair" : "letter-notes"}>
      <aside className="letter-relevance"><span>为什么找到这段经历</span><p>{item.relevance}</p></aside>
      {pairedPerson && <button type="button" className="letter-pair" data-role={role} onClick={onReadPair} disabled={!onReadPair}
        data-tutorial-highlight={highlightPair ? "target" : undefined}
        aria-label={`${role === "mirror" ? "后来走出来了" : "早先的处境"}：${pairedPerson.title}，${pairActionLabel}`}>
        <span className="letter-pair-tape" aria-hidden="true" />
        <span className="letter-pair-head">
          <span className="letter-pair-kicker"><i aria-hidden="true" />{role === "mirror" ? "后来走出来了" : "早先的处境"}</span>
          <span className="letter-pair-link">{pairActionLabel} <Icon name="arrow" size={14} className="arrow-nudge" /></span>
        </span>
        <strong className="letter-pair-title">{pairedPerson.title}</strong>
        <span className="letter-pair-summary">{pairedPerson.summary}</span>
      </button>}
    </div>
    <div className="letter-body">{item.sections.map((section, index) => <section key={index}>
      <span className="letter-section-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <h2>{section.heading}</h2><p>{section.text}</p>
    </section>)}</div>
    <footer className="letter-source">
      <p>整理自知乎分享，内容以来源实际交代的经历为限。</p>
      {revisit ? <div className="letter-source-actions">
        {revisit.openExploration}
        {sourceHref && <a href={sourceHref} target="_blank" rel="noreferrer">查看知乎原文 <Icon name="external" size={13} /></a>}
      </div> : sourceHref ? <a href={sourceHref} target="_blank" rel="noreferrer">{item.source.title} <Icon name="external" size={13} /></a>
        : <span>{item.source.title}</span>}
      <details><summary>查看来源摘录</summary><p>{item.source.excerpt}</p></details>
    </footer>
  </article>;
}
