import { randomUUID } from "node:crypto";
import {
  experienceGender, experienceName, isExperienceRole, oppositeExperienceRole, type Experience, type ExperienceBlockKind, type ExperienceBlockRef,
  type ExperienceChange, type ExperienceCollection, type ExperienceGroup, type ExperienceSection,
} from "@/lib/experiences";
import { isQuestionAnswered, questionCardTitle } from "@/lib/canvas-interactions";
import { ApiError, asRecord } from "../http";
import { parseExperiment, restoreCanvasQuestion } from "./canvas-interactions";
import { saveContinuation } from "./continuations";
import type { ActiveRun, Conversation } from "./conversations";
import { ensureExperienceRoleSections, placeExperienceBlocks, restoreArchivedLayout, sinkPendingContinuations, syncExperienceOrder, validLayoutRef } from "./experience-layout";
import { saveCanvasThought } from "./thoughts";

export const maxPeoplePerGroup = 3;
export const maxExplorationTitleLength = 20;

export const personRefSchema = { type: "string", maxLength: 80,
  description: "只在同篇材料还要新增另一位有明确经历的当事人时填写。用简短、稳定的来源内标记，如「非全日制运营」；重试沿用。请把它放在 sourceRef 后面，便于实时显示。" };
function text(value: unknown) { return typeof value === "string" ? value.trim() : ""; }

function parseTags(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== "string")) {
    throw new ApiError(400, "invalid_experience", "tags 需要是简短事实标签的字符串数组，信息不足可传空数组。");
  }
  return [...new Set(value.map((tag) => tag.trim()).filter(Boolean))].slice(0, 3);
}

function sections(value: unknown): ExperienceSection[] {
  if (!Array.isArray(value) || !value.length) throw new ApiError(400, "invalid_experience", "经历详情 sections 需要至少一个有内容的段落。");
  return value.map((entry) => {
    const section = asRecord(entry);
    const heading = text(section?.heading), content = text(section?.text);
    if (!heading || !content) throw new ApiError(400, "invalid_experience", "每段经历需要非空 heading 和 text。");
    return { heading, text: content };
  });
}

function parseExperience(conversation: Conversation, value: Record<string, unknown>, groupId: string, existing?: Experience): Experience {
  const ref = value.sourceRef === undefined ? existing?.source.ref : text(value.sourceRef);
  if (existing && ref !== existing.source.ref) {
    throw new ApiError(400, "invalid_experience_source", "已有卡片不能更换来源，请新增对应来源的卡片。");
  }
  const source = ref && conversation.sources.get(ref);
  if (!ref || !source || source.scope !== "zhihu" || !source.excerpt?.trim()) {
    throw new ApiError(400, "invalid_experience_source", "人物卡必须引用实际检索到、含来源材料的知乎 ref。");
  }
  const get = (key: "title" | "summary" | "relevance") => {
    const content = value[key] === undefined ? existing?.[key] : text(value[key]);
    if (!content) throw new ApiError(400, "invalid_experience", `请提供非空的 ${key}。`);
    return content;
  };
  const detail = value.sections === undefined && existing ? existing.sections : sections(value.sections);
  const personLabel = value.personLabel === undefined ? existing?.personLabel : text(value.personLabel);
  const nickname = value.nickname === undefined ? existing?.nickname : text(value.nickname);
  const personRef = existing ? existing.personRef : text(value.personRef);
  if (value.personLabel !== undefined && !personLabel) {
    throw new ApiError(400, "invalid_experience", "personLabel 需要是非空的处境称呼。");
  }
  return {
    id: existing?.id ?? randomUUID(), groupId, title: get("title"), summary: get("summary"), relevance: get("relevance"),
    ...(nickname && { nickname }), ...(personLabel && { personLabel }), ...(personRef && { personRef }),
    gender: value.gender === undefined ? existing?.gender ?? "unknown" : experienceGender(value.gender),
    tags: value.tags === undefined ? existing?.tags ?? [] : parseTags(value.tags),
    identity: value.identity === undefined ? existing?.identity ?? "" : text(value.identity), sections: detail,
    source: { ref, title: source.title, author: source.author, url: source.url, excerpt: source.excerpt },
  };
}

