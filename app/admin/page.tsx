"use client";

import "@/app/styles/entry.css";
import "@/app/styles/workbench.css";
import "@/app/styles/admin.css";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AccountAction, ManagedAccount, ProbeDiagnostic, UsageDashboard, UsageRange } from "@/lib/account";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { formatCost, formatTokens } from "@/lib/client/usage-stats";

const statusText = { pending: "待审核", active: "已开通", rejected: "未通过", disabled: "已停用" };
const actionText: Record<AccountAction, string> = { approve: "已开通", reject: "未通过", disable: "已停用", delete: "已删除" };
const sessionPath = "/api/admin/session";
const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const ranges: { key: UsageRange; label: string }[] = [
  { key: "today", label: "今天" }, { key: "7d", label: "近 7 天" }, { key: "30d", label: "近 30 天" },
];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "请求失败，请稍后重试。";
}

function sessionRequired(cause: unknown) {
  return cause instanceof ApiRequestError && cause.code === "admin_session_required";
}

export default function AdminPage() {
  const [session, setSession] = useState<"checking" | "guest" | "active">("checking");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"accounts" | "usage" | "diagnostics">("accounts");

  useEffect(() => {
    const controller = new AbortController();
    void api(sessionPath, undefined, "GET", undefined, { signal: controller.signal }).then(() => {
      if (!controller.signal.aborted) setSession("active");
    }, (cause: unknown) => {
      if (controller.signal.aborted) return;
      setSession("guest");
      if (!sessionRequired(cause)) setError(errorMessage(cause));
    });
    return () => controller.abort();
  }, []);

  const onSessionError = useCallback((cause: unknown) => {
    if (!sessionRequired(cause)) return false;
    setSession("guest");
    setError("后台登录已失效，请重新输入密钥。");
    return true;
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = new FormData(event.currentTarget).get("key");
    setPending(true);
    setError("");
    try {
      await api(sessionPath, { key }, "POST");
      setSession("active");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    setError("");
    try {
      await api(sessionPath, {}, "DELETE");
      setSession("guest");
      setTab("accounts");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="admin-shell paper-desk">
      <header className="entry-topbar admin-topbar">
        <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
        <div className="admin-actions">
          <a className="admin-entry" href="/">返回首页</a>
          {session === "active" && <button className="secondary" type="button" disabled={pending}
            onClick={() => void logout()}>退出后台</button>}
        </div>
      </header>
      <main className="admin-main">
        <h1>管理后台</h1>
        {error && <p className="error" role="alert">{error}</p>}
        {session === "checking" && <p role="status">正在检查登录…</p>}
        {session === "guest" && <form className="admin-panel admin-login" method="post" onSubmit={login}>
          <div className="access-field">
            <label htmlFor="admin-key">后台密钥</label>
            <div className="access-input-wrap">
              <input id="admin-key" name="key" type="password" autoComplete="current-password" required maxLength={128}
                spellCheck={false} autoCapitalize="none" disabled={pending} />
            </div>
          </div>
          <button className="primary access-submit" type="submit" disabled={pending}>{pending ? "登录中…" : "进入后台"}</button>
        </form>}
        {session === "active" && <>
          <nav className="admin-tabs" aria-label="后台导航">
            <button type="button" aria-pressed={tab === "accounts"} onClick={() => setTab("accounts")}>账号审核</button>
            <button type="button" aria-pressed={tab === "usage"} onClick={() => setTab("usage")}>用量统计</button>
            <button type="button" aria-pressed={tab === "diagnostics"} onClick={() => setTab("diagnostics")}>断连日志</button>
          </nav>
          {tab === "accounts" ? <AccountsPanel onSessionError={onSessionError} />
            : tab === "usage" ? <UsagePanel onSessionError={onSessionError} />
              : <DiagnosticsPanel onSessionError={onSessionError} />}
        </>}
      </main>
    </div>
  );
}

type PanelProps = { onSessionError: (cause: unknown) => boolean };

function AccountsPanel({ onSessionError }: PanelProps) {
  const [accounts, setAccounts] = useState<ManagedAccount[]>();
  const [version, setVersion] = useState(0);
  const [handling, setHandling] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = () => setVersion((current) => current + 1);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ accounts: ManagedAccount[] }>("/api/admin/accounts", undefined, "GET", undefined, { signal: controller.signal })
      .then(({ accounts }) => {
        if (!controller.signal.aborted) setAccounts(accounts);
      }, (cause: unknown) => {
        if (!controller.signal.aborted && !onSessionError(cause)) {
          setAccounts(undefined);
          setError(errorMessage(cause));
        }
      });
    return () => controller.abort();
  }, [onSessionError, version]);

  async function review(account: ManagedAccount, action: AccountAction) {
    const label = account.username ?? account.name;
    if (action !== "approve" && !window.confirm(action === "delete"
      ? `确定删除 ${label}？该账号的对话记录和用量数据会一并删除，无法恢复。`
      : `确定${action === "reject" ? "拒绝" : "停用"} ${label}？`)) return;
    setHandling(true);
    setNotice("");
    setError("");
    try {
      await api("/api/admin/accounts", { id: account.id, action }, "POST");
      setAccounts(undefined);
      setNotice(`${label} ${actionText[action]}。`);
      refresh();
    } catch (cause) {
      if (!onSessionError(cause)) setError(errorMessage(cause));
    } finally {
      setHandling(false);
    }
  }

  return (
    <section className="admin-panel" aria-labelledby="accounts-title">
      <div className="admin-panel-heading">
        <div>
          <h2 id="accounts-title">账号审核</h2>
          {accounts && <p>{accounts.filter(({ status }) => status === "pending").length} 个待审核申请</p>}
        </div>
        <button className="secondary" type="button" disabled={handling} onClick={() => { setError(""); setNotice(""); refresh(); }}>刷新</button>
      </div>
      {notice && <p className="admin-notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!accounts && !error && <p role="status">正在读取账号…</p>}
      {accounts && <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr>
            <th scope="col">账号</th><th scope="col">状态</th><th scope="col">创建时间</th><th scope="col">最近处理</th><th scope="col">操作</th>
          </tr></thead>
          <tbody>
            {accounts.map((account) => <tr key={account.id}>
              <th scope="row"><strong>{account.name}</strong><small>{account.username ?? "知乎登录"}</small></th>
              <td><span className={`admin-status ${account.status}`}>{statusText[account.status]}</span></td>
              <td>{dateTime.format(account.createdAt)}</td>
              <td>{account.changedAt ? <>{dateTime.format(account.changedAt)}{account.changedBy && <small>{account.changedBy}</small>}</> : "—"}</td>
              <td><div className="admin-actions">
                {account.status === "pending" && <>
                  <button className="primary" type="button" disabled={handling} onClick={() => void review(account, "approve")}>通过</button>
                  <button className="secondary" type="button" disabled={handling} onClick={() => void review(account, "reject")}>拒绝</button>
                </>}
                {account.status === "active" &&
                  <button className="secondary" type="button" disabled={handling} onClick={() => void review(account, "disable")}>停用</button>}
                {account.status === "disabled" && account.username &&
                  <button className="secondary" type="button" disabled={handling} onClick={() => void review(account, "delete")}>删除</button>}
              </div></td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </section>
  );
}

function UsagePanel({ onSessionError }: PanelProps) {
  const [range, setRange] = useState<UsageRange>("7d");
  const [dashboard, setDashboard] = useState<UsageDashboard>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api<UsageDashboard>("/api/admin/usage?range=" + range, undefined, "GET", undefined, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setDashboard(data);
      }, (cause: unknown) => {
        if (!controller.signal.aborted && !onSessionError(cause)) setError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [range, onSessionError, version]);

  function load(next: UsageRange) {
    setError("");
    setDashboard(undefined);
    setRange(next);
    setVersion((current) => current + 1);
  }

  function cost({ cost, calls, unpriced }: UsageDashboard["totals"] | UsageDashboard["accounts"][number]) {
    return formatCost(calls > 0 && calls === unpriced ? undefined : cost);
  }

  const totals = dashboard?.totals;
  const metrics = totals ? [
    ["活跃账号", formatTokens(totals.activeAccounts)],
    ["活跃会话", formatTokens(totals.conversations)],
    ["提问次数", formatTokens(totals.questions)],
    ["模型调用", formatTokens(totals.calls)],
    ["输入 Token", formatTokens(totals.input)],
    ["输出 Token", formatTokens(totals.output)],
    ["预估模型费用", cost(totals)],
  ] : [];

  return (
    <section className="admin-panel" aria-labelledby="usage-title">
      <div className="admin-panel-heading">
        <div><h2 id="usage-title">用量统计</h2>
          {dashboard && <p>北京时间 · 统计自 {dateTime.format(dashboard.startedAt)} 起</p>}
        </div>
        <div className="admin-actions" aria-label="时间范围">
          {ranges.map(({ key, label }) => <button className="secondary" key={key} type="button" aria-pressed={range === key}
            onClick={() => load(key)}>{label}</button>)}
          <button className="secondary" type="button" onClick={() => load(range)}>刷新</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!dashboard && !error && <p role="status">正在读取用量…</p>}
      {dashboard && <>
        <dl className="admin-metrics">
          {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {dashboard.totals.unpriced > 0 &&
          <p className="admin-notice">{formatTokens(dashboard.totals.unpriced)} 次调用未计价，原因可能是供应商未返回完整用量或该模型尚未配置价格。</p>}
        {dashboard.accounts.length === 0 ? <p className="admin-notice">这段时间暂无用量。</p> : <div className="admin-table-wrap">
          <table className="admin-table admin-usage-table">
            <thead><tr><th scope="col">账号</th><th scope="col">会话</th><th scope="col">提问</th><th scope="col">模型调用</th>
              <th scope="col">输入 Token</th><th scope="col">输出 Token</th><th scope="col">预估费用</th><th scope="col">未计价</th></tr></thead>
            <tbody>
              {dashboard.accounts.map((account) => <tr key={account.id}>
                <th scope="row"><strong>{account.name}</strong><small>{account.username}</small></th>
                <td>{formatTokens(account.conversations)}</td><td>{formatTokens(account.questions)}</td>
                <td>{formatTokens(account.calls)}</td><td>{formatTokens(account.input)}</td><td>{formatTokens(account.output)}</td>
                <td>{cost(account)}</td><td>{formatTokens(account.unpriced)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>}
      </>}
    </section>
  );
}

const sourceLabels: Record<ProbeDiagnostic["source"], string> = { server: "服务端", client: "浏览器" };

function DiagnosticsPanel({ onSessionError }: PanelProps) {
  const [items, setItems] = useState<ProbeDiagnostic[]>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ diagnostics: ProbeDiagnostic[] }>("/api/admin/diagnostics", undefined, "GET", undefined, { signal: controller.signal })
      .then(({ diagnostics }) => {
        if (!controller.signal.aborted) setItems(diagnostics);
      }, (cause: unknown) => {
        if (!controller.signal.aborted && !onSessionError(cause)) setError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [onSessionError, version]);

  return (
    <section className="admin-panel" aria-labelledby="diagnostics-title">
      <div className="admin-panel-heading">
        <div>
          <h2 id="diagnostics-title">断连日志</h2>
          <p>最近 50 条运行失败或流中断记录（不含对话内容）</p>
        </div>
        <button className="secondary" type="button" onClick={() => { setError(""); setItems(undefined); setVersion((c) => c + 1); }}>刷新</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p role="status">正在读取断连日志…</p>}
      {items && (items.length === 0 ? <p className="admin-notice">暂无断连或运行异常记录。</p> : <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr>
            <th scope="col">时间</th><th scope="col">来源</th><th scope="col">账号</th><th scope="col">原因</th>
            <th scope="col">耗时 / 静默</th><th scope="col">D1 / HTTP</th><th scope="col">标识</th>
          </tr></thead>
          <tbody>
            {items.map((item) => <tr key={item.id}>
              <td>{dateTime.format(item.createdAt)}</td>
              <td><span className="admin-status">{sourceLabels[item.source]}</span></td>
              <th scope="row">{item.accountName ? <><strong>{item.accountName}</strong><small>{item.username ?? item.owner}</small></> : (item.owner ?? "—")}</th>
              <td><strong>{item.code}</strong>{item.message && <small>{item.message}</small>}</td>
              <td>{item.elapsedMs !== null ? `${(item.elapsedMs / 1000).toFixed(1)}s` : "—"}{item.sinceLastMs !== null && <small>静默 {(item.sinceLastMs / 1000).toFixed(1)}s</small>}</td>
              <td>{item.d1Queries !== null ? `${item.d1Queries} D1` : "—"}{item.httpStatus !== null && <small>HTTP {item.httpStatus}</small>}</td>
              <td>{item.conversationId && <small>chat {item.conversationId.slice(0, 8)}</small>}{item.runId && <small>run {item.runId.slice(0, 8)}</small>}{item.rayId && <small>ray {item.rayId}</small>}{!item.conversationId && !item.runId && !item.rayId && "—"}</td>
            </tr>)}
          </tbody>
        </table>
      </div>)}
    </section>
  );
}
