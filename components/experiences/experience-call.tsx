import { toolNames } from "@/lib/tool-names";
import { record, type ToolCallView } from "@/lib/client/call-utils";
import { Icon } from "@/components/ui/icons";
import type { ExperienceChange } from "@/lib/experiences";

const actions = { add: "新建", update: "修改", remove: "删除" };
const fieldNames: Record<string, string> = {
  title: "故事标题", nickname: "昵称", personLabel: "处境说明", gender: "性别标记", tags: "标签", identity: "人物背景",
  summary: "摘要", relevance: "关联说明", sections: "经历详情", groupId: "所属类别",
  description: "玩法说明", inputs: "输入", outputs: "反馈", question: "题干", type: "作答方式", options: "选项", items: "问题列表", order: "阅读顺序",
  intro: "引子", branches: "思想分支", content: "正文",
};
const kindNames = { title: "探索标题", group: "类别", question: "问题", experiment: "实验", thought: "Thought", note: "参考文档", continuation: "继续邀请", section: "分段", layout: "布局" };
type ChangeRow = Omit<ExperienceChange, "status"> & {
  status: ExperienceChange["status"] | "valid" | "pending" | "unknown" | "failed";
  count?: number;
};
function text(value: unknown) { return typeof value === "string" ? value : ""; }
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

function changeRows(call: ToolCallView, ended: boolean): ChangeRow[] {
  const output = record(call.output), input = record(call.input);
  const receipts = output?.changes ?? output?.checks;
  if (Array.isArray(receipts)) return receipts.flatMap((raw) => {
    const row = record(raw);
    if (!row || !(row.operation === "add" || row.operation === "update" || row.operation === "remove") ||
      !(row.status === "success" || row.status === "skipped" || row.status === "valid")) return [];
    return [{ operation: row.operation, status: row.status, label: text(row.label) || "人物卡片",
      ...(typeof row.kind === "string" && Object.hasOwn(kindNames, row.kind) ? { kind: row.kind as keyof typeof kindNames } : {}),
      fields: list(row.fields).filter((field): field is string => typeof field === "string"), message: text(row.message) }];
  });
  // Older archives have only successful ID lists. Show confirmed counts, without
  // matching additions by position: skipped items and upserts can change their order.
  if (output && ["added", "updated", "removed"].some((key) => Array.isArray(output[key]))) {
    return ([ ["add", "added"], ["update", "updated"], ["remove", "removed"] ] as const).flatMap(([operation, key]) => {
      const count = list(output[key]).length;
      return count ? [{ operation, status: "success" as const, label: `${count} 张人物卡片`, count }] : [];
    });
  }
  const status = call.error ? "failed" : call.durationMs === undefined && !ended ? "pending" : "unknown";
  const title: ChangeRow[] = typeof input?.title === "string" ? [{ kind: "title", operation: "add", status, label: input.title }] : [];
  const groups: ChangeRow[] = list(input?.groups).flatMap((raw) => {
    const group = record(raw);
    return [{ kind: "group" as const, operation: group?.id ? "update" as const : "add" as const, status, label: text(group?.title) || "类别卡" },
      ...list(group?.people).map((rawPerson): ChangeRow => {
        const person = record(rawPerson);
        return { operation: "add" as const, status, label: text(person?.nickname) || text(person?.personLabel) || "人物卡片" };
      })];
  });
  const questions: ChangeRow[] = list(input?.questions).map((raw) => {
    const value = record(raw);
    return { kind: "question", operation: value?.id ? "update" : "add", status, label: text(value?.title) || text(value?.question) || "问题" };
  });
  const experiments: ChangeRow[] = list(input?.experiments).map((raw) => {
    const value = record(raw);
    return { kind: "experiment", operation: value?.id ? "update" : "add", status, label: text(value?.title) || "实验" };
  });
  const thoughts: ChangeRow[] = list(input?.thoughts).map((raw) => {
    const value = record(raw);
    return { kind: "thought", operation: value?.id ? "update" : "add", status, label: text(value?.title) || "Thought" };
  });
  const notes: ChangeRow[] = list(input?.notes).map((raw) => {
    const value = record(raw);
    return { kind: "note", operation: value?.id === undefined ? "add" : "update", status, label: text(value?.title) || "参考文档" };
  });
  const continuations: ChangeRow[] = list(input?.continuations).map((raw) => {
    const value = record(raw);
    return { kind: "continuation", operation: "add", status, label: text(value?.invitation) || text(value?.request) || "继续邀请" };
  });
  const layout: ChangeRow[] = input?.layout === undefined ? [] : [{ kind: "layout", operation: "update", status, label: "画布编排" }];
  return title.concat(groups, questions, experiments, thoughts, notes, continuations, layout, (["add", "update", "remove"] as const).flatMap((operation) => list(input?.[operation]).map((raw, index) => {
    const value = record(raw);
    return { operation, status, label: text(value?.nickname) || text(value?.personLabel) || text(value?.title) ||
      (operation === "remove" ? "待删除的内容" : `第 ${index + 1} 张待${actions[operation]}卡片`) };
  })));
}

