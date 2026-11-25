import s from './journey-canvas.module.css';

const stories = [
  {
    key: 'sage',
    avatar: '/avatars/line-glasses.png',
    name: '林澈',
    role: '研发六年 · 婉拒管理岗',
    tags: ['拒绝晋升线', '留住晚间生活'],
  },
  {
    key: 'apricot',
    avatar: '/avatars/line-bob.png',
    name: '周行',
    role: '转行做设计第 2 年',
    tags: ['重排收入预期', '先留过渡垫'],
  },
  {
    key: 'blue',
    avatar: '/avatars/line-neutral.svg',
    name: '阿隅',
    role: '自由接案第 3 年',
    tags: ['节奏可控', '独处成本'],
  },
] as const;

export default function JourneyCanvas({ question }: { question: string }) {
  return (
    <figure className={s.canvas} aria-label="探索画布示意">
      <div className={s.paper}>
        <header className={s.bar}>
          <div className={s.breadcrumb}>
            <span className={s.mark} aria-hidden="true" />
            <span>路径实验室</span>
            <span className={s.slash} aria-hidden="true">/</span>
            <span>探索画布</span>
          </div>
          <div className={s.toolbar}>
            <span className={s.replay}>
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true">
                <path d="M3.2 8a4.8 4.8 0 1 1 2.1 4m-2.1-4V4.6M3.2 8h3.4M8 5.3v2.8l1.8 1" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              任务回放
            </span>
            <span className={s.preview}>示意</span>
          </div>
        </header>
        <div className={s.body}>
          <div className={s.titleRow}>
            <p className={s.questionLabel}>当前探索</p>
            <h3 className={s.question}>{question}</h3>
          </div>
          <div className={s.thought}>
            <div className={s.thoughtMasthead}>THOUGHT · 换个角度想</div>
            <p>把「不想做什么」和「想保留什么」分开看，常常能绕开非此即彼的二选一。</p>
            <div className={s.branches} aria-hidden="true">
              <span className={s.branchChip}><i /> 想保留的日常节奏</span>
              <span className={`${s.branchChip} ${s.branchAlt}`}><i /> 不想付出的代价</span>
            </div>
          </div>
          <h4 className={s.storiesTitle} id="canvas-experiences">他们的经历</h4>
          <ol className={s.tiles} aria-labelledby="canvas-experiences">
            {stories.map((story) => (
              <li className={`${s.tile} ${s[story.key]}`} key={story.key}>
                <div className={s.tileHead}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={story.avatar} alt="" className={s.portrait} width={44} height={44} aria-hidden="true" />
                  <div className={s.tileIdentity}>
                    <strong>{story.name}</strong>
                    <span>{story.role}</span>
                  </div>
                </div>
                <div className={s.tags} aria-hidden="true">
                  {story.tags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <figcaption className={s.caption}>演示卡片，非实际检索结果。</figcaption>
    </figure>
  );
}
