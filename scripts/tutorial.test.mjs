import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transpiledRequire } from "./helpers/transpile.mjs";

const { require, restore } = transpiledRequire(import.meta.url);
const tutorialModule = require("../lib/client/tutorial.ts");
const { emptyTutorial, reduceTutorial, tutorialCompanion, tutorialRiemannId, tutorialTimeId, tutorialTracks, tutorialTurnCanvas } = tutorialModule;
const { matchesTutorialSubmission, reduceTutorialLesson, tutorialLessonTargets, tutorialModel, tutorialSubmissionStep } = require("../lib/client/tutorial-lesson.ts");
const { applyTutorialAtlasChange } = require("../lib/client/tutorial-atlas.ts");
const { consultationTutorialNote } = require("../lib/client/tutorial-consultation.ts");
const { atlasUuidPattern } = require("../lib/atlas.ts");
const { paceTutorialFrames } = require("../lib/client/tutorial-timing.ts");
const { emptyQuestionDraft } = require("../lib/canvas-interactions.ts");
const { previewCanvasAction } = require("../lib/client/canvas-submissions.ts");
const { playDebugProbe } = require("../lib/client/debug-probe.ts");
const { recordedGroupChat } = require("../lib/client/tutorial-scripts/group-chat.ts");
const localHistory = require("../lib/client/local-history.ts");
const { emptyAtlasLayout, emptyFavorites } = localHistory;
const clientApi = require("../lib/client/client-api.ts");
const syncFailureHooks = ["../hooks/use-delayed-sync-failure.ts"];
const scripts = {
  "tutorial-math": require("../lib/client/tutorial-scripts/math.json"),
  "tutorial-passion": require("../lib/client/tutorial-scripts/passion.json"),
  [tutorialRiemannId]: require("../lib/client/tutorial-scripts/riemann.json"),
};
const { shouldInviteToTutorial, rememberTutorialOptOut } = require("../lib/client/tutorial-preferences.ts");
const { TutorialInvitation } = require("../components/workbench/tutorial-catalog.tsx");
const { AccessForm } = require("../components/auth/auth.tsx");
const { default: WorkbenchPage } = require("../components/workbench/workbench-page.tsx");
restore();

