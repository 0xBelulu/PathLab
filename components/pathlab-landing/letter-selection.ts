import { letterRevision } from './letter-timing';
import { clampProgress } from './scroll-physics';

const APPROACH = .807;
const DRAG_START = .83;
const DRAG_END = .955;

export function createLetterSelection(stage: HTMLElement) {
  const paragraph = stage.querySelector<HTMLElement>('[data-letter-selection]');
  const text = paragraph?.querySelector('[data-letter-selection-text]')?.firstChild;
  const highlight = paragraph?.querySelector<HTMLElement>('[data-letter-selection-ink]');
  const pointer = paragraph?.querySelector<HTMLElement>('[data-letter-selection-pointer]');
  if (!paragraph || !(text instanceof Text) || !highlight || !pointer) return;

  const range = document.createRange();
  const lines: HTMLSpanElement[] = [];

  const reset = () => {
    pointer.hidden = true;
    for (const line of lines) line.hidden = true;
  };

  const update = (progress: number) => {
    const position = progress * letterRevision.playbackEnd;
    if (position <= APPROACH || position >= letterRevision.clearSelectionAt) {
      reset();
      return;
    }

    // 读取正文的真实换行，绘制演示选区，保留浏览器自己的文本选择。
    const offset = Math.round(text.length * clampProgress((position - DRAG_START) / (DRAG_END - DRAG_START)));
    range.setStart(text, 0);
    range.setEnd(text, Math.max(1, offset));
    const rects = Array.from(range.getClientRects());
    if (!rects.length) {
      reset();
      return;
    }

    const bounds = paragraph.getBoundingClientRect();
    const opacity = clampProgress((letterRevision.clearSelectionAt - position) / .025);
    highlight.style.opacity = String(opacity);
    for (let index = 0; index < rects.length && offset > 0; index++) {
      const rect = rects[index];
      let line = lines[index];
      if (!line) {
        line = highlight.appendChild(document.createElement('span'));
        lines.push(line);
      }
      line.hidden = false;
      line.style.left = `${rect.left - bounds.left}px`;
      line.style.top = `${rect.top - bounds.top}px`;
      line.style.width = `${rect.width}px`;
      line.style.height = `${rect.height}px`;
    }
    for (const line of lines.slice(offset ? rects.length : 0)) line.hidden = true;

    const edge = rects[rects.length - 1];
    const approach = 1 - clampProgress((position - APPROACH) / (DRAG_START - APPROACH));
    const pointerOpacity = Math.min(clampProgress((position - APPROACH) / .008), clampProgress((DRAG_END + .012 - position) / .012));
    pointer.hidden = position >= DRAG_END + .012;
    pointer.style.left = `${(offset ? edge.right : edge.left + approach * 14) - bounds.left}px`;
    pointer.style.top = `${edge.top - bounds.top + edge.height * .5 + approach * 6}px`;
    pointer.style.opacity = String(pointerOpacity);
  };

  return { paragraph, update, reset };
}
