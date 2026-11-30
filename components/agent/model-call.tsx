"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardDraftField, CardDraftProgress } from "@/lib/probe-events";
import { callState, elapsedLabel, modelThought, statusText, type ModelCall } from "@/lib/client/call-utils";
import { CallDisclosure, Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";

const fieldLabels: Record<CardDraftField, string> = {
  sourceRef: "填写来源引用", title: "写标题", nickname: "写昵称", personLabel: "写处境说明",
  gender: "填写性别提示", tags: "写事实标签", identity: "写背景", summary: "写摘要",
  relevance: "写参考理由", sections: "写经历详情",
};
const experimentFieldLabels = { title: "写实验标题", description: "写玩法说明", inputs: "配置实验输入", outputs: "配置计算与反馈" };
const number = new Intl.NumberFormat("zh-CN");

function draftActivity({ operation, groups, people, group, person, field, section, experiments, experiment, experimentField,
  questions, question, thoughts, notes, note, noteField, continuations }: CardDraftProgress) {
  if (operation === "update") return "正在生成修改参数";
  if (operation === "remove") return "正在生成删除参数";
  if (operation === "layout") return "正在编排画布";
  if (operation === "notes" || (!operation && notes && !groups && !people)) {
    const activity = noteField === "title" ? "正在写参考文档标题" : noteField === "content" ? "正在写参考文档正文" : "正在写参考文档";
    return note && note > 1 ? `第 ${note} 份参考文档 · ${activity}` : activity;
  }
  if (operation === "thoughts" || (!operation && thoughts && !experiments && !questions && !groups && !people)) return "正在写 Thought";
  if (operation === "questions" || (!operation && questions && !experiments && !groups && !people)) {
    return question && question > 1 ? `第 ${question} 个问题 · 正在写提问` : "正在写问题";
  }
  if (operation === "experiments" || (!operation && experiments)) {
    const activity = experimentField ? `正在${experimentFieldLabels[experimentField]}` : "正在配置实验";
    return experiment ? `第 ${experiment} 个实验 · ${activity}` : activity;
  }
  if (operation === "continuations" || (!operation && continuations && !groups && !people)) return "正在准备继续邀请";
  if (!operation && !groups && !people) return "正在生成画布改动";
  const position = [group && `第 ${group} 类`, person && `第 ${person} 位人物`].filter(Boolean);
  const activity = section ? `正在写第 ${section} 段经历详情` : field ? `正在${fieldLabels[field]}` : "正在撰写卡片";
  return [...position, activity].join(" · ");
}

export function modelDraftActivity(drafts: NonNullable<ModelCall["drafts"]>) {
  const [draft, ...others] = Object.values(drafts);
  if (others.length || !draft) return "正在生成画布内容";
  if (draft.kind === "question") return "正在写问题";
  if (draft.kind === "continuation") return "正在准备继续邀请";
  const { operation, experiments, groups, people, questions, thoughts, notes, continuations } = draft.progress;
  if (operation === "update" || operation === "remove" || operation === "layout" || operation === "questions" ||
      operation === "thoughts" || operation === "continuations") {
    return draftActivity(draft.progress);
  }
  if (operation === "notes" || (!operation && notes && !groups && !people)) return "正在写参考文档";
  if (!operation && thoughts && !experiments && !questions && !groups && !people) return "正在写 Thought";
  if (!operation && questions && !experiments && !groups && !people) return "正在写问题";
  if (operation === "experiments" || (!operation && experiments)) return "正在配置实验";
  if (operation === "groups" || groups || people) return "正在撰写卡片";
  if (continuations) return "正在准备继续邀请";
  return "正在生成画布改动";
}

export function ModelDraftRows({ drafts }: { drafts?: ModelCall["drafts"] }) {
  const panel = useRef<HTMLDivElement>(null);
  const [lastDrafts, setLastDrafts] = useState(drafts);
  if (drafts && drafts !== lastDrafts) setLastDrafts(drafts);

  useEffect(() => {
    if (drafts || !lastDrafts || !panel.current) return;
    let cancelled = false;
    void Promise.allSettled(panel.current.getAnimations().map((animation) => animation.finished)).then(() => {
      if (!cancelled) setLastDrafts(undefined);
    });
    return () => { cancelled = true; };
  }, [drafts, lastDrafts]);

  if (!lastDrafts) return null;
  return <Reveal ref={panel} className="card-draft-reveal" open={Boolean(drafts)}>
    {Object.entries(drafts ?? lastDrafts).map(([index, draft]) => {
      const progress = draft.kind === "cards" ? draft.progress : undefined;
      return <div className="card-draft-row" key={index}>
        <span className="tool-icon"><Icon name={draft.kind === "continuation" || progress?.operation === "continuations" ? "arrow"
          : !progress || progress.operation === "questions" ? "question" : "document"} size={14} /></span>
        <div className="card-draft-copy">
          <p>{progress ? draftActivity(progress) : draft.kind === "continuation" ? "正在准备继续邀请" : "正在写问题"}</p>
          {progress && <p className="card-draft-meta">
            {progress.groups > 0 && <span>已写完 {progress.groups} 个类别草稿</span>}
            {progress.people > 0 && <span>已写完 {progress.people} 份人物草稿</span>}
            {!!progress.questions && <span>已写完 {progress.questions} 个问题草稿</span>}
            {!!progress.experiments && <span>已写完 {progress.experiments} 个实验草稿</span>}
            {!!progress.thoughts && <span>已写完 {progress.thoughts} 张 Thought 草稿</span>}
            {!!progress.notes && <span>已写完 {progress.notes} 份参考文档草稿</span>}
            <span>参数已生成 {number.format(progress.argumentChars)} 字符</span>
          </p>}
        </div>
      </div>;
    })}
  </Reveal>;
}

export function ModelInlineCall({ call, ended, live }: {
  call: ModelCall; ended: boolean; live: boolean;
}) {
  const thought = modelThought(call);
  const running = live && !ended && call.durationMs === undefined;
  const thinking = running && Boolean(thought) && !call.streamPhase;
  const [disclosure, setDisclosure] = useState({ thinking, open: thinking });
  const open = thinking === disclosure.thinking ? disclosure.open : thinking;
  if (thinking !== disclosure.thinking) setDisclosure({ thinking, open });
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    if (open && follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, thought]);

  const status = thought && call.durationMs !== undefined && !call.error
    ? `耗时 ${elapsedLabel(call.durationMs)}` : statusText(call, ended);
  return <>
    {(thought || call.error) && <CallDisclosure title={thought ? thinking ? "正在思考" : "思考" : "模型调用异常"}
      icon="thinking" state={callState(call, ended)} status={running && call.drafts ? undefined : status}
      open={open} onOpenChange={(expanded) => setDisclosure({ thinking, open: expanded })}
      scrollRef={scroll} onScroll={(event) => {
        const element = event.currentTarget;
        follow.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 8;
      }}>
      {thought && <p className="thinking-preview">{thought}</p>}
      {call.error && <p className="call-error"><code>{call.error.code} </code>{call.error.message}</p>}
    </CallDisclosure>}
  </>;
}
