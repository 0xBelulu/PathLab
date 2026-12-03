"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AgentComposer, ComposerSendButton } from "@/components/agent/agent-composer";
import { AgentConversation } from "@/components/agent/agent-conversation";
import { AssistantMessage } from "@/components/agent/conversation-body";
import { AtlasInterviewConversation, AtlasInterviewDialog, interviewQuestions } from "@/components/atlas/atlas-interview";
import { AtlasRecommendationList } from "@/components/atlas/atlas-topics";
import { ExplorationAtlas } from "@/components/atlas/exploration-atlas";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { WorkspaceTabs } from "@/components/workbench/workspace-tabs";
import { answerForQuestion, type AgentQuestionAnswer } from "@/lib/agent-questions";
import { interviewOpeningText } from "@/lib/atlas-interview";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { playDebugProbe } from "@/lib/client/debug-probe";
import { restoreInterviewTurn } from "@/lib/client/interview-turn";
import { emptyAtlasLayout } from "@/lib/client/local-history";
import { interviewTutorialFrames, interviewTutorialTurns } from "@/lib/client/tutorial-scripts/interview";

const history = interviewTutorialTurns.map((turn, index) => restoreInterviewTurn(turn, index + 1));
const nextStops = interviewTutorialTurns.at(-1)?.work?.recommendations ?? [];
const mapDepartureCopy = {
  choose: ["从「下一站」选一题", "点侧栏高亮的任意一张题卡。"],
  confirm: ["确认这个出发点", "点地图上的「开始探索」。"],
  departed: ["已经从地图出发", "你选的题目已经送到「探索对话」。"],
} as const;
type Progress = { completed: number; activeTurn?: AgentTurn; answers: AgentQuestionAnswer[] };

