import s from './journey-canvas.module.css';

const stories = [
  {
    key: 'sage',
    avatar: '/avatars/line-glasses.png',
    name: '林澈',
    role: '大三备考 · 戒掉熬夜刷题',
    tags: ['晚间散步', '少做两套题'],
  },
  {
    key: 'apricot',
    avatar: '/avatars/line-bob.png',
    name: '周行',
    role: '独居第 3 年 · 晚饭后放下手机',
    tags: ['手机放客厅', '睡前看书'],
  },
  {
    key: 'blue',
    avatar: 'neutral',
    name: '阿隅',
    role: '小城生活第 2 年 · 取消周末满排',
    tags: ['周日留白', '推掉勉强局'],
  },
] as const;

function StoryPortrait({ avatar, className }: { avatar: string; className: string }) {
  if (avatar === 'neutral') {
    return (
      <svg
        viewBox="0 0 128 128"
        width={44}
        height={44}
        fill="none"
        stroke="#40563e"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M42 43c-2-12 7-23 21-23 13 0 23 9 23 22M43 39c6 0 13-4 17-10 3 7 10 11 22 13" />
        <path d="M43 43c-7-4-9 8-1 11 2 14 10 23 22 23 11 0 19-9 21-23 7-4 5-14-1-11M43 44v8m41-9v9" />
        <path d="M57 76c1 9-2 14-11 17-9 3-15 8-18 13m43-30c-1 9 2 14 11 17 9 3 15 8 18 13M63 49l-1 8h3m-8 7c4 3 9 3 13-1" />
        <circle cx="54" cy="48" r="1.4" fill="#40563e" stroke="none" />
        <circle cx="73" cy="48" r="1.4" fill="#40563e" stroke="none" />
      </svg>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={avatar} alt="" className={className} width={44} height={44} loading="lazy" decoding="async" aria-hidden="true" />
  );
}

export default function JourneyCanvas({ question }: { question: string }) {
  return (
    <figure className={s.canvas} aria-label="探索画布示意">
      <div className={s.paper} data-paper>
        <span data-paper-sheen aria-hidden="true" />
        <div className={s.body}>
          <div className={s.titleRow}>
            <p className={s.questionLabel}>当前探索</p>
            <h3 className={s.question}>{question}</h3>
          </div>
          <div className={s.thought}>
            <div className={s.thoughtMasthead}>THOUGHT · 换个角度想</div>
            <p>把「非做不可的事」和「想留给自己的小事」分开，节奏往往不是硬挤出来的，而是先划出一块边界。</p>
            <div className={s.branches} aria-hidden="true">
              <span className={s.branchChip}><i /> 留给自己的固定空档</span>
              <span className={`${s.branchChip} ${s.branchAlt}`}><i /> 先停掉一件消耗的事</span>
            </div>
          </div>
          <h4 className={s.storiesTitle} id="canvas-experiences">他们的经历</h4>
          <ol className={s.tiles} aria-labelledby="canvas-experiences">
            {stories.map((story) => (
              <li className={`${s.tile} ${s[story.key]}`} key={story.key}>
                <div className={s.tileHead}>
                  <StoryPortrait avatar={story.avatar} className={s.portrait} />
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
    </figure>
  );
}
