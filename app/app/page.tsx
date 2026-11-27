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
import { useEffect, useRef, useState } from "react";
import type { SessionView } from "@/lib/account";
import { AccessForm, type Login } from "@/components/auth/auth";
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
    void rememberSession(data).catch(() => setCacheError("当前浏览器无法保存本地历史。"));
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
      if (loggingIn.current || (!reloadLocal && inFlight === generation.current)) return;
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
    onReconnect={() => reconnect.current()} cacheError={cacheError} onLogout={signOut} />;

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
    <div className="entry-shell">
      <header className="entry-topbar">
        <div className="entry-brand">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
        </div>
      </header>
      <main className="entry-main">
        <section className="entry-copy">
          <p className="kicker entry-kicker">PATHLAB · 路径实验室</p>
          <h1 className="entry-title">
            带一个生活里的问题，<br />
            <span className="entry-mark">来画布上看看</span>。
          </h1>
          <p className="entry-intro">
            说说你最近在想的事。你可以在画布上读真实经历、试一种生活安排，再从你在意的地方继续聊。
          </p>
          {booting ? <p className="entry-notice" role="status">正在打开工作台…</p> : <AccessForm login={login} />}
          <ul className="entry-points">
            <li>
              <strong>读真实经历</strong>
              <p>从不同的走法里选一条，看当事人怎样走过，也可以打开知乎原文。</p>
            </li>
            <li>
              <strong>留下关键回答</strong>
              <p>你提交的答案会留在画布上，回来时还能看到自己当时在意什么。</p>
            </li>
            <li>
              <strong>动手试一种可能</strong>
              <p>调一调实验里的条件，看看结果怎么变。想继续聊时再分享给 Agent。</p>
            </li>
          </ul>
        </section>
        <aside className="entry-map" aria-hidden="true">
          <div className="entry-map-frame">
            <svg className="entry-map-svg" viewBox="0 0 420 560" fill="none">
              <g transform="rotate(-9 210 280)"><rect x="53" y="100" width="264" height="335" rx="3" fill="#e8eddf" stroke="#b6c1a7" /></g>
              <g transform="rotate(7 210 280)"><rect x="98" y="140" width="264" height="335" rx="3" fill="#f6e7d1" stroke="#ceb797" /></g>
              <rect x="72" y="122" width="270" height="340" rx="3" fill="#fffdf5" stroke="#c8bfab" />
              <text className="route-num" x="98" y="157">FIELD NOTES / 01</text>
              <rect x="280" y="144" width="36" height="42" fill="#edf0e4" stroke="#8e9d7b" strokeDasharray="3 2" />
              <text className="route-label" x="286" y="170">知乎</text>
              <text className="route-label" x="98" y="236" style={{ fontSize: 24 }}>一段亲历，</text>
              <text className="route-label" x="98" y="275" style={{ fontSize: 24 }}>一些没想到的后来。</text>
              <path d="M98 309h190 M98 329h155 M98 349h170" stroke="#d6d0c1" />
              <path d="M72 405h270" stroke="#d6d0c1" />
              <text className="route-label" x="98" y="437">寄给此刻正在犹豫的你</text>
            </svg>
            <p className="entry-map-caption">先认识他们，再想想自己</p>
          </div>
        </aside>
      </main>
      <footer className="entry-footer">
        <span>PathLab · 路径实验室</span>
      </footer>
    </div>
  );
}
