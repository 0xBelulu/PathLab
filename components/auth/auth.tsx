"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { passwordMaxLength, passwordMinLength } from "@/lib/password-policy.cjs";
import { api } from "@/lib/client/client-api";
import { kanshanAvatarSrc } from "@/lib/person-avatars";
import { Icon } from "@/components/ui/icons";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

export type Login = (credentials: { username: string; password: string }) => Promise<void>;

export function AccessForm({ login, sessionExpired = false, loginWithZhihu, zhihuMessage = "" }: {
  login: Login; sessionExpired?: boolean; loginWithZhihu?: () => Promise<void>; zhihuMessage?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [zhihuPending, startZhihuTransition] = useTransition();
  const [error, setError] = useState("");
  const [oauthMessage, setOAuthMessage] = useState(zhihuMessage);
  const waiting = pending || zhihuPending;
  const [visible, setVisible] = useState(false);
  const [applying, setApplying] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [username, setUsername] = useState("");
  const tabsRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const applyTabRef = useRef<HTMLButtonElement>(null);
  const nameFieldRef = useRef<HTMLDivElement>(null);

  useSlidingIndicator(tabsRef, indicatorRef, '[aria-selected="true"]', String(applying));

  useEffect(() => {
    if (applying) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && nameFieldRef.current?.contains(active)) {
      active.blur();
    }
  }, [applying]);

  function switchMode(nextApplying: boolean) {
    if (nextApplying === applying && !submitted) return;
    setApplying(nextApplying);
    setError("");
    setVisible(false);
    setSubmitted(false);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waiting) return;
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

  function startZhihuLogin() {
    if (!loginWithZhihu || waiting) return;
    setOAuthMessage("");
    setError("");
    startZhihuTransition(async () => {
      try {
        await loginWithZhihu();
      } catch (cause) {
        setOAuthMessage(cause instanceof Error ? cause.message : "暂时无法打开知乎授权，请稍后重试。");
      }
    });
  }

  return (
    <div className="access-card paper-card paper-inset" data-mode={applying ? "apply" : "login"}>
      <div className="access-card-head">
        <div
          className="access-tabs paper-switch"
          role="tablist"
          aria-label="通行方式"
          ref={tabsRef}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? false : event.key === "End" ? true : !applying;
            switchMode(next);
            (next ? applyTabRef : loginTabRef).current?.focus();
          }}
        >
          <span className="sliding-tab-indicator paper-switch-indicator" aria-hidden="true" ref={indicatorRef} />
          <button
            ref={loginTabRef}
            type="button"
            role="tab"
            aria-selected={!applying}
            tabIndex={!applying ? 0 : -1}
            disabled={waiting}
            onClick={() => switchMode(false)}
          >
            登录
          </button>
          <button
            ref={applyTabRef}
            type="button"
            role="tab"
            aria-selected={applying}
            tabIndex={applying ? 0 : -1}
            disabled={waiting}
            onClick={() => switchMode(true)}
          >
            申请访问
          </button>
        </div>
        <span className="access-serial" aria-hidden="true">PASS · 01</span>
      </div>
      <p key={applying ? "apply-hint" : "login-hint"} className="access-hint" role={!applying && sessionExpired ? "status" : undefined}>
        {applying ? "填写称呼与账号信息，审核通过后即可使用。" : sessionExpired ? "登录已失效，请重新登录。" :
          loginWithZhihu ? "首次使用知乎登录会自动开通工作台。" : "用用户名和密码打开你的工作台。"}
      </p>
      {!applying && loginWithZhihu && <button className="paper-action is-primary access-zhihu" type="button"
        disabled={waiting} onClick={startZhihuLogin}>
        {zhihuPending ? <><span className="spinner" aria-hidden="true" />正在打开知乎…</> : "使用知乎登录"}
      </button>}
      {!applying && oauthMessage && <p className="error access-error" role="status">{oauthMessage}</p>}

      {submitted ? (
        <div className="access-receipt" role="status">
          <div className="access-receipt-mark" aria-hidden="true">
            <Icon name="check" size={16} />
          </div>
          <div className="access-receipt-copy">
            <strong>申请已收妥</strong>
            <p>等待审核通过后，就可以用刚设好的用户名和密码登录。可以在群里提醒管理员。</p>
            <button type="button" className="paper-action access-receipt-back" onClick={() => switchMode(false)}>
              返回登录
            </button>
          </div>
        </div>
      ) : (
        <form className="access-form" method="post" onSubmit={submit}>
          <div
            ref={nameFieldRef}
            className="access-extra-panel"
            data-open={applying}
            inert={!applying}
            aria-hidden={!applying}
          >
            <div className="access-extra-clip">
              <div className="access-extra-inner">
                <div className="access-field">
                  <label htmlFor="access-name">队内称呼</label>
                  <div className="access-input-wrap">
                    <input
                      id="access-name"
                      name="name"
                      autoComplete="nickname"
                      required={applying}
                      maxLength={40}
                      tabIndex={applying ? undefined : -1}
                      placeholder="填写管理员认识的名字"
                      disabled={waiting || !applying}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="access-field">
            <label htmlFor="access-username">用户名</label>
            <div className="access-input-wrap">
              <input
                id="access-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={32}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={waiting}
                placeholder={applying ? "3–32 位字母、数字、短横线或下划线" : "输入用户名"}
              />
            </div>
          </div>
          <div className="access-field">
            <label htmlFor="access-password">密码</label>
            <div className="access-input-wrap has-reveal">
              <input
                id="access-password"
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={applying ? "new-password" : "current-password"}
                required
                maxLength={passwordMaxLength * 2}
                minLength={applying ? passwordMinLength : undefined}
                placeholder={applying ? `至少 ${passwordMinLength} 个字符` : "输入密码"}
                disabled={waiting}
              />
              <button
                className="access-reveal"
                type="button"
                aria-pressed={visible}
                aria-label={visible ? "隐藏密码" : "显示密码"}
                onClick={() => setVisible((current) => !current)}
              >
                <Icon name={visible ? "eyeOff" : "eye"} size={16} />
              </button>
            </div>
          </div>
          {error && <p className="error access-error" role="alert">{error}</p>}
          <button className={`access-submit ${!applying && loginWithZhihu ? "paper-action" : "primary"}`}
            type="submit" disabled={waiting}>
            {pending ? (
              <><span className="spinner" aria-hidden="true" />提交中…</>
            ) : (
              <span key={applying ? "apply-btn" : "login-btn"} className="access-submit-label">
                <span>{applying ? "提交申请" : loginWithZhihu ? "用密码登录" : "登录工作台"}</span>
                <Icon name="arrow" size={15} className="arrow-nudge" />
              </span>
            )}
          </button>
        </form>
      )}
    </div>
  );
}

