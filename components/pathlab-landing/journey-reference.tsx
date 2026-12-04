import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Icon } from '@/components/ui/icons';
import { SafeMarkdown } from '@/components/ui/markdown';
import GuideCursor from './guide-cursor';
import cursor from './guide-cursor.module.css';
import s from './journey-canvas.module.css';

const referenceHref = '/pathlab/riemann-research-plan.md';
export const researchPlanHref = '/research-plan';

export default function JourneyReference({ standalone = false }: { standalone?: boolean }) {
  const markdown = readFileSync(join(process.cwd(), 'public', referenceHref), 'utf8');
  const [heading, ...body] = markdown.trim().split(/\r?\n/);
  const Heading = standalone ? 'h1' : 'h3';
  const content = body.join('\n');

  return (
    <div className={s.canvas}>
      <article className={`${s.paper} ${s.reference}`} data-paper data-journey-reference={!standalone || undefined} aria-labelledby="journey-reference-title">
        <span data-paper-sheen aria-hidden="true" />
        <header className={s.referenceHead}>
          <div>
            <p className={s.kicker}>半年研究计划</p>
            <Heading id="journey-reference-title">{heading.slice(2)}</Heading>
          </div>
          <div className={s.referenceActions}>
            {!standalone && <span className={`${s.referenceFavorite} ${cursor.target}`} aria-hidden="true">
              <span className={s.favoriteFace}>
                <span className={s.toSave}><Icon name="bookmark" size={15} />收藏整理</span>
                <span className={s.saved}><Icon name="check" size={15} />已收藏</span>
              </span>
              <GuideCursor />
            </span>}
            <a className={s.referenceDownload} href={referenceHref} download="半年研究计划.md">
              <Icon name="document" size={15} />下载文档
            </a>
          </div>
        </header>
        <div className={s.referenceReading} role="region" aria-label="研究计划正文" tabIndex={standalone ? undefined : 0}>
          <SafeMarkdown text={standalone ? content : content.replace(/^## /gm, '#### ')} tableClass={s.referenceTable} />
        </div>
      </article>
    </div>
  );
}
