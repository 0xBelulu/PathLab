import type { ReactNode } from 'react';
import s from './chapter.module.css';

export const featureChapters = {
  explore: { id: 'questions', number: '01', name: '探索' },
  letter: { id: 'letter', number: '02', name: '写信' },
  groupChat: { id: 'group-chat', number: '03', name: '分身群聊' },
  next: { id: 'next-stop', number: '04', name: '下一站' },
} as const;

export default function FeatureChapter({ feature, className, contents, children }: {
  feature: keyof typeof featureChapters;
  className?: string;
  contents?: readonly { id: string; label: string }[];
  children: ReactNode;
}) {
  const { id, number, name } = featureChapters[feature];
  const titleId = `${id}-chapter-title`;

  return (
    <section id={id} className={className ? `${s.featureChapter} ${className}` : s.featureChapter} aria-labelledby={titleId}>
      <header className={`${s.rail} ${s.featureHeader}`}>
        <div className={s.featureCover}>
          <h2 id={titleId} className={s.featureTitle}>
            <span className={s.featureCoverNumber}>{number}</span>{' '}{name}
          </h2>
          {contents && (
            <nav aria-label={`${name}小节`}>
              <ul className={s.featureContents}>
                {contents.map(({ id: sectionId, label }) => (
                  <li key={sectionId}><a href={`#${sectionId}`}>{label}</a></li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      </header>
      {children}
    </section>
  );
}
