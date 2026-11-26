"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { SharedCanvas } from "@/components/shares/shared-canvas";
import { canvasSharePath, type CanvasShare, type CanvasSharePreview } from "@/lib/canvas-shares";
import { api, ApiRequestError } from "@/lib/client/client-api";

const sharesApi = "/api/shares";
const shareTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

export function ShareDialog({ title, wide, onClose, children }: {
  title: string; wide?: boolean; onClose: () => void; children: ReactNode;
}) {
  const heading = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function close() {
    dialogRef.current?.close();
    onClose();
  }

  return <dialog className="share-dialog" data-wide={wide || undefined} ref={dialogRef}
    aria-labelledby={heading} onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="share-dialog-heading">
      <h2 id={heading}>{title}</h2>
      <button className="icon-button" type="button" autoFocus aria-label="关闭分享面板" onClick={close}><Icon name="close" /></button>
    </header>
    {children}
  </dialog>;
}

type LinkStatus = { url: string; copied: boolean };

async function copyCanvasLink(token: string): Promise<LinkStatus> {
  const url = new URL(canvasSharePath(token), window.location.origin).href;
  try {
    await navigator.clipboard.writeText(url);
    return { url, copied: true };
  } catch {
    return { url, copied: false };
  }
}

function ShareLink({ link }: { link: LinkStatus }) {
  return <label className="share-link">
    <span role="status">{link.copied ? "链接已复制" : "公开链接，可手动复制"}</span>
    <input aria-label="公开链接" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
  </label>;
}

export function CanvasShareDialog({ accountId, conversationId, onClose }: {
  accountId: string; conversationId: string; onClose: () => void;
}) {
  const [preview, setPreview] = useState<CanvasSharePreview>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [publishError, setPublishError] = useState("");
  const [changed, setChanged] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const publishLock = useRef(false);
  const [published, setPublished] = useState<{ share: CanvasShare; link: LinkStatus }>();

  useEffect(() => {
    const controller = new AbortController();
    void api<CanvasSharePreview>(sharesApi + "?conversationId=" + encodeURIComponent(conversationId), undefined, "GET",
      accountId, { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setPreview(value);
    }, (error: unknown) => {
      if (!controller.signal.aborted) setLoadError(error instanceof ApiRequestError ? error.message : "暂时无法读取画布，请重试。");
    });
    return () => controller.abort();
  }, [conversationId, accountId, attempt]);

  function reload() {
    setPreview(undefined);
    setLoadError("");
    setPublishError("");
    setChanged(false);
    setAttempt((value) => value + 1);
  }

  async function publish() {
    if (!preview || publishLock.current) return;
    publishLock.current = true;
    setPublishing(true);
    setPublishError("");
    try {
      const { share } = await api<{ share: CanvasShare }>(sharesApi, { conversationId, revision: preview.revision }, "POST", accountId);
      setPublished({ share, link: await copyCanvasLink(share.token) });
    } catch (error) {
      setChanged(error instanceof ApiRequestError && error.code === "canvas_changed");
      setPublishError(error instanceof ApiRequestError ? error.message : "暂时无法生成链接，请重试。");
    } finally {
      publishLock.current = false;
      setPublishing(false);
    }
  }

  return <ShareDialog title="分享探索" wide onClose={onClose}>
    {preview ? <div className="shared-canvas-preview" aria-label="公开探索预览">
      <SharedCanvas key={preview.revision} snapshot={preview.snapshot} />
    </div> : <div className="share-dialog-notice">
      {loadError ? <><p className="call-error" role="alert">{loadError}</p>
        <button type="button" className="secondary" onClick={reload}>重新加载</button></>
        : <p role="status">正在读取画布预览…</p>}
    </div>}
    {preview && <footer className="share-dialog-footer">
      {published ? <>
        <ShareLink link={published.link} />
        <div className="share-actions">
          <a href={canvasSharePath(published.share.token)} target="_blank" rel="noreferrer">查看公开页<Icon name="external" size={13} /></a>
          <button className="secondary" type="button" onClick={async () => {
            const link = await copyCanvasLink(published.share.token);
            setPublished({ ...published, link });
          }}><Icon name="copy" />复制链接</button>
        </div>
      </> : <>
        <div>
          <p>任何拿到链接的人都可以查看画布、对话和执行过程，无需登录。</p>
          {publishError && <p className="call-error" role="alert">{publishError}</p>}
        </div>
        {changed ? <button type="button" className="secondary" onClick={reload}>重新预览</button>
          : <button type="button" className="primary" disabled={publishing} onClick={() => void publish()}>
            <Icon name="link" />{publishing ? "正在生成…" : "生成链接并复制"}
          </button>}
      </>}
    </footer>}
  </ShareDialog>;
}

