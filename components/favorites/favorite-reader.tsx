import type { ReactNode, RefObject } from "react";
import { ExperienceDetailContent } from "@/components/experiences/experience-detail";
import { FavoriteButton } from "@/components/favorites/favorite-button";
import { StudioReader, StudioReaderBack } from "@/components/favorites/studio-reader";
import { SafeMarkdown } from "@/components/ui/markdown";
import { experienceName, type Experience } from "@/lib/experiences";
import { favoriteExperienceBody, readFavoriteExperience, type FavoriteEntry } from "@/lib/favorites";
import { personSnapshotAvatar } from "@/lib/person-avatars";

export function FavoriteReader({ entry, original, headingRef, actions, notice, onBack, onRemove, singlePane }: {
  entry: FavoriteEntry;
  original?: Experience;
  headingRef: RefObject<HTMLHeadingElement | null>;
  actions?: ReactNode;
  notice?: string;
  onBack: () => void;
  onRemove: () => void;
  singlePane?: boolean;
}) {
  const isPerson = entry.kind === "person";
  // 只有原卡与已存版本一致时，才补入快照未记录的人物和处境信息。
  const matchingCard = original && original.title.trim().slice(0, 240) === entry.title &&
    favoriteExperienceBody(original).trim() === entry.body?.trim() ? original : undefined;
  const person = isPerson ? {
    name: matchingCard ? experienceName(matchingCard) : entry.attribution?.split(" · ")[0]?.trim() || "人物经历",
    portrait: personSnapshotAvatar(entry.portrait, entry.conversationId, entry.target.slice("person:".length)),
  } : undefined;
  const reading: ReturnType<typeof readFavoriteExperience> | undefined = isPerson
    ? matchingCard ?? readFavoriteExperience(entry) : undefined;
  const source = matchingCard?.personLabel || entry.exploration;
  const quote = entry.kind === "quote";

  return <div className="favorites-reader">
    {!singlePane && <StudioReaderBack onBack={onBack} />}
    <StudioReader label="收藏详情" person={person} singlePane={singlePane} onBack={onBack} actions={<>
      {actions}
      <FavoriteButton saved label="收藏" onToggle={onRemove} />
    </>}>
      <article className="experience-letter" data-category={entry.kind}>
        {notice && <p className="favorite-status" role="status">{notice}</p>}
        {reading ? <>
          <ExperienceDetailContent item={reading} headingRef={headingRef} compact={singlePane}
            headingLeading={source !== reading.title && <p className="revisit-person-note">{source}</p>} />
          {!matchingCard && reading.markdown && <div className="letter-markdown">
            <SafeMarkdown text={reading.markdown} tableClass="note-table" />
          </div>}
        </> : <>
          <header className="letter-heading">
            <p className="revisit-person-note">{source}{quote && ` · ${entry.title}`}</p>
            <h1 ref={headingRef} tabIndex={-1}>{quote ? "摘录" : entry.title}</h1>
          </header>
          {quote ? <blockquote className="favorite-reader-quote">{entry.text}</blockquote>
            : <div className="note-markdown letter-markdown"><SafeMarkdown text={entry.body ?? ""} tableClass="note-table" /></div>}
        </>}
        {entry.attribution && <p className="favorite-attribution">{entry.attribution}</p>}
      </article>
    </StudioReader>
  </div>;
}
