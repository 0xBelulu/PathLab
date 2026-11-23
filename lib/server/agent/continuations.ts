import { toolNames } from "@/lib/tool-names";
import { randomUUID } from "node:crypto";
import { confirmsContinuation, continuationTextLimit, type CanvasContinuation, type CanvasSubmission } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { ApiError, requiredText } from "../http";
import type { ActiveRun } from "./conversations";
import { syncExperienceOrder } from "./experience-layout";

const invitationLimit = 160;

export const offerContinuationTool = {
  type: "function" as const,
  function: {
    name: toolNames.offerContinuation,
    description: "本轮交付后，在画布末尾留一个可确认的下一步。用户接受或提交自己的想法时才开启新一轮。",
    parameters: {
      type: "object", required: ["request"], additionalProperties: false,
      properties: {
        request: { type: "string", maxLength: continuationTextLimit, description: "一句可以直接执行的下一步，默认也显示在卡上。比如「找几段第一次参加跑团的亲历，看看他们是怎么跟别人搭上话的。」" },
        invitation: { type: "string", maxLength: invitationLimit, description: "可选。只有卡面需要更短的说法时才填，涵盖同一个下一步。" },
      },
    },
  },
};

export function offerContinuation(collection: ExperienceCollection, fields: Record<string, unknown>,
  run?: Pick<ActiveRun, "offeredContinuationId">) {
  const request = requiredText(fields.request, continuationTextLimit, "继续请求");
  const invitation = fields.invitation === undefined ? request : requiredText(fields.invitation, invitationLimit, "继续邀请");
  if (run?.offeredContinuationId) {
    const offered = collection.continuations?.find(({ id }) => id === run.offeredContinuationId);
    if (offered?.invitation === invitation && offered.request === request) return offered;
    throw new ApiError(409, "continuation_already_offered", "本轮已留下继续邀请。");
  }
  const continuation: CanvasContinuation = { id: randomUUID(), version: 1, invitation, request };
  (collection.continuations ??= []).push(continuation);
  collection.order = syncExperienceOrder(collection, collection.order ?? []);
  collection.revision += 1;
  if (run) run.offeredContinuationId = continuation.id;
  return continuation;
}

export function resolveContinuation(collection: ExperienceCollection, action: Record<string, unknown>) {
  const continuation = collection.continuations?.find(({ id }) => id === action.id);
  if (!continuation || continuation.version !== action.version || continuation.response !== undefined) {
    throw new ApiError(409, "continuation_stale", "这个继续邀请已处理或失效，请刷新画布。");
  }
  const custom = action.text === undefined ? undefined : requiredText(action.text, continuationTextLimit, "你的想法");
  const accepted = custom === undefined || confirmsContinuation(custom);
  const message = accepted ? continuation.request : custom;
  const canvasSubmission = {
    type: "continuation", id: continuation.id, version: continuation.version, invitation: continuation.invitation,
    response: message, accepted,
  } satisfies CanvasSubmission;
  return { continuation, message, canvasSubmission };
}
