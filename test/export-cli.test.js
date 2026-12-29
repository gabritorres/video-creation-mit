import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("a misspelt scene prints a short usage hint and writes no export", (t) => {
  const data = mkdtempSync(join(tmpdir(), "vc-render-"));
  t.after(() => rmSync(data, { force: true, recursive: true }));
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../src/export.js", import.meta.url)), "fitnes"],
    { encoding: "utf8", env: { ...process.env, VC_DATA: data } },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /npm run render.*main.*fitness/);
  assert.doesNotMatch(result.stderr, /ZodError|file:\/\/|\n\s+at /);
  assert.deepEqual(readdirSync(data), []);
});

test("help lists scenes without starting an export", (t) => {
  const data = mkdtempSync(join(tmpdir(), "vc-render-help-"));
  t.after(() => rmSync(data, { force: true, recursive: true }));
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../src/export.js", import.meta.url)), "--help"],
    { encoding: "utf8", env: { ...process.env, VC_DATA: data } },
  );
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: npm run render/);
  assert.match(result.stdout, /Scenes:.*main.*fitness/s);
  assert.match(result.stdout, /Default scene: main/);
  assert.match(result.stdout, /Layer renders are silent/);
  assert.deepEqual(readdirSync(data), []);
});
