"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Icon } from "./icons";

export function AccessForm({ login }: { login: (key: FormDataEntryValue | null) => Promise<void> }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = new FormData(event.currentTarget).get("key");
    setError("");
    startTransition(async () => {
      try {
        await login(key);
      } catch (error) {
        setError(error instanceof Error ? error.message : "请求失败，请稍后重试。");
      }
    });
  }

  return (
    <form className="access-form" method="post" onSubmit={submit}>
      <div className="access-heading">
        <span className="access-lock" aria-hidden="true"><Icon name="lock" size={15} /></span>
        <div>
          <p className="access-label">个人登录 key</p>
          <p className="access-hint">用分配给你的 key 登录并查看自己的历史。</p>
        </div>
      </div>
      <label className="visually-hidden" htmlFor="key">个人登录 key</label>
      <div className="access-input-wrap">
        <input id="key" name="key" type={visible ? "text" : "password"} autoComplete="current-password"
          required maxLength={128} autoFocus placeholder="输入个人 key" />
        <button className="access-reveal" type="button" aria-pressed={visible}
          aria-label={visible ? "隐藏 key" : "显示 key"} title={visible ? "隐藏 key" : "显示 key"}
          onClick={() => setVisible((current) => !current)}>
          <Icon name={visible ? "eyeOff" : "eye"} size={16} />
        </button>
      </div>
      <button className="primary access-submit" type="submit" disabled={pending}>
        {pending ? <><span className="spinner" aria-hidden="true" />验证中…</> : <>登录 <Icon name="arrow" size={15} /></>}
      </button>
      {error && <p className="error access-error" role="alert">{error}</p>}
    </form>
  );
}

export function SignOut({ onLogout }: { onLogout: () => void }) {

  return (
    <div className="sign-out">
      <button className="secondary sign-out-button" type="button" title="退出登录" onClick={onLogout}>
        <Icon name="logout" size={15} />
        <span>退出登录</span>
      </button>
    </div>
  );
}
