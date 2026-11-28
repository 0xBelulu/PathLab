"use client";

// 工作台相关样式只在 /app 加载，首页不再背上这 ~150KB。
import "@/app/styles/base.css";
import "@/app/styles/entry.css";
import "@/app/styles/workbench.css";
import "@/app/styles/history.css";
import "@/app/styles/tutorial.css";
import "@/app/styles/replay.css";
import "@/app/styles/agent-status.css";
import "@/app/styles/canvas-viewport.css";
import "@/app/styles/atlas.css";
import "@/app/styles/atlas-motion.css";
import "@/app/styles/canvas.css";
import "@/app/styles/experiences.css";
import "@/app/styles/shares.css";
import "@/app/styles/kanshan.css";
import "@/app/styles/motion.css";
import "@/app/styles/notebook.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionView } from "@/lib/account";
import { AccessForm, EntryShowcase, type Login } from "@/components/auth/auth";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { activeAccountKey, lockLocalAccount, readSession, rememberSession, signedOut } from "@/lib/client/local-history";
import { Workbench } from "@/components/workbench/workbench";

export default function WorkbenchPage() {
  const [session, setSession] = useState<SessionView>();
  const [booting, setBooting] = useState(true);
  const [connected, setConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [sessionExpired, setSessionExpired] = useState(false);
  const tutorialActive = useRef(false);
  const onTutorialChange = useCallback((active: boolean) => { tutorialActive.current = active; }, []);
  const reconnect = useRef<() => void>(() => {});
  const [cacheError, setCacheError] = useState("");
  const generation = useRef(0);
  const logout = useRef<Promise<unknown> | undefined>(undefined);
  const loggingIn = useRef(false);

  function accept(data: SessionView) {
    setSession(data);
    setConnected(true);
    setCheckingConnection(false);
    setConnectionError("");
    setSessionExpired(false);
    setCacheError("");
    if (!tutorialActive.current) void rememberSession(data).catch(() => setCacheError("当前浏览器无法保存本地历史。"));
  }

  function signOutRequest() {
    return logout.current ??= api("/api/session", {}, "DELETE")
      .catch(() => undefined).finally(() => { logout.current = undefined; });
  }

  function signOut() {
    ++generation.current;
    lockLocalAccount();
    setSession(undefined);
    setConnected(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("conversation");
    window.history.replaceState(null, "", url);
    if (navigator.onLine) void signOutRequest();
  }

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => setCacheError("当前浏览器无法离线打开工作台。"));
    }
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let inFlight: number | undefined;
    async function verify(reloadLocal = false) {
      if (loggingIn.current || (!reloadLocal && (tutorialActive.current || inFlight === generation.current))) return;
      clearTimeout(retryTimer);
      const attempt = ++generation.current;
      inFlight = attempt;
      setCheckingConnection(true);
      try {
        if (reloadLocal) {
          const local = await readSession().catch(() => undefined);
          if (attempt !== generation.current) return;
          setSession(local);
          setConnected(false);
          if (local) setBooting(false);
        }
        if (signedOut()) {
          if (navigator.onLine) void signOutRequest();
          return;
        }
        if (!navigator.onLine) {
          setConnected(false);
          setConnectionError("当前离线，联网后可发送消息。");
          return;
        }
        const data = await api<SessionView>("/api/session");
        if (attempt === generation.current) {
          failures = 0;
          accept(data);
        }
      } catch (error) {
        if (attempt === generation.current) {
          const expired = error instanceof ApiRequestError && [401, 403].includes(error.status);
          // A temporary background check failure does not invalidate a verified session.
          setConnected((verified) => expired || !navigator.onLine ? false : verified);
          setSessionExpired(expired);
          setConnectionError(expired ? "登录已失效，请重新登录后发送。" : "暂时无法连接服务器，草稿仍保留。请检查网络或重新连接。");
          if (!expired && navigator.onLine && ++failures < 3) {
            retryTimer = setTimeout(() => { void verify(); }, failures === 1 ? 2000 : 5000);
          }
        }
      } finally {
        if (inFlight === attempt) inFlight = undefined;
        if (attempt === generation.current) {
          setCheckingConnection(false);
          setBooting(false);
        }
      }
    }
    reconnect.current = () => { failures = 0; void verify(); };
    const verifyOnline = () => { void verify(); };
    const backOnline = () => { failures = 0; void verify(); };
    const offline = () => {
      ++generation.current;
      clearTimeout(retryTimer);
      setConnected(false);
      setCheckingConnection(false);
      setConnectionError("当前离线，联网后可发送消息。");
      setBooting(false);
    };
    const accountChanged = (event: StorageEvent) => {
      if (event.key !== activeAccountKey) return;
      setSession(undefined);
      setConnected(false);
      void verify(true);
    };
    void verify(true);
    window.addEventListener("online", backOnline);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", verifyOnline);
    window.addEventListener("storage", accountChanged);
    return () => {
      ++generation.current;
      clearTimeout(retryTimer);
      reconnect.current = () => {};
      window.removeEventListener("online", backOnline);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", verifyOnline);
      window.removeEventListener("storage", accountChanged);
    };
  }, []);

  if (session) return <Workbench key={session.account.id} accountId={session.account.id}
    accountName={session.account.name} modelCatalog={session.modelCatalog} zhihuReady={session.zhihuReady}
    connected={connected} checkingConnection={checkingConnection} connectionError={connectionError} sessionExpired={sessionExpired}
    onReconnect={() => reconnect.current()} cacheError={cacheError} onLogout={signOut} onTutorialChange={onTutorialChange} />;

  return <WorkbenchEntry booting={booting} login={async (credentials) => {
    loggingIn.current = true;
    ++generation.current;
    try {
      await logout.current;
      accept(await api<SessionView>("/api/session", credentials, "POST"));
    } finally {
      loggingIn.current = false;
    }
  }} />;
}

function WorkbenchEntry({ booting, login }: { booting: boolean; login: Login }) {
  return (
    <div className="entry-stage">
      <div className="entry-shell">
        <header className="entry-topbar">
          <a className="entry-brand" href="/" aria-label="PathLab 首页">
            <span className="wordmark" lang="en">PathLab<span>.</span></span>
            <span className="entry-brand-divider" aria-hidden="true" />
            <span className="entry-brand-name">路径实验室</span>
          </a>
          <a className="entry-home-link" href="/">回到首页</a>
        </header>
        <main className="entry-main">
          <section className="entry-copy">
            <p className="entry-eyebrow"><span aria-hidden="true" />路径实验室 · 进入工作台</p>
            <h1 className="entry-title">
              <span>把放不下的问题，</span>
              <span>带进工作台。</span>
            </h1>
            <p className="entry-intro">
              在这里写下最近在想的事，翻看知乎里的真实亲历，把线索慢慢留到画布和地图上。
            </p>
            {booting ? (
              <div className="access-card entry-booting" role="status">
                <span className="ink-loader" aria-hidden="true" />
                <span>正在打开工作台…</span>
              </div>
            ) : (
              <AccessForm login={login} />
            )}
          </section>
          <EntryShowcase />
        </main>
        <footer className="entry-footer">
          <span>PathLab · 路径实验室</span>
          <span>从一个念头出发</span>
        </footer>
      </div>
    </div>
  );
}