export function InterviewTutorial({ onExit }: { onExit: () => void }) {
  const [section, setSection] = useState<"start" | "map" | "canvas">("start");
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [previewTopic, setPreviewTopic] = useState<string>();
  const [progress, setProgress] = useState<Progress>({ completed: 0, answers: [] });
  const startNav = useRef<HTMLButtonElement>(null);
  const atlasHeading = useRef<HTMLHeadingElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const exploration = useRef<HTMLElement>(null);
  const follow = useRef(true);
  const memoryLayout = useRef(emptyAtlasLayout);
  const { completed, activeTurn, answers } = progress;
  const replying = Boolean(activeTurn);
  const current = interviewTutorialTurns[completed];
  const finished = completed === history.length;
  const hasStarted = completed > 0 || replying;
  const questions = current && !replying ? interviewQuestions(interviewTutorialTurns[completed - 1]) : undefined;
  const question = questions?.items[0].question;
  const readyToSend = question !== undefined && answerForQuestion(answers, question) === current?.answer;
  const noteStep = finished ? "finished" : replying ? "reply" : readyToSend ? "send" : "choose";
  const departureTopic = section === "canvas" ? previewTopic : undefined;
  const mapStep = departureTopic ? "departed" : previewTopic ? "confirm" : "choose";

  useEffect(() => {
    if (!replying || !current) return;
    const controller = new AbortController();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frames = interviewTutorialFrames(current, reducedMotion);
    void playDebugProbe(frames, controller.signal, (event) => {
      setProgress((previous) => previous.activeTurn && previous.completed === completed
        ? { ...previous, activeTurn: reduceAgentTurn(previous.activeTurn, event) } : previous);
    }, { keepFrameSpacing: true }).then((result) => {
      if (result === "finished" && !controller.signal.aborted) setProgress({ completed: completed + 1, answers: [] });
    });
    return () => controller.abort();
  }, [completed, current, replying]);

  const turns = useMemo(() => {
    const visible = history.slice(0, completed);
    if (activeTurn) visible.push(activeTurn);
    return visible;
  }, [completed, activeTurn]);

  function selectSection(next: "start" | "map") {
    setPreviewTopic(undefined);
    setSection(next);
    window.requestAnimationFrame(() => (next === "map" ? atlasHeading : startNav).current?.focus({ preventScroll: true }));
  }

  function closeInterview() {
    setInterviewOpen(false);
    window.requestAnimationFrame(() => (finished ? atlasHeading : launch).current?.focus({ preventScroll: true }));
  }

  function startExploration(question: string) {
    if (!finished || question !== previewTopic || !nextStops.some((stop) => stop.question === question)) return;
    setSection("canvas");
    window.requestAnimationFrame(() => exploration.current?.focus({ preventScroll: true }));
  }

  function submitAnswer() {
    if (!readyToSend) return;
    follow.current = true;
    setProgress((previous) => previous.completed === completed && !previous.activeTurn ? {
      ...previous, activeTurn: { id: completed + 1, message: current.answer, entries: [], status: "running" },
    } : previous);
  }

  const workspace = <div className="workbench paper-desk tutorial-workbench tutorial-interview-workbench"
    data-tutorial-scope="" data-tutorial-atlas={section === "map" || undefined}>
    <header className="workbench-header">
      <div className="workspace-nav">
        <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
        <span className="wordmark-cn">路径实验室</span>
        <span className="header-divider" aria-hidden="true" />
        <WorkspaceTabs active={section === "canvas" ? undefined : section} startRef={startNav} onSelect={selectSection}
          highlightMap={section === "start"} />
      </div>
      <div className="tutorial-header-actions">
        <button type="button" className="toolbar-button" onClick={onExit}>退出演示</button>
      </div>
    </header>
    <div className="workbench-layout">
      {section === "map" ? <ExplorationAtlas items={[]} accountId="tutorial-interview" memoryLayout={memoryLayout}
        headingRef={atlasHeading} managing={false} loading={false} opening={false} error="" offline={false}
        onLoadDetail={async () => ({ revision: 0, turnCount: 0 })} onOpen={() => {}} onRename={async () => {}} onDelete={async () => {}}
        onTopic={finished ? startExploration : undefined} interviewGuide={{ launchRef: launch, onOpen: () => setInterviewOpen(true),
          resuming: hasStarted, recommendations: finished ? nextStops : [], previewTopic, onPreviewChange: setPreviewTopic }} />
        : departureTopic ? <main id="workbench-main" className="workbench-main tutorial-interview-departure" ref={exploration}
          tabIndex={-1} aria-label="演示探索">
          <div className="experience-pane">
            <ExperienceGallery title={departureTopic} collection={{ query: departureTopic, revision: 0, groups: [], items: [], order: [] }}
              finished={false} failed={false} submitting={false} interactionError="" showEmptyHint={false} />
          </div>
          <section className="workspace-sidebar" aria-labelledby="tutorial-departure-conversation">
            <header className="panel-heading workspace-sidebar-heading"><h2 id="tutorial-departure-conversation">探索对话</h2></header>
            <AgentConversation turns={[{ id: 1, message: departureTopic, status: "done", entries: [] }]}
              label="探索对话" className="conversation canvas-conversation" />
          </section>
        </main> : <main id="workbench-main" className="workbench-main tutorial-interview-start">
          <div className="empty-intro">
            <span className="tutorial-interview-start-mascot" aria-hidden="true"><span className="tutorial-chapter-mascot" /></span>
            <h1>让小山认识你</h1>
          </div>
        </main>}
      {!interviewOpen && (section !== "start" && finished ? <TutorialNote pageKey={mapStep} chapter="下一站"
        title={mapDepartureCopy[mapStep][0]} targetSelector="[data-tutorial-highlight]:not(:disabled)"
        actions={departureTopic && <button className="tutorial-action" type="button" onClick={onExit}>完成教程</button>}>
        <p>{mapDepartureCopy[mapStep][1]}</p>
      </TutorialNote> : <TutorialNote pageKey={section} chapter="让小山认识你"
        title={section === "map" ? "从地图打开采访" : "先去地图"}
        targetSelector="[data-tutorial-highlight]:not(:disabled)">
        {section === "map" ? <p>{hasStarted ? "点高亮的「继续和小山聊」。" : "点高亮的「让小山认识你」。"}</p>
          : <p>点顶栏高亮的「地图」。</p>}
      </TutorialNote>)}
    </div>
  </div>;

  return <>
    {workspace}
    {interviewOpen && <AtlasInterviewDialog tutorial onClose={closeInterview} guideToDestinations={finished}
      conversation={<AtlasInterviewConversation turns={turns} completedTurns={interviewTutorialTurns} pendingQuestionId={questions?.id} follow={follow}
        opening={turns.length > 0 && <AssistantMessage text={interviewOpeningText()} />}
        composer={!finished && <div className="atlas-interview-compose">
          <AgentComposer draft="" onDraftChange={() => {}} models={[]} onChangeSelection={() => {}} readOnlyDraft inputRequired={false}
            placeholder={replying ? "小山正在回复…" : "按提示选择一项回答"} questions={questions && {
              ...questions, guidedOption: current.answer, answers,
              onChange: (next) => setProgress((previous) => previous.completed === completed && !previous.activeTurn
                ? { ...previous, answers: next } : previous),
            }} sendDisabled={!readyToSend}
            action={<ComposerSendButton disabled={!readyToSend} highlightSend={readyToSend} title="发送回答" label="发送回答" />}
            onSubmitAnswers={submitAnswer} />
        </div>} />}
      destinations={finished ? <AtlasRecommendationList recommendations={nextStops} />
        : <p className="muted">聊清想探索的方向后，小山会把推荐放在这里。</p>}
    >
      <TutorialNote pageKey={`${completed}:${noteStep}`} chapter={finished ? "下一站" : `第 ${completed + 1} 轮 / 共 ${history.length} 轮`}
        title={finished ? "这两张题卡从哪里来" : replying ? "看看小山怎么回答" : readyToSend ? "发送这条回答" : current.guide.choose}
        targetSelector="[data-tutorial-highlight]:not(:disabled), [data-tutorial-note='next-stops']"
        actions={finished && <button className="tutorial-action" type="button" onClick={closeInterview}>回到地图</button>}>
        {finished ? <>
          <p><strong>第一次去兴趣活动</strong> → 现场怎么开口搭话。</p>
          <p><strong>想认识能再联系的人</strong> → 活动后怎么再约。</p>
        </> : replying ? <p>{completed === 0 && "留意对话里的「正在思考」。"}{current.guide.reply}</p>
          : readyToSend ? <p>点输入框旁高亮的「发送回答」。</p>
            : <p>{completed === 0 && "跟着录制示例，"}点高亮的「{current.answer}」。</p>}
      </TutorialNote>
    </AtlasInterviewDialog>}
  </>;
}
