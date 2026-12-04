import { useId, useRef, useState } from "react";
import { api } from "@/lib/client/client-api";

type Backup = { id: string; revision: number; updatedAt: number };
type Status = { pending: boolean; error: string; lastSyncedAt: number; empty: boolean };

export function LocalWorkspaceControl({ accountId }: { accountId: string }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState<Status>();
  const [backups, setBackups] = useState<Backup[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "暂时无法读取备份。"); }
    finally { setBusy(false); }
  }

  function date(value: number) { return new Date(value).toLocaleString("zh-CN", { hour12: false }); }

  return <>
    <button type="button" className="toolbar-button" aria-haspopup="dialog" aria-label="本机工作台与备份" onClick={() => {
      setBackups(undefined);
      setStatus(undefined);
      dialog.current?.showModal();
      void run(async () => { setStatus(await api<Status>("/api/local-workspace", undefined, "GET", accountId)); });
    }}>本机</button>
    <dialog className="share-dialog" ref={dialog} aria-labelledby={title}>
      <div className="share-dialog-heading"><h2 id={title}>本机工作台</h2></div>
      <div className="share-dialog-notice" aria-busy={busy}>
        {status && <p>探索、采访和请教记录保存在本机。{status.error || (status.pending ? " 云端备份待同步。"
          : status.lastSyncedAt ? ` 上次备份 ${date(status.lastSyncedAt)}。` : " 暂无云端备份。")}</p>}
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">正在读取…</p>}
        {status?.empty && !backups && <button type="button" className="secondary" disabled={busy} onClick={() => {
          void run(async () => { setBackups((await api<{ backups: Backup[] }>("/api/local-workspace?list=1", undefined, "GET", accountId)).backups); });
        }}>查看云端备份</button>}
        {backups?.length === 0 && <p>这个账号暂无可恢复的云端备份。</p>}
        {backups?.map((backup) => <button className="secondary" type="button" key={backup.id} disabled={busy} onClick={() => {
          void run(async () => {
            await api("/api/local-workspace", { id: backup.id }, "POST", accountId);
            window.location.reload();
          });
        }}>恢复 {date(backup.updatedAt)} 的备份</button>)}
      </div>
      <form method="dialog" className="share-dialog-footer"><button className="secondary">关闭</button></form>
    </dialog>
  </>;
}
