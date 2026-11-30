"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { playDebugProbe } from "@/lib/client/debug-probe";
import { runFirstSendTransition } from "@/lib/client/motion";
import {
  emptyTutorial, loadTutorialTrack, reduceTutorial, tutorialCompanion, type TutorialTrackId, type TutorialTrackScript,
} from "@/lib/client/tutorial";
import { tutorialLessonTargets } from "@/lib/client/tutorial-lesson";
import { paceTutorialFrames } from "@/lib/client/tutorial-timing";

type Sample =
  | { status: "loading" | "failed"; id: TutorialTrackId }
  | { status: "ready"; id: TutorialTrackId; script: TutorialTrackScript };

export function useTutorialPlayback() {
  const [sandbox, dispatch] = useReducer(reduceTutorial, emptyTutorial);
  const [sample, setSample] = useState<Sample>();
  const [error, setError] = useState("");
  const task = useRef<{ id: TutorialTrackId; controller: AbortController; type: "load" | "open" | "play" | "atlas" } | undefined>(undefined);
  const sending = useRef(false);

  function cancel(id?: TutorialTrackId) {
    if (!task.current || (id !== undefined && (task.current.id !== id || task.current.type === "load"))) return;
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

  async function openSplit(script: TutorialTrackScript, onOpen: () => void) {
    if (task.current) return;
    const request = { id: script.id, controller: new AbortController(), type: "open" as const };
    task.current = request;
    sending.current = true;
    try {
      await runFirstSendTransition(() => {
        if (request.controller.signal.aborted) return;
        dispatch({ type: "prepare", script });
        onOpen();
      });
    } finally {
      if (task.current === request) {
        task.current = undefined;
        sending.current = false;
      }
    }
  }

  async function prepareAtlas(id: TutorialTrackId, onReady: () => void) {
    if (task.current) return;
    const request = { id, controller: new AbortController(), type: "atlas" as const };
    task.current = request;
    setError("");
    try {
      const otherId = tutorialCompanion(id);
      const companion = sandbox.explorations[otherId]?.phase === "complete" ? undefined : await loadTutorialTrack(otherId);
      if (request.controller.signal.aborted) return;
      dispatch({ type: "seed-atlas", companion, at: Date.now() });
      onReady();
    } catch {
      if (!request.controller.signal.aborted) setError("示例地图暂时无法打开，请再试一次。");
    } finally {
      if (task.current === request) task.current = undefined;
    }
  }

  async function play(script: TutorialTrackScript, turn: number, onStart: () => void) {
    if (task.current) return;
    const recording = script.turns[turn - 1];
    const current = sandbox.explorations[script.id];
    if (!recording || (turn === 1 ? current?.phase !== "orient"
      : current?.phase !== "awaiting_submission" || current.chat.turns.length + 1 !== turn)) return;
    const { id } = script;
    const request = { id, controller: new AbortController(), type: "play" as const };
    task.current = request;
    sending.current = true;
    const { signal } = request.controller;
    try {
      if (turn === 1) dispatch({ type: "start", script });
      else dispatch({ type: "play", id, turn });
      onStart();
      const result = await playDebugProbe(paceTutorialFrames(recording.frames), signal, (event) => {
        dispatch({ type: "frame", id, turn, event });
      }, { keepFrameSpacing: true });
      if (result === "finished" && !signal.aborted) dispatch({ type: "finish", id, turn, at: Date.now() });
    } finally {
      if (task.current === request) {
        task.current = undefined;
        sending.current = false;
      }
    }
  }

  return { ...sandbox, dispatch, sample, error, load, openSplit, prepareAtlas, play, cancel, sending };
}
