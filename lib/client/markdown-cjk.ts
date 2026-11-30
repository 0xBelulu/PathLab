type Code = number | null;
type Point = { line: number; column: number; offset: number; _bufferIndex: number };
type Token = {
  type: string;
  start: Point;
  end: Point;
  _open?: boolean;
  _close?: boolean;
};
type Event = ["enter" | "exit", Token, TokenizeContext];
type Construct = { name?: string; resolveAll?: (events: Event[], context: TokenizeContext) => Event[]; tokenize?: unknown };
type TokenizeContext = {
  previous: Code;
  parser: { constructs: { attentionMarkers: { null: Code[] }; insideSpan: { null: Construct[] } } };
  sliceSerialize: (token: Token) => string;
};
type Effects = { enter: (type: string) => Token; exit: (type: string) => Token; consume: (code: Code) => void };
type State = (code: Code) => State | void;

const asterisk = 42;
const underscore = 95;
const punctuationPattern = /\p{P}|\p{S}/u;
const whitespacePattern = /\s/;
const cjkLetterPattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function isWhitespace(code: Code) {
  return code === null || code < 0 || whitespacePattern.test(String.fromCodePoint(code));
}

function isPunctuation(code: Code) {
  return code !== null && code >= 0 && punctuationPattern.test(String.fromCodePoint(code));
}

function classifyCharacter(code: Code): 1 | 2 | undefined {
  if (isWhitespace(code)) return 1;
  if (isPunctuation(code)) return 2;
}

function isCjkPunctuation(code: Code) {
  return code !== null && code > 0x7f && isPunctuation(code);
}

function isCjkLetter(code: Code) {
  return code !== null && code >= 0x2e80 && cjkLetterPattern.test(String.fromCodePoint(code));
}

function movePoint(point: Point, offset: number) {
  point.column += offset;
  point.offset += offset;
  point._bufferIndex += offset;
}

function spliceEvents(list: Event[], start: number, remove: number, items: Event[]) {
  if (items.length <= 10_000) {
    list.splice(start, remove, ...items);
    return;
  }
  const tail = list.splice(start + remove);
  list.length = start;
  for (let i = 0; i < items.length; i += 10_000) list.push(...items.slice(i, i + 10_000));
  for (let i = 0; i < tail.length; i += 10_000) list.push(...tail.slice(i, i + 10_000));
}

function resolveAllConstructs(constructs: Construct[], events: Event[], context: TokenizeContext) {
  const called: NonNullable<Construct["resolveAll"]>[] = [];
  for (const construct of constructs) {
    if (construct.resolveAll && !called.includes(construct.resolveAll)) {
      events = construct.resolveAll(events, context);
      called.push(construct.resolveAll);
    }
  }
  return events;
}

// 沿用 CommonMark attention 配对与 3 的倍数规则，仅在分词阶段放宽东亚标点与汉字紧邻时的侧翼判定。
function resolveAttention(events: Event[], context: TokenizeContext) {
  let index = -1;
  while (++index < events.length) {
    if (events[index][0] === "enter" && events[index][1].type === "attentionSequence" && events[index][1]._close) {
      let open = index;
      while (open--) {
        if (events[open][0] === "exit" && events[open][1].type === "attentionSequence" && events[open][1]._open &&
          context.sliceSerialize(events[open][1]).charCodeAt(0) === context.sliceSerialize(events[index][1]).charCodeAt(0)) {
          const openLen = events[open][1].end.offset - events[open][1].start.offset;
          const closeLen = events[index][1].end.offset - events[index][1].start.offset;
          if ((events[open][1]._close || events[index][1]._open) && closeLen % 3 && !((openLen + closeLen) % 3)) {
            continue;
          }
          const use = openLen > 1 && closeLen > 1 ? 2 : 1;
          const start = { ...events[open][1].end };
          const end = { ...events[index][1].start };
          movePoint(start, -use);
          movePoint(end, use);
          const openingSequence: Token = { type: use > 1 ? "strongSequence" : "emphasisSequence", start, end: { ...events[open][1].end } };
          const closingSequence: Token = { type: use > 1 ? "strongSequence" : "emphasisSequence", start: { ...events[index][1].start }, end };
          const text: Token = { type: use > 1 ? "strongText" : "emphasisText", start: { ...events[open][1].end }, end: { ...events[index][1].start } };
          const group: Token = { type: use > 1 ? "strong" : "emphasis", start: { ...openingSequence.start }, end: { ...closingSequence.end } };
          events[open][1].end = { ...openingSequence.start };
          events[index][1].start = { ...closingSequence.end };
          const nextEvents: Event[] = [];
          if (events[open][1].end.offset - events[open][1].start.offset) {
            nextEvents.push(["enter", events[open][1], context], ["exit", events[open][1], context]);
          }
          nextEvents.push(
            ["enter", group, context],
            ["enter", openingSequence, context],
            ["exit", openingSequence, context],
            ["enter", text, context],
            ...resolveAllConstructs(context.parser.constructs.insideSpan.null, events.slice(open + 1, index), context),
            ["exit", text, context],
            ["enter", closingSequence, context],
            ["exit", closingSequence, context],
            ["exit", group, context],
          );
          let offset = 0;
          if (events[index][1].end.offset - events[index][1].start.offset) {
            offset = 2;
            nextEvents.push(["enter", events[index][1], context], ["exit", events[index][1], context]);
          }
          spliceEvents(events, open - 1, index - open + 3, nextEvents);
          index = open + nextEvents.length - offset - 2;
          break;
        }
      }
    }
  }
  for (const event of events) {
    if (event[1].type === "attentionSequence") event[1].type = "data";
  }
  return events;
}

const cjkAttention: Construct = {
  name: "cjkAttention",
  resolveAll: resolveAttention,
  tokenize(this: TokenizeContext, effects: Effects, ok: State) {
    const attentionMarkers = this.parser.constructs.attentionMarkers.null;
    const previous = this.previous;
    const before = classifyCharacter(previous);
    function start(code: Code): State | void {
      effects.enter("attentionSequence");
      return inside(code);
    }
    function inside(code: Code): State | void {
      if (code === asterisk) {
        effects.consume(code);
        return inside;
      }
      const token = effects.exit("attentionSequence");
      const after = classifyCharacter(code);
      // 中文常写「**……主线。**这三块」或「做了**「……**」，不能像英文那样要求标点另一侧也留空格或标点。
      const open = !after
        || (after === 2 && (Boolean(before) || isCjkPunctuation(code) || isCjkLetter(previous)))
        || (attentionMarkers.includes(code) && code !== asterisk && code !== underscore);
      const close = !before
        || (before === 2 && (Boolean(after) || isCjkPunctuation(previous) || isCjkLetter(code)))
        || (attentionMarkers.includes(previous) && previous !== asterisk && previous !== underscore);
      token._open = Boolean(open);
      token._close = Boolean(close);
      return ok(code);
    }
    return start;
  },
};

/** 兼容中文标点紧贴汉字时的 `*`/`**` 强调分隔，不向正文插入不可见字符。 */
export function remarkCjkEmphasis(this: { data: () => object }): undefined {
  const data = this.data() as { micromarkExtensions?: unknown[] };
  const list = data.micromarkExtensions || (data.micromarkExtensions = []);
  list.push({ text: { [asterisk]: cjkAttention }, insideSpan: { null: [cjkAttention] } });
}
