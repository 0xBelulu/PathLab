import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Icon } from '@/components/ui/icons';
import { SafeMarkdown } from '@/components/ui/markdown';
import GuideCursor from './journey-cursor';
import s from './journey-canvas.module.css';

const referenceHref = '/pathlab/riemann-research-plan.md';

export default function JourneyReference() {
  const markdown = readFileSync(join(process.cwd(), 'public', referenceHref), 'utf8');
  const [heading, ...body] = markdown.trim().split(/\r?\n/);

  return (
    <div className={s.canvas}>
      <article className={`${s.paper} ${s.reference}`} data-paper data-journey-reference aria-labelledby="journey-reference-title">
        <span data-paper-sheen aria-hidden="true" />
        <header className={s.referenceHead}>
          <div>
            <p className={s.kicker}>半年研究计划</p>
            <h3 id="journey-reference-title">{heading.slice(2)}</h3>
          </div>
          <div className={s.referenceActions}>
            <span className={s.referenceFavorite} aria-hidden="true">
              <span className={s.favoriteFace}>
                <span className={s.toSave}><Icon name="bookmark" size={15} />收藏整理</span>
                <span className={s.saved}><Icon name="check" size={15} />已收藏</span>
              </span>
              <GuideCursor />
            </span>
            <a className={s.referenceDownload} href={referenceHref} download="半年研究计划.md">
              <Icon name="document" size={15} />下载文档
            </a>
          </div>
        </header>
        <div className={s.referenceReading} role="region" aria-label="研究计划正文" tabIndex={0}>
          <SafeMarkdown text={body.join('\n').replace(/^## /gm, '#### ')} tableClass={s.referenceTable} />
        </div>
      </article>
    </div>
  );
}
