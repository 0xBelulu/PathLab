"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AgentComposer, ComposerSendButton } from "@/components/agent/agent-composer";
import { AssistantMessage } from "@/components/agent/conversation-body";
import { AtlasInterviewConversation, AtlasInterviewDialog, interviewQuestions } from "@/components/atlas/atlas-interview";
import { AtlasRecommendationList, type AtlasInterviewGuide } from "@/components/atlas/atlas-topics";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { answerForQuestion, type AgentQuestionAnswer } from "@/lib/agent-questions";
import { interviewOpeningText } from "@/lib/atlas-interview";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { playDebugProbe } from "@/lib/client/debug-probe";
import { restoreInterviewTurn } from "@/lib/client/interview-turn";
import { interviewTutorialFrames, interviewTutorialTurns } from "@/lib/client/tutorial-scripts/interview";

const history = interviewTutorialTurns.map((turn, index) => restoreInterviewTurn(turn, index + 1));
const nextStops = interviewTutorialTurns.at(-1)?.work?.recommendations ?? [];
const mapEntryCopy = {
  start: {
    chapter: "第 1 步 · 找入口",
    title: "先去地图找小山聊聊",
    paragraphs: [
      "心里只有一团近况、还没想好具体问什么时，可以先去地图找小山聊几句，把模糊的想法收成能探索的题。",
      "点顶栏高亮的「地图」，看看入口在哪里。",
    ],
  },
  open: {
    chapter: "第 2 步 · 打开采访",
    title: "从「下一站」打开采访",
    paragraphs: [
      "右侧这栏是「下一站」。等会儿聊清你想试的方向，小山会把推荐的出发题卡落在这里。",
      "点高亮的「让小山认识你」，试着从近况里聊出一个切入点。",
    ],
  },
  resume: {
    chapter: "第 2 步 · 继续采访",
    title: "回到刚才的小山采访",
    paragraphs: [
      "刚才聊到一半的对话和进度都还留着，不用重头说起。",
      "点高亮的「继续和小山聊」，接着往下答。",
    ],
  },
} as const;
const mapDepartureCopy = {
  choose: {
    chapter: "第 3 步 · 选一题出发",
    title: "从「下一站」挑一题落到地图",
    paragraphs: [
      "刚收出的两张题卡已经挂在右侧「下一站」里，对应去现场前后两步，选哪张都能直接出发。",
      "点侧栏高亮的任意一张题卡，先在地图上看看位置。",
    ],
  },
  confirm: {
    chapter: "第 3 步 · 确认出发",
    title: "确认这个出发点",
    paragraphs: [
      "题卡先落成一张临时地点便签。点「开始探索」后，新探索只带着这一道题出发，不会把采访里的闲聊一并带过去。",
      "点卡片上的「开始探索」（点地图空白处可以换另一题）。",
    ],
  },
  departed: {
    chapter: "第 4 步 · 已完成",
    title: "已经从地图出发",
    paragraphs: [
      "你选的题目已经送到新的「探索对话」里。正式使用时，Agent 会接着顺着这道题去知乎找相似经历。",
      "接下来，你可以在「核心篇」里体验如何展开探索。",
    ],
  },
} as const;
type Progress = { completed: number; activeTurn?: AgentTurn; answers: AgentQuestionAnswer[] };

export function useInterviewTutorial({ section, returnFocus, onDepart, onComplete }: {
  section: "start" | "map" | "canvas"; returnFocus: () => void;
  onDepart: () => void; onComplete: () => void;
}) {
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [previewTopic, setPreviewTopic] = useState<string>();
  const [progress, setProgress] = useState<Progress>({ completed: 0, answers: [] });
  const launch = useRef<HTMLButtonElement>(null);
  const follow = useRef(true);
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

  function closeInterview() {
    setInterviewOpen(false);
    window.requestAnimationFrame(() => {
      if (finished) returnFocus();
      else launch.current?.focus({ preventScroll: true });
    });
  }

  function startExploration(question: string) {
    if (finished && question === previewTopic && nextStops.some((stop) => stop.question === question)) onDepart();
  }

  function submitAnswer() {
    if (!readyToSend) return;
    follow.current = true;
    setProgress((previous) => previous.completed === completed && !previous.activeTurn ? {
      ...previous, activeTurn: { id: completed + 1, message: current.answer, entries: [], status: "running" },
    } : previous);
  }

  const atlasGuide: AtlasInterviewGuide = { launchRef: launch, onOpen: () => setInterviewOpen(true), resuming: hasStarted,
    recommendations: finished ? nextStops : [], previewTopic, onPreviewChange: setPreviewTopic };
  const entryCopy = section === "map" ? (hasStarted ? mapEntryCopy.resume : mapEntryCopy.open) : mapEntryCopy.start;
  const mapNoteCopy = section !== "start" && finished ? mapDepartureCopy[mapStep] : entryCopy;
  const turnGuide = current?.guide[noteStep === "reply" ? "reply" : noteStep === "send" ? "send" : "choose"];
  const departed = Boolean(departureTopic);
  const note = !interviewOpen && <TutorialNote
    pageKey={section !== "start" && finished ? mapStep : `${section}:${hasStarted}`}
    chapter={mapNoteCopy.chapter}
    title={mapNoteCopy.title}
    completed={departed}
    targetSelector="[data-tutorial-highlight]:not(:disabled)"
    actions={departed ? <button className="tutorial-action" type="button" onClick={onComplete}><Icon name="check" size={15} />完成教程</button> : undefined}>
    {mapNoteCopy.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
  </TutorialNote>;
  const dialog = interviewOpen && <AtlasInterviewDialog tutorial onClose={closeInterview} guideToDestinations={finished} showDestinationArt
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
      <TutorialNote pageKey={`${completed}:${noteStep}`} chapter={finished ? "下一站 · 已收出题卡" : `第 ${completed + 1} 轮 / 共 ${history.length} 轮`}
        title={finished ? "这两张题卡是怎么收出来的" : turnGuide.title}
        targetSelector="[data-tutorial-highlight]:not(:disabled), [data-tutorial-note='next-stops']"
        actions={finished && <button className="tutorial-action" type="button" onClick={closeInterview}>回到地图</button>}>
        {finished ? <>
          <p>顺着第 2–4 轮聊出的场景和期待，小山没有直接给大道理，而是收出两道能去知乎找真实经历的题：</p>
          <p><strong>第一次去兴趣活动</strong> → 怎么开口搭话，先迈过现场破冰这一步。</p>
          <p><strong>想认识能再联系的人</strong> → 活动上加的人之后怎么再约，点「回到地图」就能选一题出发。</p>
        </> : turnGuide.paragraphs.map((text, index) => <p key={index}>{text}</p>)}
      </TutorialNote>
    </AtlasInterviewDialog>;

  return { atlasGuide, note, dialog, open: interviewOpen, departureTopic, startExploration,
    clearPreview: () => setPreviewTopic(undefined) };
}
