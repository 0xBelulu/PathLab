import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Compile the dependency-free math module against its real file path so V8 coverage
// attributes executed lines back to canvas-viewport.ts instead of a data URL.
const file = fileURLToPath(new URL("../lib/canvas-viewport.ts", import.meta.url));
const source = readFileSync(file, "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const loaded = new Module(file);
loaded.filename = file;
loaded.paths = Module._nodeModulePaths(dirname(file));
loaded._compile(outputText, file);
const { fitCanvas, zoomCanvas, pinchCanvas, revealCanvasBounds, minCanvasScale, maxCanvasScale } = loaded.exports;

function worldPoint(view, point) {
  return { x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale };
}

test("wheel zoom retains the point under the cursor at both zoom limits", () => {
  const view = { x: 21, y: -35, scale: 1 };
  const anchor = { x: 21, y: 65 };
  const minimum = zoomCanvas(view, 0, anchor);
  const maximum = zoomCanvas(view, Infinity, anchor);
  assert.equal(minimum.scale, minCanvasScale);
  assert.equal(maximum.scale, maxCanvasScale);
  for (const zoomed of [minimum, maximum]) {
    assert.deepEqual(worldPoint(zoomed, anchor), worldPoint(view, anchor));
  }
  assert.strictEqual(zoomCanvas(minimum, 0, anchor), minimum);
});

test("pinch both zooms and tracks the moving midpoint", () => {
  const view = { x: -40, y: -20, scale: 1 };
  const before = { center: { x: 30, y: 40 }, distance: 50 };
  const after = { center: { x: 80, y: 100 }, distance: 100 };
  const next = pinchCanvas(view, before, after);
  assert.equal(next.scale, 2);
  assert.deepEqual(worldPoint(next, after.center), worldPoint(view, before.center));
});

test("fit centers a tall graph inside desktop and narrow viewports", () => {
  const bounds = { left: -400, top: -1100, right: 510, bottom: 1500 };
  for (const size of [{ width: 1440, height: 850 }, { width: 355, height: 390 }]) {
    const view = fitCanvas(size, bounds);
    assert.ok(view.scale < 1);
    assert.ok(view.x + bounds.left * view.scale > -size.width / 2);
    assert.ok(view.x + bounds.right * view.scale < size.width / 2);
    assert.ok(view.y + bounds.top * view.scale > -size.height / 2);
    assert.ok(view.y + bounds.bottom * view.scale < size.height / 2);
  }
});

test("revealing a focused node only pans when its bounds are outside the viewport", () => {
  const size = { width: 500, height: 400 };
  const view = { x: 0, y: 0, scale: 1 };
  assert.strictEqual(revealCanvasBounds(view, size, { left: -10, top: 0, right: 42, bottom: 20 }), view);
  assert.deepEqual(revealCanvasBounds(view, size, { left: 250, top: 0, right: 310, bottom: 20 }),
    { x: -76, y: 0, scale: 1 });
});
