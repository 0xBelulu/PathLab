"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api } from "./client-api";
import { Icon } from "./icons";

function useRequest<T>(path: string, method: "POST" | "DELETE" = "POST") {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [result, setResult] = useState<T | null>(null);

  function run(body: object, onSuccess?: () => void) {
    setError("");
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await api<T>(path, body, method));
        onSuccess?.();
      } catch (error) {
        setError(error instanceof Error ? error.message : "请求失败，请稍后重试。");
      }
    });
  }

  return { pending, error, result, run };
}

export function AccessForm() {
  const router = useRouter();
  const { pending, error, run } = useRequest("/api/session");
  const [visible, setVisible] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run({ code: new FormData(event.currentTarget).get("code") }, () => router.refresh());
  }

  return (
    <form className="access-form" method="post" onSubmit={submit}>
      <div className="access-heading">
        <span className="access-lock" aria-hidden="true"><Icon name="lock" size={15} /></span>
        <div>
          <p className="access-label">评委访问码</p>
          <p className="access-hint">访问码由主办方提供，仅用于本次演示。</p>
        </div>
      </div>
      <label className="visually-hidden" htmlFor="code">评委访问码</label>
      <div className="access-input-wrap">
        <input id="code" name="code" type={visible ? "text" : "password"} autoComplete="current-password"
          required maxLength={128} autoFocus placeholder="输入访问码" />
        <button className="access-reveal" type="button" aria-pressed={visible}
          aria-label={visible ? "隐藏访问码" : "显示访问码"} title={visible ? "隐藏访问码" : "显示访问码"}
          onClick={() => setVisible((current) => !current)}>
          <Icon name={visible ? "eyeOff" : "eye"} size={16} />
        </button>
      </div>
      <button className="access-submit" type="submit" disabled={pending}>
        {pending ? <><span className="spinner" aria-hidden="true" />验证中…</> : <>进入演示 <Icon name="arrow" size={15} /></>}
      </button>
      {error && <p className="error access-error" role="alert">{error}</p>}
    </form>
  );
}

export function SignOut() {
  const router = useRouter();
  const { pending, error, run } = useRequest("/api/session", "DELETE");

  return (
    <div className="sign-out">
      {error && <span className="error" role="alert">{error}</span>}
      <button className="secondary sign-out-button" type="button" disabled={pending}
        title={pending ? "退出中" : "退出登录"} onClick={() => run({}, () => router.refresh())}>
        <Icon name="logout" size={15} />
        <span>{pending ? "退出中…" : "退出登录"}</span>
      </button>
    </div>
  );
}
