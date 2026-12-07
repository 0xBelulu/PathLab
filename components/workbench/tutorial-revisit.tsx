"use client";

import { useEffect, useState } from "react";
import { TutorialNote } from "@/components/ui/tutorial-note";
import {
  loadTutorialTrack, tutorialRiemannId, tutorialTracks, type TutorialChapter, type TutorialTrackId, type TutorialTrackScript,
} from "@/lib/client/tutorial";
import { recordedGroupChat } from "@/lib/client/tutorial-scripts/group-chat";
import { experienceName, type Experience } from "@/lib/experiences";

type RevisitScene = { script: TutorialTrackScript; turn: number; people: Experience[] };
type OpeningStep = "send" | "read" | "studio";

async function loadRevisitScene(id: TutorialTrackId): Promise<RevisitScene> {
  const script = await loadTutorialTrack(id);
  const titles = id === tutorialRiemannId ? ["被抢发之后，她选择往下做"] : recordedGroupChat.members.map(({ title }) => title);
  for (const [index, turn] of script.turns.entries()) {
    const frame = turn.frames.findLast(({ event }) => event.type === "experiences.update");
    if (frame?.event.type !== "experiences.update") continue;
    const { items } = frame.event.experiences;
    const people = titles.map((title) => items.find((item) => item.title === title));
    if (people.every((person) => person !== undefined)) return { script, turn: index + 1, people };
  }
  throw new Error("示例缺少人物经历。");
}

export function useTutorialRevisit(chapter: TutorialChapter) {
  const id = chapter === "message" ? tutorialRiemannId : chapter === "group-chat" ? "tutorial-passion" : undefined;
  const [scene, setScene] = useState<RevisitScene>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<OpeningStep>("send");
  const [readCount, setReadCount] = useState(0);
  const nextPerson = scene?.people[readCount];
  const readyForStudio = step === "read" && Boolean(scene) && !nextPerson;
  const prompt = tutorialTracks.find((track) => track.id === id)?.prompt;

  useEffect(() => {
    if (!id) return;
    let active = true;
    void loadRevisitScene(id).then((loaded) => {
      if (active) setScene(loaded);
    }, () => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [id, attempt]);

  function read(cardId: string) {
    if (step === "read" && nextPerson?.id === cardId) setReadCount(readCount + 1);
  }

  function enterStudio() {
    if (readyForStudio) setStep("studio");
  }

  function reset() {
    setStep("send");
    setReadCount(0);
  }

  function renderNote({
    canvas, inGroup, onResume, onNextPerson,
  }: {
    canvas: boolean; inGroup: boolean; onResume: () => void; onNextPerson: (person: Experience) => void;
  }) {
    if (step === "studio") return null;
    const next = nextPerson && experienceName(nextPerson);
    const title = step === "send" ? "从这道题出发"
      : readyForStudio ? "打开过的经历会留在工作室"
      : !canvas ? "回到画布继续读"
      : readCount ? "接着看另一位"
      : inGroup ? `打开「${next}」的经历` : "看看小山找到了哪些经历";
    return <TutorialNote chapter="第 1 步 · 读经历" title={title}
      pageKey={step === "read" ? `read:${canvas}:${inGroup}:${readCount}` : step}
      targetSelector="[data-tutorial-highlight]:not(:disabled)"
      actions={failed ? <button type="button" className="tutorial-action" onClick={() => {
        setFailed(false);
        setAttempt(attempt + 1);
      }}>重试</button> : step === "read" && !canvas && !readyForStudio
        ? <button type="button" className="tutorial-action" onClick={onResume}>回到画布</button>
        : canvas && readCount > 0 && nextPerson
          ? <button type="button" className="tutorial-action" onClick={() => onNextPerson(nextPerson)}>看下一位 · {next}</button>
          : undefined}>
      {step === "send" && <p>{failed ? "示例暂时无法打开。" : scene ? "点发送，看看这道题找到了哪些经历。" : "正在载入示例…"}</p>}
      {readyForStudio && <p>读完后点顶栏「工作室」，找回刚才看过的人。</p>}
      {canvas && !readCount && (inGroup
        ? <p>点高亮的人物卡，读一段经历。</p>
        : <p>这些经历是小山顺着刚才的问题找到的。先打开高亮的类别卡。</p>)}
    </TutorialNote>;
  }

  return { scene, step, prompt, readCount, nextPerson, readyForStudio, start: () => setStep("read"), read, enterStudio, reset, renderNote };
}
