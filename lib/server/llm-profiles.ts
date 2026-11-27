import { defaultReasoning, type ReasoningOption } from "@/lib/model-options";
import type { ModelMessage } from "./agent/conversations";
import { ApiError } from "./http";

type Profile = {
  baseUrl: string;
  tokenField: "max_completion_tokens" | "max_tokens";
  reasoningLevels: ReasoningOption[];
  defaultReasoningLevel?: string;
  requestOptions: (level: string | undefined) => Record<string, unknown>;
  previousMessages: (messages: ModelMessage[]) => ModelMessage[];
  modelTimeoutMs: number;
  streamProbe?: boolean;
  recoverCanvasCalls?: boolean;
};

const profiles = {
  generic: {
    baseUrl: "https://api.openai.com/v1",
    tokenField: "max_completion_tokens",
    reasoningLevels: [],
    requestOptions: () => ({}),
    previousMessages: (messages) => messages.map((message) => {
      if (message.role !== "assistant") return message;
      const { reasoning_content: _, ...visible } = message;
      return visible;
    }),
    modelTimeoutMs: 30_000,
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com",
    streamProbe: true,
    recoverCanvasCalls: true,
    tokenField: "max_tokens",
    reasoningLevels: [
      { id: "off", label: "关闭" },
      { id: "low", label: "低" },
      { id: "high", label: "高" },
      { id: "max", label: "最高" },
    ],
    defaultReasoningLevel: "high",
    requestOptions: (level) => level === undefined ? {} : { reasoning_effort: level === "off" ? "none" : level },
    // DeepSeek's tool-enabled requests require reasoning returned in earlier assistant messages.
    previousMessages: (messages) => messages,
    modelTimeoutMs: 60_000,
  },
} satisfies Record<string, Profile>;

export function configuredProfile(name = "generic", configured?: string): Profile {
  if (name !== "generic" && name !== "deepseek") {
    throw new ApiError(503, "llm_config", "模型 PROFILE 应为 generic 或 deepseek。");
  }
  const profile: Profile = profiles[name];
  if (!configured) return profile;
  const selected = new Set(configured.split(",").map((level) => level.trim()));
  const reasoningLevels = profile.reasoningLevels.filter(({ id }) => selected.has(id));
  if (reasoningLevels.length !== selected.size) {
    throw new ApiError(503, "llm_config", "LLM_REASONING_LEVELS 含有当前 profile 不支持的档位。");
  }
  return { ...profile, reasoningLevels };
}

export function selectedReasoning(profile: Profile, value: unknown) {
  if (value === undefined) return defaultReasoning(profile);
  const option = profile.reasoningLevels.find(({ id }) => id === value);
  if (!option) throw new ApiError(400, "invalid_reasoning", "当前模型不支持这个思考档位。");
  return option;
}
