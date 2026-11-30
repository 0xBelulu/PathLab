import { experienceGender, isExperienceRole, type ExperienceDraftPath } from "./experiences";
import type { CardDraftField, CardDraftProgress } from "./probe-events";

type Path = (string | number)[];
type Frame =
  | { kind: "object"; path: Path; state: "first" | "key" | "colon" | "value" | "next"; key?: string }
  | { kind: "array"; path: Path; state: "first" | "value" | "next"; index: number };
type Token =
  | { kind: "string"; key?: string; preview?: string; escaped: boolean; hasEscape: boolean; unicode: number }
  | { kind: "scalar"; text: string };

const fields = new Set<string>([
  "sourceRef", "title", "nickname", "personLabel", "gender", "tags", "identity", "summary", "relevance", "sections",
] satisfies CardDraftField[]);
const emptyPreview: ExperienceDraftPath[] = [];

function isWhitespace(code: number) {
  return code === 0x20 || code === 0x09 || code === 0x0D || code === 0x0A;
}

function isHexCode(code: number) {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66);
}

function isEscapeCode(code: number) {
  return code === 0x22 || code === 0x5C || code === 0x2F || code === 0x62 ||
    code === 0x66 || code === 0x6E || code === 0x72 || code === 0x74;
}

function isScalarStop(code: number) {
  return isWhitespace(code) || code === 0x2C || code === 0x5D || code === 0x7D;
}

function isScalarStart(code: number) {
  return (code >= 0x30 && code <= 0x39) || code === 0x2D || code === 0x74 || code === 0x66 || code === 0x6E;
}

function isPreviewField([operation, index, field, person, personField, ...rest]: Path) {
  if (operation !== "groups" || typeof index !== "number" || index >= 12) return false;
  if (person === undefined) return field === "id" || field === "title" || field === "role";
  return !rest.length && field === "people" && typeof person === "number" && person < 3
    && (personField === "sourceRef" || personField === "personRef" || personField === "nickname" ||
      personField === "personLabel" || personField === "gender");
}

/** Reads a JSON prefix for display. Execution still parses and validates the complete arguments. */
export class CardDraftTracker {
  private stack: Frame[] = [];
  private token?: Token;
  private path: Path = [];
  private ended = false;
  private invalid = false;
  private groups = 0;
  private people = 0;
  private experiments = 0;
  private questions = 0;
  private sawQuestionItems = false;
  private thoughts = 0;
  private notes = 0;
  private continuations = 0;
  private argumentChars = 0;
  private highSurrogate = false;
  private paths?: ExperienceDraftPath[];

  get preview() { return this.invalid && this.paths ? emptyPreview : this.paths; }

