import type { AccountDecision, ManagedAccount } from "@/lib/account";
import { adminSessionHeader, createAdminSession, requireAdmin } from "../admin-session";
import { limitAuth } from "../auth-rate-limit";
import { recentDiagnostics } from "../diagnostics";
import { serverEnvironment } from "../environment";
import { ApiError, guard, json, readJson } from "../http";
import { usageDashboard } from "../usage";

const fields = `id, username, name, status, created_at AS createdAt, status_changed_at AS changedAt,
  status_changed_by_label AS changedBy`;
const managed = "(username IS NOT NULL OR zhihu_subject IS NOT NULL)";
const transitions = {
  approve: { from: "pending", to: "active" },
  reject: { from: "pending", to: "rejected" },
  disable: { from: "active", to: "disabled" },
} as const;

export const session = {
  GET(request: Request) {
    return guard(async () => {
      requireAdmin(request);
      return json({ ok: true });
    });
  },
  POST(request: Request) {
    return guard(async () => {
      const { key } = await readJson(request);
      await limitAuth(request, "admin-login");
      const session = createAdminSession(key);
      return json({ ok: true }, 200, { "Set-Cookie": adminSessionHeader(request, session.value, session.maxAge) });
    });
  },
  DELETE(request: Request) {
    return guard(async () => {
      await readJson(request);
      return json({ ok: true }, 200, { "Set-Cookie": adminSessionHeader(request) });
    });
  },
};

export function accounts(request: Request) {
  return guard(async () => {
    requireAdmin(request);
    const { results } = await serverEnvironment().DB.prepare(`SELECT ${fields} FROM accounts WHERE ${managed}
      ORDER BY (status = 'pending') DESC, created_at DESC, username`).all<ManagedAccount>();
    return json({ accounts: results });
  });
}

export function review(request: Request) {
  return guard(async () => {
    requireAdmin(request);
    const { id, action } = await readJson(request);
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || typeof action !== "string"
      || (!Object.hasOwn(transitions, action) && action !== "delete")) {
      throw new ApiError(400, "invalid_review", "无法识别该账号或操作。");
    }
    const { DB } = serverEnvironment();
    if (action === "delete") {
      const deletable = "EXISTS (SELECT 1 FROM accounts WHERE id = ? AND username IS NOT NULL AND status = 'disabled')";
      const results = await DB.batch([
        DB.prepare(`DELETE FROM account_reviews WHERE account_id = ? AND ${deletable}`).bind(id, id),
        DB.prepare(`DELETE FROM login_cooldowns WHERE username IN (SELECT username FROM accounts WHERE id = ? AND status = 'disabled')`).bind(id),
        DB.prepare(`DELETE FROM model_usage_calls WHERE owner = ? AND ${deletable}`).bind(id, id),
        DB.prepare(`DELETE FROM daily_model_budget_calls WHERE owner = ? AND ${deletable}`).bind(id, id),
        DB.prepare(`DELETE FROM operations WHERE owner = ? AND ${deletable}`).bind(id, id),
        DB.prepare(`DELETE FROM conversations WHERE owner = ? AND ${deletable}`).bind(id, id),
        DB.prepare(`DELETE FROM accounts WHERE id = ? AND username IS NOT NULL AND status = 'disabled'`).bind(id),
      ]);
      if (!results[results.length - 1].meta.changes) {
        throw new ApiError(409, "account_changed", "仅已停用的账号可以删除，请刷新后重试。");
      }
      return json({ ok: true });
    }
    const { from, to } = transitions[action as AccountDecision];
    const result = await DB.prepare(`UPDATE accounts
      SET status = ?, status_changed_at = ?, status_changed_by_label = '后台密钥', session_version = session_version + 1
      WHERE id = ? AND ${managed} AND status = ?`)
      .bind(to, Date.now(), id, from).run();
    if (!result.meta.changes) throw new ApiError(409, "account_changed", "账号状态已变化，请刷新后重试。");
    return json({ ok: true });
  });
}

export function usage(request: Request) {
  return guard(async () => {
    requireAdmin(request);
    const range = new URL(request.url).searchParams.get("range") ?? "7d";
    if (range !== "today" && range !== "7d" && range !== "30d") {
      throw new ApiError(400, "invalid_usage_range", "请选择有效的统计时间范围。");
    }
    return json(await usageDashboard(range));
  });
}

export function diagnostics(request: Request) {
  return guard(async () => {
    requireAdmin(request);
    return json({ diagnostics: await recentDiagnostics(50) });
  });
}
