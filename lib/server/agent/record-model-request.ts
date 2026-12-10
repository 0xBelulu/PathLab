import type { ProbeEvent } from "@/lib/probe-events";
import { asRecord } from "@/lib/json";

type ModelStart = Extract<ProbeEvent, { type: "model.start" }>;
const requestArchiveBytes = 640 * 1024;

/** 两个侧栏 Agent 各用一行 D1 保存一轮。只归档最后一份能完整保存的请求。 */
export function modelRequestArchive() {
  let previous: ModelStart | undefined;
  return (event: ModelStart): ModelStart => {
    const input = asRecord(event.input);
    if (!input || Buffer.byteLength(JSON.stringify(input)) > requestArchiveBytes) return { ...event, input: undefined };
    if (previous) previous.input = undefined;
    previous = { ...event, input };
    return previous;
  };
}
