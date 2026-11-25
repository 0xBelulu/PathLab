import s from './journey-canvas.module.css';

const stories = [
  { key: 'sage', title: '一位工程师的经历' },
  { key: 'apricot', title: '一位转岗者的经历' },
  { key: 'blue', title: '一位自由职业者的经历' },
] as const;

function Portrait({ variant }: { variant: (typeof stories)[number]['key'] }) {
  return (
    <svg className={s.portrait} viewBox="0 0 44 44" width="44" height="44" fill="none" aria-hidden="true">
      <path d="M21.8 2.7c10.8-.2 19 7.9 19.1 18.5.1 11.1-8.1 19.7-19.1 19.8C10.6 41.1 2.4 33 2.5 22.1 2.6 11 10.9 2.9 21.8 2.7Z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeOpacity=".4" strokeWidth="1.1"/>
      <g stroke="currentColor" strokeWidth="1.32" strokeLinecap="round" strokeLinejoin="round">
        {variant === 'sage' && <>
          <path d="M8.5 35c2.5-5 6.2-8 10.2-8.5m6.6-.5c5.4 1 8.5 4.3 10 9M17.4 22.2v4.5l4.3 3.7 4-4.6-.6-4.7"/>
          <path d="M16.3 20c-2.2-2.5-2.5-7.6 1.5-10.2 4.2-3 9.5-.5 10.4 4.1.3 1.5 0 2.2.4 3.1l1.8 2-2 .7c-.5 2.6-1.6 4.2-4.4 4.3-3.5.2-5.6-2.1-6.2-4.2M15.6 16.1c2-.2 4.1-1.5 6.5-4.1.6 1.1 3.1 2.8 5.6 2.9m-3.2 2.4h2.8"/>
          <path d="M21.9 30.5l-2 4.5m2-4.5 2 4.5"/>
        </>}
        {variant === 'apricot' && <>
          <path d="M8.5 35.3c2.1-3.8 5.6-7 10.2-8.1m6.1-.8c5.8 1.3 8.7 5.1 10.7 8.9M18.5 24.2l.2 3.7 3.7 3.5 3.3-4.5-.5-4.2"/>
          <path d="M15.3 16.4c-1.1-5.2 2.4-8.5 7.1-8.6 5.6-.2 8.2 3.5 8.2 8.2l-.5 3.2c-.7 3.8-3.7 6.5-6.6 6.4-3.9-.1-6.4-3.4-6.6-5.7"/>
          <path d="M15.2 17.3c4.7.3 8.4-2.8 9.8-4.9 1.1 2.1 3.2 3.5 5.2 3.9m-12.9 7.9-1.7 3.3-3.1-1.5c1-2.8 1.4-5.8 1.8-8.7m9.4 3.6 2.5-.2M18.4 31l4 2 4-2.6"/>
        </>}
        {variant === 'blue' && <>
          <path d="M8.5 35c2.7-4 6.4-7.6 10.2-8.3m7.6 0c4.9 1.8 8 5 9.9 8.7M18.8 24.6l-.2 4.4 4.2 2 4-4.1-.7-3.7"/>
          <path d="M16.1 15.5c-.1-4.5 2.6-7 6.6-7 4.2 0 7.4 2.6 7.1 7.4l-.2 2.3 1.1 2.2-2.3.2c-.3 3.1-2.8 4.9-5.1 4.9-3.5 0-6.3-3-6.6-5.7m-.7-4.3c3.3-.4 6.7-1.4 10-3.2m-10 3.2 13.8.3"/>
          <path d="m18.3 18.3 2.7-.2 1.3 1 3-.2 1-1 2.3.2m-6.5 4.4 2.9.1M14.5 32.5l4.3-3.7m8-1.1 3.9 4.8"/>
        </>}
      </g>
    </svg>
  );
}

export default function JourneyCanvas({ question }: { question: string }) {
  return (
    <figure className={s.canvas} aria-label="探索画布示意">
      <div className={s.paper}>
        <header className={s.bar}>
          <div className={s.breadcrumb}><span className={s.mark} aria-hidden="true" /> 路径实验室 <span className={s.slash} aria-hidden="true">/</span> 探索画布</div>
          <div className={s.toolbar}>
            <span className={s.replay}><svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M3.2 8a4.8 4.8 0 1 1 2.1 4m-2.1-4V4.6M3.2 8h3.4M8 5.3v2.8l1.8 1" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round"/></svg>任务回放</span>
            <span className={s.preview}>示意</span>
          </div>
        </header>
        <div className={s.body}>
          <div className={s.titleRow}>
            <p className={s.questionLabel}>当前问题</p>
            <h3 className={s.question}>{question}</h3>
          </div>
          <div className={s.thought}>
            <h4>换个角度想</h4>
            <p>把「不想做什么」和「想保留什么」分开看。</p>
          </div>
          <h4 className={s.storiesTitle} id="canvas-experiences">他们的经历</h4>
          <ol className={s.tiles} aria-labelledby="canvas-experiences">
            {stories.map((story) => (
              <li className={`${s.tile} ${s[story.key]}`} key={story.key}>
                <Portrait variant={story.key} />
                <span>{story.title}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <figcaption className={s.caption}>演示卡片，非实际检索结果。</figcaption>
    </figure>
  );
}
