import { withFetch as withFetchImpl } from "./mock-fetch.mjs";
import { transpiledRequire } from "./transpile.mjs";

/**
 * 为一个测试文件加载真实 .ts/.tsx 源码，并恢复 Module._load。
 * 每个测试文件独立进程运行，因此可以在模块作用域安全地复用同一套依赖。
 */
export function createAgentTestEnv(importer) {
  const { require, restore } = transpiledRequire(importer);
  let modules;
  try {
    const React = require("react");
    const { AgentStatus } = require("../components/agent/trace-inspector.tsx");
    const { canvasStatusContext } = require("../components/workbench/canvas-agent-status.tsx");
    modules = {
      environment: require("../lib/server/environment.ts").environment,
      ApiError: require("../lib/server/http.ts").ApiError,
      llmOptions: require("../lib/server/llm.ts").llmOptions,
      llmSettings: require("../lib/server/llm.ts").llmSettings,
      search: require("../lib/server/zhihu.ts").search,
      parseModelJson: require("../lib/server/agent/model-json.ts").parseModelJson,
      CardDraftTracker: require("../lib/card-draft-progress.ts").CardDraftTracker,
      modelStream: require("../lib/server/agent/model-stream.ts").modelStream,
      recordProbe: require("../lib/server/agent/probe-recording.ts").recordProbe,
      replayPlayer: require("../lib/client/replay-player.ts").replayPlayer,
      replayTimeline: require("../lib/client/replay-player.ts").replayTimeline,
      createDebugSession: require("../lib/client/debug-probe.ts").createDebugSession,
      debugEnabled: require("../lib/client/debug-probe.ts").debugEnabled,
      parseQuestions: require("../lib/server/agent/tools.ts").parseQuestions,
      validateQuestionAnswers: require("../lib/server/agent/tools.ts").validateQuestionAnswers,
      createConversation: require("../lib/server/agent/conversations.ts").createConversation,
      resumableRunId: require("../lib/server/agent/conversations.ts").resumableRunId,
      createProbeStream: require("../lib/server/agent/probe-stream.ts").createProbeStream,
      callExperienceTool: require("../lib/server/agent/experiences.ts").callExperienceTool,
      canvasCheckpoint: require("../lib/server/agent/experiences.ts").canvasCheckpoint,
      resolveCanvasAction: require("../lib/server/agent/canvas-interactions.ts").resolveCanvasAction,
      registerSources: require("../lib/server/agent/sources.ts").registerSources,
      callModel: require("../lib/server/agent/run.ts").callModel,
      runProbe: require("../lib/server/agent/run.ts").runProbe,
      runAgentTurn: require("../lib/server/agent/agent-runtime.ts").runAgentTurn,
      HistoryPanel: require("../components/workbench/history-panel.tsx").HistoryPanel,
      TutorialNote: require("../components/ui/tutorial-note.tsx").TutorialNote,
      TutorialInstruction: require("../components/workbench/tutorial-notes.tsx").TutorialInstruction,
      arrowDelta: require("../lib/client/floating-placement.ts").arrowDelta,
      clampAxis: require("../lib/client/floating-placement.ts").clampAxis,
      dragMoved: require("../lib/client/floating-placement.ts").dragMoved,
      snapAxis: require("../lib/client/floating-placement.ts").snapAxis,
      CanvasQuestionCard: require("../components/canvas/canvas-interactions.tsx").CanvasQuestionCard,
      StageButton: require("../components/canvas/stage-button.tsx").StageButton,
      QuestionsForm: require("../components/canvas/questions-form.tsx").QuestionsForm,
      api: require("../lib/client/client-api.ts").api,
      probeRecovery: require("../lib/client/client-api.ts").probeRecovery,
      readProbe: require("../lib/client/client-api.ts").readProbe,
      readProbeTurn: require("../lib/client/client-api.ts").readProbeTurn,
      localHistory: require("../lib/client/local-history.ts"),
      Workbench: require("../components/workbench/workbench.tsx").Workbench,
      applyReplayStep: require("../components/workbench/workbench.tsx").applyReplayStep,
      reduceChat: require("../lib/client/chat-state.ts").reduceChat,
      InlineCall: require("../components/workbench/inline-call.tsx").InlineCall,
      writtenCanvasQuestions: require("../lib/client/canvas-questions.ts").writtenCanvasQuestions,
      answerFromDraft: require("../lib/canvas-interactions.ts").answerFromDraft,
      emptyQuestionDraft: require("../lib/canvas-interactions.ts").emptyQuestionDraft,
      questionDraftKey: require("../lib/canvas-interactions.ts").questionDraftKey,
      ConversationQuestion: require("../components/canvas/conversation-question.tsx").ConversationQuestion,
      ModelDraftRows: require("../components/workbench/canvas-model-drafts.tsx").ModelDraftRows,
      modelDraftActivity: require("../components/workbench/canvas-model-drafts.tsx").modelDraftActivity,
      ExperienceGallery: require("../components/experiences/experience-gallery.tsx").ExperienceGallery,
      experienceAvatar: require("../components/experiences/experience-gallery.tsx").experienceAvatar,
      AgentStatus: (props) => React.createElement(AgentStatus, { ...props, context: canvasStatusContext }),
      QuotaIndicator: require("../components/workbench/daily-quota.tsx").QuotaIndicator,
      contextSegments: require("../lib/client/context-assembly.ts").contextSegments,
      diffSegments: require("../lib/client/context-assembly.ts").diffSegments,
      buildSnapshot: require("../lib/client/context-assembly.ts").buildSnapshot,
      initialSnapshot: require("../lib/client/context-assembly.ts").initialSnapshot,
      summarizeModelUsage: require("../lib/client/usage-stats.ts").summarizeModelUsage,
      completedModelCalls: require("../lib/client/usage-stats.ts").completedModelCalls,
      React,
      renderToStaticMarkup: require("react-dom/server").renderToStaticMarkup,
    };
  } finally {
    restore();
  }
  const settings = {
    LLM_MODELS: "working", LLM_WORKING_API_KEY: "test-only-key", LLM_WORKING_MODEL: "fixture",
    LLM_WORKING_BASE_URL: "https://model.example/v1", ZHIHU_ACCESS_SECRET: "test-search-key",
  };
  const source = { id: "source", title: "相似经历", author: "作者", excerpt: "两个人轮流奔波。", url: "https://example.com/source" };
  const searchOutput = { Code: 0, Data: { Items: [{ Title: source.title, ContentText: source.excerpt, Url: source.url }] } };
  function withFetch(fetch, callback, extra = {}) {
    return withFetchImpl(fetch, () => modules.environment.run({ ...settings, ...extra }, callback));
  }
  return { ...modules, require, transpiledRequire, settings, source, searchOutput, withFetch, withFetchImpl };
}
