import { useState, type RefObject } from "react";
import { atlasPreviewConfirmId } from "@/components/atlas/atlas-preview";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";

const topics = [
  "人一定要找到自己热爱的事情吗？",
  "为什么我们总觉得错过了另一种人生？",
  "如果不再追求更成功，怎样才算过得好？",
  "人为什么怀念那些从未经历过的生活？",
  "普通的生活，需要一个宏大的目标吗？",
];

export function AtlasTopics({
  exploredQuestions,
  opening,
  pendingTopic,
  revealing,
  activePreviewKey,
  triggerRef,
  readOnly,
  onSelect,
}: {
  exploredQuestions: ReadonlySet<string>;
  opening: boolean;
  pendingTopic?: string;
  revealing: boolean;
  activePreviewKey?: number;
  triggerRef: RefObject<HTMLButtonElement | null>;
  readOnly: boolean;
  onSelect: (question: string | undefined) => void;
}) {
  const [topicOrder, setTopicOrder] = useState(topics);
  const remainingTopics = topicOrder.filter((question) => !exploredQuestions.has(question));
  const nextTopics = remainingTopics.slice(0, 2);

  return (
    <section className="atlas-topics" aria-labelledby="atlas-topics-title" data-read-only={readOnly || undefined}>
      <h2 id="atlas-topics-title">下一站</h2>
      {nextTopics.length > 0 ? <>
        <p>从一个感兴趣的问题出发。</p>
        <ul className="atlas-topic-list" id="atlas-topic-list" aria-live="polite">
          {nextTopics.map((question) => <li key={question}>
            <button type="button" disabled={opening || readOnly} aria-expanded={question === pendingTopic}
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
          aria-controls="atlas-topic-list" disabled={opening || readOnly}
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
