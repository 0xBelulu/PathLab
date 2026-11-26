import styles from './journey-work.module.css';

const rows = [
  {
    icon: 'think',
    verb: '思考',
    arg: '把「向上爬」拆成工作内容、收入预期与日常节奏',
    meta: '耗时 3 秒',
    settled: false,
  },
  {
    icon: 'search',
    verb: '知乎站内搜索',
    arg: '婉拒管理岗 专心做技术 后来怎么样了 亲身经历',
    meta: '8 条结果',
    settled: false,
  },
  {
    icon: 'search',
    verb: '知乎站内搜索',
    arg: '不想一直向上爬 转行或自由职业 生活变化 经历',
    meta: '6 条结果',
    settled: false,
  },
  {
    icon: 'read',
    verb: '阅读亲历',
    arg: '从检索结果里细读 3 位答主的真实处境与代价',
    meta: '3 篇',
    settled: false,
  },
  {
    icon: 'canvas',
    verb: '整理画布',
    arg: '生成思考角度与人物线索',
    meta: '完成',
    settled: true,
  },
] as const;

type StepIconKind = (typeof rows)[number]['icon'];

function StepIcon({ icon }: { icon: StepIconKind }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icon === 'think' ? (
        <>
          <path d="M5.6 10.6c-.9-.7-1.5-1.8-1.5-3.1a3.9 3.9 0 1 1 7.8 0c0 1.3-.6 2.4-1.5 3.1-.3.3-.5.7-.5 1.1v.4H6.1v-.4c0-.4-.2-.8-.5-1.1Z" />
          <path d="M6.5 13.8h3" />
        </>
      ) : icon === 'search' ? (
        <>
          <circle cx="7" cy="7" r="4" />
          <path d="m10 10 3.2 3.2" />
        </>
      ) : icon === 'read' ? (
        <path d="M2.5 3.5h4.2c.7 0 1.3.5 1.3 1.2v8.1c0-.5-.5-.9-1.2-.9H2.5v-8.4Zm11 0H9.3c-.7 0-1.3.5-1.3 1.2v8.1c0-.5.5-.9 1.2-.9h4.3v-8.4Z" />
      ) : (
        <>
          <rect x="2.75" y="2.25" width="10.5" height="11.5" rx="1.4" />
          <path d="M5.2 5.6h5.6M5.2 8.2h5.6M5.2 10.8h3.5" />
        </>
      )}
    </svg>
  );
}

export default function JourneyWork({ question }: { question: string }) {
  return (
    <section className={styles.pane} aria-label="小山的探索过程，示意">
      <div className={styles.questionSlipWrap}>
        <div className={styles.questionSlip} data-paper>
          <span data-paper-sheen aria-hidden="true" />
          <p className={styles.question}>{question}</p>
        </div>
      </div>

      <div className={styles.sheet} data-paper>
        <span data-paper-sheen aria-hidden="true" />
        <div className={styles.sheetHead}>
          <span>已工作 18 秒</span>
        </div>

        <ol className={styles.rowList}>
          {rows.map(({ icon, verb, arg, meta, settled }, idx) => (
            <li key={`${icon}-${idx}`} className={styles.row}>
              <span className={styles.rowIcon}><StepIcon icon={icon} /></span>
              <span className={styles.rowVerb}>{verb}</span>
              <span className={styles.rowArg}>{arg}</span>
              <span className={styles.rowMeta}>
                <i className={settled ? styles.dotSettled : styles.dot} aria-hidden="true" />
                {meta}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