/** 田野明信片叠：仅作氛围预览的静态纸质视觉，复用首页与工作台的纸张语言。 */
export function EntryShowcase() {
  return (
    <aside className="entry-field" aria-hidden="true">
      <div className="entry-field-stage">
        <svg className="entry-contours" viewBox="0 0 480 540" fill="none">
          <path d="M18 112C92 78 168 108 242 74S376 32 466 64" stroke="currentColor" strokeOpacity=".28" strokeWidth="1" />
          <path d="M8 152C96 118 172 152 252 114S386 74 474 106" stroke="currentColor" strokeOpacity=".2" strokeWidth="1" />
          <path d="M16 446C106 418 176 458 264 422S384 382 464 410" stroke="currentColor" strokeOpacity=".24" strokeWidth="1" />
          <path d="M34 480C122 456 186 490 272 456S394 418 468 442" stroke="currentColor" strokeOpacity=".16" strokeWidth="1" />
          <path d="M36 416C116 378 188 386 266 340S374 236 446 186" stroke="var(--accent)" strokeOpacity=".42" strokeWidth="1.4" strokeDasharray="2 6" strokeLinecap="round" />
          <circle cx="36" cy="416" r="3.5" fill="#455947" fillOpacity=".72" />
          <circle cx="446" cy="186" r="3.5" fill="var(--accent)" fillOpacity=".82" />
          <circle cx="446" cy="186" r="8.5" stroke="var(--accent)" strokeOpacity=".28" strokeWidth="1" />
        </svg>

        <div className="entry-deck">
          <div className="entry-card-back is-sage" />
          <div className="entry-card-back is-apricot" />

          <article className="entry-postcard">
            <span className="entry-tape" />
            <header className="entry-postcard-head">
              <span className="entry-postcard-code">FIELD NOTES · 01</span>
              <span className="entry-stamp">知乎亲历</span>
            </header>

            <div className="entry-postcard-body">
              <p className="entry-postcard-quote">
                一段亲历，<br />
                一些没想到的后来。
              </p>
              <p className="entry-postcard-excerpt">
                把散在长文角落里的处境与代价摊开，在别人的走法里，照见自己想留住什么。
              </p>
            </div>

            <div className="entry-postcard-sample">
              <div className="entry-sample-avatars">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={kanshanAvatarSrc("glasses")} alt="" width={36} height={36} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={kanshanAvatarSrc("beret")} alt="" width={36} height={36} />
              </div>
              <div className="entry-sample-copy">
                <div className="entry-sample-person">
                  <strong>周行</strong>
                  <span>独居第 3 年 · 晚饭后放下手机</span>
                </div>
                <div className="entry-sample-tags">
                  <span>手机放客厅</span>
                  <span>睡前看书</span>
                </div>
              </div>
            </div>

            <footer className="entry-postcard-foot">
              <span>寄给此刻正在犹豫的你</span>
              <span>ATLAS · 01</span>
            </footer>
          </article>
        </div>

        <p className="entry-field-caption">先认识他们，再想想自己</p>
      </div>
    </aside>
  );
}
