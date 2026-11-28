"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { playDebugProbe } from "@/lib/client/debug-probe";
import { runFirstSendTransition } from "@/lib/client/motion";
import { emptyTutorial, loadTutorialTrack, reduceTutorial, type TutorialTrackId, type TutorialTrackScript } from "@/lib/client/tutorial";
import { tutorialLessonTargets } from "@/lib/client/tutorial-lesson";
import { paceTutorialFrames } from "@/lib/client/tutorial-timing";

type Sample =
  | { status: "loading" | "failed"; id: TutorialTrackId }
  | { status: "ready"; id: TutorialTrackId; script: TutorialTrackScript };

export function useTutorialPlayback() {
  const [sandbox, dispatch] = useReducer(reduceTutorial, emptyTutorial);
  const [sample, setSample] = useState<Sample>();
  const [error, setError] = useState("");
  const task = useRef<{ id: TutorialTrackId; controller: AbortController; type: "load" | "play" } | undefined>(undefined);
  const sending = useRef(false);

  function cancel(id?: TutorialTrackId) {
    if (!task.current || (id !== undefined && (task.current.id !== id || task.current.type !== "play"))) return;
    task.current.controller.abort();
    task.current = undefined;
    sending.current = false;
  }

  useEffect(() => () => { task.current?.controller.abort(); }, []);

  async function load(id: TutorialTrackId) {
    if (task.current) return;
    const request = { id, controller: new AbortController(), type: "load" as const };
    task.current = request;
    setSample({ status: "loading", id });
    setError("");
    try {
      const script = await loadTutorialTrack(id);
      if (request.controller.signal.aborted) return;
      tutorialLessonTargets(script);
      setSample({ status: "ready", id, script });
    } catch {
      if (request.controller.signal.aborted) return;
      setSample({ status: "failed", id });
      setError("示例暂时无法打开，请再选一次。");
    } finally {
      if (task.current === request) task.current = undefined;
    }
  }

  async function play(script: TutorialTrackScript, turn: 1 | 2, onStart: () => void) {
    if (task.current) return;
    const { id } = script;
    const request = { id, controller: new AbortController(), type: "play" as const };
    task.current = request;
    sending.current = true;
    const { signal } = request.controller;
    const frames = turn === 1 ? script.turn0Frames : script.turn1Frames;
    const start = () => {
      if (signal.aborted) return;
      const firstEvent = frames[0]?.event;
      if (turn === 1) dispatch({ type: "start", script });
      else dispatch({ type: "second", id, message: firstEvent?.type === "run.start" ? firstEvent.message ?? "画布念头" : "画布念头" });
      onStart();
    };
    try {
      if (turn === 1) await runFirstSendTransition(start);
      else start();
      if (signal.aborted) return;
      const result = await playDebugProbe(paceTutorialFrames(frames), signal, (event) => {
        dispatch({ type: "frame", id, turn, event });
      }, { keepFrameSpacing: true });
      if (result === "finished" && !signal.aborted) dispatch({ type: "finish", id, at: Date.now() });
    } finally {
      if (task.current === request) {
        task.current = undefined;
        sending.current = false;
      }
    }
  }

  return { ...sandbox, dispatch, sample, error, load, play, cancel, sending };
}
