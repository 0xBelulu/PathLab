// Shared node:test harness for loading real .ts/.tsx sources with the "@/..."
// alias rewritten to real paths, keeping c8 coverage attributed to source files
// (no data: URL indirection).
import { readFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { resolve } from "node:path";
import ts from "typescript";

export const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX };
// Captured before any test overrides Module._load; also used by loaders that
// install their own temporary interceptors (routes/session-connection tests).
export const pristineLoad = Module._load;

export function transpiledRequire(importer) {
  const require = createRequire(importer);
  const extensions = [".ts", ".tsx"];
  const originalExtensions = extensions.map((extension) => require.extensions[extension]);
  Module._load = function (id, ...args) {
    return pristineLoad.call(this, id.startsWith("@/") ? resolve(id.slice(2)) : id, ...args);
  };
  for (const extension of extensions) {
    require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions }).outputText, file);
  }
  return {
    require,
    restore() {
      Module._load = pristineLoad;
      extensions.forEach((extension, index) => {
        if (originalExtensions[index]) require.extensions[extension] = originalExtensions[index];
        else delete require.extensions[extension];
      });
    },
  };
}
