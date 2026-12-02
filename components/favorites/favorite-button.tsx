import { Icon } from "@/components/ui/icons";

export function FavoriteButton({ saved, onToggle, label }: { saved: boolean; onToggle: () => void; label: string }) {
  return <button type="button" className="paper-action favorite-toggle" aria-pressed={saved} onClick={onToggle}
    aria-label={saved ? `取消${label}` : label}>
    <Icon name="bookmark" size={14} /><span>{saved ? "已收藏" : label}</span>
  </button>;
}
