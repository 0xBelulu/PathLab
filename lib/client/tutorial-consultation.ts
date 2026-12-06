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

export type ConsultationTutorialStep =
  | "send"
  | "reply"
  | "question"
  | "select"
  | "quote"
  | "comment"
  | "earlier"
  | "latest"
  | "copy"
  | "complete";

export function consultationTutorialNote({
  step,
  turnsCount,
  questionIndex,
  hasQuotes,
}: {
  step: ConsultationTutorialStep;
  turnsCount: number;
  questionIndex?: number;
  hasQuotes?: boolean;
}): { chapter: string; title: string; paragraphs: readonly string[] } {
  switch (step) {
    case "send":
      if (turnsCount === 0) return {
        chapter: "第 2 步 · 对齐来意",
        title: "上下文已带齐，先发出开场",
        paragraphs: [
          "右侧列出了小山已拿到的背景：钟无艳各阶段的经历、原探索对话和画布索引——聊过的背景都不用重讲一遍。",
          hasQuotes ? "你划出的原文摘录已经挂在输入框上方，点高亮的发送按钮，看看小山会怎么接手。" : "输入框已填好开场白，点高亮的发送按钮，看看小山第一步会做什么。",
        ],
      };
      if (turnsCount === 1) return {
        chapter: "第 3 步 · 起草第 1 版",
        title: "两题都对齐了，让小山起草",
        paragraphs: [
          "想追问的段落和分寸都已经收进题栏。点高亮的「发送 2 项回答」，这次小山会把这些细节揉成第 1 版草稿。",
        ],
      };
      return {
        chapter: "第 4 步 · 局部改稿",
        title: "发出引用，让小山只改这一处",
        paragraphs: [
          "这段引用和批注已经挂到输入框上方（悬停标签还能预览全文）。",
          "点高亮的发送按钮，小山会保留后面两段原样，只把第一段改得更像当面说话。",
        ],
      };
    case "reply":
      if (turnsCount <= 1) return {
        chapter: "第 2 步 · 对齐来意",
        title: "小山先读原文，找可问的细节",
        paragraphs: [
          "可以展开「正在思考」。写信前，小山不会直接套客套模板，而是先挑出原文里没说透、值得当面追问的几处细节。",
        ],
      };
      if (turnsCount === 2) return {
        chapter: "第 3 步 · 起草第 1 版",
        title: "正在左侧纸面上写第 1 版草稿",
        paragraphs: [
          "留意左侧「草稿」区的实时落字：小山会先交代读到的具体细节，再点出一句自己的处境，最后落到那个原文没讲透的问题。",
        ],
      };
      return {
        chapter: "第 4 步 · 局部改稿",
        title: "正在做局部改稿",
        paragraphs: [
          "留意过程里的「局部修改草稿」：这次只重写被引用的第一段，其余两段会原封不动保留。",
        ],
      };
    case "question":
      return questionIndex === 1 ? {
        chapter: "第 2 步 · 对齐来意",
        title: "再定第二题：自己的经历写多少",
        paragraphs: [
          "想问的段落定了。写私信时，带多少自己的近况会直接决定语气与分寸。",
          "点高亮的选项，只轻轻提一句「五年做的题被别人先解了」。",
        ],
      } : {
        chapter: "第 2 步 · 对齐来意",
        title: "先定第一题：最想请她讲哪一段",
        paragraphs: [
          "小山从原文里收出了三个可以追问的切入点。一封信集中问清楚一件事，作者更容易答到点上。",
          "点题栏里高亮的选项，先选「被抢发撞上最怀疑读博」这一段。",
        ],
      };
    case "select":
      return {
        chapter: "第 4 步 · 局部改稿",
        title: "第 1 版写好了，挑出第一段顺一顺",
        paragraphs: [
          "左侧已经落出完整第 1 版（右侧也给了调整建议）。称呼下面第一段把几层细节串成了一个长句，读着偏书面；后面两段已经贴切，不用重改。",
          "划选这第一段（或点下方「选中第一段」），试着用划选引用只改这一处。",
        ],
      };
    case "quote":
      return {
        chapter: "第 4 步 · 局部改稿",
        title: "把这一段引用到对话里",
        paragraphs: [
          "点选区旁的「引用到对话」。划选引用能把修改范围锁在这一段，不用让小山整封重写。",
        ],
      };
    case "comment":
      return {
        chapter: "第 4 步 · 局部改稿",
        title: "留一句具体的改稿要求",
        paragraphs: [
          "示例批注已经填好了，核对无误后点高亮的「保存」，它会作为改稿附件挂在输入框上方：",
          `「${consultationTutorialQuote.comment}」`,
        ],
      };
    case "earlier":
      return {
        chapter: "第 5 步 · 对照与带走",
        title: "第 2 版亮起绿底，回看上一版对照",
        paragraphs: [
          "左侧只有第一段亮起浅绿底色并顺成了三句，其余两段一字未动（右上角「查看改动」还能直接看逐字增删）。",
          "点高亮的「上一版草稿」，翻回第 1 版对照改前改后的差别。",
        ],
      };
    case "latest":
      return {
        chapter: "第 5 步 · 对照与带走",
        title: "对照完了，切回改好的第 2 版",
        paragraphs: [
          "对比着读会很明显：第 1 版偏重转述材料，第 2 版把「更难受的是……」留到句尾，更像真正在和作者交谈。",
          "点高亮的「下一版草稿」，切回最新这版准备带走。",
        ],
      };
    case "copy":
      return {
        chapter: "第 5 步 · 对照与带走",
        title: "复制草稿，自己决定要不要发",
        paragraphs: [
          "草稿也可以直接在纸面上手动删改。满意之后，点左下角高亮的「复制草稿」带走正文。",
        ],
      };
    case "complete":
      return {
        chapter: "写消息给作者 · 已完成",
        title: "草稿已复制，后续由你决定",
        paragraphs: [
          "PathLab 不替你发送消息——可以点旁的「查看知乎原文」，自己决定要不要联系钟无艳。",
          "正式使用时，起草过的信件都会留在「工作室 → 我的信稿」里，随时还能打开接着改。",
        ],
      };
  }
}

export function matchesConsultationTutorialRound(round: RecordedConsultationRound | undefined, response: AgentQuestionResponse, quotes: ConsultationQuote[]) {
  if (!round) return false;
  if (round.response.text === consultationOpeningMessage && !formatQuestionResponse(response) && quotes.length > 0 &&
      quotes.every(({ source }) => source.startsWith("person:"))) return true;
  if (formatQuestionResponse(round.response) !== formatQuestionResponse(response)) return false;
  if (!round.quote) return quotes.length === 0;
  return quotes.length === 1 && matchesConsultationQuote(quotes[0]) && quotes[0].comment === round.quote.comment;
}
