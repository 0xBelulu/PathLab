import { Icon } from "@/components/ui/icons";
import type { NotebookEntry } from "@/lib/notebook";

const captions = {
  question: "留给你的问题",
  experiment: "小实验",
  continuation: "继续探索",
};

export function NotebookCard({ entry }: { entry: NotebookEntry }) {
  const { face, text, title } = entry;
  const kind = entry.target.split(":")[0];
  const postcard = kind === "path" || kind === "person";
  const caption = captions[kind as keyof typeof captions];
  const portraits = face?.portraits ?? (kind === "person" ? ["/avatars/line-neutral.svg"] : []);
  const details = face?.details?.length ? face.details : undefined;

  return <div className={postcard ? "notebook-card notebook-postcard" : "notebook-card"} data-face={kind} data-paper={face?.paper ?? 0}>
    <div className="notebook-card-content">
      {postcard ? <>
        {portraits.length > 0 && <div className="notebook-portraits" aria-hidden="true">
          {portraits.map((src, index) => <img src={src} key={index} alt="" width={36} height={36} draggable={false} />)}
        </div>}
        <h2>{face?.name ?? title}</h2>
        {kind === "path" && text && <p className="notebook-card-summary">{text}</p>}
        {kind === "path" && face?.count !== undefined && <small className="notebook-card-count">
          <span>{face.count} 位</span><Icon name="arrow" size={13} />
        </small>}
        {kind === "person" && (face?.label || text) && <p className="notebook-card-summary">{face?.label || text}</p>}
        {kind === "person" && details && <ul className="notebook-card-details">{details.map((label, index) => <li key={index}>{label}</li>)}</ul>}
      </> : kind === "thought" ? <>
        <div className="notebook-thought-folio">
          <span className="notebook-thought-masthead">想和你分享一个念头</span>
          <div className="notebook-thought-illustration" aria-hidden="true">
            <span className="thought-planet" /><span className="thought-orbit" />
            <span className="thought-orbit" /><span className="thought-satellite" />
          </div>
        </div>
        <h2>{title}</h2>
        {text && <p className="notebook-card-summary">{text}</p>}
        {details && <ul className="notebook-card-details">{details.map((label, index) => <li key={index}>{label}</li>)}</ul>}
      </> : <>
        {caption && <div className="notebook-card-caption">
          {kind === "question" && <Icon name="question" size={13} />}
          {kind === "continuation" && <Icon name={text ? "check" : "arrow"} size={13} />}
          {kind === "continuation" && text ? "已继续" : caption}
        </div>}
        <h2>{title}</h2>
        {text && !(kind === "question" && details) && <p className="notebook-card-summary">{text}</p>}
        {details && <ul className="notebook-card-details">{details.map((label, index) => <li key={index}>{label}</li>)}</ul>}
      </>}
    </div>
  </div>;
}