export function editExperiences(conversation: Conversation, collection: ExperienceCollection, input?: Record<string, unknown>,
  run?: Pick<ActiveRun, "offeredContinuationId">, archived = false, legacyQuestions = archived) {
  const warnings: string[] = [], added: string[] = [], updated: string[] = [], removed: string[] = [];
  const changes: ExperienceChange[] = [];
  const layoutAliases = new Map<ExperienceBlockRef, ExperienceBlockRef>();
  const unaliasedNewBlocks = new Map<ExperienceBlockKind, string[]>();
  const savedRoles = new Set<ExperienceBlockRef>(collection.groups.filter(({ role }) => role === "mirror" || role === "solution")
    .map(({ id }) => `path:${id}` as const));
  let order = collection.order ?? [];
  for (const field of ["groups", "update", "questions", "experiments", "thoughts", "notes", "continuations", "remove"] as const) {
    if (input?.[field] !== undefined && !Array.isArray(input[field])) {
      throw new ApiError(400, "invalid_input", field + " 需要是数组。");
    }
  }

  function skip(change: Omit<ExperienceChange, "status">, error: unknown) {
    const message = error instanceof ApiError ? error.message : "卡片格式无效。";
    warnings.push(change.label + "：" + message);
    changes.push({ ...change, status: "skipped", message });
  }

  if (input?.title !== undefined) {
    const title = text(input.title);
    if (!title || Array.from(title).length > maxExplorationTitleLength || /[\r\n\u2028\u2029]/.test(title)) {
      skip({ kind: "title", operation: "add", label: "探索标题" },
        new ApiError(400, "invalid_exploration_title", `标题需要是最多 ${maxExplorationTitleLength} 个字的一行短话。`));
    } else if (!conversation.title) {
      conversation.title = title;
      changes.push({ kind: "title", operation: "add", status: "success", label: title });
    } else if (title !== conversation.title) {
      skip({ kind: "title", operation: "add", label: title },
        new ApiError(409, "exploration_title_exists", "探索已有标题，可在探索记录中重命名。"));
    }
  }

  function linkLayoutRef(kind: ExperienceBlockKind, ref: unknown, id: string, isNew = false) {
    if (ref === undefined) {
      if (isNew) {
        const list = unaliasedNewBlocks.get(kind);
        if (list) list.push(id);
        else unaliasedNewBlocks.set(kind, [id]);
      }
      return;
    }
    if (!validLayoutRef(ref)) {
      warnings.push("块的 ref 需要使用英文字母、数字、下划线或短横线。");
      return;
    }
    const alias = `${kind}:${ref}` as const, block = `${kind}:${id}` as const;
    const previous = layoutAliases.get(alias);
    if (previous && previous !== block) warnings.push(`布局引用 ${alias} 已被使用。`);
    else layoutAliases.set(alias, block);
  }

  function newBlockAlias(fields: Record<string, unknown>, existing: unknown) {
    const { id, ref } = fields;
    return !existing && validLayoutRef(id) && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id) &&
      (ref === undefined || ref === id) ? id : undefined;
  }

  const savePerson = (operation: "add" | "update", raw: unknown, group?: ExperienceGroup) => {
    const value = asRecord(raw);
    const personRef = text(value?.personRef);
    let existing = operation === "update" ? collection.items.find(({ id }) => id === text(value?.id)) : undefined;
    try {
      if (!value) throw new ApiError(400, "invalid_experience", "人物卡片需要是对象。");
      if (personRef.length > personRefSchema.maxLength) {
        throw new ApiError(400, "invalid_experience", "personRef 请使用不超过 80 字的简短出处标记。");
      }
      if (operation === "update" && !existing) {
        throw new ApiError(404, "experience_missing", "找不到指定人物，请先 read_canvas。");
      }
      const groupId = group?.id ?? (value.groupId === undefined ? existing?.groupId : text(value.groupId));
      const target = group ?? collection.groups.find(({ id }) => id === groupId);
      if (!target) {
        throw new ApiError(400, "experience_group_missing", "请指定一个已保存的类别。");
      }
      const role = target.role ?? "general";
      const opposite = oppositeExperienceRole(role);
      const sourceRef = existing?.source.ref ?? text(value.sourceRef);
      const identityRef = existing ? existing.personRef ?? "" : personRef;
      const samePerson = collection.items.filter((item) => item.id !== existing?.id &&
        item.source.ref === sourceRef && (item.personRef ?? "") === identityRef);
      const roleOf = (item: Experience) => item.groupId === target.id ? role
        : collection.groups.find(({ id }) => id === item.groupId)?.role ?? "general";
      const sameRole = samePerson.find((item) => roleOf(item) === role);
      if (operation === "add") existing = sameRole;
      if (sameRole && (operation === "update" || sameRole.groupId !== target.id)) {
        throw new ApiError(409, "duplicate_experience",
          `这个来源的人物标记已用于同层的「${experienceName(sameRole)}」。同一人可用 update.groupId 移动；同篇里的另一位当事人请填不同的 personRef。`);
      }
      if (existing?.groupId !== target.id && collection.items.filter((item) => item.groupId === target.id).length >= maxPeoplePerGroup) {
        throw new ApiError(409, "experience_group_full", "每个类别最多保存三位当事人。");
      }
      const paired = opposite && samePerson.find((item) => roleOf(item) === opposite);
      const editingPair = paired && operation === "update" && existing && roleOf(existing) === role;
      const parsed = parseExperience(conversation, value, target.id, operation === "update" ? existing : undefined);
      const item = existing ? { ...parsed, id: existing.id,
        ...(value.nickname === undefined && existing.nickname && { nickname: existing.nickname }),
        ...(value.gender === undefined && existing.gender && { gender: existing.gender }),
      } : parsed;
      if (paired && !editingPair) {
        item.nickname = paired.nickname ?? item.nickname;
        item.gender = paired.gender ?? item.gender;
      }
      const position = collection.items.findIndex(({ id }) => id === item.id);
      if (position < 0) { collection.items.push(item); added.push(item.id); }
      else { collection.items[position] = item; updated.push(item.id); }
      const fields = existing ? (["groupId", "title", "nickname", "personLabel", "gender", "tags", "identity", "summary", "relevance", "sections"] as const)
        .filter((key) => JSON.stringify(existing?.[key]) !== JSON.stringify(item[key])) : undefined;
      changes.push({ operation: existing ? "update" : "add", status: "success", id: item.id,
        label: experienceName(item), ...(fields && { fields }) });
      if (paired) {
        const presentation = (["nickname", "gender"] as const).filter((key) => paired[key] !== item[key]);
        if (presentation.length) {
          collection.items[collection.items.indexOf(paired)] = { ...paired, nickname: item.nickname, gender: item.gender };
          updated.push(paired.id);
          changes.push({ operation: "update", status: "success", id: paired.id,
            label: experienceName(item), fields: presentation });
        }
      }
    } catch (error) {
      skip({ operation, label: text(value?.nickname) || (existing && experienceName(existing)) ||
        text(value?.personLabel) || text(value?.title) || "人物卡片", ...(existing && { id: existing.id }) }, error);
    }
  };

  for (const raw of input?.groups as unknown[] ?? []) {
    const value = asRecord(raw);
    const title = text(value?.title);
    const existing = value?.id !== undefined ? collection.groups.find(({ id }) => id === text(value.id))
      : collection.groups.find((group) => group.title === title);
    const operation = existing || value?.id !== undefined ? "update" : "add";
    try {
      if (!value || (value.id !== undefined && !existing)) {
        throw new ApiError(400, "experience_group_missing", "找不到指定类别，请先 read_canvas。");
      }
      const role = value.role;
      if (role !== undefined && !isExperienceRole(role)) {
        throw new ApiError(400, "invalid_experience_group", "role 需要是 mirror、solution 或 general。");
      }
      if (existing && role !== undefined && role !== (existing.role ?? "general")) {
        throw new ApiError(400, "invalid_experience_group", "已有类别沿用原角色。可新建类别，再用 update.groupId 移动人物。");
      }
      const nextTitle = value.title === undefined ? existing?.title : title;
      if (!nextTitle || nextTitle.length > 40 || /[\r\n]/.test(nextTitle)) {
        throw new ApiError(400, "invalid_experience_group", "类别标题需要是一句不超过 40 字的话。");
      }
      if (collection.groups.some((group) => group.id !== existing?.id && group.title === nextTitle)) {
        throw new ApiError(409, "duplicate_experience_group", "该类别标题已在使用，请复用已有类别。");
      }
      const people = value.people;
      if (people === undefined ? !existing : !Array.isArray(people) || people.length < 1 || people.length > maxPeoplePerGroup) {
        throw new ApiError(400, "invalid_experience_group", "提交类别中的人物时，people 需要包含一至三位当事人。");
      }
      const group: ExperienceGroup = { id: existing?.id ?? randomUUID(), title: nextTitle,
        ...(existing?.role !== undefined ? { role: existing.role } : !existing && role !== undefined ? { role } : {}),
      };
      const receiptPosition = changes.length;
      for (const person of people as unknown[] ?? []) savePerson("add", person, group);
      if (!existing && collection.items.some((item) => item.groupId === group.id)) {
        collection.groups.push(group);
        linkLayoutRef("path", value.ref, group.id, true);
        changes.splice(receiptPosition, 0, { kind: "group", operation: "add", status: "success", id: group.id, label: group.title });
      } else if (existing) {
        linkLayoutRef("path", value.ref, group.id);
        if (existing.title !== nextTitle) {
          existing.title = nextTitle;
          changes.splice(receiptPosition, 0, { kind: "group", operation: "update", status: "success", id: group.id, label: group.title, fields: ["title"] });
        }
      }
    } catch (error) {
      skip({ kind: "group", operation, label: title || existing?.title || "类别卡" }, error);
    }
  }

  for (const person of input?.update as unknown[] ?? []) savePerson("update", person);

  for (const [index, raw] of (input?.questions as unknown[] ?? []).entries()) {
    const path = `questions[${index}]`;
    const value = asRecord(raw);
    const existing = collection.questions?.find(({ id }) => id === value?.id);
    const alias = value && newBlockAlias(value, existing);
    const operation = value?.id === undefined || alias ? "add" : "update";
    try {
      if (!value) throw new ApiError(400, "invalid_questions", `${path} 需要是对象，并传入 items。`);
      const { question, changed } = restoreCanvasQuestion(collection, alias ? { ...value, id: undefined } : value, path, legacyQuestions);
      linkLayoutRef("question", alias ?? value.ref, question.id, operation === "add");
      changes.push({ kind: "question", operation, status: "success", id: question.id, label: questionCardTitle(question),
        ...(changed && { fields: changed }) });
    } catch (error) {
      skip({ kind: "question", operation, label: text(value?.title) || text(value?.question) || (existing ? questionCardTitle(existing) : "") || "问题",
        ...(existing && { id: existing.id }) }, error);
    }
  }

  for (const raw of input?.experiments as unknown[] ?? []) {
    const value = asRecord(raw);
    const existing = collection.experiments?.find(({ id }) => id === value?.id);
    const alias = value && newBlockAlias(value, existing);
    const operation = value?.id === undefined || alias ? "add" : "update";
    try {
      if (!value) throw new ApiError(400, "invalid_experiment", "实验需要是配置对象。");
      if (operation === "update" && !existing) {
        throw new ApiError(404, "experiment_missing", "找不到该实验 ID。新建时省略 id，可用 ref 参与本次编排。");
      }
      const experiment = parseExperiment(value, existing);
      const changed = existing && (["title", "description", "inputs", "outputs"] as const)
        .filter((key) => JSON.stringify(existing[key]) !== JSON.stringify(experiment[key]));
      if (!existing) (collection.experiments ??= []).push(experiment);
      else if (changed?.length) collection.experiments = collection.experiments?.map((item) => item.id === existing.id ? experiment : item);
      linkLayoutRef("experiment", alias ?? value.ref, experiment.id, operation === "add");
      changes.push({ kind: "experiment", operation, status: "success", id: experiment.id, label: experiment.title,
        ...(changed && { fields: changed }) });
    } catch (error) {
      skip({ kind: "experiment", operation, label: text(value?.title) || existing?.title || "实验" }, error);
    }
  }

  const removePerson = (index: number) => {
    const [item] = collection.items.splice(index, 1);
    removed.push(item.id);
    changes.push({ operation: "remove", status: "success", id: item.id, label: experienceName(item) });
  };

  for (const [index, raw] of (input?.thoughts as unknown[] ?? []).entries()) {
    const path = `thoughts[${index}]`;
    const value = asRecord(raw);
    const existing = collection.thoughts?.find(({ id }) => id === value?.id);
    const alias = value && newBlockAlias(value, existing);
    const operation = value?.id === undefined || alias ? "add" : "update";
    try {
      if (!value) throw new ApiError(400, "invalid_thought", `${path} 需要是对象，包含 title 和 intro。`);
      const { thought, changed } = saveCanvasThought(collection, alias ? { ...value, id: undefined } : value, path);
      linkLayoutRef("thought", alias ?? value.ref, thought.id, operation === "add");
      changes.push({ kind: "thought", operation, status: "success", id: thought.id, label: thought.title,
        ...(changed && { fields: changed }) });
    } catch (error) {
      skip({ kind: "thought", operation, label: text(value?.title) || existing?.title || "Thought",
        ...(existing && { id: existing.id }) }, error);
    }
  }

  for (const [index, raw] of (input?.notes as unknown[] ?? []).entries()) {
    const path = `notes[${index}]`;
    const value = asRecord(raw);
    const existing = collection.notes?.find(({ id }) => id === value?.id);
    const operation = value?.id === undefined ? "add" : "update";
    try {
      if (!value) throw new ApiError(400, "invalid_note", `${path} 需要是对象。`);
      if (operation === "update" && !existing) {
        throw new ApiError(404, "note_missing", `${path}.id 找不到指定的参考文档。新建时省略 id。`);
      }
      const title = value.title === undefined ? existing?.title : text(value.title);
      if (!title) throw new ApiError(400, "invalid_note", `${path}.title 需要是非空标题。`);
      const content = value.content === undefined ? existing?.content : value.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new ApiError(400, "invalid_note", `${path}.content 需要是非空 Markdown 正文。`);
      }
      const id = existing?.id ?? randomUUID();
      const next = { id, version: (existing?.version ?? 0) + 1, title, content };
      const changed = existing && (["title", "content"] as const).filter((key) => existing[key] !== next[key]);
      if (!existing) (collection.notes ??= []).push(next);
      else if (changed?.length) {
        collection.notes = collection.notes?.map((note) => note === existing ? next : note);
      }
      linkLayoutRef("note", value.ref, id, operation === "add");
      changes.push({ kind: "note", operation, status: "success", id, label: title, ...(changed && { fields: changed }) });
    } catch (error) {
      skip({ kind: "note", operation, label: text(value?.title) || existing?.title || "参考文档",
        ...(existing && { id: existing.id }) }, error);
    }
  }

  for (const id of input?.remove as unknown[] ?? []) {
    const index = collection.items.findIndex((item) => item.id === id);
    const group = collection.groups.find((item) => item.id === id);
    const experiment = collection.experiments?.find((item) => item.id === id);
    const question = collection.questions?.find((item) => item.id === id);
    const thought = collection.thoughts?.find((item) => item.id === id);
    const note = collection.notes?.find((item) => item.id === id);
    const continuation = collection.continuations?.find((item) => item.id === id);
    const section = order.find((entry) => typeof entry !== "string" && entry.id === id);
    if (index >= 0) removePerson(index);
    else if (group) {
      for (let position = collection.items.length - 1; position >= 0; position--) {
        if (collection.items[position].groupId === group.id) removePerson(position);
      }
      collection.groups = collection.groups.filter((item) => item.id !== id);
      changes.push({ kind: "group", operation: "remove", status: "success", id: group.id, label: group.title });
    } else if (experiment) {
      collection.experiments = collection.experiments?.filter((item) => item.id !== id);
      changes.push({ kind: "experiment", operation: "remove", status: "success", id: experiment.id, label: experiment.title });
    } else if (question) {
      const label = questionCardTitle(question);
      if (isQuestionAnswered(question)) {
        skip({ kind: "question", operation: "remove", label, id: question.id },
          new ApiError(409, "question_answered", "已提交的问答不能删除。"));
      } else {
        collection.questions = collection.questions?.filter((item) => item.id !== id);
        changes.push({ kind: "question", operation: "remove", status: "success", id: question.id, label });
      }
    } else if (thought) {
      if (thought.response) {
        skip({ kind: "thought", operation: "remove", label: thought.title, id: thought.id },
          new ApiError(409, "thought_submitted", "已提交的 Thought 不能删除。"));
      } else {
        collection.thoughts = collection.thoughts?.filter((item) => item.id !== id);
        changes.push({ kind: "thought", operation: "remove", status: "success", id: thought.id, label: thought.title });
      }
    } else if (note) {
      collection.notes = collection.notes?.filter((item) => item.id !== id);
      changes.push({ kind: "note", operation: "remove", status: "success", id: note.id, label: note.title });
    } else if (continuation) {
      const removal = { kind: "continuation", operation: "remove", id: continuation.id, label: continuation.invitation } as const;
      if (continuation.response !== undefined) {
        skip(removal, new ApiError(409, "continuation_submitted", "已提交的继续邀请不能删除。"));
      } else {
        collection.continuations = collection.continuations?.filter((item) => item.id !== id);
        if (run && run.offeredContinuationId === id) run.offeredContinuationId = undefined;
        changes.push({ ...removal, status: "success" });
      }
    } else if (section && typeof section !== "string") {
      order = order.filter((entry) => entry !== section);
      changes.push({ kind: "section", operation: "remove", status: "success", id: section.id, label: section.section || "无标题分段" });
    } else {
      skip({ operation: "remove", label: "画布内容" }, new ApiError(404, "experience_missing", "找不到指定的画布内容。"));
    }
  }

  const continuations = input?.continuations as unknown[] | undefined;
  if (continuations?.length) {
    const value = asRecord(continuations[0]);
    const change = { kind: "continuation", operation: "add",
      label: text(value?.invitation) || text(value?.request) || "继续邀请" } as const;
    try {
      if (continuations.length > 1) throw new ApiError(400, "invalid_continuation", "continuations 每次最多填写一张继续卡。");
      if (!value) throw new ApiError(400, "invalid_continuation", "continuations[0] 需要是对象。");
      const { continuation, replaced, added } = saveContinuation(collection, value, run, archived);
      linkLayoutRef("continuation", value.ref ?? "next", continuation.id);
      if (added && value.ref === undefined) unaliasedNewBlocks.set("continuation", [continuation.id]);
      for (const { id, invitation } of replaced) {
        changes.push({ kind: "continuation", operation: "remove", status: "success", id, label: invitation });
      }
      if (added) changes.push({ ...change, id: continuation.id, label: continuation.invitation, status: "success" });
    } catch (error) {
      skip(change, error);
    }
  }

  const occupiedGroups = new Set(collection.items.map(({ groupId }) => groupId));
  for (const group of collection.groups) {
    if (!occupiedGroups.has(group.id)) changes.push({ kind: "group", operation: "remove", status: "success", id: group.id, label: group.title });
  }
  collection.groups = collection.groups.filter(({ id }) => occupiedGroups.has(id));
  const previousRefs = new Set(order.filter((entry): entry is ExperienceBlockRef => typeof entry === "string"));
  order = syncExperienceOrder(collection, order);
  const beforeLayout = order;
  const hasNewCards = order.some((entry) => typeof entry === "string" && !previousRefs.has(entry));
  let movedSavedRoles = false;
  let movedByLayout: ReadonlySet<ExperienceBlockRef> = new Set();
  let anchorByLayout: ExperienceBlockRef | undefined;
  let layoutApplied = false;
  let hasExplicitAfter = false;
  if (input?.layout !== undefined) {
    try {
      const layout = archived ? restoreArchivedLayout(input.layout, order, layoutAliases) : input.layout;
      if (layout !== undefined) {
        const placement = placeExperienceBlocks(order, layout, collection.groups, layoutAliases, warnings, unaliasedNewBlocks);
        order = syncExperienceOrder(collection, placement.order);
        movedSavedRoles = [...placement.moved].some((ref) => savedRoles.has(ref));
        movedByLayout = placement.moved;
        anchorByLayout = placement.anchor;
        layoutApplied = placement.placed;
        hasExplicitAfter = placement.hasExplicitAfter;
      }
    } catch (error) {
      skip({ kind: "layout", operation: "update", label: "画布编排" }, error);
    }
  }
  // An appended delivery gets its own layers. Only an explicit move of saved role cards can regroup them.
  const sectionedOrder = ensureExperienceRoleSections(order, movedSavedRoles ? collection.groups
    : collection.groups.filter(({ id }) => !savedRoles.has(`path:${id}`)));
  const layoutHint = sectionedOrder !== order
    ? "已自动为相似处境和破局走法整理分段。可用 layout.place 提供更贴合本话题的小标题。"
    : undefined;
  order = sinkPendingContinuations(sectionedOrder, collection, collection.groups, {
    previousRefs, moved: movedByLayout, anchor: anchorByLayout, layoutApplied, hasExplicitAfter, hasNewCards,
  });
  const orderChanged = order.length !== beforeLayout.length || order.some((entry, index) => entry !== beforeLayout[index]);
  if (orderChanged) {
    const existing = new Set(beforeLayout);
    for (const entry of order) {
      if (typeof entry !== "string" && !existing.has(entry)) {
        changes.push({ kind: "section", operation: "add", status: "success", id: entry.id, label: entry.section || "无标题分段" });
      }
    }
    changes.push({ kind: "layout", operation: "update", status: "success", label: "画布编排", fields: ["order"] });
  }
  collection.order = order;
  if (changes.some(({ status, kind, operation, fields }) => status === "success" &&
      !((kind === "question" || kind === "thought" || kind === "note") && operation === "update" && !fields?.length))) collection.revision += 1;
  return { revision: collection.revision, added, updated, removed, count: collection.items.length, groupCount: collection.groups.length, changes,
    ...(collection.notes && { noteCount: collection.notes.length }),
    ...((input?.layout !== undefined || layoutHint || orderChanged) && { order }),
    ...(layoutHint && { layoutHint }),
    ...(warnings.length && { warnings }) };
}
