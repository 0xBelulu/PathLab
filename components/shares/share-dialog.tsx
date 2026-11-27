"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { SharedCanvas } from "@/components/shares/shared-canvas";
import { canvasSharePath, type CanvasShare, type CanvasSharePreview } from "@/lib/canvas-shares";
import { api, ApiRequestError } from "@/lib/client/client-api";

const sharesApi = "/api/shares";
const shareTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

export function ShareDialog({ title, subtitle, wide, onClose, children }: {
  title: string; subtitle?: string; wide?: boolean; onClose: () => void; children: ReactNode;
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
      <div className="share-dialog-title">
        <h2 id={heading}>{title}</h2>
        {subtitle && <p className="share-dialog-subtitle">{subtitle}</p>}
      </div>
      <button className="icon-button panel-close" type="button" autoFocus aria-label="关闭分享面板" title="关闭" onClick={close}>
        <Icon name="close" size={18} />
      </button>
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
    <span className="share-link-status" role="status" data-copied={link.copied || undefined}>
      {link.copied && <Icon name="check" size={12} />}
      {link.copied ? "链接已复制" : "公开链接，可手动复制"}
    </span>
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
        <button type="button" className="share-action share-action-copy" onClick={reload}>重新加载</button></>
        : <p className="share-dialog-loading" role="status"><span className="ink-loader" aria-hidden="true" />正在读取画布预览…</p>}
    </div>}
    {preview && <footer className="share-dialog-footer">
      {published ? <>
        <ShareLink link={published.link} />
        <div className="share-actions">
          <a className="share-action share-action-open" href={canvasSharePath(published.share.token)} target="_blank" rel="noreferrer">
            <span>查看公开页</span><Icon name="external" size={12} />
          </a>
          <button className="share-action share-action-copy" data-copied={published.link.copied || undefined} type="button" onClick={async () => {
            const link = await copyCanvasLink(published.share.token);
            setPublished({ ...published, link });
          }}>
            <Icon name={published.link.copied ? "check" : "copy"} size={13} />
            <span>{published.link.copied ? "已复制" : "复制链接"}</span>
          </button>
        </div>
      </> : <>
        <div>
          <p>任何拿到链接的人都可以查看画布、对话和执行过程，无需登录。</p>
          {publishError && <p className="call-error" role="alert">{publishError}</p>}
        </div>
        {changed ? <button type="button" className="share-action share-action-copy" onClick={reload}>重新预览</button>
          : <button type="button" className="primary share-publish-button" disabled={publishing} onClick={() => void publish()}>
            <Icon name="link" size={14} />{publishing ? "正在生成…" : "生成链接并复制"}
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
  const revokeButtons = useRef(new Map<string, HTMLButtonElement>());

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
      {!connected ? <div className="share-manager-empty">
        <span className="empty-mark" aria-hidden="true"><Icon name="link" size={20} /></span>
        <div className="share-manager-empty-copy">
          <h3>暂无法读取分享</h3>
          <p role="status">联网并登录后可查看和管理分享。</p>
        </div>
      </div>
        : loadError ? <div className="share-manager-empty">
          <span className="empty-mark is-error" aria-hidden="true"><Icon name="alert" size={20} /></span>
          <div className="share-manager-empty-copy">
            <h3>暂时无法读取分享</h3>
            <p className="call-error" role="alert">{loadError}</p>
          </div>
          <button type="button" className="share-action share-action-copy" onClick={() => {
            setLoadError("");
            setAttempt((value) => value + 1);
          }}>重新加载</button>
        </div>
        : !shares ? <>
          <span className="visually-hidden" role="status">正在读取分享…</span>
          <ul className="share-skeleton" aria-hidden="true">
            {[0, 1].map((item) => <li key={item} />)}
          </ul>
        </>
        : shares.length === 0 ? <div className="share-manager-empty">
          <span className="empty-mark" aria-hidden="true"><Icon name="share" size={20} /></span>
          <div className="share-manager-empty-copy">
            <h3>还没有分享的探索</h3>
            <p role="status">在画布标题下或地图地点详情点击「分享探索」，即可生成公开链接。</p>
          </div>
        </div>
        : <>
          <div className="share-manager-summary">
            <span>共 {shares.length} 条公开快照</span>
            <span>拿到链接即可只读查看</span>
          </div>
          <ul className="share-list">
            {shares.map(({ token, title, createdAt }) => {
              const confirming = confirm === token;
              const isCopied = copied?.token === token && copied.link.copied;
              return <li key={token} className="share-card" data-confirming={confirming || undefined}>
                <div className="share-card-head">
                  <h3>{title}</h3>
                </div>
                <div className="share-card-footer">
                  <span className="share-card-time">
                    <Icon name="clock" size={12} />
                    <time dateTime={new Date(createdAt).toISOString()}>{shareTime.format(createdAt)}</time>
                  </span>
                  {!confirming && <div className="share-actions">
                    <a className="share-action share-action-open" href={canvasSharePath(token)} target="_blank" rel="noreferrer"
                      aria-label={`查看公开页：${title}`}>
                      <span>查看公开页</span>
                      <Icon name="external" size={12} />
                    </a>
                    <button type="button" className="share-action share-action-copy"
                      data-copied={isCopied || undefined}
                      aria-label={`${isCopied ? "已复制" : "复制链接"}：${title}`}
                      onClick={async () => {
                        const link = await copyCanvasLink(token);
                        setCopied({ token, link });
                      }}>
                      <Icon name={isCopied ? "check" : "copy"} size={13} />
                      <span>{isCopied ? "已复制" : "复制链接"}</span>
                    </button>
                    <button type="button" className="share-action share-action-revoke" disabled={working}
                      ref={(node) => {
                        if (node) revokeButtons.current.set(token, node);
                        else revokeButtons.current.delete(token);
                      }}
                      aria-label={`撤销：${title}`}
                      onClick={() => { setRevokeError(""); setConfirm(token); }}>
                      <Icon name="trash" size={13} />
                      <span>撤销</span>
                    </button>
                  </div>}
                </div>
                {confirming && <div className="share-confirm" role="region" aria-label={`确认撤销：${title}`}>
                  <div className="share-confirm-copy">
                    <p>撤销后，这个公开链接将失效。</p>
                    {revokeError && <p className="call-error" role="alert">{revokeError}</p>}
                  </div>
                  <div className="share-confirm-actions">
                    <button className="share-action share-action-copy" type="button" disabled={working} autoFocus
                      onClick={() => {
                        setConfirm(undefined);
                        window.requestAnimationFrame(() => revokeButtons.current.get(token)?.focus());
                      }}>取消</button>
                    <button className="share-action share-action-danger" type="button" disabled={working}
                      onClick={() => void revoke(token)}>
                      {working ? "正在撤销…" : "确认撤销"}
                    </button>
                  </div>
                </div>}
                {!confirming && copied?.token === token && <ShareLink link={copied.link} />}
              </li>;
            })}
          </ul>
        </>}
    </div>
  </ShareDialog>;
}
