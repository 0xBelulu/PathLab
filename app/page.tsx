"use client";

import { useEffect, useRef, useState } from "react";
import type { SessionView } from "@/lib/account";
import { AccessForm } from "./auth";
import { api, ApiRequestError } from "./client-api";
import { activeAccountKey, lockLocalAccount, readSession, rememberSession, signedOut } from "./local-history";
import { Workbench } from "./workbench";

export default function Home() {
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
    modelCatalog={session.modelCatalog} zhihuReady={session.zhihuReady}
    connected={connected} checkingConnection={checkingConnection} connectionError={connectionError} sessionExpired={sessionExpired}
    onReconnect={() => reconnect.current()} cacheError={cacheError} onLogout={signOut} />;

  return <Landing booting={booting} login={async (key) => {
    loggingIn.current = true;
    ++generation.current;
    try {
      await logout.current;
      accept(await api<SessionView>("/api/session", { key }, "POST"));
    } finally {
      loggingIn.current = false;
    }
  }} />;
}

function Landing({ booting, login }: { booting: boolean; login: (key: FormDataEntryValue | null) => Promise<void> }) {
  return (
    <div className="entry-shell">
      <header className="entry-topbar">
        <div className="entry-brand">
          <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
          <span className="topbar-note">Decision simulation</span>
        </div>
        <span className="topbar-note">Try a few paths before choosing one</span>
      </header>
      <main className="entry-main">
        <section className="entry-copy">
          <p className="kicker entry-kicker">PATHLAB · 路径实验室</p>
          <h1 className="entry-title">
            在做决定之前，<br />
            先体验<span className="entry-mark">几种可能的走法</span>。
          </h1>
          <p className="entry-intro">
            输入一个正在犹豫的决定。PathLab 会先问清关键条件，再同时展开几条可能的路，
            把知乎上的相似经历带进来——让你在真正选择之前，<strong>先看见每种走法的样子</strong>。
          </p>
          {booting ? <p className="entry-notice" role="status">正在打开工作台…</p> : <AccessForm login={login} />}
          <ul className="entry-points">
            <li>
              <span>01</span>
              <div>
                <strong>先问清条件</strong>
                <p>主 Agent 会先确认真正影响方向的条件，而不是急着给建议。</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>同时预演几条路</strong>
                <p>每条路都有具体的下一幕，可以并行比较，也可以随时回到岔口。</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>带上真实经历</strong>
                <p>从知乎找到相似处境的人，看看哪些能参考，哪些不能照搬。</p>
              </div>
            </li>
          </ul>
        </section>
        <aside className="entry-map" aria-hidden="true">
          <div className="entry-map-frame">
            <svg className="entry-map-svg" viewBox="0 0 420 560" fill="none">
              <path className="route route-faint" d="M210 546V440" pathLength={1} />
              <path className="route" d="M210 440C210 388 118 394 118 332V212" pathLength={1} />
              <path className="route route-accent" d="M210 440C210 392 210 392 210 334V182" pathLength={1} />
              <path className="route" d="M210 440C210 388 302 394 302 332V240" pathLength={1} />
              <path className="route route-link" d="M126 224C170 154 262 154 294 236" pathLength={1} />
              <circle className="route-pulse" cx="210" cy="546" r="4.5" />
              <circle className="route-node" cx="210" cy="440" r="4" />
              <circle className="route-node" cx="118" cy="198" r="7" />
              <circle className="route-node route-node-accent" cx="210" cy="168" r="7" />
              <circle className="route-node" cx="302" cy="226" r="7" />
              <text className="route-num" x="70" y="196">01</text>
              <text className="route-label" x="70" y="212">条件</text>
              <text className="route-num" x="226" y="156">02</text>
              <text className="route-label" x="226" y="172">分叉</text>
              <text className="route-num" x="318" y="224">03</text>
              <text className="route-label" x="318" y="240">经历</text>
            </svg>
            <p className="entry-map-caption">一张可以反复走的地图</p>
          </div>
        </aside>
      </main>
      <footer className="entry-footer">
        <span>PathLab · 路径实验室</span>
        <span>Every choice deserves a rehearsal</span>
      </footer>
    </div>
  );
}
