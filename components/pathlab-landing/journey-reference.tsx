import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Icon } from '@/components/ui/icons';
import { SafeMarkdown } from '@/components/ui/markdown';
import s from './journey-canvas.module.css';

const referenceHref = '/pathlab/riemann-research-plan.md';

export default function JourneyReference() {
  const markdown = readFileSync(join(process.cwd(), 'public', referenceHref), 'utf8');
  const [heading, ...body] = markdown.trim().split(/\r?\n/);

  return (
    <article className={s.reference} data-journey-reference aria-labelledby="journey-reference-title">
      <header className={s.referenceHead}>
        <div>
          <p className={s.kicker}>一份参考</p>
          <h3 id="journey-reference-title">{heading.slice(2)}</h3>
        </div>
        <a className={s.referenceDownload} href={referenceHref} download="半年研究计划.md">
          <Icon name="document" size={15} />下载文档
        </a>
      </header>
      <div className={s.referenceReading} role="region" aria-label="参考文档正文" tabIndex={0}>
        <SafeMarkdown text={body.join('\n').replace(/^## /gm, '#### ')} tableClass={s.referenceTable} />
      </div>
    </article>
  );
}
