import { Icon, type IconName } from '@/components/ui/icons';
import s from './journey-work.module.css';

const rows = [
  { icon: 'document', label: '核对公开进展', detail: '查原始发布和 Lean 独立核验' },
  { icon: 'search', label: '知乎站内搜索', detail: '找研究课题被同行抢先的亲历' },
  { icon: 'trace', label: '整理画布', detail: '把相似处境和后来走法留在一起' },
] as const satisfies readonly { icon: IconName; label: string; detail: string }[];

export default function JourneyWork() {
  return (
    <section className={s.sheet} aria-label="小山的探索过程，示意">
      <ol className={s.list}>
        {rows.map(({ icon, label, detail }) => (
          <li key={icon} className={s.row}>
            <Icon name={icon} size={15} />
            <strong>{label}</strong>
            <span>{detail}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