test("the public tutorial explains account access before opening any of its three sample tracks", () => {
  const tutorial = hookHarness("../components/workbench/public-tutorial.tsx");
  const render = () => tutorial.render(() => tutorial.exports.PublicTutorial({ changelog: [] }));
  const entry = render();
  const welcome = renderToStaticMarkup(entry);
  assert.match(welcome, /<dialog[^>]*aria-labelledby="[^"]+" aria-describedby="[^"]+"/);
  assert.match(welcome, /免登录了解流程/);
  assert.match(welcome, /录制案例/);
  assert.match(welcome, /登录后才能发起自己的探索，并使用账号额度/);
  assert.match(welcome, /href="\/app">去登录/);
  assert.doesNotMatch(welcome, /tutorial-track|选一个示例开始|type="password"/);
  const start = findProps(entry, ({ type, props }) => type === "button" && props.children === "开始教程");
  assert.ok(start);
  start.onClick();
  const html = renderToStaticMarkup(render());
  assert.match(html, /选一个示例开始/);
  assert.match(html, /退出演示/);
  assert.match(html, /关于<\/button>/);
  assert.equal((html.match(/class="tutorial-track"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /<dialog|申请访问|type="password"|class="tutorial-track"[^>]*disabled/);
  tutorial.unmount();
});

test("the public tutorial is a text-only header link, outside the sign-in form", () => {
  const login = renderToStaticMarkup(createElement(AccessForm, { login: async () => {} }));
  assert.match(login, /type="submit"/);
  assert.doesNotMatch(login, /href="\/tutorial"/);
  const entry = renderToStaticMarkup(createElement(WorkbenchPage, { changelog: [] }));
  const header = entry.match(/<header class="entry-topbar">.*?<\/header>/)?.[0] ?? "";
  assert.match(header, /<a class="entry-tutorial-link" href="\/tutorial">免登录看流程<\/a><a class="entry-home-link" href="\/">回到首页<\/a>/);
  assert.equal((entry.match(/href="\/tutorial"/g) ?? []).length, 1);
});

test("only an explicit opt-out suppresses automatic onboarding for the current account", () => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const account = "account";
  const key = "pathlab:tutorial:account";
  assert.equal(shouldInviteToTutorial(account, storage), true);
  storage.setItem(key, "dismissed");
  assert.equal(shouldInviteToTutorial(account, storage), true);
  storage.setItem(key, "completed");
  storage.setItem("pathlab:tutorial:public-completed", "1");
  assert.equal(shouldInviteToTutorial(account, storage), true);
  rememberTutorialOptOut(account, storage);
  assert.equal(shouldInviteToTutorial(account, storage), false);
  assert.equal(shouldInviteToTutorial("another-account", storage), true);
  const denied = () => { throw new Error("storage unavailable"); };
  assert.equal(shouldInviteToTutorial(account, { getItem: denied }), true);
  assert.doesNotThrow(() => rememberTutorialOptOut(account, { setItem: denied }));
});

function finishTurn(state, script, turn, pace = (frames) => frames) {
  for (const { event } of pace(script.turns[turn - 1].frames)) {
    state = reduceTutorial(state, { type: "frame", id: script.id, turn, event });
  }
  return reduceTutorial(state, { type: "finish", id: script.id, turn, at: turn });
}

const finalCanvas = (script) => tutorialTurnCanvas(script.turns.at(-1));

test("all tutorials stream cleanly with recorded card inputs and receipts", () => {
  for (const { id, prompt } of tutorialTracks) {
    const script = scripts[id];
    const math = id === "tutorial-math";
    const riemann = id === tutorialRiemannId;
    assert.equal(script.id, id);
    assert.equal(script.starterPrompt, prompt);
    if (riemann) {
      assert.equal(prompt, "我花了五年去研究黎曼猜想，结果发现被claude证明了");
      const events = script.turns[0].frames.map(({ event }) => event);
      assert.match(events.find((event) => event.update?.kind === "reasoning")?.update.text, /I spent five years researching the Riemann Hypothesis/);
      assert.match(events.filter(({ type }) => type === "assistant.delta").map(({ text }) => text).join(""),
        /^五年，这个坎听着就不轻。先把事实摆清楚：/);
    }
    assert.equal(script.turns.length, math || riemann ? 4 : 3);
    const prepared = reduceTutorial(emptyTutorial, { type: "prepare", script });
    assert.equal(prepared.explorations[id].phase, "orient");
    assert.equal(prepared.explorations[id].summary, undefined);
    let state = reduceTutorial(prepared, { type: "start", script });
    for (const [index, entry] of script.turns.entries()) {
      const { frames, submission } = entry;
      const turn = index + 1;
      const isLast = turn === script.turns.length;
      if (index) {
        assert.equal(reduceTutorial(state, { type: "play", id, turn: turn + 1 }), state);
        state = reduceTutorial(state, { type: "play", id, turn });
        assert.equal(state.explorations[id].summary.revision, tutorialTurnCanvas(script.turns[index - 1]).revision);
      }
      assert.equal(state.explorations[id].phase, "playing");
      assert.equal(reduceTutorial(state, { type: "finish", id, turn, at: 0 }), state);
      const start = frames[0].event;
      assert.equal(frames[0].at, 0);
      assert.equal(start.type, "run.start");
      assert.equal(start.conversationId, id);
      assert.equal(start.operationId, id);
      assert.equal(frames.filter(({ event }) => event.type === "run.start").length, 1);
      assert.equal(frames.at(-1).event.type, "run.end");
      assert.ok(frames.every(({ at }, i) => Number.isFinite(at) && (i === 0 || at > frames[i - 1].at)));
      const models = new Set();
      const tools = new Set();
      for (const { event } of frames) {
        assert.ok(!["run.error", "run.stopped", "run.handoff"].includes(event.type));
        assert.ok(!event.error && !event.resume && !event.output?.error && !event.output?.warnings?.length);
        assert.ok(event.output?.changes?.every(({ status }) => status === "success") ?? true);
        if (event.type === "experiences.update") assert.deepEqual([event.conversation.id, event.conversation.title], [id, script.title]);
        if (event.type === "model.start") {
          models.add(event.id);
          assert.deepEqual(event.input.messages, [
            { role: "system", content: "[系统探索指引已精简]" }, { role: "user", content: start.message },
          ]);
        }
        if (event.type === "model.stream" || event.type === "assistant.delta") assert.ok(models.has(event.id));
        if (event.type === "model.finish") assert.ok(models.delete(event.id));
        if (event.type === "tool.start") {
          assert.ok(frames.some(({ event: model }) => model.type === "model.finish" && model.id === event.modelId &&
            model.output.choices[0].message.tool_calls?.some(({ id: callId }) => callId === event.callId)));
          tools.add(event.id);
        }
        if (event.type === "tool.finish") assert.ok(tools.delete(event.id));
      }
      assert.equal(models.size + tools.size, 0);
      state = finishTurn(state, script, turn, paceTutorialFrames);
      const saved = state.explorations[id];
      assert.equal(saved.phase, isLast ? "complete" : "awaiting_submission");
      assert.equal(saved.summary.title, script.title);
      assert.equal(saved.summary.atlas.question, prompt);
      assert.equal(saved.checkpoints.length, turn);
      assert.equal(saved.chat.activeRunId, undefined);
      assert.equal(saved.chat.turns.at(-1).message, start.message);
      assert.ok(saved.chat.turns.every(({ status }) => status === "done"));
      assert.deepEqual(saved.chat.turns.filter(({ revertible }) => revertible).map(({ id }) => id), turn > 1 ? [turn] : []);
      const canvas = tutorialTurnCanvas(entry);
      assert.deepEqual(saved.chat.experiences, canvas);
      if (!index) {
        assert.equal(start.message, prompt);
        assert.deepEqual(canvas.order, ["thought:" + canvas.thoughts[0].id]);
        assert.equal(canvas.thoughts[0].response, undefined);
        assert.deepEqual(submission.actions[0].choices, riemann ? ["five-years", "goal"] : math ? ["time"] : ["shape", "urge", "cost"]);
      }
      if (!isLast) {
        assert.equal(submission.actions.length, 1);
        const receipt = previewCanvasAction(canvas, submission.actions[0]);
        assert.ok(receipt);
        const next = script.turns[index + 1].frames[0].event;
        assert.deepEqual(JSON.parse(JSON.stringify(receipt)), next.canvasSubmission.items[0]);
      } else {
        assert.equal(submission, undefined);
        const deliverables = ["note:" + canvas.notes[0].id];
        if (riemann) deliverables.push("experiment:" + canvas.experiments[0].id);
        deliverables.push("continuation:" + canvas.continuations.at(-1).id);
        assert.deepEqual(canvas.order.slice(-deliverables.length), deliverables);
        assert.match(canvas.notes[0].content, riemann ? /四条可走的路/ : math ? /第 4 周/ : /第三列/);
      }
    }
    const experiences = tutorialTurnCanvas(script.turns[1]);
    assert.deepEqual(experiences.groups.map(({ role }) => role), math || riemann
      ? ["mirror", "mirror", "solution", "solution"] : ["mirror", "mirror", "solution", "solution", "solution"]);
    assert.equal(experiences.items.length, riemann ? 5 : math ? 9 : 10);
    assert.ok(experiences.items.every(({ source, sections }) => /^https:\/\//.test(source.url) && !source.url.includes("utm_") && sections.length));
    assert.equal(script.turns[1].submission.actions[0].directionId, riemann ? "move-away" : math ? "plan" : "inventory");
    if (math) assert.deepEqual(script.turns[2].submission.actions[0].answers, {
      exam: "期末考", days: "一个月以上", stuff: ["只有课本", "平时作业题"],
    });
    if (riemann) assert.deepEqual(script.turns[2].submission.actions[0].answers, {
      route: ["解析数论：ζ 与 L 函数、零点与素数分布", "自守形式、表示论、Langlands 一侧"],
      output: "一篇能站住脚、能发的小结果", deadline: "半年内要有产出",
    });

    for (let i = script.turns.length - 2; i >= 0; i--) {
      state = reduceTutorial(state, { type: "revert", id, at: 6 });
      const restored = state.explorations[id];
      assert.equal(restored.phase, "awaiting_submission");
      assert.equal(restored.chat.turns.length, i + 1);
      assert.deepEqual(restored.chat.experiences, tutorialTurnCanvas(script.turns[i]));
    }
    assert.equal(reduceTutorial(state, { type: "revert", id, at: 7 }), state);
  }
});

test("tutorial history retains only local examples and reopening restores their respective turns", () => {
  const [math, passion] = Object.values(scripts);
  let state = finishTurn(reduceTutorial(emptyTutorial, { type: "start", script: math }), math, 1);
  state = finishTurn(reduceTutorial(state, { type: "start", script: passion }), passion, 1);
  assert.deepEqual(Object.values(state.explorations).map(({ summary }) => [summary.id, summary.atlas.slot]), [[math.id, 0], [passion.id, 1]]);
  state = reduceTutorial(state, { type: "rename", id: math.id, title: "考前复习", at: 5 });
  state = reduceTutorial(state, { type: "open", id: math.id });
  assert.equal(state.activeId, math.id);
  assert.equal(state.explorations[math.id].summary.title, "考前复习");
  assert.deepEqual(state.explorations[math.id].chat.experiences, tutorialTurnCanvas(math.turns[0]));
  state = reduceTutorial(state, { type: "delete", id: math.id });
  assert.equal(state.activeId, undefined);
  assert.deepEqual(Object.keys(state.explorations), [passion.id]);
  assert.deepEqual(emptyTutorial.explorations, {});
});

test("the guided Thought rejects alternatives and walks through the recorded branch hierarchy", () => {
  for (const script of Object.values(scripts)) {
    const { submissions: [target], cards } = tutorialLessonTargets(script);
    const { branches, action: thought } = target;
    let lesson = { step: "explore", id: script.id, splitRead: false, canvasRead: false, choices: [],
      resultsRead: false, cardIndex: 0, notesRead: false };
    const step = (staged = []) => tutorialSubmissionStep(target, 1, lesson.choices, staged, () => emptyQuestionDraft);
    assert.equal(reduceTutorialLesson(lesson, { type: "ack-canvas" }), lesson);
    assert.equal(reduceTutorialLesson(lesson, { type: "branch", id: branches[0].id, branches }), lesson);
    lesson = reduceTutorialLesson(lesson, { type: "ack-split" });
    assert.equal(reduceTutorialLesson(lesson, { type: "branch", id: branches[0].id, branches }), lesson);
    lesson = reduceTutorialLesson(lesson, { type: "ack-canvas" });
    assert.equal(reduceTutorialLesson(lesson, { type: "navigate", from: cards[0].from, to: cards[1].from, cards }), lesson);
    for (const branch of branches) {
      assert.deepEqual(step(), { kind: "branch", branch });
      assert.equal(reduceTutorialLesson(lesson, { type: "branch", id: "other", branches }), lesson);
      lesson = reduceTutorialLesson(lesson, { type: "branch", id: branch.id, branches });
    }
    assert.deepEqual(step([{ ...thought, version: thought.version + 1 }]), { kind: "stage", card: "thought" });
    assert.deepEqual(step([thought]), { kind: "send", nextTurn: 2 });
    assert.equal(matchesTutorialSubmission(thought, { ...thought, choices: [...thought.choices].reverse() }), true);
    assert.equal(matchesTutorialSubmission(thought, { ...thought, note: "我还有一个问题" }), false);
    const unlocked = reduceTutorialLesson(lesson, { type: "ack-results" });
    assert.equal(reduceTutorialLesson(unlocked, { type: "navigate", from: cards[0].from, to: cards[1].from, cards }).cardIndex, 1);
    assert.equal(reduceTutorialLesson(lesson, { type: "revisit", id: script.id, completed: 2, cardCount: cards.length }).cardIndex, cards.length);
  }
});

function recordedActions(frames) {
  return frames.map(({ event }) => event).filter((event) => {
    if (event.type !== "model.stream") return true;
    const { update } = event;
    return update.kind !== "reasoning" && !(update.kind === "card_progress" &&
      (update.paths?.length || update.progress.operation === "groups" || update.progress.groups > 0));
  });
}

test("tutorial pacing preserves recorded actions and gives tools time to display", () => {
  for (const { turns } of Object.values(scripts)) {
    for (const { frames } of turns) {
      const paced = paceTutorialFrames(frames);
      assert.equal(paced[0].at, 0);
      assert.deepEqual(recordedActions(paced), recordedActions(frames));
      for (const [i, { at }] of paced.entries()) {
        if (i) assert.ok(at > paced[i - 1].at);
      }
      for (const { at, event } of paced.filter(({ event }) => event.type === "tool.start")) {
        const result = paced.find((frame) => frame.event.type === "tool.finish" && frame.event.id === event.id);
        assert.ok(result.at - at >= (event.name === "edit_canvas" ? 850 : 540));
      }
    }
  }
});

test("thinking starts promptly, displays evenly sized chunks, then rests before continuing", () => {
  const sample = scripts["tutorial-passion"].turns[0].frames;
  const base = sample.find(({ event }) => event.type === "model.start").event;
  const chunk = (text, id = base.id) => ({ type: "model.stream", id, update: { kind: "reasoning", text } });
  const parts = ["先", "思".repeat(5300), "📝", "再查".repeat(2650)];
  const events = [base, ...parts.map((part) => chunk(part)), { ...base, id: "next" }, chunk("继续", "next")];
  const paced = paceTutorialFrames(events.map((event, i) => ({ at: i * 20, event })));
  const thinking = paced.filter(({ event }) => event.type === "model.stream" && event.id === base.id);
  const texts = thinking.map(({ event }) => event.update.text);
  const lengths = texts.map((text) => Array.from(text).length);
  assert.equal(texts.join(""), parts.join(""));
  assert.ok(thinking[0].at < 70);
  assert.ok(thinking.at(-1).at < 1500);
  assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1);
  const step = thinking[0].at - paced[0].at;
  assert.ok(thinking.slice(1).every(({ at }, index) => at - thinking[index].at === step));
  const next = paced.find(({ event }) => event.type === "model.start" && event.id === "next");
  assert.ok(next.at - thinking.at(-1).at >= 160);
});

test("tutorial drafts lay out each category and file one person at a time before the canvas is saved", () => {
  for (const { turns } of Object.values(scripts)) {
    const turn1Experiences = tutorialTurnCanvas(turns[1]);
    const paced = paceTutorialFrames(turns[1].frames);
    const beats = [];
    const roles = new Map(turn1Experiences.groups.map(({ title, role }) => [title, role]));
    for (const { at, event } of paced) {
      if (event.type !== "model.stream" || event.update.kind !== "card_progress") continue;
      for (const { title, role } of event.update.paths ?? []) assert.equal(role, roles.get(title));
      const path = event.update.paths?.findLast(({ id, title }) => id || title);
      if (!path) continue;
      const person = path.people.findLast(({ sourceRef, nickname }) => sourceRef && nickname);
      const key = [path.title, person?.nickname, person?.complete];
      if (JSON.stringify(key) !== JSON.stringify(beats.at(-1)?.key)) beats.push({ at, key });
    }
    const expected = turn1Experiences.groups.flatMap(({ id, title }) => [
      [title, undefined, undefined],
      ...turn1Experiences.items.filter(({ groupId }) => groupId === id)
        .flatMap(({ nickname }) => [[title, nickname, false], [title, nickname, true]]),
    ]);
    assert.deepEqual(beats.map(({ key }) => key), expected);
    for (let i = 1; i < beats.length; i++) {
      const previous = beats[i - 1];
      const hold = previous.key[1] === undefined ? 520 : previous.key[2] ? 640 : 360;
      assert.equal(beats[i].at - previous.at, hold);
    }
    const saved = paced.find(({ event }) => event.type === "experiences.update" && event.experiences.groups.length > 0);
    assert.ok(saved.at - beats.at(-1).at >= 640);
  }
});

test("aborting observation discards future frames", async () => {
  const controller = new AbortController();
  const seen = [];
  const script = scripts["tutorial-math"];
  const result = await playDebugProbe(script.turns[0].frames, controller.signal, (event) => {
    seen.push(event);
    controller.abort();
  });
  assert.equal(result, "aborted");
  assert.deepEqual(seen, [script.turns[0].frames[0].event]);
});

// Exercise the real hooks and their effects without a browser DOM.
function hookHarness(modulePath, { hooks = [], mocks = {} } = {}) {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const same = (previous, next) => previous && next && previous.length === next.length &&
    previous.every((value, index) => Object.is(value, next[index]));
  const react = {
    useState(initial) {
      const slot = slots[cursor++] ??= { value: typeof initial === "function" ? initial() : initial };
      return [slot.value, (next) => { slot.value = typeof next === "function" ? next(slot.value) : next; }];
    },
    useReducer(reducer, initial) {
      const [value, setValue] = react.useState(initial);
      return [value, (action) => setValue((previous) => reducer(previous, action))];
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial }; },
    useId() { return `test-${cursor++}`; },
    useSyncExternalStore(_subscribe, getSnapshot, getServerSnapshot = getSnapshot) {
      cursor++;
      return getServerSnapshot();
    },
    useMemo(calculate, dependencies) {
      const slot = slots[cursor++] ??= {};
      if (!same(slot.dependencies, dependencies)) Object.assign(slot, { value: calculate(), dependencies });
      return slot.value;
    },
    useCallback(callback, dependencies) { return react.useMemo(() => callback, dependencies); },
    useEffectEvent(callback) {
      const slot = slots[cursor++] ??= { run: (...args) => slot.callback(...args) };
      slot.callback = callback;
      return slot.run;
    },
    useEffect(effect, dependencies) {
      const slot = slots[cursor++] ??= {};
      if (same(slot.dependencies, dependencies)) return;
      slot.dependencies = dependencies;
      effects.push(() => {
        slot.cleanup?.();
        slot.cleanup = effect();
      });
    },
  };
  react.useLayoutEffect = react.useEffect;
  react.useImperativeHandle = (ref, createHandle) => react.useLayoutEffect(() => {
    if (!ref) return;
    ref.current = createHandle();
    return () => { ref.current = null; };
  });
  const loader = transpiledRequire(import.meta.url);
  const load = Module._load;
  const targets = new Set([modulePath, "../hooks/use-compact-workbench.ts", "../hooks/use-workbench-keyboard.ts", ...hooks]
    .map((path) => loader.require.resolve(path)));
  let exports;
  try {
    Module._load = function (id, parent, ...args) {
      if (targets.has(parent?.filename)) {
        if (id === "react") return react;
        if (Object.hasOwn(mocks, id)) return mocks[id];
      }
      return load.call(this, id, parent, ...args);
    };
    for (const target of targets) delete loader.require.cache[target];
    exports = loader.require(modulePath);
  } finally {
    loader.restore();
    for (const target of targets) delete loader.require.cache[target];
  }
  return {
    exports,
    render(component) {
      cursor = 0;
      effects = [];
      const output = component();
      for (const effect of effects) effect();
      return output;
    },
    unmount() {
      for (const slot of slots) slot?.cleanup?.();
      slots.length = 0;
    },
  };
}

function findProps(tree, predicate) {
  const nodes = [tree];
  for (const node of nodes) {
    if (Array.isArray(node)) nodes.push(...node);
    else if (node?.props) {
      if (predicate(node)) return node.props;
      nodes.push(node.props.children);
    }
  }
}

test("the avatar studio offers four distinct choices and uses the original portrait for a saved sitting pose", async (t) => {
  const harness = hookHarness("../components/favorites/studio-avatar.tsx");
  t.after(() => harness.unmount());
  let avatar = "scarf";
  const render = () => harness.render(() => harness.exports.StudioAvatar({
    avatar, connected: true, onSave: (next) => { avatar = next; },
  }));
  const choices = (label) => findProps(render(), ({ props }) => props["aria-label"] === label).children;

  const characters = choices("角色");
  assert.equal(characters.length, 6);
  assert.equal(characters[3].props["aria-pressed"], true);
  const scarfPoses = choices("苔苔的姿势");
  assert.equal(scarfPoses.length, 4);
  assert.equal(scarfPoses[0].props.children[0].props.src, "/pathlab/group-chat/avatars/scarf.webp");
  assert.equal(scarfPoses[0].props["aria-pressed"], true);

  avatar = "scarf-sit";
  const savedPoses = choices("苔苔的姿势");
  assert.equal(savedPoses.length, 4);
  assert.equal(savedPoses[0].props.children[0].props.src, "/pathlab/group-chat/avatars/scarf.webp");
  assert.equal(savedPoses[0].props["aria-pressed"], true);
  assert.equal(propsOf(render(), "UserAvatar").variant, "scarf");
  assert.equal(buttonWithText(render(), "已设为头像")["aria-disabled"], true);

  characters[2].props.onClick();
  choices("角色")[3].props.onClick();
  assert.equal(propsOf(render(), "UserAvatar").variant, "scarf");
  choices("角色")[2].props.onClick();
  choices("四拍的姿势")[2].props.onClick();
  assert.equal(choices("四拍的姿势")[2].props["aria-pressed"], true);
  assert.equal(propsOf(render(), "UserAvatar").variant, "headphones-immersed");
  buttonWithText(render(), "设为头像").onClick();
  await Promise.resolve();
  assert.equal(avatar, "headphones-immersed");
  assert.equal(buttonWithText(render(), "已设为头像")["aria-disabled"], true);
});

function findElement(tree, predicate) {
  const nodes = [tree];
  for (const node of nodes) {
    if (Array.isArray(node)) nodes.push(...node);
    else if (node?.props) {
      if (predicate(node)) return node;
      nodes.push(node.props.children);
    }
  }
}

function propsWhere(tree, predicate, description) {
  return findProps(tree, predicate) ?? assert.fail(`Missing ${description} in workbench`);
}

function propsOf(tree, type) {
  return propsWhere(tree, (node) => node.type === type || node.type?.name === type, type);
}

function buttonText(children) {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map(buttonText).join("");
  return "";
}

function buttonWithText(tree, text) {
  return propsWhere(tree, (node) => node.type === "button" && buttonText(node.props.children) === text, text);
}

test("studio runs the staged entrance when the desk appears and keeps directory switches quick", (t) => {
  const reveals = [];
  const paper = { dataset: {}, classList: { contains: () => false }, style: { setProperty() {}, removeProperty() {} } };
  const desk = { dataset: {}, querySelectorAll: () => [paper] };
  const content = { dataset: {}, querySelectorAll: () => [paper] };
  const panel = hookHarness("../components/favorites/favorites-panel.tsx", { mocks: {
    "@/hooks/use-sliding-indicator": { useSlidingIndicator() {} },
    "@/lib/client/motion": { startPaperReveal(target) {
      reveals.push(target);
      target.dataset.reveal = "pending";
      return () => { delete target.dataset.reveal; };
    } },
  } });
  t.after(() => panel.unmount());

  let section = "favorites";
  let visible = true;
  const headingRef = { current: null };
  const render = () => panel.render(() => {
    const tree = panel.exports.FavoritesPanel({
      accountId: "studio", connected: true, entries: [], headingRef, visible, section,
      myAvatar: "我的小像内容", onSection(next) { section = next; },
    });
    const deskProps = propsWhere(tree, ({ props }) => props.className === "favorites-desk studio-layout", "studio desk");
    const contentProps = propsWhere(tree, ({ props }) => props.className === "studio-content", "studio content");
    deskProps.ref.current = desk;
    if (contentProps.ref) contentProps.ref.current = content;
    return tree;
  });

  const first = render();
  assert.deepEqual(reveals, [desk]);
  assert.equal(paper.dataset.studioEntryPaper, "");
  buttonWithText(first, "分身群聊").onClick();
  buttonWithText(render(), "我的小像").onClick();
  const active = propsWhere(render(), ({ props }) => props.className === "studio-directory-link" &&
    props["aria-current"] === "page", "selected studio section");
  assert.equal(active.children, "我的小像");
  assert.equal(paper.dataset.studioEntryPaper, undefined);
  assert.deepEqual(reveals, [desk]);

  visible = false;
  render();
  visible = true;
  render();
  assert.deepEqual(reveals, [desk, desk]);
});

test("tutorial group chat avatars keep distinct React keys from empty seats", (t) => {
  const picker = hookHarness("../components/favorites/group-chat-view.tsx", {
    mocks: {
      "@/components/favorites/studio-section-header": { useStudioSection: () => ({ titleId: "group-chat" }) },
      "@/lib/client/motion": { startPaperReveal() { assert.fail("The studio owns the picker entrance"); } },
    },
  });
  t.after(() => picker.unmount());
  const candidates = recordedGroupChat.members.map((member) => ({ ...member, available: true }));
  const ids = candidates.map(({ id }) => id);
  const seatsFor = (selected) => {
    const view = picker.render(() => picker.exports.GroupChatPicker({
      rooms: [], candidates, selected, location: "本次演示", guidedPeople: ids,
      confirmButton: { current: null },
      onToggle() {}, onOpen() {}, onCreate() {}, onDelete() {},
    }));
    return propsWhere(view, ({ props }) => props.className === "group-chat-seats", "group chat seats").children;
  };
  const emptyKeys = new Set(seatsFor([]).map(({ key }) => key));
  for (const selected of [ids.slice(0, 1), ids.slice(0, 2), ids, ids.slice(1), ids]) {
    const seats = seatsFor(selected);
    assert.equal(seats.length, 4);
    assert.equal(new Set(seats.map(({ key }) => key)).size, seats.length);
    const avatars = seats.filter(({ type }) => type !== "span");
    assert.equal(avatars.length, selected.length);
    assert.ok(avatars.every(({ key }) => !emptyKeys.has(key)));
  }
});

test("tutorial note waits for the return fold before scrolling to the next control", (t) => {
  const frames = new Map();
  let nextFrame = 0;
  let onMutation;
  let folding = true;
  let scrolls = 0;
  const motionAttribute = "data-experience-paper-motion";
  const target = {
    closest: (selector) => selector === `[${motionAttribute}]` && folding ? canvas : null,
    getClientRects: () => [{ width: 1 }],
    scrollIntoView: () => { scrolls++; },
  };
  class CanvasElement {
    matches() { return false; }
    querySelector() { return target; }
  }
  const canvas = new CanvasElement();
  const scope = { querySelectorAll: () => [target] };
  const globals = {
    window: {
      requestAnimationFrame: (callback) => { frames.set(++nextFrame, callback); return nextFrame; },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
    Element: CanvasElement,
    MutationObserver: class {
      constructor(callback) { onMutation = callback; }
      observe(_scope, { attributeFilter }) { assert.ok(attributeFilter.includes(motionAttribute)); }
      disconnect() {}
    },
    getComputedStyle: () => ({ position: "static" }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const harness = hookHarness("../components/ui/tutorial-note.tsx", { mocks: {
    "@/hooks/use-tutorial-highlight": { useTutorialHighlight() {} },
    "@/hooks/use-drag-gesture": {
      useDragTransform: () => ({ ref: { current: { closest: () => scope } } }),
      useDragGesture: () => ({ dragProps: () => ({}) }),
    },
  } });
  const flush = () => {
    for (const [id, callback] of frames) {
      frames.delete(id);
      callback();
    }
  };
  harness.render(() => harness.exports.TutorialNote({ title: "回到总画布", targetSelector: "[data-tutorial-highlight]" }));
  flush();
  assert.equal(scrolls, 0);
  folding = false;
  onMutation([{ type: "attributes", target: canvas, attributeName: motionAttribute }]);
  flush();
  assert.equal(scrolls, 1);
  harness.unmount();
});

test("switching from the revisit preview to postcards always shows the card grid", (t) => {
  const browser = { matchMedia: () => ({ matches: true }), requestAnimationFrame() {} };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const harness = hookHarness("../components/favorites/viewed-people-panel.tsx");
  const person = (nickname, cardIds) => ({
    visit: { conversationId: "exploration", personKey: nickname, cardId: cardIds[0], viewedAt: 1 },
    title: "示例探索",
    branchId: "original",
    cards: cardIds.map((id, index) => ({
      role: index === 0 ? "mirror" : "solution",
      item: { id, nickname, title: id, sections: [], source: { ref: nickname } },
    })),
  });
  const people = [person("阿砚", ["first-card"]), person("小钟", ["earlier-card", "later-card"])];
  let layout = "cards";
  const render = () => harness.render(() => harness.exports.ViewedPeoplePanel({
    people, layout, loading: false, error: "", onLayout: (next) => { layout = next; },
    onRead() {}, onOpenExploration() {}, isSaved: () => false,
  }));
  const switchLayout = (next) => propsWhere(render(), ({ props }) => props.label === "人物阅读布局", "人物阅读布局").onChange(next);
  const assertGrid = () => {
    const html = renderToStaticMarkup(render());
    assert.match(html, /postcard-grid revisit-list/);
    assert.equal((html.match(/class="[^"]*\bperson-postcard(?:\s|")/g) ?? []).length, people.length);
    assert.doesNotMatch(html, /revisit-reader/);
  };

  switchLayout("split");
  propsWhere(render(), ({ props }) => props.className?.split(" ").includes("revisit-row") && !props["aria-pressed"], "second person").onClick();
  propsOf(render(), "StudioReader").phases.props.onChange("later-card");
  switchLayout("cards");
  assertGrid();
  switchLayout("split");
  assert.equal(propsOf(render(), "ExperienceDetailContent").item.id, "later-card");
  switchLayout("cards");
  propsOf(render(), "PersonCard").onOpen();
  const cardDetail = render();
  assert.equal(propsOf(cardDetail, "ExperienceDetailContent").item.id, "first-card");
  assert.match(renderToStaticMarkup(cardDetail), /返回列表/);
  switchLayout("split");
  switchLayout("cards");
  assertGrid();
});

test("ViewedPeoplePanel keeps unpinned items stable, toggles pinned section, and loads more", (t) => {
  const browser = { matchMedia: () => ({ matches: true }), requestAnimationFrame() {} };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const harness = hookHarness("../components/favorites/viewed-people-panel.tsx");
  t.after(() => harness.unmount());
  const makePerson = (index) => ({
    visit: { conversationId: "exp", personKey: `k-${index}`, cardId: `card-${index}`, viewedAt: 2000 - index },
    title: "探索主题",
    branchId: "original",
    cards: [{
      role: "general",
      item: { id: `card-${index}`, groupId: "g", nickname: `阿${index}`, title: `标题 ${index}`, sections: [], source: { ref: `src-${index}` } },
    }],
  });
  const people = Array.from({ length: 20 }, (_, index) => makePerson(index));
  const saved = new Set(["card-19"]);
  let loadMoreCalls = 0;
  const render = () => harness.render(() => harness.exports.ViewedPeoplePanel({
    people,
    layout: "split",
    loading: false,
    error: "",
    hasMore: true,
    totalCount: 30,
    onLoadMore: () => { loadMoreCalls += 1; },
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    isSaved: (_person, item) => saved.has(item.id),
  }));

  let html = renderToStaticMarkup(render());
  assert.match(html, /aria-label="已收藏的人物"[\s\S]*?阿19/);
  assert.match(html, /加载更多（还有 14 位）/);

  // Collapse pinned group: the panel stays mounted so its height can animate shut
  propsWhere(render(), ({ props }) => props.className === "revisit-group-toggle", "pinned toggle").onClick();
  html = renderToStaticMarkup(render());
  assert.match(html, /class="disclosure-panel"[^>]*data-open="false"[^>]*aria-hidden="true"/);
  assert.match(html, /aria-label="已收藏的人物"/);

  // Expand pinned group back and un-favorite card-19 while open -> stays visible in recent stream
  propsWhere(render(), ({ props }) => props.className === "revisit-group-toggle", "pinned toggle").onClick();
  saved.delete("card-19");
  html = renderToStaticMarkup(render());
  assert.doesNotMatch(html, /class="revisit-group is-pinned"/);
  assert.match(html, /阿19/);

  // Clicking load more triggers onLoadMore and widens the displayed window
  propsWhere(render(), ({ props }) => typeof props.className === "string" && props.className.includes("revisit-more-button"), "load more").onClick({ detail: 1 });
  assert.equal(loadMoreCalls, 1);
  html = renderToStaticMarkup(render());
  assert.match(html, /阿17/);
});

test("LettersPanel copies full draft and ViewedPeoplePanel adapts pinned grid threshold and consult actions", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flushAsync = () => new Promise(setImmediate);
  const copied = [];
  let allowCopy = true;
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (text) => {
          if (!allowCopy) throw new Error("denied");
          copied.push(text);
        },
      },
    },
  });
  t.after(() => {
    if (previousNavigator) Object.defineProperty(globalThis, "navigator", previousNavigator);
    else delete globalThis.navigator;
  });

  const lettersHarness = hookHarness("../components/favorites/letters-panel.tsx");
  t.after(() => lettersHarness.unmount());
  const renderLetters = () => lettersHarness.render(() => lettersHarness.exports.LettersPanel({
    items: [{
      target: { conversationId: "c1", branchId: "original", cardId: "p1" },
      exploration: "探索一",
      personName: "小钟",
      experienceTitle: "长经历标题",
      author: "钟无艳",
      sourceUrl: "https://www.zhihu.com/question/1/answer/2",
      portrait: "/avatars/line-bob.png",
      turnCount: 3,
      submittedAt: 1700000000000,
      draftPreview: "预览截断……",
      latestDraft: "完整的写信草稿正文。",
    }],
    loading: false,
    error: "",
    connected: true,
    onOpen() {},
  }));

  propsWhere(renderLetters(), ({ props }) => props.className === "favorite-entry-action" && String(props["aria-label"]).includes("草稿"), "copy draft").onClick();
  await flushAsync();
  assert.deepEqual(copied, ["完整的写信草稿正文。"]);
  assert.match(renderToStaticMarkup(renderLetters()), /已复制/);
  t.mock.timers.tick(1600);
  assert.doesNotMatch(renderToStaticMarkup(renderLetters()), /data-done="true"/);

  allowCopy = false;
  propsWhere(renderLetters(), ({ props }) => props.className === "favorite-entry-action" && String(props["aria-label"]).includes("草稿"), "copy draft fail").onClick();
  await flushAsync();
  assert.match(renderToStaticMarkup(renderLetters()), /未能写入剪贴板/);

  // ViewedPeoplePanel switches between horizontal pinned tickets (<3) and postcard grid (>=3) and triggers onConsult
  const peopleHarness = hookHarness("../components/favorites/viewed-people-panel.tsx");
  t.after(() => peopleHarness.unmount());
  const makePerson = (index) => ({
    visit: { conversationId: "exp", personKey: `k-${index}`, cardId: `card-${index}`, viewedAt: 2000 - index },
    title: "探索主题",
    branchId: "original",
    cards: [{
      role: "general",
      item: {
        id: `card-${index}`, groupId: "g", nickname: `阿${index}`, personLabel: `短标签 ${index}`, title: `标题 ${index}`, summary: `很长的一段摘要 ${index}`,
        sections: [], source: { ref: `src-${index}`, author: `作者${index}`, url: `https://www.zhihu.com/question/1/answer/${index}` },
      },
    }],
  });
  const people = Array.from({ length: 4 }, (_, index) => makePerson(index));
  const consulted = [];
  let savedIds = new Set(["card-0"]);
  const renderPeople = () => peopleHarness.render(() => peopleHarness.exports.ViewedPeoplePanel({
    people,
    layout: "cards",
    loading: false,
    error: "",
    onLayout() {},
    onRead() {},
    onOpenExploration() {},
    onConsult: (target, sourceUrl) => consulted.push([target.cardId, sourceUrl]),
    isSaved: (_person, item) => savedIds.has(item.id),
  }));

  let peopleHtml = renderToStaticMarkup(renderPeople());
  assert.match(peopleHtml, /revisit-pinned-tickets[\s\S]*?短标签 0/);
  assert.doesNotMatch(peopleHtml, /很长的一段摘要 0/);
  propsWhere(renderPeople(), ({ props }) => props.className === "favorite-entry-action", "pinned consult").onClick();
  propsWhere(renderPeople(), ({ props }) => props.className === "revisit-postcard-consult" && String(props["aria-label"]).includes("阿1"), "card consult").onClick();
  assert.deepEqual(consulted, [
    ["card-0", "https://www.zhihu.com/question/1/answer/0"],
    ["card-1", "https://www.zhihu.com/question/1/answer/1"],
  ]);

  // 3 pinned items fills a grid row cleanly, switching pinned list back to postcard-grid
  savedIds = new Set(["card-0", "card-1", "card-2"]);
  peopleHtml = renderToStaticMarkup(renderPeople());
  assert.doesNotMatch(peopleHtml, /revisit-pinned-tickets/);
  assert.equal((peopleHtml.match(/class="[^"]*\bperson-postcard(?:\s|")/g) ?? []).length, 4);
});

test("FavoritesPanel keeps the studio visible while reading, restores list focus, and shows consult errors", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flushAsync = () => new Promise(setImmediate);
  const downloaded = [];
  const copied = [];
  const shared = [];
  const openedExplorations = [];
  const browser = {
    window: { location: { href: "https://pathlab.test/app" }, matchMedia: () => ({ matches: true }), requestAnimationFrame() {} },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame() {},
    URL: class extends URL {
      static createObjectURL(blob) { downloaded.push(blob); return "blob:test"; }
      static revokeObjectURL() {}
    },
    Blob: class FakeBlob {
      constructor(parts, opts) { this.parts = parts; this.type = opts?.type; }
    },
    document: {
      body: { appendChild() {} },
      createElement: () => ({
        style: {},
        click() { downloaded.push("clicked"); },
        remove() {},
      }),
    },
    navigator: {
      clipboard: {
        writeText: async (text) => { copied.push(text); },
      },
    },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const harness = hookHarness("../components/favorites/favorites-panel.tsx", {
    mocks: { "@/hooks/use-sliding-indicator": { useSlidingIndicator: () => {} } },
  });
  t.after(() => harness.unmount());
  const entries = [
    {
      id: "fav-exp",
      kind: "exploration",
      conversationId: "conv-1",
      exploration: "探索一",
      target: "exploration:conv-1",
      title: "探索一",
      text: "探索问题",
      createdAt: 1700000003000,
    },
    {
      id: "fav-1",
      kind: "person",
      conversationId: "conv-1",
      exploration: "探索一",
      target: "person:card-1",
      title: "经历标题",
      text: "摘要",
      body: "正文",
      attribution: "作者 · 原文",
      createdAt: 1700000002000,
    },
    {
      id: "fav-note",
      kind: "note",
      conversationId: "conv-1",
      exploration: "探索一",
      target: "note:note-1",
      title: "盘点表",
      text: "摘要",
      body: "## 表格\n内容",
      createdAt: 1700000001000,
    },
    {
      id: "fav-quote",
      kind: "quote",
      conversationId: "conv-2",
      exploration: "探索二",
      target: "reply:r1",
      title: "Agent 回复",
      text: "重要的一句话",
      createdAt: 1700000004000,
    },
  ];
  let consulted;
  let consultResult;
  let section = "favorites";
  const scroll = { scrollTop: 170 };
  const row = { isConnected: true, focus: t.mock.fn() };
  const readerHeading = { focus: t.mock.fn() };
  const headingRef = { current: null };
  const render = () => harness.render(() => {
    const tree = harness.exports.FavoritesPanel({
      entries,
      accountId: "acct",
      connected: true,
      loading: false,
      error: "",
      onRemove: async () => {},
      onOpenExploration: (id, onError) => {
        openedExplorations.push(id);
        if (id === "conv-missing") onError("原探索已删除。");
      },
      onConsultFavorite: async (target) => { consulted = target.id; return consultResult; },
      onShareExploration: (id) => shared.push(id),
      headingRef, section, onSection(next) { section = next; },
    });
    const list = findProps(tree, ({ props }) => props.className === "favorites-body");
    if (list) list.ref.current = scroll;
    const reader = findProps(tree, (node) => node.type?.name === "FavoriteReader");
    if (reader) reader.headingRef.current = readerHeading;
    return tree;
  });

  // Exploration bundle controls: share dock, jump to unsaved exploration, and fold/expand
  propsWhere(render(), ({ props }) => props.className === "favorite-bundle-action", "share action").onClick();
  assert.deepEqual(shared, ["conv-1"]);

  propsWhere(render(), ({ props }) => props.className === "favorite-bundle-fold" && String(props["aria-label"]).includes("探索一"), "fold conv-1").onClick();
  assert.equal(propsWhere(render(), ({ props }) => props.className === "favorite-bundle-fold" && String(props["aria-label"]).includes("探索一"), "folded conv-1")["aria-expanded"], false);
  propsWhere(render(), ({ props }) => props.className === "favorite-bundle-fold" && String(props["aria-label"]).includes("探索一"), "unfold conv-1").onClick();
  assert.equal(propsWhere(render(), ({ props }) => props.className === "favorite-bundle-fold" && String(props["aria-label"]).includes("探索一"), "unfolded conv-1")["aria-expanded"], true);

  propsWhere(render(), ({ props }) => props.className === "favorite-bundle-main" && String(renderToStaticMarkup(props.children)).includes("探索二"), "open conv-2").onClick();
  assert.deepEqual(openedExplorations, ["conv-2"]);

  // Side dock consult on person entry surfaces list notice on error
  consultResult = "暂未找到原作者链接";
  propsWhere(render(), ({ props }) => props.className === "favorite-entry-action" && String(props["aria-label"]).includes("原作者写信"), "dock consult person").onClick();
  await flushAsync();
  assert.equal(consulted, "fav-1");
  assert.match(renderToStaticMarkup(render()), /暂未找到原作者链接/);

  // Side dock download on note and copy on quote + timer reset
  propsWhere(render(), ({ props }) => props.className === "favorite-entry-action" && String(props["aria-label"]).includes("Markdown"), "download note").onClick();
  assert.equal(downloaded.length, 2);
  assert.match(renderToStaticMarkup(render()), /已导出/);

  propsWhere(render(), ({ props }) => props.className === "favorite-entry-action" && props["aria-label"] === "复制这段摘录", "copy quote").onClick();
  await flushAsync();
  assert.deepEqual(copied, ["重要的一句话"]);
  assert.match(renderToStaticMarkup(render()), /已复制/);
  t.mock.timers.tick(1600);
  assert.doesNotMatch(renderToStaticMarkup(render()), /data-done="true"/);

  const openPerson = () => propsWhere(render(), ({ props }) => props.className === "favorite-entry-main" &&
    String(renderToStaticMarkup(props.children)).includes("经历标题"), "open person entry").onClick({ currentTarget: row });
  openPerson();
  const detail = render();
  const desk = propsWhere(detail, ({ props }) => props.className === "favorites-desk studio-layout", "studio desk");
  assert.equal(desk.hidden, undefined);
  assert.equal(propsOf(detail, "StudioSectionHeader").title, "已收藏");
  assert.equal(propsWhere(detail, ({ props }) => props.className === "favorite-bundles", "收藏列表").hidden, true);
  assert.equal(scroll.scrollTop, 0);
  assert.equal(readerHeading.focus.mock.callCount(), 1);
  assert.match(renderToStaticMarkup(detail), /class="revisit-preview-actions"[\s\S]*?写消息给作者/);

  consultResult = "原探索已删除";
  propsWhere(propsOf(detail, "FavoriteReader").actions,
    ({ props }) => props["aria-haspopup"] === "dialog", "写消息给作者").onClick();
  await flushAsync();
  assert.equal(consulted, "fav-1");
  assert.match(renderToStaticMarkup(render()), /原探索已删除/);

  const escape = { key: "Escape", stopPropagation: t.mock.fn() };
  render().props.onKeyDown(escape);
  assert.equal(findProps(render(), (node) => node.type?.name === "FavoriteReader"), undefined);
  assert.equal(escape.stopPropagation.mock.callCount(), 1);
  assert.equal(scroll.scrollTop, 170);
  assert.equal(row.focus.mock.callCount(), 1);

  openPerson();
  buttonWithText(render(), "我看过的人").onClick();
  assert.equal(section, "people");
  buttonWithText(render(), "已收藏").onClick();
  assert.equal(findProps(render(), (node) => node.type?.name === "FavoriteReader"), undefined);
});

test("the tutorial slider commits clicks and drags on pointerup and supports keyboard steps", () => {
  const harness = hookHarness("../components/agent/model-pickers.tsx", {
    hooks: ["../hooks/use-popover.ts", "../hooks/use-slider-gesture.ts"],
  });
  let value = "off";
  let pointer;
  const commits = [];
  const element = {
    getBoundingClientRect: () => ({ left: 0, width: 208 }),
    hasPointerCapture: (id) => pointer === id,
    setPointerCapture: (id) => { pointer = id; },
    releasePointerCapture: () => { pointer = undefined; },
  };
  let tree;
  function render() {
    tree = harness.render(() => harness.exports.ReasoningPicker({
      options: tutorialModel, value, open: true, highlightLevel: "high",
      onChange(level) { commits.push(level); value = level; },
    }));
    const slider = propsWhere(tree, (node) => node.props.role === "slider", "slider");
    slider.ref.current = element;
    // 滑条按轨道宽度换算比例；轨道两端各内缩 14px。
    const track = findElement(tree, (node) => node.props.className === "reasoning-track");
    track.props.ref.current = { getBoundingClientRect: () => ({ left: 14, width: 180 }) };
    return slider;
  }
  const valueKey = () => findElement(tree, (node) => node.props.className === "reasoning-value")?.key;
  const pointerEvent = (type, x) => ({ type, clientX: x, clientY: 10, pointerId: 1, currentTarget: element });
  render();
  assert.equal(valueKey(), "无");
  render().onPointerDown(pointerEvent("pointerdown", 14));
  render().onPointerMove(pointerEvent("pointermove", 134));
  assert.equal(render()["aria-valuetext"], "高");
  assert.equal(valueKey(), "高");
  assert.deepEqual(commits, []);
  render().onPointerCancel(pointerEvent("pointercancel", 134));
  assert.deepEqual(commits, []);
  assert.equal(render()["aria-valuetext"], "无");
  assert.equal(valueKey(), "无");

  render().onPointerDown(pointerEvent("pointerdown", 14));
  render().onPointerMove(pointerEvent("pointermove", 134));
  render().onPointerUp(pointerEvent("pointerup", 194));
  assert.deepEqual(commits, ["max"]);
  render().onPointerDown(pointerEvent("pointerdown", 194));
  render().onPointerMove(pointerEvent("pointermove", 134));
  render().onPointerUp(pointerEvent("pointerup", 134));
  assert.deepEqual(commits, ["max", "high"]);

  render().onPointerDown(pointerEvent("pointerdown", 74));
  assert.deepEqual(commits, ["max", "high"]);
  render().onPointerUp(pointerEvent("pointerup", 74));
  assert.equal(render()["aria-valuetext"], "低");
  render().onPointerDown(pointerEvent("pointerdown", 134));
  render().onPointerUp(pointerEvent("pointerup", 134));
  assert.equal(render()["aria-valuetext"], "高");

  const press = (key) => render().onKeyDown({ key, preventDefault() {} });
  press("Home");
  press("ArrowRight");
  press("ArrowRight");
  assert.deepEqual(commits, ["max", "high", "low", "high", "off", "low", "high"]);
  harness.unmount();
});

test("home stickers finish exiting together and can reopen before an exit completes", async (t) => {
  const harness = hookHarness("../components/workbench/home-sticker.tsx");
  t.after(() => harness.unmount());
  let animations = [];
  const shelf = { getAnimations: () => animations };
  const render = (visible) => harness.render(() => {
    const view = harness.exports.HomeStickerShelf({ visible, children: "贴纸" });
    if (view) view.props.ref.current = shelf;
    return view;
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const first = Promise.withResolvers();
  const last = Promise.withResolvers();
  animations = [{ finished: first.promise }, { finished: last.promise }];

  assert.equal(render(true).props.inert, false);
  const closing = render(false);
  assert.equal(closing.props["data-closing"], true);
  assert.equal(closing.props.inert, true);
  first.resolve();
  await settle();
  assert.ok(render(false));
  last.resolve();
  await settle();
  assert.equal(render(false), null);

  render(true);
  assert.equal(render(true).props.inert, false);
  const interrupted = Promise.withResolvers();
  animations = [{ finished: interrupted.promise }];
  assert.equal(render(false).props.inert, true);
  assert.equal(render(true).props.inert, false);
  interrupted.resolve();
  await settle();
  assert.equal(render(true).props["data-closing"], undefined);

  animations = [];
  render(false);
  await settle();
  assert.equal(render(false), null);
});

test("home stickers remember separate drops per account while keeping tap and keyboard activation separate", (t) => {
  const listeners = new Map();
  const storage = new Map();
  let resize;
  const browser = {
    window: {
      addEventListener: (name, handler) => listeners.set(name, handler),
      removeEventListener: (name) => listeners.delete(name),
    },
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe() {}
      disconnect() {}
    },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key]; });
  }
  const desk = {
    clientWidth: 1200, clientHeight: 700, clientLeft: 0, clientTop: 0, scrollLeft: 0, scrollTop: 0,
    getBoundingClientRect: () => ({ left: 0, top: 64 }),
  };
  const area = { getBoundingClientRect: () => ({ bottom: 764 }) };
  const defaultSlot = { left: 130, top: 260 };
  const slot = {
    offsetWidth: 100, offsetHeight: 120, getBoundingClientRect: () => defaultSlot,
    closest: (selector) => selector === ".conversation.is-empty" ? desk : area,
  };
  const target = { setPointerCapture() {}, hasPointerCapture: () => false };
  const pointer = (x, y) => ({ currentTarget: target, clientX: x, clientY: y, pointerId: 1,
    pointerType: "mouse", button: 0, buttons: 1, isPrimary: true });
  let opens = 0;
  function mount(accountId, sticker = "avatar") {
    const harness = hookHarness("../components/workbench/home-sticker.tsx", {
      hooks: ["../hooks/use-drag-gesture.ts"],
    });
    t.after(() => harness.unmount());
    const render = () => harness.render(() => {
      const view = harness.exports.HomeSticker({
        storageKey: `pathlab:home-${sticker}-position:${accountId}`, label: "贴纸",
        onOpen: () => { opens += 1; },
      });
      view.props.ref.current = slot;
      return view;
    });
    const button = () => propsWhere(render(), (node) => node.type === "button", "sticker");
    const position = () => propsWhere(render(), (node) => node.props.className === "home-sticker-position", "sticker position").style?.translate;
    return { button, position, unmount: () => harness.unmount() };
  }

  const photo = mount("first");
  photo.button().onPointerDown(pointer(150, 280));
  listeners.get("pointerup")(pointer(152, 280));
  photo.button().onClick({ detail: 1, currentTarget: target });
  assert.equal(opens, 1);
  assert.equal(storage.size, 0);

  photo.button().onPointerDown(pointer(150, 280));
  listeners.get("pointermove")(pointer(1400, 150));
  assert.equal(photo.position(), "958px -130px");
  assert.equal(storage.size, 0);
  listeners.get("pointerup")(pointer(1400, 150));
  photo.button().onClick({ detail: 1, currentTarget: target });
  assert.equal(opens, 1);
  const drop = [...storage.values()][0];
  assert.ok(drop);

  photo.button().onPointerDown(pointer(1100, 150));
  listeners.get("pointermove")(pointer(600, 240));
  listeners.get("pointercancel")(pointer(600, 240));
  assert.equal(photo.position(), "958px -130px");
  assert.equal([...storage.values()][0], drop);
  photo.unmount();

  Object.assign(defaultSlot, { left: 80, top: 192 });
  const reloaded = mount("first");
  reloaded.button();
  assert.equal(reloaded.position(), "1008px -62px");
  desk.clientWidth = 650;
  resize();
  assert.equal(reloaded.position(), "458px -62px");
  assert.equal([...storage.values()][0], drop);
  reloaded.button().onKeyDown({ key: "ArrowLeft", preventDefault() {} });
  assert.equal(reloaded.position(), "442px -62px");
  assert.notEqual([...storage.values()][0], drop);
  reloaded.button().onClick({ detail: 0, currentTarget: target });
  assert.equal(opens, 2);
  assert.equal(mount("other").position(), undefined);
  const canvas = mount("first", "canvas");
  assert.equal(canvas.position(), undefined);
  canvas.button().onKeyDown({ key: "ArrowDown", preventDefault() {} });
  assert.equal(canvas.position(), "0px 16px");
  assert.equal(reloaded.position(), "442px -62px");
  canvas.unmount();
  const reloadedCanvas = mount("first", "canvas");
  reloadedCanvas.button();
  assert.equal(reloadedCanvas.position(), "0px 16px");

  defaultSlot.top = 752;
  const belowComposer = mount("narrow", "canvas");
  belowComposer.button().onKeyDown({ key: "ArrowUp", preventDefault() {} });
  assert.equal(belowComposer.position(), "0px -16px");
});

test("workbench badges track new content once and clear on entering each desk", (t) => {
  const quiet = () => {};
  const browser = {
    window: {
      location: new URL("https://pathlab.test/app"),
      history: { replaceState: (_state, _title, url) => { browser.window.location = url; } },
      matchMedia: () => ({ matches: true }),
      addEventListener: quiet, removeEventListener: quiet, requestAnimationFrame: quiet,
    },
    document: { documentElement: { dataset: {} } },
  };
  t.after(() => harness.unmount());
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  let historyItems = [];
  let historyReady = false;
  let explorationCreated;
  let studioInflow;
  let studioOpen = false;
  const harness = hookHarness("../components/workbench/workbench.tsx", {
    hooks: ["../components/workbench/conversation-workspace.tsx"],
    mocks: {
      "@/hooks/use-probe-runner": { useProbeRunner: (options) => {
        explorationCreated = options.onExplorationCreated;
        return {};
      } },
      "@/components/workbench/workspace-favorites": { useWorkspaceFavorites: (options) => {
        studioInflow = options.onStudioInflow;
        return { open: studioOpen, toggle: () => { studioOpen = !studioOpen; }, hide: () => { studioOpen = false; }, turnProps: {} };
      } },
      "@/hooks/use-history-sync": { useHistorySync: () => ({
        historyItems, historyReady, refreshHistory: quiet, deletedConversations: { current: new Set() },
      }) },
      "@/hooks/use-replay": { useReplay: () => ({ session: { current: null } }) },
      "@/hooks/use-daily-quota": { useDailyQuota: () => ({ refreshQuota: quiet }) },
      "@/hooks/use-atlas-interview": { useAtlasInterview: quiet },
      "@/hooks/use-conversation-sync": { useConversationSync: () => ({}) },
      "@/hooks/use-canvas-staging": { useCanvasStaging: () => ({ stagedItems: [], quotes: [] }) },
    },
  });
  const props = { accountId: "account", modelCatalog: { models: [] }, connected: true, zhihuReady: true };
  const render = () => harness.render(() => harness.exports.Workbench(props));
  const tabs = () => propsOf(render(), "WorkspaceTabs");
  const old = { id: "existing", title: "已有探索" };
  const created = { id: "confirmed", title: "刚保存的探索" };
  assert.equal(tabs().mapBadge, false);
  assert.equal(browser.window.location.search, "?tab=explore");
  explorationCreated(created.id);
  assert.equal(tabs().mapBadge, true);
  tabs().onSelect("map");
  tabs();
  assert.equal(tabs().mapBadge, false);
  explorationCreated("while-map-open");
  assert.equal(tabs().mapBadge, false);
  tabs().onSelect("start");
  historyItems = [old, created];
  historyReady = true;
  tabs();
  assert.equal(tabs().mapBadge, false);
  historyItems = [...historyItems, { id: "new-from-sync", title: "同步到的探索" }];
  tabs();
  assert.equal(tabs().mapBadge, true);
  tabs().onSelect("map");
  tabs();
  tabs().onSelect("start");
  explorationCreated("new-from-sync");
  assert.equal(tabs().mapBadge, false);

  studioInflow();
  assert.equal(tabs().studioBadge, true);
  tabs().onFavorites();
  tabs();
  assert.equal(tabs().studioBadge, false);
  studioInflow();
  assert.equal(tabs().studioBadge, false);
  tabs().onAbout();
  tabs();
  studioInflow();
  assert.equal(tabs().studioBadge, true);
  tabs().onFavorites();
  tabs();
  assert.equal(tabs().studioBadge, false);
});

test("workbench tabs restore after reload and Explore keeps the last canvas available", async (t) => {
  const quiet = () => {};
  const summary = { id: "canvas", title: "上次的问题", status: "ready", revision: 1, updatedAt: 1 };
  const detail = { ...summary, turns: [{ message: "上次的问题", events: [{ type: "run.end" }] }] };
  const session = new Map();
  const homeDraftKey = "pathlab:home-draft:first";
  const local = new Map([["pathlab:home-draft:other", "另一个账号的草稿"]]);
  const timers = new Map();
  let timerId = 0;
  let rejectDraftWrite = false;
  const reads = [];
  const browser = {
    window: {
      location: new URL("https://pathlab.test/app?conversation=canvas&extra=1"),
      history: { replaceState: (_state, _title, url) => { browser.window.location = url; } },
      sessionStorage: {
        getItem: (key) => session.get(key) ?? null,
        setItem: (key, value) => session.set(key, value),
      },
      matchMedia: () => ({ matches: false }),
      addEventListener: quiet, removeEventListener: quiet, requestAnimationFrame: quiet,
      setTimeout(callback, delay) {
        timers.set(++timerId, { callback, delay });
        return timerId;
      },
      clearTimeout: (id) => timers.delete(id),
    },
    document: { documentElement: { dataset: {} } },
    localStorage: {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => {
        if (key === homeDraftKey && rejectDraftWrite) throw new Error("storage quota exceeded");
        local.set(key, value);
      },
      removeItem: (key) => local.delete(key),
    },
  };
  t.after(() => harness.unmount());
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key]; });
  }
  const deletedConversations = { current: new Set() };
  const harness = hookHarness("../components/workbench/workbench.tsx", {
    hooks: ["../components/workbench/conversation-workspace.tsx", "../components/workbench/workspace-favorites.tsx",
      "../hooks/use-conversation-sync.ts"],
    mocks: {
      "@/hooks/use-probe-runner": { useProbeRunner: () => ({ cancelCurrentRequests: quiet }) },
      "@/hooks/use-favorites": { useFavorites: () => ({ entries: [] }) },
      "@/hooks/use-viewed-people": { useViewedPeople: () => ({ people: [] }) },
      "@/hooks/use-group-chat-index": { useGroupChatIndex: quiet },
      "@/hooks/use-consultations": { useConsultations: () => ({}) },
      "@/hooks/use-history-sync": {
        useHistorySync: () => ({
          historyItems: [summary], historyReady: true, deletedConversations,
          refreshHistory: quiet, invalidateHistory: quiet, clearHistoryError: quiet,
        }),
      },
      "@/hooks/use-replay": { useReplay: () => ({ session: { current: null }, exit: quiet }) },
      "@/hooks/use-daily-quota": { useDailyQuota: () => ({ refreshQuota: quiet }) },
      "@/hooks/use-atlas-interview": { useAtlasInterview: quiet },
      "@/hooks/use-canvas-staging": {
        useCanvasStaging: () => ({ stagedItems: [], quotes: [], clearStaging: quiet, pendingComposerSend: { current: undefined } }),
      },
      "@/lib/client/local-history": {
        ...localHistory,
        async localConversation(_account, id) { reads.push(id); return detail; },
        async saveLocalConversation() {},
      },
      "@/lib/client/client-api": { ...clientApi, async api(path) {
        assert.equal(path, clientApi.conversationPath(summary.id));
        return { conversation: detail };
      } },
    },
  });
  const account = { accountId: "first", modelCatalog: { models: [] }, connected: true, zhihuReady: true };
  const render = () => harness.render(() => harness.exports.Workbench(account));
  const composer = () => propsOf(render(), "ComposerPanel");
  const tabs = () => propsOf(render(), "WorkspaceTabs");
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const tabInUrl = () => browser.window.location.searchParams.get("tab");
  const conversationInUrl = () => browser.window.location.searchParams.get("conversation");

  render();
  await settle();
  assert.equal(composer().inResearch, true);
  assert.equal(tabInUrl(), "explore");
  assert.equal(conversationInUrl(), summary.id);
  tabs().onAbout();
  assert.equal(tabs().active, "about");
  assert.equal(tabInUrl(), "about");
  assert.equal(conversationInUrl(), null);
  render().props.onKeyDown({ key: "Escape" });
  assert.equal(composer().inResearch, true);
  assert.equal(tabInUrl(), "explore");
  assert.equal(conversationInUrl(), summary.id);
  tabs().onSelect("start");
  assert.equal(composer().inResearch, false);
  assert.equal(tabInUrl(), "explore");
  assert.equal(conversationInUrl(), null);
  assert.deepEqual(composer().homeCanvas, { title: summary.title, pending: false });
  account.connected = false;
  render();
  account.connected = true;
  render();
  await settle();
  assert.equal(composer().inResearch, false);
  assert.equal(conversationInUrl(), null);

  harness.unmount();
  reads.length = 0;
  render();
  await settle();
  assert.equal(composer().inResearch, false);
  assert.deepEqual(composer().homeCanvas, { title: summary.title, pending: false });
  assert.deepEqual(reads, []);
  composer().onShowCurrentCanvas();
  await settle();
  assert.equal(composer().inResearch, true);
  assert.equal(conversationInUrl(), summary.id);
  assert.deepEqual(reads, [summary.id]);

  for (const [tab, select, active] of [
    ["map", () => tabs().onSelect("map"), () => tabs().active === "map"],
    ["studio", () => tabs().onFavorites(), () => tabs().favorites],
    ["about", () => tabs().onAbout(), () => tabs().active === "about"],
  ]) {
    select();
    assert.ok(active());
    assert.equal(tabInUrl(), tab);
    assert.equal(conversationInUrl(), null);
    harness.unmount();
    browser.window.location.searchParams.set("conversation", summary.id);
    reads.length = 0;
    render();
    await settle();
    assert.ok(active());
    assert.equal(tabInUrl(), tab);
    assert.equal(conversationInUrl(), null);
    assert.deepEqual(reads, []);
  }
  tabs().onSelect("start");
  assert.equal(tabs().active, "start");
  assert.equal(tabInUrl(), "explore");
  assert.equal(browser.window.location.searchParams.get("extra"), "1");

  await t.test("home drafts are saved, restored, and cleared with the sticker exit", async (t) => {
    const panel = hookHarness("../components/workbench/composer-panel.tsx", {
      mocks: { "@/components/ui/user-avatar": { defaultUserAvatar: "plain", useUserAvatar: () => undefined } },
    });
    t.after(() => panel.unmount());
    const renderPanel = () => panel.render(() => panel.exports.ComposerPanel(composer()));
    const tools = () => propsOf(renderPanel(), "AgentComposer").toolbarStart;
    const button = () => propsWhere(tools(), (node) => node.type === "button", "save draft");
    const receipt = () => propsWhere(tools(), (node) => node.props.role === "status", "draft receipt").children;
    const draftSticker = () => findElement(renderPanel(), (node) => node.props.label === "我的草稿");
    const sticker = () => {
      const view = draftSticker();
      return view.props.visible ? view : undefined;
    };
    const text = "  我想再想想要不要离开现在的工作。\n第一次写下这个念头时，我正走在回家的路上。  ";
    const changed = "另一段正在写的内容。";
    assert.equal(button()["data-empty"], true);
    assert.equal(sticker(), undefined);
    composer().onDraftChange(text);
    assert.equal(local.has(homeDraftKey), false);
    assert.equal(button().type, "button");
    assert.equal(button().children[0].props.name, "arrowDown");
    assert.equal(button().children[1], "存草稿");
    rejectDraftWrite = true;
    button().onClick();
    assert.equal(sticker(), undefined);
    assert.match(propsWhere(renderPanel(), (node) => node.props.role === "alert", "save error").children, /没能保存/);
    rejectDraftWrite = false;
    button().onClick();
    assert.equal(local.get(homeDraftKey), text);
    assert.equal(sticker().props.label, "我的草稿");
    assert.equal(button().children[1], "更新草稿");
    assert.equal(receipt(), "已保存");
    const expiry = [...timers.values()].find(({ delay }) => delay === 1_600);
    assert.ok(expiry);
    expiry.callback();
    assert.equal(receipt(), "");

    const card = hookHarness("../components/workbench/home-sticker.tsx", { hooks: ["../hooks/use-drag-gesture.ts"] });
    t.after(() => card.unmount());
    const exit = Promise.withResolvers();
    let animations = [{ finished: exit.promise }];
    const stickerSlot = { closest: () => null, getAnimations: () => animations };
    const renderCard = () => card.render(() => {
      const view = card.exports.HomeSticker(draftSticker().props);
      if (view) view.props.ref.current = stickerSlot;
      return view;
    });
    const openClear = () => propsWhere(renderCard(), (node) => node.props["aria-label"] === "清除草稿", "clear draft control").onClick();
    const clearChoice = (label) => propsWhere(renderCard(), (node) => node.type === "button" && node.props.children === label, label);
    openClear();
    assert.ok(findElement(renderCard(), (node) => node.props.role === "group" && node.props["aria-label"] === "确认清除草稿"));
    assert.equal(findElement(renderCard(), (node) => node.type === "dialog"), undefined);
    assert.equal(local.get(homeDraftKey), text);
    clearChoice("取消").onClick();
    assert.equal(local.get(homeDraftKey), text);

    harness.unmount();
    render();
    assert.equal(composer().draft, "");
    assert.equal(composer().homeDraftTools.saved, text);
    sticker().props.onOpen();
    assert.equal(composer().draft, text);
    assert.equal(receipt(), "");
    composer().onDraftChange(changed);
    sticker().props.onOpen();
    assert.equal(composer().draft, changed);
    propsWhere(renderPanel(), (node) => node.type === "button" && node.props.children === "保留当前文字", "cancel restore").onClick();
    assert.equal(composer().draft, changed);
    sticker().props.onOpen();
    propsWhere(renderPanel(), (node) => node.type === "button" && node.props.children === "打开草稿", "confirm restore").onClick();
    assert.equal(composer().draft, text);
    composer().onDraftChange(changed);
    button().onClick();
    assert.equal(local.get(homeDraftKey), changed);
    assert.equal(sticker().props.children.props.children[1].props.children, changed);

    openClear();
    const newer = "另一个标签页刚保存的内容。";
    local.set(homeDraftKey, newer);
    clearChoice("清除").onClick();
    assert.equal(local.get(homeDraftKey), newer);
    assert.equal(propsWhere(renderCard(), (node) => node.props.role === "alert", "clear error").children, "未能清除");
    clearChoice("取消").onClick();
    openClear();
    clearChoice("清除").onClick();
    assert.equal(local.has(homeDraftKey), false);
    assert.equal(sticker(), undefined);
    const exiting = renderCard();
    assert.equal(exiting.props["data-closing"], true);
    assert.equal(exiting.props.inert, true);
    assert.equal(propsWhere(exiting, (node) => node.props.className === "home-sticker-draft-text", "exiting draft text").children, newer);
    await settle();
    assert.ok(renderCard());
    exit.resolve();
    await settle();
    assert.equal(renderCard(), null);
    assert.equal(button().children[1], "存草稿");
    assert.equal(composer().draft, changed);
    assert.equal(composer().homeStickersVisible, true);
    assert.equal(local.get("pathlab:home-draft:other"), "另一个账号的草稿");

    button().onClick();
    renderCard();
    openClear();
    animations = [];
    clearChoice("清除").onClick();
    renderCard();
    await settle();
    assert.equal(renderCard(), null);
    harness.unmount();
    render();
    assert.equal(sticker(), undefined);
  });
});

