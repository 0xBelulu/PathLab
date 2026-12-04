export function SyncNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className={message ? "sync-notice" : "sync-notice visually-hidden"}>
    <span role="status" aria-atomic="true">{message}</span>
    {message && onRetry && <button className="text-button" type="button" onClick={onRetry}>重试</button>}
  </div>;
}
