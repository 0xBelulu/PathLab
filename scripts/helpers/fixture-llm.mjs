export const canvasMark = "【画布状态】";
export const quoteMark = "【本轮引用和评论】";
export const toolRetryMark = "上条回复中的工具调用未被处理";

export const isCanvas = (message) => message.role === "user" && typeof message.content === "string" &&
  message.content.startsWith(canvasMark);

export const isRuntimeUser = (message) => message.role === "user" && typeof message.content === "string" &&
  (message.content.startsWith(canvasMark) || message.content.startsWith(toolRetryMark));

export const lastMessage = (messages) => messages.findLast((message) => !isCanvas(message));

export const lastUser = (messages) => messages.findLast((message) => message.role === "user" && !isRuntimeUser(message));

export const seamText = (content) => content.split(canvasMark)[0].split(quoteMark)[0].trimEnd();

export function toolCall(id, name, args) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

export function searchCall(id, name, query) {
  return toolCall(id, name, { query });
}