test("each tutorial waits on its completed map until the user exits to the real workbench", async (t) => {
  const history = { version: 1, conversations: [{ id: "real", title: "已有探索", status: "ready", revision: 1, updatedAt: 1,
    atlas: { slot: 0, question: "已有问题" } }] };
  const existingNotes = { ...emptyFavorites, version: 1, entries: [{ id: "note", kind: "person", title: "已有收藏", text: "原内容",
    target: "person:existing", conversationId: "real", exploration: "已有探索", createdAt: 1 }] };
  const accountBefore = structuredClone({ history, notebook: existingNotes });
  const requests = [];
  const storageCalls = [];
  const preferenceWrites = [];
  const storedPreferences = new Map([
    ["ideaprobe:model", JSON.stringify("existing-model")],
    ["ideaprobe:reasoning:existing-model", JSON.stringify("low")],
  ]);
  const listeners = new Map();
  const quiet = () => {};
  const browser = {
    window: {
      location: new URL("https://pathlab.test/app"),
      history: { replaceState: (_state, _title, url) => {
        assert.equal(url.searchParams.get("conversation"), null, "tutorial must not change the conversation URL");
        browser.window.location = url;
      } },
      matchMedia: (query) => ({ matches: query === "(max-width: 850px)", addEventListener: quiet, removeEventListener: quiet }),
      requestAnimationFrame: quiet, cancelAnimationFrame: quiet,
      setInterval: quiet, clearInterval: quiet, setTimeout: quiet, clearTimeout: quiet,
      addEventListener(name, listener) { listeners.set(listener, name); },
      removeEventListener(_name, listener) { listeners.delete(listener); },
    },
    document: { documentElement: { dataset: {} }, visibilityState: "visible", addEventListener: quiet, removeEventListener: quiet },
    localStorage: {
      getItem(key) { return storedPreferences.get(key) ?? null; },
      setItem(...entry) { preferenceWrites.push(entry); storedPreferences.set(...entry); },
    },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const sharedHooks = [
    "../components/workbench/conversation-workspace.tsx", "../components/workbench/workspace-favorites.tsx",
    "../hooks/use-favorites.ts", "../hooks/use-viewed-people.ts", "../hooks/use-consultations.ts", "../hooks/use-group-chat-index.ts",
    "../hooks/use-canvas-staging.ts",
    ...syncFailureHooks,
  ];
  let savedNotebook = existingNotes;
  const mocks = {
    "@/lib/client/local-history": { ...localHistory,
      async localManifest() { storageCalls.push("read history"); return history; },
      async saveManifest(_account, data) { storageCalls.push("save history"); return data; },
      async changeLocalFavorites(_account, change) {
        storageCalls.push("notebook");
        savedNotebook = change(savedNotebook);
        return savedNotebook;
      },
    },
    "@/lib/client/client-api": { ...clientApi, async api(path) {
      requests.push(path);
      if (path === "/api/conversations") return history;
      if (path === "/api/favorites" || path.startsWith("/api/favorites?version=")) return existingNotes;
      if (path === "/api/quota") return { status: "available", resetAt: Date.now() + 10000 };
      if (path === "/api/atlas/interview") return { revision: 0, rounds: 0, phase: "interview", turns: [], recommendations: [] };
      if (path.startsWith("/api/revisit")) return { visits: [], people: [] };
      if (path === "/api/group-chat") return { rooms: [], catalog: { models: [] } };
      assert.fail(`Unexpected account request: ${path}`);
    } },
  };
  const live = hookHarness("../components/workbench/workbench.tsx", {
    hooks: [...sharedHooks, "../hooks/use-conversation-sync.ts", "../hooks/use-history-sync.ts",
      "../hooks/use-daily-quota.ts", "../hooks/use-atlas-interview.ts", "../hooks/use-replay.ts"], mocks,
  });
  const existingModel = { id: "existing-model", name: "已有模型", reasoningLevels: [{ id: "low", label: "低" }] };
  const account = { accountId: "existing", connected: true, modelCatalog: { models: [existingModel] }, zhihuReady: true,
    avatar: "beanie", onSaveAvatar: async () => {},
    checkingConnection: false, connectionError: "", cacheError: "", onReconnect: quiet, onLogout: quiet,
    changelog: [{ date: "2026-09-01", title: "更新记录", items: [] }] };
  const renderLive = () => live.render(() => live.exports.Workbench(account));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const invitation = () => TutorialInvitation(propsOf(renderLive(), "TutorialInvitation"));
  const homeDraft = "想先弄清我为什么总在同一处卡住。";
  propsOf(renderLive(), "ComposerPanel").onDraftChange(homeDraft);
  const home = renderLive();
  const provider = findElement(home, (node) => node.type?.name === "UserAvatarProvider");
  const homeComposer = findElement(home, (node) => node.type?.name === "ComposerPanel");
  const renderComposer = (overrides) => renderToStaticMarkup(createElement(provider.type,
    { avatar: provider.props.avatar }, createElement(homeComposer.type, { ...homeComposer.props, ...overrides })));
  const composerHtml = renderComposer();
  assert.match(composerHtml, /class="home-letter"[\s\S]*?class="composer-options"[\s\S]*?<\/form>[\s\S]*?class="home-shortcuts"[\s\S]*?class="home-sticker-shelf"><div class="home-stickers"[^>]*><div class="home-sticker-slot"><div class="home-sticker-position"><button class="paper-card home-sticker" type="button"/);
  assert.match(composerHtml, /class="home-sticker-photo"[^>]*src="\/pathlab\/group-chat\/avatars\/beanie\.webp"[^>]*><\/span><span class="home-sticker-caption">我的小像/);
  assert.doesNotMatch(composerHtml, /上次探索|current-canvas/);
  const canvas = { hasCanvas: true, homeCanvas: { title: "我为什么总在同一处卡住", pending: false } };
  const runningCanvas = { ...canvas, homeCanvas: { ...canvas.homeCanvas, pending: true } };
  const canvasHtml = renderComposer(canvas);
  assert.match(canvasHtml, /class="home-sticker-canvas-title">我为什么总在同一处卡住<\/span>[\s\S]*?class="home-sticker-caption">上次探索/);
  assert.doesNotMatch(canvasHtml, /current-canvas/);
  assert.match(renderComposer(runningCanvas), /class="home-sticker-caption">查看进度/);
  const hiddenHtml = renderComposer({ ...canvas, homeStickersVisible: false });
  assert.doesNotMatch(hiddenHtml, /home-sticker|上次探索|返回你刚才看过的画布/);
  assert.equal(hiddenHtml, renderComposer({ homeStickersVisible: false }));
  assert.equal(hiddenHtml, renderComposer({ ...runningCanvas, homeStickersVisible: false }));
  homeComposer.props.onOpenAvatar({ isConnected: true, focus: quiet });
  assert.equal(propsOf(renderLive(), "FavoritesPanel").section, "my-avatar");
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").favorites, true);
  propsOf(renderLive(), "WorkspaceTabs").onSelect("start");
  assert.equal(propsOf(renderLive(), "ComposerPanel").draft, homeDraft);
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "start");
  await settle();
  renderLive();
  const invitationHtml = renderToStaticMarkup(invitation());
  assert.match(invitationHtml, /<aside class="tutorial-card tutorial-invitation"/);
  assert.match(invitationHtml, /aria-label="关闭新手引导"/);
  assert.doesNotMatch(invitationHtml, /<dialog/);
  assert.deepEqual([...invitationHtml.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map(([, label]) => label), ["不再提示"]);
  propsOf(renderLive(), "WorkspaceTabs").onSelect("map");
  let root = renderLive();
  assert.equal(findElement(root, (node) => node.type?.name === "TutorialInvitation"), undefined);
  propsOf(root, "WorkspaceTabs").onSelect("start");
  renderLive();
  invitation().props.onClose();
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "start");
  assert.equal(findElement(renderLive(), (node) => node.type?.name === "TutorialInvitation"), undefined);
  assert.equal(storedPreferences.has("pathlab:tutorial:existing"), false);
  await settle();
  propsOf(renderLive(), "WorkspaceTabs").onSelect("map");
  await settle();
  root = renderLive();
  assert.deepEqual(propsOf(root, "ExplorationAtlas").items, history.conversations);
  propsOf(root, "WorkspaceTabs").onSelect("start");
  renderLive();
  root = renderLive();
  assert.equal(root.props["data-tutorial-scope"], "");
  const menu = hookHarness("../components/workbench/workspace-tabs.tsx", {
    mocks: { "@/hooks/use-sliding-indicator": { useSlidingIndicator: quiet } },
  });
  const renderMenu = () => menu.render(() => menu.exports.WorkspaceTabs(propsOf(renderLive(), "WorkspaceTabs")));
  const moreTrigger = () => propsWhere(renderMenu(), ({ props }) => props["aria-controls"] === "workspace-more-options", "更多");
  const tutorialItem = () => propsWhere(renderMenu(), (node) => node.type === "button" && node.props.children?.includes?.("新手教程"), "新手教程");
  const stickerItem = (label) => propsWhere(renderMenu(), (node) => node.type === "button" && node.props.children?.includes?.(label), label);
  const toggleStickers = (label) => {
    moreTrigger().onClick();
    stickerItem(label).onClick();
  };

  propsOf(renderLive(), "WorkspaceTabs").onSelect("map");
  toggleStickers("隐藏首页贴纸");
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "map");
  assert.equal(storedPreferences.get("pathlab:home-stickers:existing"), "hidden");
  propsOf(renderLive(), "WorkspaceTabs").onAbout();
  toggleStickers("显示首页贴纸");
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "about");
  propsOf(renderLive(), "WorkspaceTabs").onFavorites();
  toggleStickers("隐藏首页贴纸");
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").favorites, true);
  propsOf(renderLive(), "WorkspaceTabs").onSelect("start");
  assert.equal(propsOf(renderLive(), "ComposerPanel").homeStickersVisible, false);
  toggleStickers("显示首页贴纸");
  assert.equal(propsOf(renderLive(), "ComposerPanel").homeStickersVisible, true);
  assert.equal(propsOf(renderLive(), "ComposerPanel").draft, homeDraft);
  assert.equal(moreTrigger()["data-tutorial-highlight"], "target");
  assert.equal(tutorialItem()["data-tutorial-highlight"], undefined);
  moreTrigger().onClick();
  assert.equal(moreTrigger()["data-tutorial-highlight"], undefined);
  assert.equal(tutorialItem()["data-tutorial-highlight"], "target");
  assert.equal(findElement(renderLive(), (node) => node.type?.name === "TutorialCatalog"), undefined);
  tutorialItem().onClick();
  menu.unmount();
  root = renderLive();
  assert.equal(propsOf(root, "WorkspaceTabs").active, "start");
  propsOf(root, "TutorialCatalog").onClose();
  assert.equal(findElement(renderLive(), (node) => node.type?.name === "TutorialInvitation"), undefined);
  assert.equal(storedPreferences.has("pathlab:tutorial:existing"), false);
  propsOf(renderLive(), "WorkspaceTabs").onSelect("map");
  await settle();
  root = renderLive();
  assert.equal(requests.filter((path) => path === "/api/atlas/interview").length, 1);
  assert.equal(propsOf(root, "ExplorationAtlas").interview.interview.snapshot.revision, 0);
  let requestCount = requests.length;
  let storageCount = storageCalls.length;
  propsOf(root, "WorkspaceTabs").onTutorial();
  const catalog = hookHarness("../components/workbench/tutorial-catalog.tsx");
  const renderCatalog = () => catalog.render(() => catalog.exports.TutorialCatalog(propsOf(renderLive(), "TutorialCatalog")));
  const openNode = (id) => propsWhere(renderCatalog(), ({ props }) => props["data-node"] === id, id).onClick();
  const returnToPath = () => propsWhere(
    propsOf(renderCatalog(), "ShareDialog").headerActions,
    ({ props }) => String(props.className).includes("tutorial-catalog-back"),
    "返回",
  ).onClick();
  const selectChapter = (id) => propsWhere(renderCatalog(), ({ props }) => props["data-chapter"] === id, id)
    .onClick();
  const tabKeyDown = (id, key) => propsWhere(renderCatalog(), ({ props }) => props["data-chapter"] === id, id)
    .onKeyDown({ key, preventDefault() {} });
  const startChapter = () => propsWhere(renderCatalog(), ({ props }) =>
    props.className === "paper-action tutorial-catalog-start", "开始教程").onClick();
  const pathHtml = renderToStaticMarkup(renderCatalog());
  assert.deepEqual([...pathHtml.matchAll(/<strong class="tutorial-chapter-tab-title">([^<]+)<\/strong>/g)].map(([, title]) => title),
    ["让小山认识你", "核心篇", "写消息给作者", "分身群聊"]);
  assert.equal(propsOf(renderCatalog(), "ShareDialog").title, "新手教程");
  assert.equal(propsOf(renderCatalog(), "ShareDialog").headerActions, undefined);
  assert.match(pathHtml, /tutorial-map-stage/);
  assert.doesNotMatch(pathHtml, /tutorial-catalog-start|tutorial-catalog-back/);

  openNode("intro");
  const coreHtml = renderToStaticMarkup(renderCatalog());
  assert.match(coreHtml, /<h3[^>]*>核心篇<\/h3>/);
  assert.match(coreHtml, /开始 · 画布 · 地图/);
  assert.ok(propsOf(renderCatalog(), "ShareDialog").headerActions);

  tabKeyDown("intro", "ArrowDown");
  assert.match(renderToStaticMarkup(renderCatalog()), /<h3[^>]*>写消息给作者<\/h3>/);

  tabKeyDown("message", "ArrowRight");
  assert.match(renderToStaticMarkup(renderCatalog()), /<h3[^>]*>分身群聊<\/h3>/);

  tabKeyDown("group-chat", "Home");
  assert.match(renderToStaticMarkup(renderCatalog()), /<h3[^>]*>让小山认识你<\/h3>/);

  selectChapter("intro");
  assert.match(renderToStaticMarkup(renderCatalog()), /<h3[^>]*>核心篇<\/h3>/);

  returnToPath();
  const returnedPathHtml = renderToStaticMarkup(renderCatalog());
  assert.equal(propsOf(renderCatalog(), "ShareDialog").headerActions, undefined);
  assert.match(returnedPathHtml, /tutorial-map-stage/);

  openNode("interview");
  assert.match(renderToStaticMarkup(renderCatalog()), /<h3[^>]*>让小山认识你<\/h3>/);
  assert.match(renderToStaticMarkup(renderCatalog()), /tutorial-catalog-start/);
  startChapter();
  catalog.unmount();
  let interviewPlayback;
  const interviewHooks = [...sharedHooks, "../hooks/use-tutorial-playback.ts", "../components/workbench/tutorial-interview.tsx",
    "../components/workbench/tutorial-group-chat.tsx", "../components/workbench/tutorial-revisit.tsx"];
  const interview = hookHarness("../components/workbench/tutorial-workbench.tsx", {
    hooks: interviewHooks,
    mocks: { "@/lib/client/debug-probe": { playDebugProbe: (frames, signal, onEvent, options) => new Promise((resolve) => {
      assert.equal(options.keepFrameSpacing, true);
      interviewPlayback = { frames, onEvent, finish() { interviewPlayback = undefined; resolve("finished"); } };
      signal.addEventListener("abort", () => resolve("aborted"), { once: true });
    }) } },
  });
  const interviewEntry = renderLive();
  assert.equal(interviewEntry.type.name, "TutorialWorkbench");
  assert.equal(interviewEntry.props.chapter, "interview");
  const renderInterview = () => interview.render(() => interview.exports.TutorialWorkbench(interviewEntry.props));
  const interviewView = () => propsOf(renderInterview(), "AtlasInterviewDialog");
  const composerForInterview = () => propsOf(interviewView().conversation.props.composer, "AgentComposer");
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "先去地图找小山聊聊");
  assert.equal(propsOf(renderInterview(), "WorkspaceTabs").highlightMap, true);
  assert.equal(findProps(renderInterview(), (node) => node.type?.name === "AtlasInterviewDialog"), undefined);
  propsOf(renderInterview(), "WorkspaceTabs").onSelect("map");
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "从「下一站」打开采访");
  propsOf(renderInterview(), "WorkspaceTabs").onAbout();
  const interviewAbout = renderInterview();
  assert.equal(propsOf(interviewAbout, "WorkspaceTabs").active, "about");
  assert.equal(propsOf(interviewAbout, "AboutPage").changelog, account.changelog);
  assert.equal(findProps(interviewAbout, ({ props }) => props.className === "workbench-layout").hidden, true);
  interviewAbout.props.onKeyDown({ key: "Escape" });
  assert.equal(propsOf(renderInterview(), "WorkspaceTabs").active, "map");
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "从「下一站」打开采访");
  const openInterview = () => propsOf(renderInterview(), "ExplorationAtlas").interviewGuide.onOpen();
  openInterview();
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "先定一个聊天的切口");
  assert.equal(interviewView().showDestinationArt, true, "shows the shared illustration even before recommendations arrive");

  const recordedAnswers = ["我接下来想试的事", "去接触一批平时碰不到的人", "先试兴趣活动，去一次现场", "认识一两个能再联系的人"];
  const expectedRoundTitles = [
    ["先定一个聊天的切口", "把这个切口发给小山", "小山先帮「想试的事」缩范围"],
    ["从生活切片里挑一件具体的", "发出方向，看小山先搜一轮", "小山正带着这个问题去搜做法"],
    ["对照刚搜出的三种起步方式", "定下做法，再对齐现实条件", "小山在确认你最想带走什么"],
    ["补上这次去现场的期待", "条件对齐了，收出两张「下一站」", "正在把近况拆成两道出发题"],
  ];
  for (const [round, answer] of recordedAnswers.entries()) {
    assert.equal(interviewPlayback, undefined, "waits for the user after every reply");
    assert.equal(interviewView().conversation.props.turns.length, round);
    assert.equal(propsOf(renderInterview(), "TutorialNote").title, expectedRoundTitles[round][0]);
    const composer = composerForInterview();
    assert.equal(composer.sendDisabled, true);
    const { guidedOption, items, layout, onChange } = composer.questions;
    assert.equal(layout, "inline");
    assert.equal(guidedOption, answer);
    assert(items[0].options.includes(answer), "the choice is a genuine option in this round's question");
    composer.onSubmitAnswers();
    assert.equal(interviewView().conversation.props.turns.length, round);
    onChange([{ question: items[0].question, answer }]);
    assert.equal(composerForInterview().sendDisabled, false);
    assert.equal(propsOf(renderInterview(), "TutorialNote").title, expectedRoundTitles[round][1]);
    assert.equal(interviewPlayback, undefined, "choosing never submits on its own");
    composerForInterview().onSubmitAnswers();

    const running = interviewView().conversation.props.turns;
    assert.equal(running.length, round + 1);
    assert.equal(running.at(-1).message, answer);
    assert.equal(running.at(-1).status, "running");
    assert.equal(propsOf(renderInterview(), "TutorialNote").title, expectedRoundTitles[round][2]);
    assert.equal(composerForInterview().sendDisabled, true);
    const { frames, onEvent, finish } = interviewPlayback;
    const firstReply = frames.findIndex(({ event }) => event.type === "assistant.delta");
    assert(firstReply > 2);
    const receipts = frames.filter(({ event }) => event.type === "model.finish").map(({ event }) => event);
    assert.equal(receipts.length, round === 1 ? 2 : 1);
    const toolName = [undefined, "search_web", undefined, "recommend_next_stops"][round];
    const tool = frames.find(({ event }) => event.type === "tool.start")?.event;
    assert.equal(tool?.name, toolName);
    if (tool) {
      const outcome = frames.findIndex(({ event }) => event.type === "tool.finish" && event.id === tool.id);
      assert(frames.findIndex(({ event }) => event === tool) < outcome && outcome < firstReply);
      assert.equal(receipts[0].output.choices[0].message.tool_calls[0].id, tool.callId);
      if (round === 1) {
        assert(outcome < frames.findIndex(({ event }) => event.type === "model.start" && event.id === receipts[1].id));
        assert.equal(tool.input.query, "认识不同圈子的人 线下活动 入门 方法");
        assert.equal(frames[outcome].event.output.items.length, 6);
      } else assert.equal(frames[outcome].event.output.recommendations.length, 2);
    }
    for (const receipt of receipts) {
      const chunks = frames.slice(0, firstReply).filter(({ event }) =>
        event.type === "model.stream" && event.id === receipt.id && event.update.kind === "reasoning");
      assert(chunks.length > 1);
      assert.equal(chunks.map(({ event }) => event.update.text).join(""), receipt.output.choices[0].message.reasoning_content);
    }
    onEvent(frames[0].event);
    onEvent(frames[1].event);
    const streamedThought = interviewView().conversation.props.turns.at(-1).entries[0].streamedThought;
    assert(streamedThought.length > 0);
    for (const { event } of frames.slice(2, firstReply)) onEvent(event);
    const thoughtOnly = interviewView().conversation.props.turns.at(-1);
    assert.deepEqual(thoughtOnly.entries.filter(({ kind }) => kind === "model")
      .map(({ output, streamedThought }) => output?.choices[0].message.reasoning_content ?? streamedThought),
    receipts.map(({ output }) => output.choices[0].message.reasoning_content));
    assert.deepEqual(thoughtOnly.entries.filter(({ kind }) => kind === "tool").map(({ name }) => name), toolName ? [toolName] : []);
    onEvent(frames[firstReply].event);
    const streaming = interviewView().conversation.props.turns.at(-1);
    assert.equal(streaming.status, "running");
    assert.equal(streaming.entries.at(-1).kind, "assistant");
    assert.equal(composerForInterview().questions, undefined);
    for (const { event } of frames.slice(firstReply + 1)) onEvent(event);
    finish();
    await settle();
    const completed = interviewView().conversation.props.turns;
    assert.equal(completed.length, round + 1, "replay only adds the assistant reply for the submitted round");
    assert.equal(completed.at(-1).status, "done");
    assert.deepEqual(completed.at(-1).entries.filter(({ kind }) => kind === "model")
      .map(({ output }) => output.choices[0].message.reasoning_content), receipts.map(({ output }) => output.choices[0].message.reasoning_content));
    if (round === 0) {
      interviewView().onClose();
      assert.equal(propsOf(renderInterview(), "TutorialNote").title, "回到刚才的小山采访");
      openInterview();
    }
  }
  const finished = interviewView();
  assert.equal(interviewPlayback, undefined);
  assert.deepEqual(propsOf(finished.destinations, "AtlasRecommendationList").recommendations.map(({ question }) => question),
    ["第一次去兴趣活动怎么开口搭话？", "活动上加的人之后怎么再约？"]);
  const finalNote = propsOf(finished.children, "TutorialNote");
  assert.equal(finalNote.title, "这两张题卡是怎么收出来的");
  assert.match(renderToStaticMarkup(finalNote.children), /第一次去兴趣活动.*开口.*想认识能再联系的人.*再约/);
  buttonWithText(finalNote.actions, "回到地图").onClick();
  const guidedAtlas = () => propsOf(renderInterview(), "ExplorationAtlas");
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "从「下一站」挑一题落到地图");
  assert.equal(propsOf(renderInterview(), "TutorialNote").actions, undefined);
  const [firstStop, lastStop] = guidedAtlas().interviewGuide.recommendations;
  guidedAtlas().interviewGuide.onPreviewChange(firstStop.question);
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "确认这个出发点");
  guidedAtlas().interviewGuide.onPreviewChange(undefined);
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "从「下一站」挑一题落到地图");
  guidedAtlas().interviewGuide.onPreviewChange(lastStop.question);
  guidedAtlas().onTopic(firstStop.question);
  assert.equal(propsOf(renderInterview(), "TutorialNote").title, "确认这个出发点");
  guidedAtlas().onTopic(lastStop.question);
  assert.equal(propsOf(renderInterview(), "ExperienceGallery").collection.query, lastStop.question);
  assert.equal(propsOf(renderInterview(), "ConversationWorkspace").turnProps.turns[0].message, lastStop.question);
  const departureNote = propsOf(renderInterview(), "TutorialNote");
  assert.equal(departureNote.title, "已经从地图出发");
  assert.equal(departureNote.chapter, "第 4 步 · 已完成");
  assert.equal(departureNote.completed, true);
  assert.match(renderToStaticMarkup(departureNote.children), /已经送到新的「探索对话」.*接下来，你可以在「核心篇」里体验如何展开探索。/);
  assert.equal(requests.length, requestCount);
  assert.equal(storageCalls.length, storageCount);
  buttonWithText(departureNote.actions, "完成教程").onClick();
  interview.unmount();
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "map");
  await settle();
  requestCount = requests.length;
  storageCount = storageCalls.length;

  propsOf(renderLive(), "WorkspaceTabs").onTutorial();
  openNode("message");
  startChapter();
  catalog.unmount();
  const letterEntry = renderLive();
  assert.equal(letterEntry.type.name, "TutorialWorkbench");
  assert.equal(letterEntry.props.chapter, "message");
  const letter = hookHarness("../components/workbench/tutorial-workbench.tsx", {
    hooks: interviewHooks,
    mocks: { ...mocks, "@/lib/client/tutorial": { ...tutorialModule, loadTutorialTrack: async (id) => scripts[id] } },
  });
  const renderLetter = () => letter.render(() => letter.exports.TutorialWorkbench(letterEntry.props));
  const startRevisitOpening = async (render, id) => {
    assert.equal(propsOf(render(), "WorkspaceTabs").active, "start");
    assert.equal(propsOf(render(), "WorkspaceTabs").favoritesDisabled, true);
    assert.equal(propsOf(render(), "TutorialNote").title, "从这道题出发");
    assert.equal(propsOf(render(), "TutorialComposer").openingPrompt, scripts[id].starterPrompt);
    assert.equal(findProps(render(), (node) => node.type?.name === "ExperienceGallery"), undefined);
    await settle();
    const composer = propsOf(render(), "TutorialComposer");
    assert.equal(composer.canSend, true);
    composer.onSubmit({ preventDefault() {} });
    const gallery = () => propsOf(render(), "ExperienceGallery");
    assert.deepEqual(gallery().navigation.view, {});
    assert.match(gallery().navigation.highlighted, /^path:/);
    assert.equal(propsOf(render(), "ConversationWorkspace").turnProps.turns[0].message, scripts[id].starterPrompt);
    const groupId = gallery().navigation.highlighted.slice("path:".length);
    gallery().navigation.onChange({ groupId });
    assert.match(gallery().navigation.highlighted, /^person:/);
    const personId = gallery().navigation.highlighted.slice("person:".length);
    gallery().navigation.onChange({ groupId, personId });
    gallery().onReadPerson(personId);
    return gallery;
  };
  const enterRevisitStudio = (render) => {
    const tabs = propsOf(render(), "WorkspaceTabs");
    assert.equal(tabs.active, undefined);
    assert.equal(tabs.favoritesDisabled, false);
    assert.equal(tabs.highlightFavorites, true);
    const view = propsOf(render(), "ExperienceGallery").navigation.view;
    tabs.onFavorites();
    assert.equal(propsOf(render(), "WorkspaceTabs").favorites, true);
    assert.deepEqual(propsOf(render(), "ExperienceGallery").navigation.view, view);
  };
  await startRevisitOpening(renderLetter, tutorialRiemannId);
  enterRevisitStudio(renderLetter);
  const revisit = propsOf(renderLetter(), "FavoritesPanel");
  assert.equal(revisit.accountId, tutorialModule.tutorialAccountId);
  assert.equal(revisit.section, "favorites");
  assert.equal(revisit.highlightPeople, true);
  assert.equal(propsOf(renderLetter(), "TutorialNote").title, "打开「我看过的人」");
  revisit.onSection("people");
  const peoplePanel = propsOf(propsOf(renderLetter(), "FavoritesPanel").people, "ViewedPeoplePanel");
  assert.equal(peoplePanel.people.length, 1);
  assert.equal(peoplePanel.layout, "split");
  assert.equal(peoplePanel.tutorialGuide, "author");
  assert.equal(propsOf(renderLetter(), "TutorialNote").title, "她当时是怎么决定继续的？");
  peoplePanel.onLayout("cards");
  const postcardPanel = propsOf(propsOf(renderLetter(), "FavoritesPanel").people, "ViewedPeoplePanel");
  assert.equal(postcardPanel.layout, "cards");
  assert.equal(postcardPanel.tutorialGuide, "person");
  assert.equal(propsOf(renderLetter(), "TutorialNote").title, "打开刚才读过的经历");
  postcardPanel.onReaderChange(true);
  assert.equal(propsOf(renderLetter(), "TutorialNote").title, "她当时是怎么决定继续的？");
  postcardPanel.onReaderChange(false);
  peoplePanel.onLayout("split");
  const [author] = peoplePanel.people;
  assert.equal(author.cards[0].item.source.author, "钟无艳");
  const readCard = author.cards.find(({ item }) => item.id === author.visit.cardId).item;
  assert.equal(readCard.title, "被抢发之后，她选择往下做");
  peoplePanel.onFavorite(author, readCard);
  await settle();
  assert.equal(propsOf(propsOf(renderLetter(), "FavoritesPanel").people, "ViewedPeoplePanel").isSaved(author, readCard), true);
  assert.equal(propsOf(renderLetter(), "TutorialNote").title, "她当时是怎么决定继续的？");
  assert.equal(consultationTutorialNote({ step: "send", turnsCount: 0 }).title, "先把开场白发给小山");
  assert.equal(consultationTutorialNote({ step: "question", turnsCount: 1, questionIndex: 0 }).title, "先定第一题：最想请她讲哪一段");
  assert.equal(consultationTutorialNote({ step: "question", turnsCount: 1, questionIndex: 1 }).title, "再定第二题：自己的经历写多少");
  assert.equal(consultationTutorialNote({ step: "send", turnsCount: 1 }).title, "两题都对齐了，让小山起草");
  assert.equal(consultationTutorialNote({ step: "select", turnsCount: 2 }).title, "第 1 版写好了，挑出第一段顺一顺");
  assert.equal(consultationTutorialNote({ step: "send", turnsCount: 2, hasQuotes: true }).title, "发出引用，让小山只改这一处");
  assert.equal(consultationTutorialNote({ step: "earlier", turnsCount: 3 }).title, "第 2 版亮起绿底，回看上一版对照");
  assert.equal(consultationTutorialNote({ step: "complete", turnsCount: 3 }).title, "草稿已复制，后续由你决定");
  peoplePanel.onConsult({ conversationId: author.visit.conversationId, branchId: author.branchId, cardId: author.visit.cardId }, readCard.source.url);
  const consultation = propsOf(renderLetter(), "ConsultationDialog");
  assert.equal(consultation.accountId, tutorialModule.tutorialAccountId);
  assert.equal(typeof consultation.tutorial, "function");
  consultation.onClose();
  peoplePanel.onOpenExploration(author.visit.conversationId, (message) => assert.fail(message));
  assert.equal(propsOf(renderLetter(), "ExperienceGallery").title, author.title);
  assert.equal(requests.length, requestCount);
  assert.equal(storageCalls.length, storageCount);
  letterEntry.props.onExit("exited");
  letter.unmount();
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "map");
  await settle();
  requestCount = requests.length;
  storageCount = storageCalls.length;

  propsOf(renderLive(), "WorkspaceTabs").onTutorial();
  openNode("group-chat");
  startChapter();
  catalog.unmount();
  const groupEntry = renderLive();
  assert.equal(groupEntry.type.name, "TutorialWorkbench");
  assert.equal(groupEntry.props.chapter, "group-chat");
  const group = hookHarness("../components/workbench/tutorial-workbench.tsx", {
    hooks: interviewHooks,
    mocks: {
      ...mocks,
      "@/lib/client/tutorial": { ...tutorialModule, loadTutorialTrack: async (id) => scripts[id] },
      "@/lib/client/debug-probe": {
        playDebugProbe: async (frames, signal, onEvent) => {
          if (signal.aborted) return "aborted";
          for (const { event } of frames) onEvent(event);
          return "finished";
        },
      },
    },
  });
  const renderGroup = () => group.render(() => group.exports.TutorialWorkbench(groupEntry.props));
  const readingTransitions = [];
  const galleryHarness = hookHarness("../components/experiences/experience-gallery.tsx", { mocks: {
    "@/lib/client/experience-motion": { createExperienceMotion: () => {
      let pending;
      return {
        prepare(_workspace, page, movement) { pending = { page, movement }; },
        play(_workspace, _origin, page) {
          if (pending?.page === page) readingTransitions.push(pending);
          pending = undefined;
        },
      };
    } },
  } });
  t.after(() => galleryHarness.unmount());
  const renderGallery = (props) => galleryHarness.render(() => galleryHarness.exports.ExperienceGallery(props));
  const groupGallery = await startRevisitOpening(renderGroup, "tutorial-passion");
  renderGallery(groupGallery());
  for (const name of ["阿砚", "杨毅"]) {
    assert.equal(propsOf(renderGroup(), "WorkspaceTabs").favoritesDisabled, true);
    const before = readingTransitions.length;
    buttonWithText(propsOf(renderGroup(), "TutorialNote").actions, `看下一位 · ${name}`).onClick();
    const { item } = propsOf(renderGallery(groupGallery()), "ExperienceDetail");
    assert.equal(item.nickname, name);
    assert.deepEqual(readingTransitions.slice(before), [{ page: `person-${item.id}`, movement: { kind: "pair", direction: 1 } }]);
  }
  galleryHarness.unmount();
  enterRevisitStudio(renderGroup);
  const groupFavorites = propsOf(renderGroup(), "FavoritesPanel");
  assert.equal(propsOf(renderGroup(), "WorkspaceTabs").favorites, true);
  assert.equal(propsOf(renderGroup(), "WorkspaceTabs").highlightFavorites, false);
  assert.equal(groupFavorites.section, "favorites");
  assert.equal(groupFavorites.highlightGroupChat, true);
  assert.equal(propsOf(groupFavorites.myAvatar, "StudioAvatar").avatar, "beret");
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "打开「实验」下的分身群聊");
  groupFavorites.onSection("group-chat");
  const groupStudio = propsOf(renderGroup(), "FavoritesPanel");
  assert.equal(groupStudio.section, "group-chat");
  assert.equal(groupStudio.highlightGroupChat, false);
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "挑三位不同处境的人坐一桌");
  assert.match(renderToStaticMarkup(propsOf(renderGroup(), "TutorialNote").children), /这就是你刚才看过的三个人。/);
  const picker = () => propsOf(propsOf(renderGroup(), "FavoritesPanel").groupChat, "GroupChatPicker");
  assert.deepEqual(picker().selected, []);
  assert.deepEqual(picker().candidates.map(({ name, available }) => [name, available]), [["米春", true], ["阿砚", true], ["杨毅", true]]);
  assert.equal(picker().guidedPeople.length, 3);
  for (const id of picker().guidedPeople) picker().onToggle(id);
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "三位都入座了，确认建群");
  picker().onCreate();
  await settle();
  const room = () => propsOf(propsOf(renderGroup(), "FavoritesPanel").groupChat, "GroupChatRoomView");
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "三位设定已写好，准备开聊");
  room().onStart();
  await settle();
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "招呼打完了，用 @ 只叫一位接着问");
  room().guide.onTargetChange("mention");
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "从名单里点名米春");
  room().guide.onMention();
  room().guide.onTargetChange("input");
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "顺着她的话追问一个细节");
  room().guide.onTargetChange("send");
  assert.equal(propsOf(renderGroup(), "TutorialNote").title, "把这句追问发到群里");
  room().onSend("@米春 那天要是没拍照片，你还会想把摘豆角这件事写下来吗？");
  await settle();
  const completeMessages = room().room.messages;
  const renderRoomWithAvatar = () => {
    const view = renderGroup();
    const provider = findElement(view, (node) => node.type?.name === "UserAvatarProvider");
    const { groupChat } = propsOf(view, "FavoritesPanel");
    const roomView = findElement(groupChat, (node) => node.type?.name === "GroupChatRoomView");
    return renderToStaticMarkup(createElement(provider.type, { avatar: provider.props.avatar }, roomView));
  };
  assert.match(renderRoomWithAvatar(), /class="user-avatar group-chat-user-avatar"[^>]*src="\/pathlab\/group-chat\/avatars\/beret\.webp"/);
  groupStudio.onSection("my-avatar");
  const avatarStudio = propsOf(renderGroup(), "FavoritesPanel");
  const tutorialAvatar = propsOf(avatarStudio.myAvatar, "StudioAvatar");
  assert.equal(tutorialAvatar.ephemeral, true);
  assert.equal(avatarStudio.highlightGroupChat, false);
  assert.equal(findProps(renderGroup(), (node) => node.type?.name === "TutorialNote"), undefined);
  await tutorialAvatar.onSave("scarf-wave");
  assert.equal(propsOf(renderGroup(), "UserAvatarProvider").avatar, "scarf-wave");
  avatarStudio.onSection("group-chat");
  assert.deepEqual(room().room.messages, completeMessages);
  assert.match(renderRoomWithAvatar(), /class="user-avatar group-chat-user-avatar"[^>]*src="\/pathlab\/group-chat\/avatars\/taitai\/scarf-wave\.webp"/);
  const groupComplete = propsOf(renderGroup(), "TutorialNote");
  assert.equal(groupComplete.title, "一桌不同处境的对话先聊到这里");
  assert.equal(groupComplete.completed, true);
  assert.equal(requests.length, requestCount);
  assert.equal(storageCalls.length, storageCount);
  buttonWithText(groupComplete.actions, "完成教程").onClick();
  group.unmount();
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "map");
  await settle();
  requestCount = requests.length;
  storageCount = storageCalls.length;

  propsOf(renderLive(), "WorkspaceTabs").onTutorial();
  openNode("intro");
  startChapter();
  catalog.unmount();
  let entry = renderLive();
  assert.equal(entry.type.name, "TutorialWorkbench");
  for (const [listener, name] of listeners) if (name === "focus") listener();

  let finishPlayback;
  let playbacks = 0;
  let failNextLoad = false;
  const tutorial = hookHarness("../components/workbench/tutorial-workbench.tsx", {
    hooks: interviewHooks,
    mocks: { ...mocks,
      "@/lib/client/tutorial": { ...tutorialModule, loadTutorialTrack: async (id) => {
        if (failNextLoad) {
          failNextLoad = false;
          throw new Error("Missing offline script");
        }
        return scripts[id];
      } },
      "@/lib/client/motion": { runFirstSendTransition: async (update) => update() },
      "@/lib/client/debug-probe": { playDebugProbe: (frames, signal, onEvent, options) => new Promise((resolve) => {
        assert.equal(options.keepFrameSpacing, true);
        playbacks++;
        finishPlayback = () => {
          assert.equal(signal.aborted, false);
          for (const { event } of frames) onEvent(event);
          resolve("finished");
        };
      }) },
    },
  });
  const renderTutorial = () => tutorial.render(() => tutorial.exports.TutorialWorkbench(entry.props));
  const continuationHarness = hookHarness("../components/canvas/canvas-interactions.tsx");
  const experimentHarness = hookHarness("../components/canvas/canvas-interactions.tsx");
  const questionHarness = hookHarness("../components/canvas/questions-form.tsx", { hooks: ["../hooks/question-values.ts"] });
  t.after(() => continuationHarness.unmount());
  t.after(() => experimentHarness.unmount());
  t.after(() => questionHarness.unmount());
  const composer = () => propsOf(renderTutorial(), "TutorialComposer");
  const tabs = () => propsOf(renderTutorial(), "WorkspaceTabs");
  const guide = () => propsOf(renderTutorial(), "TutorialInstruction");
  const gallery = () => propsOf(renderTutorial(), "ExperienceGallery");
  const canvasTree = () => renderGallery(gallery());
  const detailPage = () => findElement(canvasTree(), (node) => node.type?.name === "ExperienceDetail");
  const atlas = () => propsOf(renderTutorial(), "ExplorationAtlas");
  const sidebar = () => propsOf(renderTutorial(), "ConversationWorkspace");
  const submit = () => composer().onSubmit({ preventDefault: quiet });
  const continueGuide = () => buttonWithText(propsOf(renderTutorial(), "WorkspaceHeader").actions, "继续引导").onClick();
  assert.equal(guide().cue.kind, "examples");
  assert.equal(guide().chapter, 1);
  assert.equal(composer().home.canChoose, true);
  propsOf(renderTutorial(), "WorkspaceTabs").onSelect("map");
  root = renderTutorial();
  assert.deepEqual(propsOf(root, "ExplorationAtlas").items, []);
  propsOf(root, "WorkspaceTabs").onFavorites();
  assert.deepEqual(propsOf(renderTutorial(), "FavoritesPanel").entries, []);
  continueGuide();
  assert.equal(guide().cue.kind, "examples");
  tabs().onSelect("map");
  assert.equal(guide().cue.kind, "return");
  tabs().onTutorial();
  assert.equal(guide().cue.kind, "examples");

  for (const script of Object.values(scripts)) {
    const math = script.id === "tutorial-math";
    const riemann = script.id === tutorialRiemannId;
    if (!math) {
      requestCount = requests.length;
      storageCount = storageCalls.length;
      propsOf(root, "WorkspaceTabs").onTutorial();
      propsOf(renderLive(), "TutorialCatalog").onStart();
      entry = renderLive();
      assert.equal(entry.type.name, "TutorialWorkbench");
    }
    const preferenceCount = preferenceWrites.length;
    const alreadyPlayed = playbacks;
    const { submissions: [thoughtTarget, continuationTarget, questionTarget], cards, note, experiment } = tutorialLessonTargets(script);
    const { action: thought, branches } = thoughtTarget;
    assert.equal(guide().cue.kind, "examples");
    submit();
    composer().home.onChoose(script.id);
    await settle();
    assert.equal(guide().cue.kind, "model");
    assert.equal(composer().home.id, script.id);
    assert.equal(composer().home.level, "off");
    submit();
    composer().home.onLevel("high");
    assert.equal(playbacks, alreadyPlayed);
    if (script.id === "tutorial-math") guide().onAcknowledge();
    else composer().home.onAcknowledgeModel();
    assert.equal(guide().cue.kind, "reasoning-trigger");
    composer().home.onLevel("high");
    submit();
    composer().home.onReasoningOpen(true);
    assert.equal(guide().cue.kind, "reasoning-slider");
    composer().home.onLevel("max");
    submit();
    assert.equal(playbacks, alreadyPlayed);
    composer().home.onLevel("high");
    assert.equal(guide().cue.kind, "first-send");
    composer().home.onLevel("low");
    assert.equal(composer().canSend, false);
    composer().home.onLevel("high");
    submit();
    submit();
    await settle();
    assert.equal(playbacks, alreadyPlayed);
    assert.equal(guide().chapter, 2);
    assert.equal(guide().cue.kind, "workspace-split");
    assert.equal(guide().track, script.id);
    assert.ok(gallery().orientSlot);
    assert.ok(sidebar().orientSlot);
    tabs().onSelect("map");
    assert.equal(guide().cue.kind, "return");
    continueGuide();
    assert.equal(guide().cue.kind, "workspace-split");
    assert.equal(playbacks, alreadyPlayed);
    guide().onAcknowledge();
    await settle();
    assert.equal(playbacks, alreadyPlayed + 1);
    assert.equal(guide().chapter, 2);
    assert.deepEqual(guide().cue, { kind: "watch", turn: 1 });
    assert.equal(gallery().orientSlot, undefined);
    assert.equal(sidebar().orientSlot, undefined);
    finishPlayback();
    await settle();

    assert.equal(sidebar().highlightedControl, "collapse-sidebar");
    sidebar().onCollapse();
    const firstCanvasCue = riemann ? "riemann-sources" : "canvas-intro";
    assert.equal(guide().cue.kind, firstCanvasCue);
    assert.equal(gallery().thoughtGuide.allowBranch, undefined);
    assert.equal(gallery().thoughtGuide.highlightBranch, undefined);
    gallery().thoughtGuide.onChoose(branches[0].id);
    assert.equal(guide().cue.kind, firstCanvasCue);
    if (riemann) {
      tabs().onSelect("map");
      continueGuide();
      assert.equal(guide().cue.kind, firstCanvasCue);
    }
    guide().onAcknowledge();
    if (riemann) {
      assert.deepEqual(guide().cue, { kind: "checkpoint", checkpoint: "thought" });
      assert.equal(gallery().thoughtGuide.allowBranch, undefined);
      gallery().thoughtGuide.onChoose(branches[0].id);
      assert.equal(guide().cue.checkpoint, "thought");
      guide().onAcknowledge();
    }
    for (const branch of branches) {
      const prompt = gallery().thoughtGuide;
      assert.equal(prompt.highlightBranch, branch.id);
      prompt.onChoose("wrong-branch");
      gallery().onStage(thought);
      submit();
      assert.equal(guide().cue.branch.id, branch.id);
      gallery().thoughtGuide.onChoose(branch.id);
    }
    assert.equal(guide().cue.kind, "stage");
    gallery().onStage({ ...thought, choices: [] });
    assert.equal(guide().cue.kind, "stage");
    gallery().onStage(thought);
    assert.equal(sidebar().highlightedControl, "expand-sidebar");
    submit();
    assert.equal(playbacks, alreadyPlayed + 1);
    sidebar().onExpand();
    sidebar().onSelect("agent");
    assert.equal(sidebar().highlightedControl, "conversation");
    sidebar().onSelect("conversation");
    assert.equal(composer().canSend, true);
    composer().onRemove(thought.id);
    assert.equal(composer().canSend, false);
    sidebar().onCollapse();
    assert.equal(guide().cue.kind, "stage");
    gallery().onStage(thought);
    propsOf(renderTutorial(), "WorkspaceTabs").onSelect("map");
    assert.equal(guide().cue.kind, "return");
    continueGuide();
    assert.equal(sidebar().highlightedControl, "expand-sidebar");
    sidebar().onExpand();
    submit();
    assert.deepEqual(guide().cue, { kind: "watch", turn: 2 });
    assert.deepEqual(gallery().collection.thoughts.find(({ id }) => id === thought.id).response, { choices: thought.choices });
    assert.deepEqual(gallery().collection.groups, []);
    finishPlayback();
    await settle();

    assert.equal(sidebar().highlightedControl, "collapse-sidebar");
    sidebar().onCollapse();
    assert.equal(guide().cue.kind, "results-intro");
    assert.equal(renderTutorial().props["data-tutorial-card-step"], undefined);
    gallery().navigation.onChange(cards[1].from, "control");
    assert.deepEqual(gallery().navigation.view, {});
    guide().onAcknowledge();
    gallery().navigation.onChange({ groupId: "wrong-group" }, "control");
    assert.deepEqual(gallery().navigation.view, {});
    assert.deepEqual(cards.map(({ action }) => action), math || riemann
      ? ["group", "person", "read-pair", "back-to-people", "back-to-groups"]
      : ["group", "person", "back-to-people", "back-to-groups"]);
    assert.equal(cards[1].name, riemann ? "阿庄" : math ? "阿米" : "阿砚");
    if (riemann) assert.equal(cards[0].name, "一个课题盯了好几年，被同行先发了");
    const { groups, items } = tutorialTurnCanvas(script.turns[1]);
    assert.equal(groups.find(({ id }) => id === cards[1].from.groupId).role, "mirror");
    for (const [i, step] of cards.entries()) {
      const nextView = cards[i + 1]?.from ?? {};
      assert.deepEqual(gallery().navigation.view, step.from);
      if (step.action === "read-pair" || (!math && !riemann && step.action === "back-to-people")) {
        assert.deepEqual(guide().cue, { kind: "checkpoint", checkpoint: "context" });
        assert.equal(detailPage().props.backDisabled, true);
        assert.equal(detailPage().props.onReadPair, undefined);
        gallery().navigation.onChange(nextView);
        assert.deepEqual(gallery().navigation.view, step.from);
        guide().onAcknowledge();
      }
      if ((math || riemann) && step.action === "back-to-people") {
        const early = cards[i - 1].from;
        assert.deepEqual(guide().cue, { kind: "checkpoint", checkpoint: "compare" });
        assert.equal(detailPage().props.backDisabled, true);
        detailPage().props.onReadPair();
        assert.deepEqual(gallery().navigation.view, early);
        assert.deepEqual(guide().cue, { kind: "checkpoint", checkpoint: "compare", early: true });
        tabs().onSelect("map");
        continueGuide();
        assert.deepEqual(gallery().navigation.view, early);
        detailPage().props.onReadPair();
        assert.deepEqual(gallery().navigation.view, step.from);
        detailPage().props.onReadPair();
        assert.equal(detailPage().props.item.id, early.personId);
        const before = readingTransitions.length;
        guide().onAcknowledge();
        assert.deepEqual(gallery().navigation.view, step.from);
        assert.equal(detailPage().props.item.id, step.from.personId);
        assert.deepEqual(readingTransitions.slice(before), [{ page: `person-${step.from.personId}`, movement: { kind: "pair", direction: 1 } }]);
      }
      assert.equal(renderTutorial().props["data-tutorial-card-step"], true);
      assert.equal(gallery().navigation.highlighted, step.to);
      assert.equal(guide().cue.step.action, step.action);
      if (step.action === "person") {
        gallery().navigation.onChange({}, "control");
        gallery().navigation.onChange({ ...step.from, personId: "wrong-person" }, "control");
        assert.deepEqual(gallery().navigation.view, step.from);
      }
      if (step.action === "read-pair") {
        const destination = items.find(({ id }) => id === nextView.personId);
        assert.equal(groups.find(({ id }) => id === destination.groupId).role, "solution");
        const detail = detailPage();
        assert.equal(detail.props.item.source.ref, destination.source.ref);
        assert.equal(detail.props.backDisabled, true);
        detail.props.onBack();
        assert.deepEqual(gallery().navigation.view, step.from);
        const pair = findElement(detail.type(detail.props), (node) => node.props.className === "letter-pair");
        assert.equal(pair.props.disabled, false);
        assert.equal(pair.props["data-tutorial-highlight"], "target");
        assert.equal(pair.props["aria-label"], `继续读后来的经历：${destination.title}`);
        pair.props.onClick();
        assert.deepEqual(gallery().navigation.view, nextView);
      } else {
        gallery().navigation.onChange(nextView, "control");
      }
    }
    assert.equal(guide().cue.kind, "continuation");
    assert.equal(tabs().highlightMap, false);
    const continuation = continuationTarget.action;
    gallery().onStage({ ...continuation, directionId: "wrong-direction" });
    gallery().onStage({ ...continuation, text: "补充" });
    assert.equal(composer().staged.length, 0);
    submit();
    assert.equal(playbacks, alreadyPlayed + 2);
    const continuationProps = propsOf(canvasTree(), "CanvasContinuationCard");
    const rows = continuationHarness.render(() => continuationHarness.exports.CanvasContinuationCard(continuationProps));
    const direction = propsWhere(rows, (node) => node.props["data-tutorial-highlight"] === "target", "Continuation target");
    const otherDirection = propsWhere(rows, (node) => node.type === "button" &&
      node.props.className === "continuation-row" && node.props.disabled, "locked direction");
    otherDirection.onClick();
    assert.equal(composer().staged.length, 0);
    direction.onClick();
    assert.deepEqual(composer().staged[0].action, continuation);
    assert.equal(guide().cue.kind, "expand-sidebar");
    sidebar().onExpand();
    submit();
    submit();
    assert.equal(playbacks, alreadyPlayed + 3);
    assert.deepEqual(guide().cue, { kind: "watch", turn: 3 });
    assert.equal(gallery().collection.continuations.find(({ id }) => id === continuation.id).response.direction.id, continuation.directionId);
    finishPlayback();
    await settle();
    assert.equal(sidebar().highlightedControl, "collapse-sidebar");
    sidebar().onCollapse();

    if (questionTarget) {
      const question = questionTarget.action;
      assert.deepEqual(guide().cue, { kind: "checkpoint", checkpoint: "questions" });
      assert.equal(gallery().questionGuide.option, undefined);
      gallery().onStage(question);
      assert.equal(composer().staged.length, 0);
      guide().onAcknowledge();
      let now = 0;
      let nextTimer = 0;
      const timers = new Map();
      browser.window.setTimeout = (callback, ms) => {
        const key = ++nextTimer;
        timers.set(key, { callback, at: now + ms });
        return key;
      };
      browser.window.clearTimeout = (key) => timers.delete(key);
      const tick = (ms) => {
        now += ms;
        for (const [key, { callback, at }] of timers) {
          if (at <= now) {
            timers.delete(key);
            callback();
          }
        }
      };
      const form = () => {
        const card = findElement(canvasTree(), (node) => node.type?.name === "CanvasQuestionCard");
        const props = propsOf(card.type(card.props), "QuestionsForm");
        return questionHarness.render(() => questionHarness.exports.QuestionsForm(props));
      };
      const choose = (form, option) => {
        const label = findProps(form, (node) => node.type === "label" && node.props.children[1].props.children === option);
        return label.children[0].props;
      };
      assert.equal(sidebar().turnProps.canStage, false);
      for (const [i, choice] of questionTarget.choices.entries()) {
        assert.deepEqual(guide().cue, { kind: "question-choice", ...choice });
        const page = form();
        assert.ok(propsWhere(page, (node) => node.props["aria-label"] === "下一题", "question next arrow").disabled);
        assert.ok(propsWhere(page, (node) => node.type === "textarea" && node.props.disabled, "locked custom answer"));
        gallery().onStage(question);
        assert.equal(composer().staged.length, 0);
        const targetLabel = propsWhere(page, (node) => node.props["data-tutorial-highlight"] === "target", "guided option");
        assert.equal(targetLabel.children[1].props.children, choice.option);
        const item = gallery().collection.questions[0].items.find(({ id }) => id === choice.itemId);
        const wrong = choose(page, item.options.find((option) =>
          !questionTarget.choices.some(({ itemId, option: expected }) => itemId === choice.itemId && expected === option)));
        assert.equal(wrong.disabled, true);
        wrong.onChange({ target: { checked: true } });
        assert.deepEqual(guide().cue, { kind: "question-choice", ...choice });
        choose(page, choice.option).onChange({ target: { checked: true } });
        const next = questionTarget.choices[i + 1];
        if (next && next.itemId !== choice.itemId) {
          tick(269);
          assert.equal(findProps(form(), (node) => node.props["data-tutorial-highlight"] === "target"), undefined);
          tick(1);
          assert.ok(findProps(form(), (node) => node.props.className === "q-pane enter-forward"));
        } else if (choice.option === "只有课本") {
          tabs().onSelect("map");
          assert.equal(guide().cue.kind, "return");
          questionHarness.unmount();
          continueGuide();
          assert.equal(choose(form(), "只有课本").checked, true);
        }
      }
      assert.deepEqual(guide().cue, { kind: "stage", card: "question" });
      const stageButton = propsOf(form(), "QuestionStageButton");
      assert.equal(stageButton.highlighted, true);
      assert.equal(stageButton.disabled, false);
      gallery().onStage({ ...question, answers: { ...question.answers, days: "4–7 天" } });
      assert.equal(composer().staged.length, 0);
      form().props.onSubmit({ preventDefault: quiet });
      assert.deepEqual(composer().staged[0].action, question);
      assert.equal(guide().cue.kind, "expand-sidebar");
      sidebar().onExpand();
      submit();
      assert.deepEqual(guide().cue, { kind: "watch", turn: 4 });
      assert.deepEqual(gallery().collection.questions.find(({ id }) => id === question.id).answers, question.answers);
      finishPlayback();
      await settle();
      sidebar().onCollapse();
      questionHarness.unmount();
      browser.window.setTimeout = quiet;
      browser.window.clearTimeout = quiet;
    }
    assert.equal(playbacks, alreadyPlayed + script.turns.length);
    const notesIntro = { kind: "notes-intro", title: note.title, hasExperiment: riemann };
    assert.deepEqual(guide().cue, notesIntro);
    assert.equal(guide().chapter, 2);
    assert.equal(gallery().tutorialNoteId, note.id);
    assert.equal(propsOf(canvasTree(), "ExperienceNoteCard").tutorialTarget, true);
    const pendingContinuation = propsWhere(canvasTree(), (node) => node.type?.name === "CanvasContinuationCard" &&
      node.props.continuation.response === undefined, "final continuation");
    assert.equal(pendingContinuation.disabled, true);
    assert.equal(composer().canSend, false);
    assert.equal(renderTutorial().props["data-tutorial-card-step"], undefined);
    assert.equal(tabs().highlightMap, false);
    tabs().onSelect("map");
    assert.equal(guide().cue.kind, "return");
    assert.equal(atlas().guide, undefined);
    continueGuide();
    assert.deepEqual(guide().cue, notesIntro);
    if (riemann) {
      propsOf(canvasTree(), "ExperienceNoteCard").onSave();
      await settle();
      tabs().onFavorites();
      const notebook = propsOf(renderTutorial(), "FavoritesPanel");
      assert.deepEqual(notebook.entries.map(({ title }) => title), [note.title]);
      continueGuide();
      assert.deepEqual(guide().cue, notesIntro);
    }
    guide().onAcknowledge();
    if (riemann) {
      assert.equal(guide().cue.kind, "experiment-intro");
      assert.equal(gallery().tutorialExperimentId, experiment.id);
      assert.equal(tabs().highlightMap, false);
      const renderExperiment = () => experimentHarness.render(() => experimentHarness.exports.CanvasExperimentCard(
        propsOf(canvasTree(), "CanvasExperimentCard")));
      const hoursInput = (tree) => propsWhere(tree, (node) => node.type === "input" &&
        node.props["data-tutorial-highlight"] === "target", "highlighted hours slider");
      const baseline = renderToStaticMarkup(renderExperiment());
      assert.match(baseline, /623\.5 小时/);
      hoursInput(renderExperiment()).onChange({ currentTarget: { valueAsNumber: 30 } });
      assert.match(renderToStaticMarkup(renderExperiment()), /467\.6 小时/);
      assert.equal(composer().canSend, false);
      tabs().onSelect("map");
      continueGuide();
      assert.equal(guide().cue.kind, "experiment-intro");
      guide().onAcknowledge();
    }
    assert.equal(guide().cue.kind, "map-entry");
    assert.equal(guide().chapter, 2);
    assert.equal(tabs().highlightMap, true);
    const selectedCanvas = gallery().collection;
    failNextLoad = script.id === "tutorial-math";
    tabs().onSelect("map");
    assert.equal(guide().chapter, 3);
    if (script.id === "tutorial-math") assert.equal(guide().cue.progress.kind, "setup");
    await settle();
    if (script.id === "tutorial-math") {
      assert.equal(guide().cue.failed, true);
      guide().onAcknowledge();
      await settle();
    }
    assert.equal(guide().cue.progress.kind, "move");
    assert.equal(guide().docked, true);

    const companion = tutorialCompanion(script.id);
    assert.deepEqual(atlas().items.map(({ id, atlas }) => [id, atlas.slot]).sort(), [
      ["tutorial-math", 0], riemann ? [tutorialRiemannId, 3] : ["tutorial-passion", 1], [tutorialTimeId, 2],
    ]);
    assert.deepEqual((await atlas().onLoadDetail(script.id)).experiences, selectedCanvas);
    assert.deepEqual((await atlas().onLoadDetail(companion)).experiences, finalCanvas(scripts[companion]));
    assert.equal((await atlas().onLoadDetail(companion)).turnCount, scripts[companion].turns.length);
    assert.equal(atlas().items.find(({ id }) => id === companion).title, scripts[companion].title);
    assert.deepEqual((await atlas().onLoadDetail(tutorialTimeId)).experiences.thoughts[0].response.choices, ["practice"]);

    const layout = hookHarness("../hooks/use-atlas-layout.ts", { hooks: syncFailureHooks });
    const map = () => {
      const { items, memoryLayout, guide } = atlas();
      return layout.render(() => layout.exports.useAtlasLayout("existing", true, items, { memory: memoryLayout, allowMemoryChange: guide?.allowChange }));
    };
    const slotFor = (id) => atlas().items.find((item) => item.id === id).atlas.slot;
    const companionTarget = { kind: "place", id: companion };
    assert.equal(atlas().guide.canMerge(script.id, companionTarget), false);
    assert.equal(map().mergeIntoTarget(script.id, companionTarget), undefined);
    map().movePlace(companion, slotFor(companion), { x: 8, y: 48 });
    assert.equal(guide().cue.progress.kind, "group");
    assert.equal(atlas().guide.canMerge(script.id, companionTarget), true);
    assert.equal(atlas().guide.canMerge(tutorialTimeId, companionTarget), false);
    const folderId = map().mergeIntoTarget(script.id, companionTarget);
    assert.ok(folderId);
    const slot = slotFor(script.id);
    assert.equal(guide().cue.progress.kind, "rename");
    map().renameFolder(folderId, "整理示例");
    assert.equal(guide().cue.progress.kind, "add");
    assert.equal(map().extractToMap(folderId, script.id, { anchorSlot: slot, offset: { x: 0, y: 0 } }), false);
    map().mergeIntoTarget(tutorialTimeId, { kind: "folder", id: folderId });
    assert.equal(guide().cue.progress.kind, "extract");

    atlas().onOpen(companion);
    assert.deepEqual(gallery().collection, finalCanvas(scripts[companion]));
    assert.equal(guide().cue.kind, "return");
    const companionGallery = gallery();
    companionGallery.onReadPerson(companionGallery.collection.items[0].id);
    companionGallery.favorites.onSave(`person:${companionGallery.collection.items[0].id}`);
    await settle();
    propsOf(companionGallery.overviewAction, "FavoriteButton").onToggle();
    await settle();
    tabs().onSelect("map");
    atlas().onOpen(script.id);
    assert.deepEqual(gallery().collection, finalCanvas(script));
    tabs().onFavorites();
    const favorites = propsOf(renderTutorial(), "FavoritesPanel");
    assert.equal(favorites.entries.length, riemann ? 3 : 2);
    const explorationFavorite = favorites.entries.find(({ kind }) => kind === "exploration");
    assert.equal(explorationFavorite?.conversationId, companion);
    const demoPreview = favorites.demoPreview(companion).snapshot;
    assert.equal(demoPreview.experiences.query, finalCanvas(scripts[companion]).query);
    assert.equal(demoPreview.turns.length, scripts[companion].turns.length);
    favorites.onSection("people");
    const viewed = propsOf(renderTutorial(), "FavoritesPanel").people.props;
    assert.deepEqual(viewed.people.filter(({ visit }) => visit.conversationId === companion).map(({ visit }) => visit.cardId),
      [companionGallery.collection.items[0].id]);
    favorites.onOpenExploration(explorationFavorite.conversationId, (message) => assert.fail(message));
    assert.equal(tabs().favorites, false);
    assert.deepEqual(gallery().collection, finalCanvas(scripts[companion]));
    layout.unmount();
    continueGuide();
    assert.equal(guide().cue.progress.kind, "extract");
    assert.equal((await atlas().onLoadDetail(script.id)).turnCount, script.turns.length);
    const { memoryLayout } = atlas();
    const finalLayout = map();
    assert.equal(finalLayout.folders[0].folder.items.length, 3);
    assert.equal(finalLayout.extractToMap(folderId, script.id, { anchorSlot: slot, offset: { x: 0, y: 0 } }), true);
    assert.deepEqual(memoryLayout.current.placements.map(({ conversationId }) => conversationId), [script.id]);
    assert.deepEqual(memoryLayout.current.folders.map(({ id, title, items }) => [id, title, items]),
      [[folderId, "整理示例", [companion, tutorialTimeId]]]);
    assert.deepEqual(requests.slice(requestCount), []);
    assert.deepEqual(storageCalls.slice(storageCount), []);
    assert.equal(guide().cue.progress.kind, "complete");
    assert.equal(tabs().active, "map");
    assert.equal(atlas().guide, undefined);
    await settle();
    assert.equal(renderLive().type.name, "TutorialWorkbench");
    assert.deepEqual(preferenceWrites.slice(preferenceCount), []);
    guide().onAcknowledge();
    assert.deepEqual(preferenceWrites.slice(preferenceCount), []);
    layout.unmount();
    tutorial.unmount();
    root = renderLive();
    assert.equal(propsOf(root, "WorkspaceTabs").active, "start");
    assert.equal(propsOf(root, "ComposerPanel").draft, "");
    assert.deepEqual(propsOf(root, "ComposerPanel").selection, { modelId: "existing-model", reasoningLevel: "low" });
    await settle();
  }

  propsOf(root, "WorkspaceTabs").onFavorites();
  assert.equal(propsOf(renderLive(), "FavoritesPanel").entries[0].title, "已有收藏");
  assert.deepEqual({ history, notebook: existingNotes }, accountBefore);
  live.unmount();

  renderLive();
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").favorites, true);
  propsOf(renderLive(), "WorkspaceTabs").onSelect("start");
  renderLive();
  buttonWithText(invitation().props.actions, "不再提示").onClick();
  assert.equal(storedPreferences.get("pathlab:tutorial:existing"), "opted-out");
  assert.equal(propsOf(renderLive(), "WorkspaceTabs").active, "start");
  live.unmount();

  renderLive();
  root = renderLive();
  assert.equal(propsOf(root, "WorkspaceTabs").active, "start");
  assert.equal(findElement(root, (node) => node.type?.name === "TutorialInvitation"), undefined);
  propsOf(root, "WorkspaceTabs").onTutorial();
  propsOf(renderLive(), "TutorialCatalog").onStart();
  assert.equal(renderLive().type.name, "TutorialWorkbench");
  live.unmount();
});

