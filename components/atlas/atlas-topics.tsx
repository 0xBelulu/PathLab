import { useState, type Ref, type RefObject } from "react";
import { atlasPreviewConfirmId } from "@/components/atlas/atlas-preview";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import type { InterviewRecommendation } from "@/lib/atlas-interview";

const topics = [
  "人一定要找到自己热爱的事情吗？",
  "为什么我们总觉得错过了另一种人生？",
  "如果不再追求更成功，怎样才算过得好？",
  "人为什么怀念那些从未经历过的生活？",
  "普通的生活，需要一个宏大的目标吗？",
];

const tutorialRecommendations = [
  {
    question: "下班后怎么试出一件想坚持做的事？",
    reason: "你想留一点时间给练习，可以先看看别人怎么用一个晚上试试新的兴趣。",
  },
  {
    question: "工作忙的时候，怎么留出固定的练习时间？",
    reason: "你也想留时间休息，可以参考别人怎么把练习排进一周的日程。",
  },
];

export type AtlasInterviewGuide = {
  onOpen: () => void;
  launchRef: Ref<HTMLButtonElement>;
  resuming: boolean;
  recommendations: readonly InterviewRecommendation[];
  previewTopic?: string;
  onPreviewChange: (question: string | undefined) => void;
};

export function AtlasRecommendationList({ recommendations, pendingTopic, activePreviewKey, disabled, onSelect, highlightChoices, placingQuestions }: {
  recommendations: readonly Pick<InterviewRecommendation, "question" | "reason">[];
  pendingTopic?: string;
  activePreviewKey?: number;
  disabled?: boolean;
  onSelect?: (question: string, trigger: HTMLButtonElement) => void;
  highlightChoices?: boolean;
  placingQuestions?: ReadonlySet<string>;
}) {
  return <ul className="atlas-topic-list" data-tutorial-highlight={highlightChoices && !disabled && onSelect ? "group" : undefined}>
    {recommendations.map(({ question, reason }) => <li key={question} data-placing={placingQuestions?.has(question) || undefined}>
      <button type="button" disabled={disabled || !onSelect} aria-expanded={pendingTopic === undefined ? undefined : question === pendingTopic}
        aria-controls={question === pendingTopic && activePreviewKey !== undefined ? atlasPreviewConfirmId(activePreviewKey) : undefined}
        onClick={(event) => onSelect?.(question, event.currentTarget)}>
        <span className="atlas-recommendation-copy"><span>{question}</span><small>{reason}</small></span>
        <Icon name="arrow" size={15} className="arrow-nudge" />
      </button>
    </li>)}
  </ul>;
}

export function AtlasInterviewLaunch({ buttonRef, label, onOpen, disabled, highlighted, spotlight }: {
  buttonRef?: Ref<HTMLButtonElement>; label: string; onOpen?: () => void; disabled?: boolean; highlighted?: boolean; spotlight?: boolean;
}) {
  return <button ref={buttonRef} className="paper-action atlas-interview-launch" type="button"
    aria-haspopup={onOpen ? "dialog" : undefined} disabled={disabled || !onOpen}
    data-tutorial-highlight={highlighted ? "target" : undefined} data-spotlight={spotlight ? "" : undefined} onClick={onOpen}>
    <Icon name="question" />{label}
  </button>;
}

export function AtlasTutorialTopics({ revealing, interviewGuide, pendingTopic, activePreviewKey, onSelect }: {
  revealing: boolean;
  interviewGuide?: AtlasInterviewGuide;
  pendingTopic?: string;
  activePreviewKey?: number;
  onSelect?: (question: string, trigger: HTMLButtonElement) => void;
}) {
  const recommendations = interviewGuide?.recommendations ?? tutorialRecommendations;
  return <section className="atlas-topics atlas-interview-topics" aria-labelledby="atlas-topics-title" data-read-only={!interviewGuide || undefined}>
    <div className="atlas-topics-head">
      <h2 id="atlas-topics-title">下一站</h2>
      <AtlasInterviewLaunch label={interviewGuide && !interviewGuide.resuming ? "让小山认识你" : "继续和小山聊"}
        buttonRef={interviewGuide?.launchRef} onOpen={interviewGuide?.onOpen} highlighted={Boolean(interviewGuide && !recommendations.length)} />
    </div>
    <div>
      {recommendations.length ? <AtlasRecommendationList recommendations={recommendations} pendingTopic={pendingTopic}
        activePreviewKey={activePreviewKey} onSelect={onSelect} highlightChoices={Boolean(onSelect && !pendingTopic)} />
        : <p>聊清想探索的方向后，小山会把推荐放在这里。</p>}
      {!interviewGuide && <p>教程示例。正式地图会根据你和小山聊的内容推荐题目。</p>}
    </div>
    <KanshanGreeting pose="atlas" active={revealing} />
  </section>;
}

export function AtlasTopics({
  exploredQuestions,
  opening,
  pendingTopic,
  revealing,
  activePreviewKey,
  triggerRef,
  onSelect,
}: {
  exploredQuestions: ReadonlySet<string>;
  opening: boolean;
  pendingTopic?: string;
  revealing: boolean;
  activePreviewKey?: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onSelect: (question: string | undefined) => void;
}) {
  const [topicOrder, setTopicOrder] = useState(topics);
  const remainingTopics = topicOrder.filter((question) => !exploredQuestions.has(question));
  const nextTopics = remainingTopics.slice(0, 2);

  return (
    <section className="atlas-topics" aria-labelledby="atlas-topics-title">
      <h2 id="atlas-topics-title">下一站</h2>
      {nextTopics.length > 0 ? <>
        <p>从一个感兴趣的问题出发。</p>
        <ul className="atlas-topic-list" id="atlas-topic-list" aria-live="polite">
          {nextTopics.map((question) => <li key={question}>
            <button type="button" disabled={opening} aria-expanded={question === pendingTopic}
              aria-controls={question === pendingTopic && activePreviewKey !== undefined
                ? atlasPreviewConfirmId(activePreviewKey) : undefined}
              onClick={(event) => {
                triggerRef.current = event.currentTarget;
                onSelect(question === pendingTopic ? undefined : question);
              }}>
              <span>{question}</span><Icon name="arrow" size={15} className="arrow-nudge" />
            </button>
          </li>)}
        </ul>
        {remainingTopics.length > nextTopics.length && <button type="button" className="atlas-topic-shuffle"
          aria-controls="atlas-topic-list" disabled={opening}
          onClick={() => {
            onSelect(undefined);
            setTopicOrder([...topicOrder.filter((question) => !nextTopics.includes(question)), ...nextTopics]);
          }}>
          换一换
        </button>}
      </> : <p>这组精选问题都探索过了。</p>}
      <KanshanGreeting pose="atlas" active={revealing} />
    </section>
  );
}
