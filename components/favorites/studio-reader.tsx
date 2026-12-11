import Image from "next/image";
import type { ReactNode, RefObject } from "react";
import { BackButton } from "@/components/experiences/experience-cards";

export function StudioReaderBack({ onBack }: { onBack: () => void }) {
  return <div className="revisit-reader-bar"><BackButton onBack={onBack}>返回列表</BackButton></div>;
}

export function StudioReader({ label, id, person, paper, phases, actions, split, singlePane, scrollRef, footer, children }: {
  label: string;
  id?: string;
  person?: { name: string; portrait: string };
  paper?: string;
  phases?: ReactNode;
  actions?: ReactNode;
  split?: boolean;
  singlePane?: boolean;
  scrollRef?: RefObject<HTMLDivElement | null>;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return <section className={`revisit-reader paper-tone ${split ? "revisit-preview-window" : "revisit-reader-letter"}`}
    id={id} aria-label={label} data-paper={paper ?? "sage"} data-single-pane={singlePane || undefined}>
    {(person || phases || actions) && <header className="revisit-preview-head">
      {person && <div className="revisit-preview-person">
        <Image className="letter-avatar" src={person.portrait} alt="" unoptimized draggable={false} width={128} height={128} />
        <p className="letter-nickname" title={person.name}>{person.name}</p>
      </div>}
      {phases}
      {actions && <div className="revisit-preview-actions">{actions}</div>}
    </header>}
    <div className="revisit-preview-scroll" ref={scrollRef} tabIndex={split || singlePane ? 0 : undefined}
      aria-label={split ? "预览正文" : singlePane ? "阅读正文" : undefined}>
      {children}
      {singlePane && footer}
    </div>
    {!singlePane && footer}
  </section>;
}