  append(chunk: string): CardDraftProgress {
    for (let i = 0; i < chunk.length; i++) {
      if (!this.invalid && this.token?.kind === "string" && !this.token.escaped && !this.token.unicode && !this.highSurrogate) {
        // 成段跳过无转义的普通 BMP 字符串内容，大幅减少长文本逐字符开销。
        const start = i;
        while (i < chunk.length) {
          const c = chunk.charCodeAt(i);
          if (c < 0x20 || c === 0x22 || c === 0x5C || (c >= 0xD800 && c <= 0xDFFF)) break;
          i++;
        }
        if (i > start) {
          const span = i - start;
          this.argumentChars += span;
          if (this.token.key !== undefined) this.token.key += chunk.slice(start, i);
          if (this.token.preview !== undefined) {
            this.token.preview = this.token.preview.length + span <= 1024
              ? this.token.preview + chunk.slice(start, i) : undefined;
          }
          if (i >= chunk.length) break;
        }
      }
      const code = chunk.charCodeAt(i);
      let char: string;
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < chunk.length) {
        const next = chunk.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          char = chunk.slice(i, i + 2);
          i += 1;
          this.argumentChars++;
          this.highSurrogate = false;
          if (this.invalid || (this.token && this.readToken(this.token, char))) continue;
          if (!this.invalid) this.readStructure(char);
          continue;
        }
      }
      if (!this.highSurrogate || code < 0xDC00 || code > 0xDFFF) this.argumentChars++;
      this.highSurrogate = code >= 0xD800 && code <= 0xDBFF;
      char = chunk[i];
      if (this.invalid || (this.token && this.readToken(this.token, char))) continue;
      if (!this.invalid) this.readStructure(char);
    }
    if (this.invalid) return { argumentChars: this.argumentChars, groups: 0, people: 0 };

    const progress: CardDraftProgress = { argumentChars: this.argumentChars, groups: this.groups, people: this.people,
      ...(this.experiments > 0 && { experiments: this.experiments }),
      ...(this.questions > 0 && { questions: this.questions }),
      ...(this.thoughts > 0 && { thoughts: this.thoughts }),
      ...(this.notes > 0 && { notes: this.notes }),
      ...(this.continuations > 0 && { continuations: this.continuations }) };
    const [operation, group, peopleKey, person, field, section] = this.path;
    if (operation === "experiments") {
      const experimentField = peopleKey === "title" || peopleKey === "description" || peopleKey === "inputs" || peopleKey === "outputs"
        ? peopleKey : undefined;
      return { ...progress, operation, ...(typeof group === "number" && { experiment: group + 1 }),
        ...(experimentField && { experimentField }) };
    }
    if (operation === "questions") {
      const subIndex = field === "items" && typeof person === "number" ? person + 1 : undefined;
      return {
        ...progress,
        operation,
        ...(subIndex !== undefined ? { question: subIndex } : typeof group === "number" && { question: group + 1 }),
      };
    }
    if (operation === "notes") {
      return { ...progress, operation, ...(typeof group === "number" && { note: group + 1 }),
        ...((peopleKey === "title" || peopleKey === "content") && { noteField: peopleKey }) };
    }
    if (operation === "thoughts" || operation === "continuations") return { ...progress, operation };
    if (operation === "update" || operation === "remove" || operation === "layout") return { ...progress, operation };
    if (operation !== "groups") return progress;
    const personIndex = peopleKey === "people" && typeof person === "number" ? person + 1 : undefined;
    return {
      ...progress, operation,
      group: typeof group === "number" ? group + 1 : undefined,
      person: personIndex,
      field: personIndex && typeof field === "string" && fields.has(field) ? field as CardDraftField
        : peopleKey === "title" ? "title" : undefined,
      section: personIndex && field === "sections" && typeof section === "number" ? section + 1 : undefined,
    };
  }

  private readToken(token: Token, char: string) {
    const code = char.charCodeAt(0);
    if (token.kind === "scalar") {
      if (!isScalarStop(code)) {
        token.text += char;
        return true;
      }
      try { JSON.parse(token.text); }
      catch { this.invalid = true; }
      this.token = undefined;
      return false;
    }

    if (char === '"' && !token.escaped && !token.unicode) {
      this.token = undefined;
      if (token.key !== undefined) {
        const frame = this.stack.at(-1);
        if (frame?.kind === "object") {
          frame.key = token.hasEscape ? JSON.parse(token.key + '"') as string : token.key.slice(1);
          frame.state = "colon";
          this.path = [...frame.path, frame.key];
        }
      } else if (token.preview !== undefined) {
        this.savePreview(token.hasEscape ? JSON.parse(token.preview + '"') as string : token.preview.slice(1));
      }
      return true;
    }
    if (token.key !== undefined) token.key += char;
    if (token.preview !== undefined) token.preview = token.preview.length < 1024 ? token.preview + char : undefined;
    if (token.unicode) {
      if (!isHexCode(code)) this.invalid = true;
      token.unicode--;
    } else if (token.escaped) {
      if (code === 0x75) token.unicode = 4;
      else if (!isEscapeCode(code)) this.invalid = true;
      token.escaped = false;
    } else if (code === 0x5C) {
      token.escaped = true;
      token.hasEscape = true;
    } else if (code < 0x20) this.invalid = true;
    return true;
  }

  private readStructure(char: string) {
    if (isWhitespace(char.charCodeAt(0))) return;
    const frame = this.stack.at(-1);
    if (!frame) {
      if (!this.ended && char === "{") this.beginValue(char, []);
      else this.invalid = true;
      return;
    }
    if (frame.kind === "object") {
      if (char === "}" && (frame.state === "first" || frame.state === "next")) this.close(frame);
      else if (char === '"' && (frame.state === "first" || frame.state === "key")) {
        this.token = { kind: "string", key: '"', escaped: false, hasEscape: false, unicode: 0 };
      } else if (frame.state === "colon" && char === ":") frame.state = "value";
      else if (frame.state === "value") {
        frame.state = "next";
        this.beginValue(char, [...frame.path, frame.key!]);
      } else if (frame.state === "next" && char === ",") frame.state = "key";
      else this.invalid = true;
    } else if (char === "]" && (frame.state === "first" || frame.state === "next")) this.close(frame);
    else if (frame.state === "next" && char === ",") frame.state = "value";
    else if (frame.state === "first" || frame.state === "value") {
      frame.state = "next";
      this.beginValue(char, [...frame.path, frame.index++]);
    } else this.invalid = true;
  }

  private beginValue(char: string, path: Path) {
    this.path = path;
    if (this.stack.length >= 64) this.invalid = true;
    else if (char === "{") this.stack.push({ kind: "object", path, state: "first" });
    else if (char === "[") this.stack.push({ kind: "array", path, state: "first", index: 0 });
    else if (char === '"') this.token = { kind: "string", escaped: false, hasEscape: false, unicode: 0,
      ...(isPreviewField(path) && { preview: '"' }) };
    else if (isScalarStart(char.charCodeAt(0))) this.token = { kind: "scalar", text: char };
    else this.invalid = true;
  }

  private savePreview(value: string) {
    const text = value.trim();
    const [, group, field, person, personField] = this.path;
    const index = group as number;
    if (field === "title" && (!text || text.length > 40 || /[\r\n]/.test(text))) return;
    if (text.length > 128) return;
    const paths = this.paths ?? emptyPreview;
    const previous = paths.find((path) => path.index === index);
    const path = previous ?? { index, people: [] };
    let next: ExperienceDraftPath;
    if (field === "id" || field === "title") next = { ...path, [field]: text };
    else if (field === "role") {
      if (!isExperienceRole(value)) return;
      next = { ...path, role: value };
    } else {
      const personIndex = person as number;
      const existing = path.people.find((entry) => entry.index === personIndex);
      const item = { complete: false, ...existing, index: personIndex,
        [personField as string]: personField === "gender" ? experienceGender(text) : text };
      next = { ...path, people: existing ? path.people.map((entry) => entry === existing ? item : entry) : [...path.people, item] };
    }
    this.paths = previous ? paths.map((entry) => entry === previous ? next : entry) : [...paths, next];
  }

  private close(frame: Frame) {
    this.stack.pop();
    const [operation, group, peopleKey, person] = frame.path;
    if (frame.kind === "object" && operation === "experiments" && frame.path.length === 2 && typeof group === "number") {
      this.experiments++;
    }
    if (frame.kind === "object" && operation === "questions" && frame.path.length === 4 && frame.path[2] === "items") {
      this.sawQuestionItems = true;
      this.questions++;
    }
    if (frame.kind === "object" && operation === "questions" && frame.path.length === 2 && typeof group === "number" && !this.sawQuestionItems) {
      this.questions++;
    }
    if (frame.kind === "object" && operation === "thoughts" && frame.path.length === 2 && typeof group === "number") {
      this.thoughts++;
    }
    if (frame.kind === "object" && operation === "notes" && frame.path.length === 2 && typeof group === "number") {
      this.notes++;
    }
    if (frame.kind === "object" && operation === "continuations" && frame.path.length === 2 && typeof group === "number") {
      this.continuations++;
    }
    if (frame.kind === "object" && operation === "groups" && typeof group === "number") {
      if (frame.path.length === 2) this.groups++;
      else if (frame.path.length === 4 && peopleKey === "people" && typeof person === "number") {
        this.people++;
        this.finishPerson(group, person);
      }
    }
    this.path = this.stack.at(-1)?.path ?? [];
    this.ended = this.stack.length === 0;
  }

  private finishPerson(groupIndex: number, personIndex: number) {
    const group = this.paths?.find(({ index }) => index === groupIndex);
    if (!group?.people.some(({ index }) => index === personIndex)) return;
    const people = group.people.map((person) => person.index === personIndex ? { ...person, complete: true } : person);
    this.paths = this.paths?.map((path) => path === group ? { ...group, people } : path);
  }
}
