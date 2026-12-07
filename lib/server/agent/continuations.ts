import { randomUUID } from "node:crypto";
import { continuationSubmission, continuationTextLimit, type CanvasContinuation } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { ApiError, asRecord, requiredText } from "../http";
import type { ActiveRun } from "./conversations";
import { layoutRefSchema, syncExperienceOrder, validLayoutRef } from "./experience-layout";

const invitationLimit = 160;
const directionIdLimit = 48;
const directionLabelLimit = 100;
const directionHintLimit = 160;

const requestSchema = { type: "string", maxLength: continuationTextLimit,
  description: "用户选中后交给 Agent 的可直接执行的请求，写清具体对象、约束或预期产出。" };

export const continuationEditSchema = {
  type: "object", additionalProperties: false,
  required: ["invitation", "directions"],
  properties: {
    ref: { ...layoutRefSchema,
      description: "可选，通常可省略；继续卡默认留在画布最下面。若用 layout.place 调整位置，未填写 ref 时也可直接用 continuation:next。" },
    invitation: { type: "string", maxLength: invitationLimit, description: "卡面引题，用一句话承接刚交付的内容并点明接下来要探索的取舍。" },
    directions: {
      type: "array", minItems: 1, maxItems: 3,
      description: "各写一个不同的行动，例如顺着某位当事人的做法深挖、按新前提重筛、做时间或成本实验。通常给 2–3 项，只有一条有价值时留一项。",
      items: {
        type: "object", required: ["id", "label", "request"], additionalProperties: false,
        properties: {
          id: { type: "string", maxLength: directionIdLimit, description: "卡内唯一的短 ID。" },
          label: { type: "string", maxLength: directionLabelLimit, description: "纸条上的可选方向，用一句话说清要做什么。" },
          hint: { type: "string", maxLength: directionHintLimit, description: "可选。补一句这个方向会具体看什么。" },
          request: requestSchema,
        },
      },
    },
  },
};

function parseArchivedOffer(fields: Record<string, unknown>) {
  const request = requiredText(fields.request, continuationTextLimit, "继续请求");
  const invitation = fields.invitation === undefined ? request : requiredText(fields.invitation, invitationLimit, "继续邀请");
  return { invitation, request };
}

function parseOffer(fields: Record<string, unknown>, archived: boolean) {
  const single = archived && fields.directions === undefined;
  if (Object.keys(fields).some((key) => !Object.hasOwn(continuationEditSchema.properties, key) && !(single && key === "request"))) {
    throw new ApiError(400, "invalid_continuation", "请用 invitation 和 directions 填写继续邀请，每个方向各自填写 request。");
  }
  if (fields.ref !== undefined && !validLayoutRef(fields.ref)) {
    throw new ApiError(400, "invalid_continuation", "ref 需要使用英文字母、数字、下划线或短横线。");
  }
  if (single) return parseArchivedOffer(fields);
  if (!Array.isArray(fields.directions) || fields.directions.length < 1 || fields.directions.length > 3) {
    throw new ApiError(400, "invalid_continuation", "请提供 1–3 条继续方向，每条各自填写请求。");
  }
  const invitation = requiredText(fields.invitation, invitationLimit, "继续邀请");
  const directions = fields.directions.map((raw: unknown) => {
    const direction = asRecord(raw);
    if (!direction || Object.keys(direction).some((key) => !Object.hasOwn(continuationEditSchema.properties.directions.items.properties, key))) {
      throw new ApiError(400, "invalid_continuation", "请检查继续方向的字段。");
    }
    const id = requiredText(direction.id, directionIdLimit, "方向 ID");
    const label = requiredText(direction.label, directionLabelLimit, "方向名称");
    const request = requiredText(direction.request, continuationTextLimit, "方向请求");
    const hint = direction.hint === undefined ? undefined : requiredText(direction.hint, directionHintLimit, "方向说明");
    return { id, label, ...(hint && { hint }), request };
  });
  if (new Set(directions.map(({ id }) => id)).size !== directions.length) {
    throw new ApiError(400, "invalid_continuation", "每条继续方向需要不同的 ID。");
  }
  return { invitation, directions };
}

function existingOffer(collection: ExperienceCollection, offer: Omit<CanvasContinuation, "id" | "version">, run?: Pick<ActiveRun, "offeredContinuationId">) {
  if (run?.offeredContinuationId) {
    const offered = collection.continuations?.find(({ id }) => id === run.offeredContinuationId);
    if (!offered) {
      run.offeredContinuationId = undefined;
      return;
    }
    if (offered.invitation === offer.invitation && offered.request === offer.request &&
      JSON.stringify(offered.directions) === JSON.stringify(offer.directions)) return offered;
    throw new ApiError(409, "continuation_already_offered", "本轮已留下继续邀请；如需修改内容，请先用 remove 移除原 ID 再写入。");
  }
}

export function saveContinuation(collection: ExperienceCollection, fields: Record<string, unknown>,
  run: Pick<ActiveRun, "offeredContinuationId"> | undefined, archived: boolean) {
  const offer = parseOffer(fields, archived);
  const offered = existingOffer(collection, offer, run);
  if (offered) return { continuation: offered, replaced: [], added: false };
  const continuation: CanvasContinuation = { id: randomUUID(), version: 1, ...offer };
  const replaced = collection.continuations?.filter(({ response }) => response === undefined) ?? [];
  collection.continuations = [...(collection.continuations ?? []).filter(({ response }) => response !== undefined), continuation];
  if (run) run.offeredContinuationId = continuation.id;
  return { continuation, replaced, added: true };
}

export function restoreStandaloneContinuation(collection: ExperienceCollection, fields: Record<string, unknown>,
  run: Pick<ActiveRun, "offeredContinuationId">) {
  const offer = parseArchivedOffer(fields);
  const offered = existingOffer(collection, offer, run);
  if (offered) return offered;
  const continuation = { id: randomUUID(), version: 1, ...offer };
  (collection.continuations ??= []).push(continuation);
  collection.order = syncExperienceOrder(collection, collection.order ?? []);
  collection.revision++;
  run.offeredContinuationId = continuation.id;
  return continuation;
}

export function resolveContinuation(collection: ExperienceCollection, action: Record<string, unknown>) {
  const continuation = collection.continuations?.find(({ id }) => id === action.id);
  if (!continuation || continuation.version !== action.version || continuation.response !== undefined) {
    throw new ApiError(409, "continuation_stale", "这个继续邀请已处理或失效，请刷新画布。");
  }
  const text = action.text === undefined ? undefined : requiredText(action.text, continuationTextLimit, "你的想法");
  const directionId = action.directionId === undefined ? undefined : requiredText(action.directionId, directionIdLimit, "方向 ID");
  const resolved = continuationSubmission(continuation, { directionId, text });
  if (!resolved) throw new ApiError(400, "invalid_canvas_action", "请选择当前卡片上的继续方向，或填写自己的想法。");
  return { continuation, ...resolved };
}
