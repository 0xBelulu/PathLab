"use client";

import { memo, useMemo } from "react";
import { useCopyFeedback } from "@/hooks/use-copy-feedback";
import { Icon } from "@/components/ui/icons";

// memo 避免流式事件频繁重渲染时反复序列化大对象（Agent 面板始终挂载）。
export const DataBlock = memo(function DataBlock({ label, value }: { label: string; value: unknown }) {
  const { state: copyState, copy } = useCopyFeedback();
  const content = useMemo(() => typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? ""), [value]);

  return (
    <div className="data-block">
      <div className="data-label">
        <span>{label}</span>
        <button type="button" className="paper-action is-quiet icon-button copy-button" data-copied={copyState === "ok" || undefined}
          aria-label={`复制${label}`} title={`复制${label}`} onClick={() => void copy(content)}>
          {copyState === "ok" ? <><Icon name="check" size={14} /><span>已复制</span></>
            : copyState === "fail" ? <span>无法复制</span>
              : <Icon name="copy" size={15} />}
        </button>
      </div>
      <span className="visually-hidden" role="status">
        {copyState === "ok" ? "已复制" : copyState === "fail" ? "无法复制" : ""}
      </span>
      <pre>{content}</pre>
    </div>
  );
});
