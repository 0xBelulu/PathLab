import { formatQuestionResponse, type AgentQuestionResponse } from "@/lib/agent-questions";
import { consultationOpeningMessage, type ConsultationQuote } from "@/lib/consultation";
import { experiencePersonKey } from "@/lib/experiences";
import type { ViewedPerson } from "@/lib/revisit";
import { loadTutorialTrack, tutorialRiemannId, type TutorialTrackScript } from "@/lib/client/tutorial";
import { consultationTutorialRounds, type RecordedConsultationRound } from "./tutorial-scripts/consultation";

export { consultationTutorialRounds };
export const consultationTutorialQuote = consultationTutorialRounds[2].quote!;
export const consultationTutorialAuthor = "钟无艳";

export async function loadConsultationTutorialScene(): Promise<{ person: ViewedPerson; script: TutorialTrackScript }> {
  const script = await loadTutorialTrack(tutorialRiemannId);
  for (const turn of script.turns) {
    for (const { event } of turn.frames) {
      if (event.type !== "experiences.update") continue;
      const item = event.experiences.items.find((card) => card.source.author === consultationTutorialAuthor &&
        card.title === "几乎一模一样的文章，在最动摇的时候发出来");
      if (!item) continue;
      const role = event.experiences.groups.find(({ id }) => id === item.groupId)?.role ?? "general";
      return { script, person: { title: script.title, branchId: "original", cards: [{ item: { ...item, nickname: consultationTutorialAuthor }, role }],
        visit: { conversationId: script.id, cardId: item.id,
          personKey: experiencePersonKey(item.source.ref, item.personRef), viewedAt: Date.now() } } };
    }
  }
  throw new Error("未能读取演示经历。");
}

export function matchesConsultationQuote(quote: ConsultationQuote) {
  return quote.source === "draft" && quote.start === consultationTutorialQuote.start && quote.text === consultationTutorialQuote.text;
}

export function matchesConsultationTutorialRound(round: RecordedConsultationRound | undefined, response: AgentQuestionResponse, quotes: ConsultationQuote[]) {
  if (!round) return false;
  if (round.response.text === consultationOpeningMessage && !formatQuestionResponse(response) && quotes.length > 0 &&
      quotes.every(({ source }) => source.startsWith("person:"))) return true;
  if (formatQuestionResponse(round.response) !== formatQuestionResponse(response)) return false;
  if (!round.quote) return quotes.length === 0;
  return quotes.length === 1 && matchesConsultationQuote(quotes[0]) && quotes[0].comment === round.quote.comment;
}
