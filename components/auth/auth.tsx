"use client";

import { useState, useTransition, type FormEvent } from "react";
import { passwordMaxLength, passwordMinLength } from "@/lib/password-policy.cjs";
import { api } from "@/lib/client/client-api";
import { Icon } from "@/components/ui/icons";

export type Login = (credentials: { username: string; password: string }) => Promise<void>;

export function AccessForm({ login }: { login: Login }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const [applying, setApplying] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [username, setUsername] = useState("");

  function switchForm() {
    setApplying(!applying);
    setError("");
    setVisible(false);
    setSubmitted(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { username: String(form.get("username") ?? ""), password: String(form.get("password") ?? "") };
    setUsername(credentials.username);
    setError("");
    startTransition(async () => {
      try {
        if (applying) {
          await api("/api/applications", { ...credentials, name: form.get("name") }, "POST");
          setSubmitted(true);
        } else {
          await login(credentials);
        }
      } catch (error) {
        setError(error instanceof Error ? error.message : "请求失败，请稍后重试。");
      }
    });
  }

  return (
    <form key={applying ? "apply" : "login"} className="access-form" method="post" onSubmit={submit}>
      <div className="access-heading">
        <span className="access-lock" aria-hidden="true"><Icon name="lock" size={15} /></span>
        <div>
          <p className="access-label">{applying ? "申请访问" : "登录 PathLab"}</p>
          <p className="access-hint">{applying ? "通过审核后，用这里设置的用户名和密码登录。" : "用用户名和密码打开你的工作台。"}</p>
        </div>
      </div>
      {submitted ? <p className="access-success" role="status">申请已提交，等待审核。可以在群里提醒管理员。</p> : <>
        {applying && <div className="access-field">
          <label htmlFor="access-name">队内称呼</label>
          <div className="access-input-wrap"><input id="access-name" name="name" autoComplete="nickname"
            required maxLength={40} placeholder="填写管理员认识的名字" disabled={pending} /></div>
        </div>}
        <div className="access-field">
          <label htmlFor="access-username">用户名</label>
          <div className="access-input-wrap"><input id="access-username" name="username" autoComplete="username"
            autoCapitalize="none" spellCheck={false} required maxLength={32} value={username}
            onChange={(event) => setUsername(event.target.value)} disabled={pending}
            placeholder={applying ? "3–32 位字母、数字、短横线或下划线" : "输入用户名"} /></div>
        </div>
        <div className="access-field">
          <label htmlFor="access-password">密码</label>
          <div className="access-input-wrap has-reveal">
            <input id="access-password" name="password" type={visible ? "text" : "password"}
              autoComplete={applying ? "new-password" : "current-password"} required maxLength={passwordMaxLength * 2}
              minLength={applying ? passwordMinLength : undefined} placeholder={applying ? `至少 ${passwordMinLength} 个字符` : "输入密码"} disabled={pending} />
            <button className="access-reveal" type="button" aria-pressed={visible}
              aria-label={visible ? "隐藏密码" : "显示密码"} onClick={() => setVisible((current) => !current)}>
              <Icon name={visible ? "eyeOff" : "eye"} size={16} />
            </button>
          </div>
        </div>
        <button className="primary access-submit" type="submit" disabled={pending}>
          {pending ? <><span className="spinner" aria-hidden="true" />提交中…</>
            : <>{applying ? "提交申请" : "登录"} <Icon name="arrow" size={15} /></>}
        </button>
      </>}
      {error && <p className="error access-error" role="alert">{error}</p>}
      <button className="access-switch" type="button" onClick={switchForm} disabled={pending}>
        {applying ? "返回登录" : "申请访问"}
      </button>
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
