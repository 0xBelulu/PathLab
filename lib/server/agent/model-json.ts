export function parseModelJson(content: string) {
  const text = content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "string" && value.trimStart().startsWith("{") ? JSON.parse(value) as unknown : value;
  } catch (error) {
    const start = text.indexOf("{");
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; start >= 0 && index < text.length; index++) {
      const char = text[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === "{") depth++;
      else if (char === "}") {
        depth--;
        if (!depth) return JSON.parse(text.slice(start, index + 1)) as unknown;
      }
    }
    throw error;
  }
}
