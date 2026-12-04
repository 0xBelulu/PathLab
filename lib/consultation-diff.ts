import { splitGraphemes } from "./text-graphemes";

type Change = { before: number; after: number; removed: number; added: number };

function changes(before: string[], after: string[]): Change[] {
  let start = 0;
  let endBefore = before.length;
  let endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) start++;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  if (start === endBefore || start === endAfter) {
    return start === endBefore && start === endAfter ? [] : [
      { before: start, after: start, removed: endBefore - start, added: endAfter - start },
    ];
  }

  const width = endAfter - start + 1;
  const matches = new Uint16Array((endBefore - start + 1) * width);
  const cell = (i: number, j: number) => (i - start) * width + j - start;
  for (let i = endBefore - 1; i >= start; i--) {
    for (let j = endAfter - 1; j >= start; j--) {
      matches[cell(i, j)] = before[i] === after[j]
        ? matches[cell(i + 1, j + 1)] + 1
        : Math.max(matches[cell(i + 1, j)], matches[cell(i, j + 1)]);
    }
  }
  const result: Change[] = [];
  let i = start;
  let j = start;
  while (i < endBefore || j < endAfter) {
    if (i < endBefore && j < endAfter && before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    const fromBefore = i;
    const fromAfter = j;
    while (i < endBefore || j < endAfter) {
      if (i < endBefore && j < endAfter && before[i] === after[j]) break;
      if (j === endAfter || (i < endBefore && matches[cell(i + 1, j)] >= matches[cell(i, j + 1)])) i++;
      else j++;
    }
    result.push({ before: fromBefore, after: fromAfter, removed: i - fromBefore, added: j - fromAfter });
  }
  return result;
}

export function consultationDraftDiff(base: string, draft: string) {
  const before = splitGraphemes(base);
  const after = splitGraphemes(draft);
  const parts: { kind: "same" | "removed" | "added"; text: string }[] = [];
  let removed = 0;
  let added = 0;
  let cursor = 0;
  for (const range of changes(before, after)) {
    if (cursor < range.before) parts.push({ kind: "same", text: before.slice(cursor, range.before).join("") });
    cursor = range.before + range.removed;
    if (range.removed) parts.push({ kind: "removed", text: before.slice(range.before, cursor).join("") });
    if (range.added) parts.push({ kind: "added", text: after.slice(range.after, range.after + range.added).join("") });
    removed += range.removed;
    added += range.added;
  }
  if (cursor < before.length) parts.push({ kind: "same", text: before.slice(cursor).join("") });
  return { parts, removed, added };
}

function paragraphs(text: string) {
  const pieces = text.split(/(\r?\n(?:[^\S\r\n]*\r?\n)+)/);
  let offset = 0;
  return {
    blocks: pieces.flatMap((text, index) => {
      const from = offset;
      offset += text.length;
      return text ? [{ text, paragraph: Math.ceil(index / 2) + 1, from, to: offset }] : [];
    }),
    end: text ? Math.ceil(pieces.length / 2) + 1 : 1,
  };
}

export function consultationUpdatedParagraphs(base: string, draft: string) {
  // 选区下标对应 textarea 中换行已归一化的正文。
  const body = (text: string) => paragraphs(text.replace(/\r\n?/g, "\n")).blocks.filter(({ text }) => text.trim());
  const before = body(base);
  const after = body(draft);
  return changes(before.map(({ text }) => text), after.map(({ text }) => text)).flatMap(({ after: start, added }) =>
    after.slice(start, start + added).map(({ from, to }) => ({ from, to })));
}

export function consultationParagraphChanges(base: string, draft: string) {
  const before = paragraphs(base);
  const after = paragraphs(draft);
  const oldText = before.blocks.map(({ text }) => text);
  const newText = after.blocks.map(({ text }) => text);
  return changes(oldText, newText).map((range) => ({
    fromParagraph: before.blocks[range.before]?.paragraph ?? before.end,
    toParagraph: after.blocks[range.after]?.paragraph ?? after.end,
    before: oldText.slice(range.before, range.before + range.removed).join(""),
    after: newText.slice(range.after, range.after + range.added).join(""),
  }));
}