test("an edge-limited drag and the next folder step work without crypto.randomUUID", (t) => {
  const cryptoProperty = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const randomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
  Object.defineProperty(globalThis, "crypto", { value: { getRandomValues: randomValues }, configurable: true });
  t.after(() => Object.defineProperty(globalThis, "crypto", cryptoProperty));

  const harness = hookHarness("../hooks/use-atlas-layout.ts", { hooks: syncFailureHooks });
  const [first, second] = tutorialTracks;
  const places = tutorialTracks.map(({ id }, slot) => ({ id, atlas: { slot } }));
  const memory = { current: emptyAtlasLayout };
  const changes = [];
  let step = { kind: "move" };
  const atlas = () => harness.render(() => harness.exports.useAtlasLayout("existing", true, places, {
    memory,
    allowMemoryChange(change) {
      const next = applyTutorialAtlasChange(step, first.id, change);
      if (!next) return false;
      changes.push(change);
      step = next;
      return true;
    },
  }));

  atlas().movePlace(first.id, 0, { x: 0, y: 0 });
  assert.deepEqual(step, { kind: "group" });
  const folderId = atlas().mergeIntoTarget(first.id, { kind: "place", id: second.id });
  assert.match(folderId, atlasUuidPattern);
  assert.equal(step.kind, "rename");
  assert.equal(memory.current.folders[0].id, folderId);
  for (const { id } of changes) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  harness.unmount();
});

