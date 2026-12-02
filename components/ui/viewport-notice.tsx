"use client";

import { useEffect, useState } from "react";

const dismissalKey = "pathlab:viewport-notice-dismissed";
const smallViewportQuery = "(max-width: 850px), (max-height: 500px)";
const phoneAgent = /\b(?:iPhone|iPod|Windows Phone)\b|\bAndroid\b.*\bMobile\b/i;

export function ViewportNotice() {
  const [smallScreen, setSmallScreen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const visible = smallScreen && !dismissed;

  useEffect(() => {
    if (dismissed) return;
    try {
      if (sessionStorage.getItem(dismissalKey) === "1") return;
    } catch { /* 当前页面仍可关闭提示。 */ }

    const viewport = window.matchMedia(smallViewportQuery);
    const phone = phoneAgent.test(navigator.userAgent);
    const update = () => setSmallScreen(phone || viewport.matches);
    update();
    viewport.addEventListener("change", update);
    return () => viewport.removeEventListener("change", update);
  }, [dismissed]);

  function dismiss() {
    setDismissed(true);
    try { sessionStorage.setItem(dismissalKey, "1"); } catch { /* 当前页面仍会收起提示。 */ }
  }

  return (
    <div className={visible ? "viewport-notice" : "viewport-notice-placeholder visually-hidden"}>
      <div role="status" aria-atomic="true">
        {visible && <>
          <h2>大屏体验更好</h2>
          <p>手机或小窗口的画布空间有限，建议用电脑、平板或放大窗口。</p>
        </>}
      </div>
      {visible && <button type="button" onClick={dismiss}>知道了</button>}
    </div>
  );
}
