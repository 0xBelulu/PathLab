import styles from './journey-work.module.css';

const steps = [
  {
    icon: 'think',
    label: '思考',
    detail: '把「向上爬」拆成工作、收入和对成就的期待。',
  },
  {
    icon: 'search',
    label: '知乎站内搜索',
    detail: '不当管理者 · 职业选择 · 亲身经历',
  },
  {
    icon: 'layout',
    label: '整理画布',
    detail: '整理可继续探索的角度，留给你选。',
  },
] as const;

type Step = (typeof steps)[number]['icon'];

function StepIcon({ icon }: { icon: Step }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icon === 'think' ? (
        <path d="M8 1.8c.4 3.6 2.6 5.8 6.2 6.2C10.6 8.4 8.4 10.6 8 14.2 7.6 10.6 5.4 8.4 1.8 8 5.4 7.6 7.6 5.4 8 1.8Z" />
      ) : icon === 'search' ? (
        <>
          <circle cx="6.9" cy="6.9" r="3.9" />
          <path d="m9.75 9.75 3.05 3.05" />
        </>
      ) : (
        <>
          <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.25" />
          <path d="M2.25 5.75h11.5M6.7 5.75v7.5" />
        </>
      )}
    </svg>
  );
}

export default function JourneyWork({ question }: { question: string }) {
  return (
    <section className={styles.pane} aria-label="小山的探索过程，示意">
      <div className={styles.stage}>
        <div className={styles.character}>
          <div className={styles.track} aria-hidden="true"><span /></div>
          {/* Local artwork ships with the statically exported landing page. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pathlab/motion/kanshan-working.webp" alt="小山拿着放大镜和线索纸" className={styles.mascot} width={680} height={680} loading="lazy" decoding="async" />
          <p className={styles.characterLabel}>
            <span className={styles.pulseDot} aria-hidden="true" />
            <span>小山在工作</span>
          </p>
        </div>
        <div className={styles.conversation}>
          <div className={styles.questionCard}>
            <span className={styles.questionTag}>探询起点</span>
            <p className={styles.question}>{question}</p>
          </div>
          <div className={styles.log}>
            <div className={styles.logHead}>
              <b>探索过程</b>
              <span>实时记录</span>
            </div>
            <ol className={styles.stepList}>
              {steps.map(({ icon, label, detail }) => (
                <li key={icon} className={styles.step}>
                  <span className={styles.stepIcon}><StepIcon icon={icon} /></span>
                  <div>
                    <b>{label}</b>
                    <p>{detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