test("atlas imports saved offsets after history sync using the confirmed slot", async (t) => {
  const migrationKey = "pathlab:atlas-positions-migrated:existing";
  const offsets = new Map([["pathlab:atlas-positions:existing", '{"place:old":{"x":16,"y":20}}']]);
  const events = { addEventListener() {}, removeEventListener() {} };
  for (const [key, value] of Object.entries({ window: events, document: { ...events, visibilityState: "visible" },
    localStorage: { getItem: (key) => offsets.get(key), setItem: (key, value) => offsets.set(key, value) } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const writes = [];
  let local = emptyAtlasLayout;
  const harness = hookHarness("../hooks/use-atlas-layout.ts", { hooks: syncFailureHooks, mocks: {
    "@/lib/client/client-api": { api: async (_path, change, method) => {
      if (method === "POST") writes.push(change);
      return { version: writes.length, folders: [], placements: writes };
    } },
    "@/lib/client/local-history": { emptyAtlasLayout, changeLocalAtlasLayout: async (_account, change) => (local = change(local)) },
  } });
  const cached = [{ id: "old", atlas: { slot: 0 }, temporaryAtlasSlot: true }];
  const confirmed = [{ id: "old", atlas: { slot: 4 } }];
  const map = (connected, historyReady, places = cached) => harness.render(() =>
    harness.exports.useAtlasLayout("existing", connected, places, { historyReady }));

  try {
    await map(false, false).refresh();
    assert.equal(map(false, false).standalone.length, 1);
    assert.deepEqual(local.pending, []);
    await map(true, false).refresh();
    assert.deepEqual(writes, []);
    assert.equal(offsets.has(migrationKey), false);
    await map(true, true, confirmed).refresh();
    assert.deepEqual(writes.map(({ conversationId, anchorSlot, offset }) => [conversationId, anchorSlot, offset]), [["old", 4, { x: 16, y: 20 }]]);
    assert.equal(offsets.get(migrationKey), "1");
  } finally {
    harness.unmount();
  }
});

test("live atlas keeps the latest placement visible through writes and only reports sustained sync failure", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const events = { addEventListener() {}, removeEventListener() {} };
  for (const [key, value] of Object.entries({ window: events, document: { ...events, visibilityState: "visible" } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const firstWrite = Promise.withResolvers();
  const nextWrite = Promise.withResolvers();
  const enteredNextWrite = Promise.withResolvers();
  const waitForTasks = () => new Promise(setImmediate);
  const places = [{ id: "place", atlas: { slot: 0 } }];
  let snapshot = { version: 1, folders: [], placements: [] };
  let local = { ...snapshot, pending: [] };
  let failures = 0;
  let failing = false;
  const writes = [];
  const harness = hookHarness("../hooks/use-atlas-layout.ts", {
    hooks: syncFailureHooks,
    mocks: {
      "@/lib/client/client-api": { ...clientApi, async api(_path, change, method) {
        if (method === "POST") {
          if (failing) {
            failures += 1;
            throw new clientApi.ApiRequestError(503, "test_unavailable", "Fixture: temporary failure");
          }
          snapshot = { ...snapshot, version: snapshot.version + 1, placements: [change] };
        }
        return snapshot;
      } },
      "@/lib/client/local-history": { emptyAtlasLayout, async changeLocalAtlasLayout(_account, edit) {
        const gate = writes.shift();
        if (gate === nextWrite) enteredNextWrite.resolve();
        if (gate) await gate.promise;
        return local = edit(local);
      } },
    },
  });
  const map = () => harness.render(() => harness.exports.useAtlasLayout("account", true, places));
  const first = { x: 10, y: 10 };
  const latest = { x: 20, y: 25 };
  try {
    await map().refresh();
    writes.push(firstWrite, nextWrite);
    failing = true;
    map().movePlace("place", 0, first);
    map().movePlace("place", 0, latest);
    assert.deepEqual(map().standalone[0].offset, latest);
    firstWrite.resolve();
    await enteredNextWrite.promise;
    assert.deepEqual(local.pending[0].offset, first);
    assert.deepEqual(map().standalone[0].offset, latest);
    nextWrite.resolve();
    await waitForTasks();
    assert.equal(map().notice, "");

    t.mock.timers.tick(10_000);
    await waitForTasks();
    assert.ok(failures >= 2);
    t.mock.timers.tick(19_999);
    await waitForTasks();
    assert.equal(map().notice, "");
    t.mock.timers.tick(1);
    assert.match(map().notice, /稍后会再同步/);
    assert.deepEqual(map().standalone[0].offset, latest);

    failing = false;
    t.mock.timers.tick(10_000);
    await waitForTasks();
    assert.equal(map().notice, "");
    assert.deepEqual(map().standalone[0].offset, latest);
    assert.deepEqual(local.pending, []);
  } finally {
    harness.unmount();
  }
});

test("tutorial map and favorites keep edits in memory and reopen with a clean sandbox", async (t) => {
  const access = [];
  const localStorage = new Map([
    ["pathlab:atlas-positions:existing", '{"place:real":{"x":16,"y":20}}'],
  ]);
  const savedStorage = new Map(localStorage);
  const browser = {
    localStorage: {
      getItem(key) { access.push(key); return localStorage.get(key); },
      setItem(key, value) { access.push(key); localStorage.set(key, value); },
    },
    indexedDB: { open() { access.push("IndexedDB"); throw new Error("unexpected storage access"); } },
    fetch(...args) { access.push(String(args[0])); throw new Error("unexpected network access"); },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const atlas = hookHarness("../hooks/use-atlas-layout.ts", { hooks: syncFailureHooks });
  const notebook = hookHarness("../hooks/use-favorites.ts", { hooks: syncFailureHooks });
  let places = [];
  let memory = { current: emptyAtlasLayout };
  const map = () => atlas.render(() => atlas.exports.useAtlasLayout("existing", true, places, { memory }));
  const notes = () => notebook.render(() => notebook.exports.useFavorites("existing", true, true, { ephemeral: true }));
  assert.deepEqual(map().standalone, []);
  assert.deepEqual(map().folders, []);
  assert.deepEqual(notes().entries, []);
  places = tutorialTracks.map(({ id }, slot) => ({ id, atlas: { slot } }));
  const [first, second] = places;
  map().movePlace(first.id, 0, { x: 4, y: 12 });
  assert.deepEqual(map().standalone[0].offset, { x: 4, y: 12 });
  const folder = map().mergeIntoTarget(second.id, { kind: "place", id: first.id });
  map().renameFolder(folder, "临时文件夹");
  atlas.unmount();
  assert.equal(map().folders[0].folder.title, "临时文件夹");
  assert.equal(map().folders[0].items.length, 2);
  await map().refresh();

  const capture = { conversationId: first.id, target: "person:example", title: "一段观察", exploration: "示例" };
  assert.ok(await notes().add({ ...capture, kind: "person", text: "一张卡片" }));
  assert.ok(await notes().add({ ...capture, kind: "quote", text: "一段摘录" }));
  assert.equal(await notes().add({ ...capture, kind: "quote", text: "一段摘录" }), undefined);
  assert.deepEqual(notes().entries.map(({ kind }) => kind).sort(), ["person", "quote"]);
  await notes().refresh();

  atlas.unmount();
  notebook.unmount();
  memory = { current: emptyAtlasLayout };
  places = [];
  assert.deepEqual(map().folders, []);
  assert.deepEqual(notes().entries, []);
  assert.deepEqual(emptyFavorites.entries, []);
  assert.deepEqual(access, []);
  assert.deepEqual(localStorage, savedStorage);
});

test("only a first visit to a person adds to the workbench studio", async (t) => {
  const quiet = () => {};
  const browser = {
    window: { setInterval: quiet, clearInterval: quiet, addEventListener: quiet, removeEventListener: quiet },
    document: { visibilityState: "hidden", addEventListener: quiet, removeEventListener: quiet },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const existing = { conversationId: "exploration", personKey: "existing", cardId: "old", viewedAt: 1 };
  let saved = { visits: [existing], pending: [] };
  const harness = hookHarness("../hooks/use-viewed-people.ts", { hooks: syncFailureHooks, mocks: {
    "@/lib/client/local-history": { ...localHistory, async changeLocalVisits(_account, change) { return saved = change(saved); } },
  } });
  try {
    const { record } = harness.render(() => harness.exports.useViewedPeople("account", false, false, {}));
    const person = { visit: existing, title: "探索", branchId: "original", cards: [] };
    assert.equal(await record(person, "existing-second-card"), false);
    const newcomer = { ...person, visit: { ...existing, personKey: "newcomer" } };
    const anotherBranch = { ...newcomer, branchId: "other-branch" };
    assert.deepEqual(await Promise.all([
      record(newcomer, "first-card", 2),
      record(anotherBranch, "second-card", 3),
    ]), [true, false]);
    assert.equal(saved.pending.find(({ personKey }) => personKey === "newcomer").cardId, "second-card");
  } finally {
    harness.unmount();
  }
});

test("the consultation only signals a studio update after the saved turn ends", async (t) => {
  let request;
  let saved = 0;
  let quotaRefreshes = 0;
  const harness = hookHarness("../components/favorites/consultation-dialog.tsx", { mocks: {
    "@/lib/client/client-api": {
      ...clientApi,
      async api() { return { turns: [] }; },
      readAgentTurnResult(_path, _body, _account, { onEvent, signal }) {
        return new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
          request.resolve((event) => { if (onEvent(event)) resolve(event); });
        });
      },
    },
  } });
  t.after(() => harness.unmount());
  const props = {
    target: { conversationId: "exploration", branchId: "original", cardId: "person" },
    sourceUrl: "https://www.zhihu.com/question/1/answer/2",
    open: true, connected: true, accountId: "account", modelCatalog: { models: [tutorialModel] },
    onClose() {}, onTurnSaved() { saved++; }, onModelUse() { quotaRefreshes++; },
  };
  const render = () => harness.render(() => harness.exports.ConsultationDialog(props));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const send = (text) => {
    request = Promise.withResolvers();
    propsOf(render(), "AgentWorkspace").composerProps.onSubmitAnswers(text, []);
    return request.promise;
  };
  render();
  await settle();
  assert.equal(saved, 0);

  const fail = await send("第一次请教");
  fail({ type: "consultation.draft", body: "暂存的信稿" });
  assert.equal(saved, 0);
  fail({ type: "run.error", error: { code: "test_failure", message: "保存失败" } });
  await settle();
  assert.equal(saved, 0);
  assert.equal(quotaRefreshes, 1);

  const finish = await send("再请教一次");
  finish({ type: "run.end", elapsedMs: 1 });
  await settle();
  assert.equal(saved, 1);
  assert.equal(quotaRefreshes, 2);

  await send("取消这轮请教");
  propsOf(render(), "ShareDialog").onClose();
  await settle();
  assert.equal(saved, 1);
  assert.equal(quotaRefreshes, 3);
});

test("live favorites retain an undo queued during a duplicate save and use conditional reads", async (t) => {
  const quiet = () => {};
  const browser = {
    window: { setInterval: quiet, clearInterval: quiet, addEventListener: quiet, removeEventListener: quiet },
    document: { visibilityState: "hidden", addEventListener: quiet, removeEventListener: quiet },
  };
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const capture = { conversationId: "exploration", target: "note:example", title: "一段整理", exploration: "示例", kind: "note", text: "", body: "正文" };
  const canonical = { ...capture, id: "canonical", createdAt: 1 };
  const posted = Promise.withResolvers();
  const acknowledge = Promise.withResolvers();
  const requests = [];
  let cached = { ...emptyFavorites, version: 0 };
  let version = 1;
  const harness = hookHarness("../hooks/use-favorites.ts", { hooks: syncFailureHooks, mocks: {
    "@/lib/client/local-history": { ...localHistory, async changeLocalFavorites(_account, change) {
      return cached = change(cached);
    } },
    "@/lib/client/client-api": { ...clientApi, async api(path, body, method) {
      requests.push([method, path, body?.id]);
      if (method === "POST") {
        posted.resolve(body.id);
        return acknowledge.promise;
      }
      if (method === "DELETE") {
        assert.equal(body.id, canonical.id);
        version = 2;
        return { ok: true };
      }
      if (path === `/api/favorites?version=${version}`) return { version, unchanged: true };
      return { version, entries: version === 1 ? [canonical] : [] };
    } },
  } });
  const render = (connected) => harness.render(() => harness.exports.useFavorites("account", connected, true));
  await render(false).refresh();
  const added = await render(false).add(capture);
  await render(false).refresh();
  const sync = render(true).refresh();
  assert.equal(await posted.promise, added.id);
  await render(true).remove(added.id);
  assert.deepEqual(render(true).entries, []);
  acknowledge.resolve({ ok: true, id: canonical.id });
  await sync;
  assert.deepEqual(render(true).entries, []);
  assert.deepEqual(cached.pending, []);
  const previous = cached;
  await render(true).refresh();
  assert.equal(cached, previous);
  assert.deepEqual(requests, [
    ["POST", "/api/favorites", added.id], ["GET", "/api/favorites?version=0", undefined],
    ["DELETE", "/api/favorites", canonical.id], ["GET", "/api/favorites?version=1", undefined],
    ["GET", "/api/favorites?version=2", undefined],
  ]);
  harness.unmount();
});

test("group filing reveals saved portraits when animationend is missing", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const group = hookHarness("../components/experiences/experience-cards.tsx");
  const items = ["first", "second"].map((id) => ({ id, title: id, source: { ref: id } }));
  const draftPeople = items.map(({ id }, index) => ({ index, sourceRef: id, nickname: id, complete: true }));
  const props = { group: { id: "group", title: "考前刷题" }, items, draftPeople, position: 0, onOpen() {} };
  const render = () => renderToStaticMarkup(group.render(() => group.exports.GroupCard(props)));
  assert.match(render(), /class="group-card-count">0 位/);
  t.mock.timers.tick(610);
  assert.match(render(), /class="group-card-count"[^>]*>1 位/);
  t.mock.timers.tick(610);
  const final = render();
  assert.match(final, /class="group-card-count"[^>]*>2 位/);
  assert.equal((final.match(/class="group-card-portrait"/g) ?? []).length, 2);
  assert.doesNotMatch(final, /group-draft-pocket-tab/);
  group.unmount();
});

test("studio preloads the group chat index, reuses it on entry, and keeps room writes ahead of stale reads", async (t) => {
  const requests = [];
  const catalog = { models: [] };
  const firstRoom = { id: "first", members: [], ready: false, count: 0 };
  const harness = hookHarness("../hooks/use-group-chat-index.ts", { mocks: {
    "@/lib/client/client-api": { api(path, _body, method, account, { signal }) {
      assert.equal(path, "/api/group-chat");
      assert.equal(method, "GET");
      const request = Promise.withResolvers();
      requests.push({ account, signal, ...request });
      return request.promise;
    } },
  } });
  t.after(harness.unmount);
  const view = (open, visible, account = "first-account") =>
    harness.render(() => harness.exports.useGroupChatIndex(account, true, open, visible));

  view(false, false);
  assert.equal(requests.length, 0);
  view(true, false);
  assert.equal(requests.length, 1);
  assert.equal(view(true, true).index, undefined);
  assert.equal(requests.length, 1);
  requests[0].resolve({ catalog, rooms: [firstRoom] });
  await requests[0].promise;
  view(true, false);
  assert.deepEqual(view(true, true).index.rooms, [firstRoom]);
  assert.equal(requests.length, 1);

  const { refresh, updateRooms } = view(true, true);
  const refreshPending = refresh();
  updateRooms((rooms) => rooms.filter(({ id }) => id !== firstRoom.id));
  assert.equal(requests[1].signal.aborted, true);
  requests[1].resolve({ catalog, rooms: [firstRoom] });
  await refreshPending;
  assert.deepEqual(view(true, true).index.rooms, []);

  const retry = refresh();
  requests[2].reject(new Error("服务暂不可用"));
  await retry;
  assert.equal(view(true, true).error, "服务暂不可用");
  assert.deepEqual(view(true, true).index.rooms, []);

  assert.equal(view(true, true, "second-account").index, undefined);
  assert.equal(view(true, true, "second-account").error, undefined);
  assert.equal(requests[3].account, "second-account");
});

test("opening another saved group cancels the earlier read and retry targets the failed group", async (t) => {
  const requests = [];
  const members = ["阿甲", "阿乙"].map((name, index) => ({ id: String(index), name, identity: "已整理" }));
  const rooms = ["first", "second"].map((id) => ({ id, members, ready: true, count: 0 }));
  const harness = hookHarness("../components/favorites/group-chat.tsx", { mocks: {
    "@/lib/client/client-api": { api(path, _body, method, _account, { signal }) {
      assert.equal(method, "GET");
      const request = Promise.withResolvers();
      requests.push({ id: new URLSearchParams(path.split("?")[1]).get("id"), signal, ...request });
      return request.promise;
    } },
  } });
  t.after(harness.unmount);
  const view = () => harness.render(() => harness.exports.GroupChat({
    accountId: "acct", connected: true, people: [], loadingPeople: false, peopleError: "", onRefreshPeople() {},
    indexState: { index: { rooms, catalog: { models: [] } }, refresh() {}, updateRooms() {} },
  }));
  const picker = () => propsOf(view(), "GroupChatPicker");
  picker().onOpen("first");
  assert.equal(picker().openingRoomId, "first");
  assert.equal(picker().busy, false);
  picker().onOpen("second");
  assert.equal(picker().openingRoomId, "second");
  assert.equal(requests[0].signal.aborted, true);
  requests[0].resolve({ ...rooms[0], attempts: [], revision: 1 });
  await requests[0].promise;
  assert.equal(picker().openingRoomId, "second");

  requests[1].reject(new Error("暂时读不到消息"));
  await requests[1].promise.catch(() => {});
  assert.equal(picker().openingRoomId, undefined);
  buttonWithText(view(), "重试").onClick();
  assert.deepEqual(requests.map(({ id }) => id), ["first", "second", "second"]);
  requests[2].resolve({ ...rooms[1], attempts: [], revision: 1 });
  await requests[2].promise;
  assert.equal(propsOf(view(), "GroupChatRoomView").room.id, "second");
});

test("useConsultations loads, coalesces refreshes, surfaces errors, and filters deleted conversations", async () => {
  const firstFetch = Promise.withResolvers();
  const requests = [];
  let failing = false;
  let items = [
    { target: { conversationId: "conv-1", branchId: "original", cardId: "p-1" }, exploration: "探索一", personName: "阿甲", experienceTitle: "经历一", author: "作者甲", turnCount: 1, submittedAt: 200, draftPreview: "草稿一" },
    { target: { conversationId: "conv-deleted", branchId: "original", cardId: "p-2" }, exploration: "探索二", personName: "阿乙", experienceTitle: "经历二", author: "作者乙", turnCount: 1, submittedAt: 100, draftPreview: "草稿二" },
  ];
  const deleted = { current: new Set(["conv-deleted"]) };
  const suspended = { current: false };
  const harness = hookHarness("../hooks/use-consultations.ts", {
    mocks: {
      "@/lib/client/client-api": {
        ...clientApi,
        async api(path, _body, method, account) {
          requests.push([method, path, account]);
          if (requests.length === 1) return firstFetch.promise;
          if (failing) throw new clientApi.ApiRequestError(503, "unavailable", "offline");
          return { items };
        },
      },
    },
  });
  try {
    const view = (account = "acct-1", connected = true, active = true, ephemeral = false) =>
      harness.render(() => harness.exports.useConsultations(account, connected, active, { ephemeral, suspended, deleted }));

    // Does not fetch while inactive or ephemeral
    assert.deepEqual(view("acct-1", true, false, false).items, []);
    assert.deepEqual(view("acct-1", true, true, true).items, []);
    assert.equal(requests.length, 0);

    // Hover/focus and entering the tab share the first request.
    view("acct-1", true, false, false).preload();
    assert.equal(view("acct-1", true, true, false).loading, true);
    assert.equal(requests.length, 1);
    assert.equal(view("acct-1", true, true, false).loading, true);
    const secondRefresh = view("acct-1", true, true, false).refresh();
    firstFetch.resolve({ items: [items[0]] });
    await secondRefresh;
    assert.equal(requests.length, 2);
    assert.deepEqual(view().items.map((item) => item.personName), ["阿甲"]);
    assert.equal(view().error, "");
    view("acct-1", true, false, false);
    assert.equal(view().loading, false);
    assert.equal(requests.length, 2);

    // Error sets localized notice
    failing = true;
    await view().refresh();
    assert.match(view().error, /写信记录暂未读取/);

    // Account switch triggers [accountId] effect to clear cached items and error
    view("acct-2", false, false, false);
    assert.deepEqual(view("acct-2", false, false, false).items, []);
    assert.equal(view("acct-2", false, false, false).error, "");
  } finally {
    harness.unmount();
  }
});

test("FavoriteSelection offers excerpt saving and conversation quoting for a person selection", async (t) => {
  const listeners = new Map();
  let pointerTimer;
  const selectionText = "每周拿出五小时去试完全没用但好奇的事";
  const range = {
    getClientRects: () => [{ left: 40, top: 80, right: 240, bottom: 100, width: 200, height: 20 }],
  };
  const targetElement = {
    dataset: { favoriteQuote: "person:card-1" },
    closest: (selector) => (selector === "[data-favorite-quote]" ? targetElement : null),
  };
  const fakeWindow = {
    innerWidth: 1024,
    innerHeight: 768,
    setTimeout(fn) { pointerTimer = fn; return 1; },
    clearTimeout() {},
    addEventListener(type, fn) { listeners.set(`w:${type}`, fn); },
    removeEventListener() {},
    getSelection: () => ({
      isCollapsed: false,
      rangeCount: 1,
      anchorNode: targetElement,
      focusNode: targetElement,
      toString: () => selectionText,
      getRangeAt: () => range,
      removeAllRanges() {},
    }),
  };
  const fakeDocument = {
    activeElement: null,
    body: {},
    addEventListener(type, fn) { listeners.set(`d:${type}`, fn); },
    removeEventListener() {},
  };
  const browser = {
    window: fakeWindow,
    document: fakeDocument,
    Element: class FakeElement {},
    Node: class FakeNode {},
    HTMLTextAreaElement: class FakeTextArea {},
    HTMLElement: class FakeHtmlElement {},
    FormData: class FakeFormData {
      constructor(form) { this.comment = form.comment; }
      get() { return this.comment; }
    },
  };
  Object.setPrototypeOf(targetElement, browser.Element.prototype);
  for (const [key, value] of Object.entries(browser)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const harness = hookHarness("../components/favorites/favorite-selection.tsx", {
    mocks: { "react-dom": { createPortal: (node) => node } },
  });
  try {
    const saved = [];
    const quoted = [];
    const render = () => harness.render(() => harness.exports.FavoriteSelection({
      onSave: (target, text) => saved.push({ target, text }),
      canQuote: () => true,
      onQuote: (target, text, comment) => quoted.push({ target, text, comment }),
    }));

    const select = () => {
      listeners.get("d:selectionchange")();
      pointerTimer();
    };
    const button = (label) => propsWhere(render(), ({ type, props }) =>
      type === "button" && renderToStaticMarkup(props.children).includes(label), label);
    render();
    select();
    const menuHtml = renderToStaticMarkup(render());
    assert.match(menuHtml, /收藏摘录[\s\S]*?引用到对话/);
    assert.doesNotMatch(menuHtml, /引用写信/);

    button("收藏摘录").onClick();
    assert.deepEqual(saved, [{ target: "person:card-1", text: selectionText }]);

    select();
    button("引用到对话").onClick();
    const form = propsOf(render(), "QuoteCommentForm");
    form.onAdd("想请教那周你是怎么坚持下来的");
    assert.deepEqual(quoted, [{
      target: "person:card-1",
      text: selectionText,
      comment: "想请教那周你是怎么坚持下来的",
    }]);
  } finally {
    harness.unmount();
  }
});