export function ExperienceToolPreview({ call, ended }: { call: ToolCallView; ended: boolean }) {
  const output = record(call.output);
  const waiting = call.durationMs === undefined && !ended && !call.error;
  if (call.name === toolNames.readCanvas) {
    const items = list(output?.items).map(record).filter((item) => item !== undefined);
    const groups = list(output?.groups).map(record).filter((group) => group !== undefined);
    const questions = list(output?.questions).map(record).filter((question) => question !== undefined);
    const experiments = list(output?.experiments).map(record).filter((experiment) => experiment !== undefined);
    const thoughts = list(output?.thoughts).map(record).filter((thought) => thought !== undefined);
    const notes = list(output?.notes).map(record).filter((note) => note !== undefined);
    const continuations = list(output?.continuations).map(record).filter((continuation) => continuation !== undefined);
    const missing = list(output?.missing).length;
    const hasOtherCards = questions.length > 0 || experiments.length > 0 || thoughts.length > 0 || notes.length > 0 || continuations.length > 0;
    const readSummary = [
      ...(groups.length ? [`${groups.length} 组`] : []),
      ...(items.length || !hasOtherCards ? [`${items.length} 张人物卡片`] : []),
      ...(questions.length ? [`${questions.length} 个问题`] : []),
      ...(experiments.length ? [`${experiments.length} 个实验`] : []),
      ...(thoughts.length ? [`${thoughts.length} 张 Thought`] : []),
      ...(notes.length ? [`${notes.length} 份参考文档`] : []),
      ...(continuations.length ? [`${continuations.length} 个继续邀请`] : []),
    ].join(" · ");
    return <div className="experience-tool-preview">
      <p className="experience-change-summary">{output ? "已读取 " + readSummary : call.error ? "未能读取画布" : waiting ? "正在读取画布…" : "未收到读取结果"}</p>
      {items.length > 0 && <ul className="experience-read-list">{items.map((item, index) => <li key={index}>
        <strong>{text(item.nickname) || text(item.personLabel) || text(item.title) || "人物卡片"}</strong>
        {typeof item.nickname === "string" && typeof item.personLabel === "string" && <span className="experience-read-description">{item.personLabel}</span>}
        {groups.length > 0 && <span className="experience-read-description">{text(groups.find((group) => group.id === item.groupId)?.title)}</span>}
        {typeof item.summary === "string" && <p>{item.summary}</p>}
      </li>)}</ul>}
      {hasOtherCards && <ul className="experience-read-list">
        {questions.map((item, index) => <li key={"question-" + index}><strong>问题 · {text(item.title) || text(item.question)}</strong></li>)}
        {experiments.map((item, index) => <li key={"experiment-" + index}><strong>实验 · {text(item.title)}</strong></li>)}
        {thoughts.map((item, index) => <li key={"thought-" + index}><strong>Thought · {text(item.title)}</strong></li>)}
        {notes.map((item, index) => <li key={"note-" + index}><strong>参考文档 · {text(item.title)}</strong></li>)}
        {continuations.map((item, index) => <li key={"continuation-" + index}><strong>继续邀请 · {text(item.invitation)}</strong></li>)}
      </ul>}
      {missing > 0 && <p className="experience-change-warning">{missing}{hasOtherCards ? " 项指定内容未找到" : " 张指定卡片未找到"}</p>}
    </div>;
  }
  const rows = changeRows(call, ended);
  const summary = (Object.keys(actions) as (keyof typeof actions)[]).flatMap((operation) => {
    const completed = rows.filter((row) => row.operation === operation && row.status === "success");
    const count = completed.filter((row) => row.kind === undefined)
      .reduce((sum, row) => sum + (row.count ?? 1), 0);
    return [
      ...(Object.keys(kindNames) as (keyof typeof kindNames)[]).flatMap((kind) => {
        const total = completed.filter((row) => row.kind === kind).length;
        if (!total) return [];
        if (kind === "layout") return ["已调整排版"];
        if (kind === "title") return ["已设置探索标题"];
        return [`${actions[operation]} ${total} ${kindNames[kind]}`];
      }),
      ...(count ? [`${actions[operation]} ${count} 张`] : []),
    ];
  }).join(" · ");
  const warnings = list(output?.warnings).filter((warning): warning is string => typeof warning === "string" &&
    !rows.some((row) => row.message && warning === `${row.label}：${row.message}`));
  const batchSummary = output?.outcome === "preview"
    ? (output.valid ? "试运行通过，画布未改动" : "试运行发现问题，画布未改动")
    : output?.outcome === "rejected" ? "整批校验未通过，画布未改动" : "";
  const totals = [
    ...(typeof output?.count === "number" && (output.count || typeof output.noteCount !== "number") ? [`${output.count} 张人物卡片`] : []),
    ...(typeof output?.noteCount === "number" ? [`${output.noteCount} 份参考文档`] : []),
  ].join("、");
  return <div className="experience-tool-preview">
    <p className="experience-change-summary">{batchSummary || summary || (waiting ? "正在整理画布…"
      : call.error ? "本次整理未完成" : rows.some((row) => row.status === "unknown") || !output ? "整理结果未确认" : "本次没有改动画布")}</p>
    {rows.length > 0 && <ul className="experience-change-list">{rows.map((row, index) => {
      const fields = row.fields?.map((field) => row.kind && field === "title" ? kindNames[row.kind] + "标题" : fieldNames[field]).filter(Boolean);
      return <li key={index} data-result={row.status}>
        <div className="experience-change-heading">
          <span className="experience-change-action" data-operation={row.operation}>{actions[row.operation]}</span>
          <strong>{row.kind ? kindNames[row.kind] + " · " : ""}{row.label}</strong>
          <span className="experience-change-status"><Icon name={row.status === "success" || row.status === "valid" ? "check" : row.status === "skipped" || row.status === "failed" ? "close" : "clock"} size={12} />
            {row.status === "success" ? "成功" : row.status === "valid" ? "校验通过" : row.status === "pending" ? "处理中" : row.status === "unknown" ? "未确认" : "未成功"}</span>
        </div>
        {row.operation === "update" && row.status === "success" && row.fields && <p>{fields?.length ? `已更新：${fields.join("、")}` : "内容没有变化"}</p>}
        {row.message && <p className="experience-change-warning">{row.message}</p>}
        {row.status === "unknown" && <p>未收到执行回执，尚不能确认是否生效。</p>}
      </li>;
    })}</ul>}
    {warnings.map((warning, index) => <p className="experience-change-warning" key={index}>{warning.replace(/^(?:add|update)\[\d+\]：|^remove：/, "")}</p>)}
    {totals && <p className="tool-result-note">本次整理后共 {totals}</p>}
  </div>;
}
