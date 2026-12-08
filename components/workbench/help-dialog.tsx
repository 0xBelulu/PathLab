"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon, type IconName } from "@/components/ui/icons";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

type QaItem = {
  question: string;
  answer: string;
};

type QaSection = {
  id: string;
  title: string;
  summary: string;
  tone: "apricot" | "sage" | "mist";
  icon: IconName;
  items: readonly QaItem[];
};

const qaSections: readonly QaSection[] = [
  {
    id: "quota",
    title: "费用与额度",
    summary: "公开体验免费，额度每日重置",
    tone: "apricot",
    icon: "clock",
    items: [
      {
        question: "「约 ¥0.xx」是什么？",
        answer: "这是本次推理的算力成本估价，由 PathLab 承担。",
      },
      {
        question: "额度用完怎么办？",
        answer: "每日免费额度按账号发放，北京时间 00:00 重置。用完后仍可查看已有记录，次日可继续探索。",
      },
    ],
  },
  {
    id: "privacy",
    title: "隐私与数据",
    summary: "探索记录默认仅自己可见",
    tone: "sage",
    icon: "lock",
    items: [
      {
        question: "内容保存在哪里？",
        answer: "按账号保存在云端数据库（Cloudflare D1）和本机缓存（IndexedDB），默认仅自己可见。",
      },
      {
        question: "会发给哪些外部服务？",
        answer: "探索上下文用于模型推理，搜索关键词发往知乎检索；后台不查看对话正文。",
      },
      {
        question: "采访和信稿怎么存？",
        answer: "采访和推荐按账号保存，回答用于模型追问和推荐，点「重新寻找」可清空。已提交的请教和信稿也按账号保存。",
      },
      {
        question: "如何撤销或删除？",
        answer: "在「更多 → 分享管理」撤销公开链接。删除探索时，本机与云端的探索、相关请教、浏览记录及公开链接一并清除。",
      },
    ],
  },
  {
    id: "exploration",
    title: "探索与使用",
    summary: "从知乎真实经历出发",
    tone: "mist",
    icon: "compass",
    items: [
      {
        question: "怎么找原作者？",
        answer: "卡片用代称和插画。打开人物详情，就能看到知乎原作者署名和原文。",
      },
      {
        question: "「暂存」会发送吗？",
        answer: "「暂存」只把勾选、答案和小实验收进「本次发送」，随下一条消息一起发出。",
      },
      {
        question: "断网还能看吗？",
        answer: "本机已有的探索和收藏可以离线看，新增的浏览记录会在联网后同步。",
      },
    ],
  },
];

export function QaDialog({ onClose }: { onClose: () => void }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const tablist = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const sheet = useRef<HTMLDivElement>(null);
  const id = useId();
  useSlidingIndicator(tablist, indicator, '[aria-selected="true"]', String(activeIndex));

  useLayoutEffect(() => {
    const node = sheet.current;
    if (!node) return;
    const fit = () => {
      const dialog = node.closest("dialog");
      const page = node.querySelector<HTMLElement>(".qa-reading:not([hidden]) .qa-page");
      if (!dialog || !page) return;
      const pageHeight = page.offsetHeight;
      if (!pageHeight) return;
      const style = getComputedStyle(dialog);
      const maxHeight = Number.parseFloat(style.maxHeight);
      const heading = dialog.querySelector<HTMLElement>(".share-dialog-heading");
      const content = node.parentElement;
      const contentStyle = content ? getComputedStyle(content) : undefined;
      const chrome = (heading?.offsetHeight ?? 0) +
        Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth) +
        (contentStyle ? Number.parseFloat(contentStyle.paddingTop) + Number.parseFloat(contentStyle.paddingBottom) : 0);
      const available = Number.isFinite(maxHeight) ? Math.max(96, maxHeight - chrome) : pageHeight;
      node.style.height = `${Math.round(Math.min(pageHeight, available))}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    const page = node.querySelector<HTMLElement>(".qa-reading:not([hidden]) .qa-page");
    if (page) observer.observe(page);
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [activeIndex]);

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight": nextIndex = (activeIndex + 1) % qaSections.length; break;
      case "ArrowLeft": nextIndex = (activeIndex - 1 + qaSections.length) % qaSections.length; break;
      case "Home": nextIndex = 0; break;
      case "End": nextIndex = qaSections.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActiveIndex(nextIndex);
    tabs.current[nextIndex]?.focus();
  }

  return (
    <ShareDialog
      className="qa-dialog paper-sheet-dialog paper-inset"
      title="常见问题与隐私"
      closeLabel="关闭常见问题与隐私"
      headerActions={
        <div className="qa-tabs paper-switch" data-tone={qaSections[activeIndex].tone} role="tablist" aria-label="问答主题" ref={tablist} onKeyDown={onTabKeyDown}>
          <span className="sliding-tab-indicator paper-switch-indicator" aria-hidden="true" ref={indicator} />
          {qaSections.map((section, index) => (
            <button
              key={section.id}
              ref={(node) => { tabs.current[index] = node; }}
              id={`${id}-${section.id}`}
              type="button"
              className="qa-tab"
              data-switch-label={section.title}
              role="tab"
              aria-selected={index === activeIndex}
              aria-controls={`${id}-${section.id}-page`}
              tabIndex={index === activeIndex ? 0 : -1}
              onClick={() => setActiveIndex(index)}
            >
              <span>{section.title}</span>
            </button>
          ))}
        </div>
      }
      onClose={onClose}
    >
      <div className="qa-dialog-content">
        <div className="qa-sheet" ref={sheet}>
          {qaSections.map((section, index) => (
            <section
              key={section.id}
              id={`${id}-${section.id}-page`}
              className="qa-reading"
              role="tabpanel"
              aria-labelledby={`${id}-${section.id}`}
              hidden={index !== activeIndex}
              tabIndex={0}
            >
              <div className="qa-page paper-tone" data-paper={section.tone}>
                <header className="qa-page-heading">
                  <h3>{section.summary}</h3>
                  <span className="qa-page-stamp" aria-hidden="true"><Icon name={section.icon} size={20} /></span>
                </header>
                <dl className="qa-questions">
                  {section.items.map((item) => (
                    <div className="qa-row" key={item.question}>
                      <dt>{item.question}</dt>
                      <dd>{item.answer}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
          ))}
        </div>
      </div>
    </ShareDialog>
  );
}