export function CanvasShareManager({ accountId, connected, onClose }: {
  accountId: string; connected: boolean; onClose: () => void;
}) {
  const [shares, setShares] = useState<CanvasShare[]>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [revokeError, setRevokeError] = useState("");
  const [confirm, setConfirm] = useState<string>();
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState<{ token: string; link: LinkStatus }>();

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    void api<{ shares: CanvasShare[] }>(sharesApi, undefined, "GET", accountId, { signal: controller.signal }).then((value) => {
      if (controller.signal.aborted) return;
      setShares(value.shares);
      setLoadError("");
    }, (error: unknown) => {
      if (!controller.signal.aborted) setLoadError(error instanceof ApiRequestError ? error.message : "暂时无法读取分享，请重试。");
    });
    return () => controller.abort();
  }, [connected, accountId, attempt]);

  async function revoke(token: string) {
    setWorking(true);
    setRevokeError("");
    try {
      await api(sharesApi, { token }, "DELETE", accountId);
      setShares((current) => current?.filter((share) => share.token !== token));
      setCopied((current) => current?.token === token ? undefined : current);
      setConfirm(undefined);
    } catch (error) {
      setRevokeError(error instanceof ApiRequestError ? error.message : "暂时无法撤销分享，请重试。");
    } finally {
      setWorking(false);
    }
  }

  return <ShareDialog title="分享管理" onClose={onClose}>
    <div className="share-manager-content">
      {!connected ? <p role="status">联网并登录后可查看和管理分享。</p>
        : loadError ? <div className="share-dialog-notice">
          <p className="call-error" role="alert">{loadError}</p>
          <button type="button" className="secondary" onClick={() => {
            setLoadError("");
            setAttempt((value) => value + 1);
          }}>重新加载</button>
        </div>
        : !shares ? <p role="status">正在读取分享…</p>
        : shares.length === 0 ? <p role="status">还没有分享的画布。</p>
        : <ul className="share-list">
          {shares.map(({ token, title, createdAt }) => <li key={token}>
            <h3>{title}</h3>
            <time dateTime={new Date(createdAt).toISOString()}>{shareTime.format(createdAt)}</time>
            {confirm === token ? <>
              <p>撤销后，这个公开链接将失效。</p>
              {revokeError && <p className="call-error" role="alert">{revokeError}</p>}
              <div className="share-actions">
                <button className="secondary" type="button" disabled={working} onClick={() => setConfirm(undefined)}>取消</button>
                <button className="destructive" type="button" disabled={working} onClick={() => void revoke(token)}>
                  {working ? "正在撤销…" : "确认撤销"}
                </button>
              </div>
            </> : <div className="share-actions">
              <a href={canvasSharePath(token)} target="_blank" rel="noreferrer">查看公开页<Icon name="external" size={13} /></a>
              <button type="button" className="secondary" onClick={async () => {
                const link = await copyCanvasLink(token);
                setCopied({ token, link });
              }}>复制链接</button>
              <button type="button" className="secondary share-revoke" disabled={working}
                onClick={() => { setRevokeError(""); setConfirm(token); }}>撤销</button>
            </div>}
            {copied?.token === token && <ShareLink link={copied.link} />}
          </li>)}
        </ul>}
    </div>
  </ShareDialog>;
}
