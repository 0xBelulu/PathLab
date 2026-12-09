"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionView } from "@/lib/account";
import type { ChangelogEntry } from "@/components/about/about-page";
import { AccessForm, EntryShowcase, type Login } from "@/components/auth/auth";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { activeAccount, activeAccountKey, clearLocalSignOut, forgetSession, lockLocalAccount, readSession, rememberSession, signedOut } from "@/lib/client/local-history";
import { Workbench } from "@/components/workbench/workbench";
import type { KanshanAvatarVariant } from "@/lib/person-avatars";

const offlineNotice = "当前离线，联网后可发送消息。";
const zhihuLoginMessages = new Map([
  ["expired", "知乎登录验证未通过，请从本页重新发起。"],
  ["cancelled", "已取消知乎授权。"],
  ["unavailable", "暂时无法完成知乎登录，请稍后重试。"],
  ["disabled", "该账号已停用，请联系管理员。"],
  ["unverified", "知乎没有返回登录校验参数，暂时无法完成登录。"],
  ["token", "未能换取知乎登录凭证，请重新授权。"],
  ["profile", "未能读取知乎账号身份，请稍后重试。"],
]);

export default function WorkbenchPage({ changelog }: { changelog: readonly ChangelogEntry[] }) {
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
  const invalidateSessionCheck = useCallback(() => { ++generation.current; }, []);
  const logout = useRef<Promise<unknown> | undefined>(undefined);
  const loggingIn = useRef(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const avatarUpdate = useRef<{ id: string; avatar: KanshanAvatarVariant }>(undefined);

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

  async function saveAvatar(avatar: KanshanAvatarVariant) {
    if (!session || savingAvatar) return;
    const { id } = session.account;
    setSavingAvatar(true);
    try {
      const saved = await api<{ avatar: KanshanAvatarVariant }>("/api/session", { avatar }, "PATCH", id);
      avatarUpdate.current = { id, avatar: saved.avatar };
      setSession((current) => current?.account.id === id ? { ...current, account: { ...current.account, ...saved } } : current);
      if (activeAccount() === id) {
        void rememberSession({ ...session, account: { ...session.account, ...saved } })
          .catch(() => setCacheError("当前浏览器无法保存本地历史。"));
      }
    } finally {
      setSavingAvatar(false);
    }
  }

  function signOut() {
    invalidateSessionCheck();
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
    async function verify(force = false) {
      if (loggingIn.current || (!force && (tutorialActive.current || inFlight === generation.current))) return;
      clearTimeout(retryTimer);
      const attempt = ++generation.current;
      const account = activeAccount();
      const online = navigator.onLine;
      inFlight = attempt;
      setCheckingConnection(online);
      if (!online) {
        setConnected(false);
        setConnectionError(offlineNotice);
      }
      try {
        if (signedOut()) {
          if (online) void signOutRequest();
          return;
        }
        if (online) {
          try {
            const previousAvatarUpdate = avatarUpdate.current;
            const data = await api<SessionView>("/api/session");
            if (attempt === generation.current) {
              failures = 0;
              // 会话检查可能在头像保存前读到旧值，但在保存之后才送达。
              const latest = avatarUpdate.current;
              if (latest !== previousAvatarUpdate && latest?.id === data.account.id) data.account.avatar = latest.avatar;
              accept(data);
            }
            return;
          } catch (error) {
            if (attempt !== generation.current) return;
            if (error instanceof ApiRequestError && [401, 403].includes(error.status)) {
              if (account) forgetSession(account);
              setSession(undefined);
              setConnected(false);
              setConnectionError("");
              setSessionExpired((previouslyExpired) => previouslyExpired || Boolean(account));
              return;
            }
            // A temporary background check failure does not invalidate a verified session.
            if (navigator.onLine) {
              setConnectionError("暂时无法连接服务器，草稿仍保留。请检查网络或重新连接。");
            } else {
              setConnected(false);
              setConnectionError(offlineNotice);
            }
          }
        }
        const local = await readSession().catch(() => undefined);
        if (attempt !== generation.current) return;
        if (local) setSession((current) => current ?? local);
        if (online && navigator.onLine && ++failures < 3) {
          retryTimer = setTimeout(() => { void verify(); }, failures === 1 ? 2000 : 5000);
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
    const backOnline = () => {
      failures = 0;
      if (!tutorialActive.current) void verify(true);
    };
    const offline = () => { void verify(true); };
    const accountChanged = (event: StorageEvent) => {
      if (event.key !== activeAccountKey || loggingIn.current) return;
      setSession(undefined);
      setConnected(false);
      setBooting(true);
      failures = 0;
      void verify(true);
    };
    void verify(true);
    window.addEventListener("online", backOnline);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", verifyOnline);
    window.addEventListener("storage", accountChanged);
    return () => {
      invalidateSessionCheck();
      clearTimeout(retryTimer);
      reconnect.current = () => {};
      window.removeEventListener("online", backOnline);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", verifyOnline);
      window.removeEventListener("storage", accountChanged);
    };
  }, [invalidateSessionCheck]);

  if (session) return <Workbench key={session.account.id} accountId={session.account.id} changelog={changelog}
    accountName={session.account.name} avatar={session.account.avatar} savingAvatar={savingAvatar} onSaveAvatar={saveAvatar}
    modelCatalog={session.modelCatalog} zhihuReady={session.zhihuReady}
    connected={connected} checkingConnection={checkingConnection} connectionError={connectionError}
    onReconnect={() => reconnect.current()} cacheError={cacheError} onLogout={signOut} onTutorialChange={onTutorialChange} />;

  async function loginWithZhihu() {
    loggingIn.current = true;
    invalidateSessionCheck();
    try {
      await logout.current;
      const locked = signedOut();
      if (locked) await api("/api/session", {}, "DELETE");
      const { url } = await api<{ url: string }>("/api/auth/zhihu", {}, "POST");
      if (locked) clearLocalSignOut();
      window.location.assign(url);
    } finally {
      loggingIn.current = false;
    }
  }

  return <WorkbenchEntry booting={booting} sessionExpired={sessionExpired} loginWithZhihu={loginWithZhihu} login={async (credentials) => {
    loggingIn.current = true;
    invalidateSessionCheck();
    try {
      await logout.current;
      accept(await api<SessionView>("/api/session", credentials, "POST"));
    } finally {
      loggingIn.current = false;
    }
  }} />;
}

function WorkbenchEntry({ booting, sessionExpired, login, loginWithZhihu }: {
  booting: boolean; sessionExpired: boolean; login: Login; loginWithZhihu: () => Promise<void>;
}) {
  const [checkingLogin, setCheckingLogin] = useState(true);
  const [zhihuReady, setZhihuReady] = useState(false);
  const [zhihuMessage, setZhihuMessage] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("zhihu_login");
    if (result) {
      setZhihuMessage(zhihuLoginMessages.get(result) ?? "");
      url.searchParams.delete("zhihu_login");
      window.history.replaceState(null, "", url);
    }
    const controller = new AbortController();
    async function checkLogin() {
      try {
        if (navigator.onLine) {
          const { ready } = await api<{ ready: boolean }>("/api/auth/zhihu", undefined, "GET", undefined,
            { signal: controller.signal, timeoutMs: 2500 });
          if (!controller.signal.aborted) setZhihuReady(ready);
        }
      } catch { /* Password sign-in is still available. */ }
      finally {
        if (!controller.signal.aborted) setCheckingLogin(false);
      }
    }
    void checkLogin();
    window.addEventListener("online", checkLogin);
    return () => {
      controller.abort();
      window.removeEventListener("online", checkLogin);
    };
  }, []);

  return (
    <div className="entry-stage paper-desk">
      <div className="entry-shell">
        <header className="entry-topbar">
          <a className="entry-brand" href="/" aria-label="PathLab 首页">
            <span className="wordmark" lang="en">PathLab<span>.</span></span>
            <span className="entry-brand-divider" aria-hidden="true" />
            <span className="entry-brand-name">路径实验室</span>
          </a>
          <nav className="entry-topbar-links" aria-label="入口导航">
            <a className="entry-tutorial-link" href="/tutorial">免登录看流程</a>
            <a className="entry-home-link" href="/">回到首页</a>
          </nav>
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
            {booting || checkingLogin ? (
              <div className="access-card entry-booting" role="status">
                <span className="ink-loader" aria-hidden="true" />
                <span>正在打开工作台…</span>
              </div>
            ) : (
              <AccessForm login={login} sessionExpired={sessionExpired} loginWithZhihu={zhihuReady ? loginWithZhihu : undefined}
                zhihuMessage={zhihuMessage} />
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
