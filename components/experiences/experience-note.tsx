import { memo } from "react";
import { Icon } from "@/components/ui/icons";
import { SafeMarkdown } from "@/components/ui/markdown";
import type { NotebookCardAttributes } from "@/lib/client/notebook-source";
import type { ExperienceNote } from "@/lib/experiences";

const NoteBody = memo(function NoteBody({ content, target }: { content: string; target?: string }) {
  return <div className="note-markdown" data-notebook-quote={target} tabIndex={target ? -1 : undefined}>
    <SafeMarkdown text={content} tableClass="note-table" />
  </div>;
});

export function ExperienceNoteCard({ note, notebookCard, saved, onSave }: {
  note: ExperienceNote; notebookCard?: NotebookCardAttributes; saved?: boolean; onSave?: () => void;
}) {
  return <article className="canvas-exhibit canvas-note" {...notebookCard}>
    <header className="note-head">
      <div className="note-head-main">
        <div className="note-folio">
          <span className="note-kicker">方法整理</span>
          {note.version > 1 && <span className="note-revised">已更新</span>}
        </div>
        <h2 className="note-title">{note.title}</h2>
      </div>
      {onSave && <button type="button" className="paper-action" disabled={saved} data-saved={saved || undefined} onClick={onSave}>
        <Icon name="notebook" size={14} />{saved ? "已加入手记" : "收进手记"}
      </button>}
    </header>
    <NoteBody content={note.content} target={notebookCard?.["data-notebook-card"]} />
  </article>;
}
