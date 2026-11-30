import {
  continuationResponseText, formatQuestionAnswer, isQuestionAnswered, isQuestionGroup, questionCardTitle,
} from "@/lib/canvas-interactions";
import { experienceAvatar, experienceName, type ExperienceCollection } from "@/lib/experiences";
import { notebookQuoteLimit, type NotebookCardFace, type NotebookTarget } from "@/lib/notebook";

export type NotebookCardAttributes = {
  "data-notebook-card": NotebookTarget;
  "data-notebook-saved"?: true;
  tabIndex?: number;
};

const paperTones = [0, 1, 2] as const;
const details = (labels: readonly string[]) => labels.map((label) => label.trim().slice(0, 180)).filter(Boolean).slice(0, 4);

function noteSummary(markdown: string) {
  let summary = "";
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(?:```|~~~)/.test(line) || /^[|:\s-]+$/.test(line)) continue;
    const plain = line
      .replace(/^(?:#{1,6}|>+|[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
      .replace(/(!?)\[([^\[\]]{1,240})\]\((?:\\.|[^)\\]){0,2048}\)/g, (_, image: string, label: string) => image ? "" : label)
      .replace(/(\*{1,3}|_{1,3}|~{1,2}|`{1,3})(?=\S)(.{1,240}?)\1/g, "$2")
      .replace(/[\s|]+/g, " ").trim();
    if (plain) summary += (summary ? " " : "") + plain;
    if (summary.length >= notebookQuoteLimit) break;
  }
  return summary.slice(0, notebookQuoteLimit);
}

export type NotebookArrival = { id: string; origin: DOMRect };

export function notebookCardContent(collection: ExperienceCollection | undefined, target: NotebookTarget): {
  title: string; text: string; face?: NotebookCardFace;
} | undefined {
  if (!collection) return;
  const id = target.slice(target.indexOf(":") + 1);
  if (target.startsWith("person:")) {
    const person = collection.items.find((item) => item.id === id);
    if (person) {
      const index = collection.items.filter((item) => item.groupId === person.groupId).indexOf(person);
      return { title: person.title, text: person.summary, face: {
        paper: paperTones[index % 3],
        portraits: [experienceAvatar(person.source.ref, person.gender)],
        name: experienceName(person).trim().slice(0, 120) || undefined,
        label: person.personLabel?.trim().slice(0, 180) || undefined,
        details: details(person.tags ?? []).slice(0, 3),
      } };
    }
  } else if (target.startsWith("path:")) {
    const index = collection.groups.findIndex((item) => item.id === id);
    const group = collection.groups[index];
    if (group) {
      const people = collection.items.filter((item) => item.groupId === id);
      return { title: group.title, text: people.map(experienceName).join("、"), face: {
        paper: paperTones[index % 3], count: people.length,
        portraits: people.slice(0, 3).map((item) => experienceAvatar(item.source.ref, item.gender)),
      } };
    }
  } else if (target.startsWith("thought:")) {
    const thought = collection.thoughts?.find((item) => item.id === id);
    if (thought) return { title: thought.title, text: thought.intro, face: { details: details(thought.branches.map(({ label }) => label)) } };
  } else if (target.startsWith("experiment:")) {
    const experiment = collection.experiments?.find((item) => item.id === id);
    if (experiment) return { title: experiment.title, text: experiment.description ?? "",
      face: { details: details(experiment.outputs.map(({ label }) => label)) } };
  } else if (target.startsWith("question:")) {
    const question = collection.questions?.find((item) => item.id === id);
    if (question) {
      if (isQuestionGroup(question)) {
        const answersText = question.items.flatMap((item) => {
          const answer = question.answers?.[item.id];
          return answer !== undefined ? [`${item.question}：${formatQuestionAnswer(answer)}`] : [];
        }).join("；");
        const subQuestions = question.items.map((item) => item.question);
        return {
          title: questionCardTitle(question),
          text: answersText || subQuestions.join("、"),
          face: { details: isQuestionAnswered(question) ? [] : details(subQuestions) },
        };
      }
      const options = question.type === "text" ? [] : question.options;
      return { title: question.question, text: formatQuestionAnswer(question.answer) || options.join("、"),
        face: { details: question.answer === undefined ? details(options) : [] } };
    }
  } else if (target.startsWith("note:")) {
    const note = collection.notes?.find((item) => item.id === id);
    if (note) return { title: note.title, text: noteSummary(note.content) };
  } else if (target.startsWith("continuation:")) {
    const card = collection.continuations?.find((item) => item.id === id);
    if (card) {
      const labels = card.directions?.map(({ label }) => label) ?? [];
      const response = card.response && continuationResponseText(card.response);
      return { title: card.invitation, text: response === card.invitation ? "" : response ?? labels.join("、"),
        ...(card.response === undefined && labels.length > 0 && { face: { details: details(labels) } }) };
    }
  }
}

export function revealNotebookSource(source: HTMLElement, text?: string) {
  const focusableSelector = "button, [tabindex]";
  const match = text && [...source.querySelectorAll<HTMLElement>("p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, th, td")]
    .find((element) => element.textContent.trim().includes(text));
  const target = match || source;
  const focusable = target.matches(focusableSelector) ? target
    : source.matches(focusableSelector) ? source : target.querySelector<HTMLElement>("h1[tabindex], h2[tabindex], button");
  focusable?.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center", behavior: "instant" });
  target.classList.remove("notebook-source-return");
  void target.offsetWidth;
  target.classList.add("notebook-source-return");
  window.setTimeout(() => target.classList.remove("notebook-source-return"), 1800);
}

export function animateNotebookCard(origin: DOMRect, landing: HTMLElement | null, title: string) {
  if (!landing?.getClientRects().length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const destination = landing.getBoundingClientRect();
  const x = Math.max(14, Math.min(window.innerWidth - 134, origin.left + origin.width / 2 - 66));
  const y = Math.max(54, Math.min(window.innerHeight - 53, origin.top + origin.height / 2 - 17));
  const dx = destination.left + destination.width / 2 - 66 - x;
  const dy = destination.top + Math.min(destination.height / 2, 45) - 17 - y;
  const slip = document.createElement("span");
  slip.className = "notebook-flying-card";
  slip.setAttribute("aria-hidden", "true");
  slip.textContent = title;
  slip.style.left = `${x}px`;
  slip.style.top = `${y}px`;
  document.body.append(slip);
  const flight = slip.animate([
    { opacity: 0, transform: "translate(0, 4px) rotate(-4deg) scale(.9)" },
    { opacity: 1, transform: "translate(0, 0) rotate(-4deg)", offset: .18 },
    { opacity: 1, transform: `translate(${dx * .76}px, ${dy * .76 - 16}px) rotate(3deg)`, offset: .78 },
    { opacity: 0, transform: `translate(${dx}px, ${dy}px) rotate(0) scale(.72)` },
  ], { duration: 390, easing: "cubic-bezier(.21,.68,.29,1)" });
  void flight.finished.then(() => {
    if (landing.isConnected) landing.animate([{ filter: "brightness(1.09)" }, { filter: "none" }], 240);
  }).catch(() => {}).finally(() => slip.remove());
}
