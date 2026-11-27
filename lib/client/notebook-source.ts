import { experienceName, type ExperienceCollection } from "@/lib/experiences";
import type { NotebookTarget } from "@/lib/notebook";

export type NotebookCardAttributes = {
  "data-notebook-card": NotebookTarget;
  "data-notebook-saved"?: true;
  tabIndex?: number;
};

export function notebookCardContent(collection: ExperienceCollection | undefined, target: NotebookTarget) {
  const id = target.slice(target.indexOf(":") + 1);
  if (target.startsWith("person:")) {
    const person = collection?.items.find((item) => item.id === id);
    if (person) return { title: person.title, text: person.summary };
  } else if (target.startsWith("path:")) {
    const group = collection?.groups.find((item) => item.id === id);
    if (group) return { title: group.title, text: collection?.items.filter((item) => item.groupId === id).map(experienceName).join("、") ?? "" };
  } else if (target.startsWith("thought:")) {
    const thought = collection?.thoughts?.find((item) => item.id === id);
    if (thought) return { title: thought.title, text: thought.intro };
  } else if (target.startsWith("experiment:")) {
    const experiment = collection?.experiments?.find((item) => item.id === id);
    if (experiment) return { title: experiment.title, text: experiment.description ?? "" };
  } else if (target.startsWith("question:")) {
    const question = collection?.questions?.find((item) => item.id === id);
    if (question) return { title: question.question, text: question.type === "text" ? "" : question.options.join("、") };
  } else if (target.startsWith("continuation:")) {
    const card = collection?.continuations?.find((item) => item.id === id);
    if (card) return { title: card.invitation, text: "" };
  }
}

export function revealNotebookSource(source: HTMLElement, text?: string) {
  const match = text && [...source.querySelectorAll<HTMLElement>("p, li, blockquote, pre, h1, h2, h3, td")]
    .find((element) => element.textContent.trim().includes(text));
  const target = match || source;
  const focusable = target.matches("button, [tabindex]") ? target : target.querySelector<HTMLElement>("h1[tabindex], h2[tabindex], button");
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
  const dy = destination.top - y;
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
    if (landing.isConnected) landing.animate([{ opacity: 1, transform: "scaleX(.84)" }, { opacity: 0, transform: "scaleX(1)" }], 240);
  }).catch(() => {}).finally(() => slip.remove());
}
