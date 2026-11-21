import { randomUUID } from "node:crypto";
import { confirmsContinuation, continuationTextLimit, type CanvasContinuation } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import { ApiError, requiredText } from "../http";
import { syncExperienceOrder } from "./experience-layout";

const invitationLimit = 160;

export const offerContinuationTool = {
  type: "function" as const,
  function: {
    name: "offer_continuation",
    description: "本轮交付后，在画布末尾留一个可确认的下一步。用户接受或提交自己的想法时才开启新一轮。",
    parameters: {
      type: "object", required: ["invitation", "request"], additionalProperties: false,
      properties: {
        invitation: { type: "string", maxLength: invitationLimit, description: "给用户的一句具体邀请，说清继续会看到什么。" },
        request: { type: "string", maxLength: continuationTextLimit, description: "接受时显示并发送给 Agent 的用户请求，与邀请承诺的范围一致。" },
      },
    },
  },
};

export function offerContinuation(collection: ExperienceCollection, fields: Record<string, unknown>) {
  const invitation = requiredText(fields.invitation, invitationLimit, "继续邀请");
  const request = requiredText(fields.request, continuationTextLimit, "继续请求");
  const pending = collection.continuations?.find(({ response }) => response === undefined);
  if (pending) {
    if (pending.invitation === invitation && pending.request === request) return pending;
    throw new ApiError(409, "continuation_already_offered", "本轮已留下继续邀请，请等待用户回应。");
  }
  const continuation: CanvasContinuation = { id: randomUUID(), version: 1, invitation, request };
  (collection.continuations ??= []).push(continuation);
  collection.order = syncExperienceOrder(collection, collection.order ?? []);
  collection.revision += 1;
  return continuation;
}

export function resolveContinuation(collection: ExperienceCollection, action: Record<string, unknown>) {
  const continuation = collection.continuations?.find(({ id }) => id === action.id);
  if (!continuation || continuation.version !== action.version || continuation.response !== undefined) {
    throw new ApiError(409, "continuation_stale", "这个继续邀请已处理或失效，请刷新画布。");
  }
  const custom = action.text === undefined ? undefined : requiredText(action.text, continuationTextLimit, "你的想法");
  return { continuation, message: custom && !confirmsContinuation(custom) ? custom : continuation.request };
}

export function retirePendingContinuation(collection: ExperienceCollection) {
  const remaining = collection.continuations?.filter(({ response }) => response !== undefined);
  if (!remaining || remaining.length === collection.continuations?.length) return;
  collection.continuations = remaining.length ? remaining : undefined;
  collection.order = syncExperienceOrder(collection, collection.order ?? []);
  collection.revision += 1;
}
