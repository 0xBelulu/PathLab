'use client';

import { useEffect, useState } from 'react';
import { formatCompactTokens, formatStatCount, type PublicStats } from '@/lib/public-stats';
import chapter from './chapter.module.css';
import styles from './live-stats.module.css';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; stats: PublicStats }
  | { status: 'unavailable' };

const startDateParts = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function isPublicStats(value: unknown): value is PublicStats {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return ['startedAt', 'zhihuUsers', 'interactions', 'calls', 'inputTokens', 'outputTokens'].every(
    (key) => typeof record[key] === 'number' && Number.isFinite(record[key]),
  );
}

function formatStartedLabel(startedAt?: number): string {
  if (!startedAt || startedAt <= 0) return '累计实时聚合';
  const parts = startDateParts.formatToParts(startedAt);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  return year && month && day
    ? `统计自 ${year} 年 ${month} 月 ${day} 日`
    : `统计自 ${startDateParts.format(startedAt)}`;
}

export default function LiveStats() {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6_000);

    void fetch('/api/public-stats', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload: unknown = await response.json();
        if (!isPublicStats(payload)) throw new Error('invalid_public_stats');
        if (!controller.signal.aborted) {
          setState({ status: 'ready', stats: payload });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ status: 'unavailable' });
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const stats = state.status === 'ready' ? state.stats : undefined;
  const totalTokens = stats ? stats.inputTokens + stats.outputTokens : undefined;

  const badgeText = state.status === 'loading'
    ? '正在读取记录…'
    : state.status === 'ready'
      ? formatStartedLabel(stats?.startedAt)
      : '暂未连接线上数据';

  const tokenDetail = stats
    ? `输入 ${formatCompactTokens(stats.inputTokens)} · 输出 ${formatCompactTokens(stats.outputTokens)}`
    : '读入上下文与生成推演';

  const tokenExactTitle = stats
    ? `共 ${formatStatCount(totalTokens)} Token（输入 ${formatStatCount(stats.inputTokens)}，输出 ${formatStatCount(stats.outputTokens)}）`
    : undefined;

  const metrics: readonly {
    key: string;
    label: string;
    value: string;
    unit: string;
    note: string;
    title?: string;
    accent?: boolean;
  }[] = [
    {
      key: 'users',
      label: '知乎登录用户',
      value: formatStatCount(stats?.zhihuUsers),
      unit: stats ? '位' : '',
      note: '知乎 OAuth 授权进入',
      accent: true,
    },
    {
      key: 'interactions',
      label: '发起提问与互动',
      value: formatStatCount(stats?.interactions),
      unit: stats ? '次' : '',
      note: '探索、采访、写信与群聊',
    },
    {
      key: 'calls',
      label: '模型检索与推演',
      value: formatStatCount(stats?.calls),
      unit: stats ? '次调用' : '',
      note: '知乎检索与多步推演',
    },
    {
      key: 'tokens',
      label: '累计处理 Token',
      value: formatCompactTokens(totalTokens),
      unit: '',
      note: tokenDetail,
      title: tokenExactTitle,
    },
  ];

  return (
    <section
      id="live-stats"
      data-pl-stage="live-stats"
      data-pl-pin
      className={styles.section}
      aria-labelledby="live-stats-title"
    >
      <div className={`${chapter.rail} ${styles.spread}`}>
        <header className={styles.copy}>
          <p className={styles.eyebrow}>
            <span aria-hidden="true" />
            实时用量
          </p>
          <h2 id="live-stats-title">
            <span className={styles.titleLead}>已经有人带着问题，</span>
            <span className={styles.titleMain}>
              <span className={styles.phrase}>在这里</span>
              <span className={styles.phrase}>用起来了。</span>
            </span>
          </h2>
          <p className={styles.lead}>
            上面几章是录好的示例。正式工作台接通了知乎登录，右边是到访用户实际留下的提问、检索与推演足迹。
          </p>
          <p className={styles.bridge}>
            演示看到这里；往下就是真实的工作台入口。
          </p>
        </header>

        <div
          className={styles.ledger}
          data-paper
          data-pl-layer="ledger"
          data-state={state.status}
          aria-busy={state.status === 'loading'}
        >
          <span data-paper-sheen aria-hidden="true" />
          <div className={styles.ledgerHead}>
            <span className={styles.ledgerCode}>PATHLAB · FIELD LEDGER</span>
            <span className={styles.ledgerStatus} role="status" aria-live="polite">
              <i className={styles.statusDot} aria-hidden="true" />
              <span>{badgeText}</span>
            </span>
          </div>

          <dl className={styles.grid}>
            {metrics.map((item) => (
              <div key={item.key} className={styles.cell} data-accent={item.accent || undefined}>
                <dt className={styles.cellLabel}>{item.label}</dt>
                <dd className={styles.cellValue} title={item.title}>
                  <span className={styles.number}>{item.value}</span>
                  {item.unit ? <span className={styles.unit}>{item.unit}</span> : null}
                </dd>
                <dd className={styles.cellNote}>{item.note}</dd>
              </div>
            ))}
          </dl>

          <p className={styles.ledgerFoot}>
            <span>仅计知乎授权用户（不含测试账号） · 不公开昵称与内容</span>
            <span className={styles.ledgerScope}>ZHIHU OAUTH ONLY</span>
          </p>
        </div>
      </div>
    </section>
  );
}
