import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { compare, ranges, visibleRanges } from "../src/compare.js";

function output(t) {
  const dir = mkdtempSync(join(tmpdir(), "video creation test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("groups changes at both edges without hiding a one-frame gap", () => {
  assert.deepEqual(ranges("aaaaaa", "bbabba"), [
    { start: 0, end: 2 },
    { start: 3, end: 5 },
  ]);
  assert.deepEqual(ranges("ab", "ac"), [{ start: 1, end: 2 }]);
});
test("terminal interval summary reports hidden ranges without truncating the report", () => {
  const edits = Array.from({ length: 16 }, (_, index) => ({
    start: index * 2,
    end: index * 2 + 1,
  }));
  const summary = visibleRanges(edits);
  assert.equal(summary.shown.length, 15);
  assert.equal(summary.omitted, 1);
  assert.deepEqual(edits, Array.from({ length: 16 }, (_, index) => ({
    start: index * 2,
    end: index * 2 + 1,
  })));
  assert.equal(visibleRanges(edits.slice(0, 15)).omitted, 0);
});
test("refuses different frame counts", () => {
  assert.throws(() => ranges(["a"], ["a", "b"]), /counts differ/);
});
test("identical inputs produce a report without a stale movie", (t) => {
  const { dir, report } = compare(
    "examples/a.mp4",
    "examples/a.mp4",
    output(t),
  );
  assert.equal(report.changed, 0);
  assert.deepEqual(report.ranges, []);
  assert.equal(existsSync(join(dir, "changes.mp4")), false);
});
function probe(dir) {
  return JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=nb_frames,width,height,avg_frame_rate",
      "-of",
      "json",
      join(dir, "changes.mp4"),
    ]),
  ).streams[0];
}
test("the 10 s example produces exactly the changed second in split view", (t) => {
  const { dir, report } = compare(
    "examples/a.mp4",
    "examples/b.mp4",
    output(t),
  );
  assert.deepEqual(report, JSON.parse(readFileSync(join(dir, "report.json"))));
  assert.deepEqual(report.ranges, [
    { start: 96, end: 120, startSeconds: 4, endSeconds: 5 },
  ]);
  assert.equal(report.unchanged, 216);
  assert.deepEqual(probe(dir), {
    width: 640,
    height: 240,
    avg_frame_rate: "24/1",
    nb_frames: "24",
  });
});
test("disjoint edits are packed without losing fractional frame rates", (t) => {
  const root = output(t);
  const clip = (name, filter) => {
    const file = join(root, name + ".mkv");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=black:s=64x64:r=30000/1001",
      "-frames:v",
      "12",
      "-vf",
      filter,
      "-c:v",
      "ffv1",
      file,
    ]);
    return file;
  };
  const a = clip("A", "null");
  const b = clip("B", "negate=enable='eq(n,0)+between(n,6,7)+eq(n,11)'");
  const { dir, report } = compare(a, b, root);
  assert.equal(report.ranges.length, 3);
  assert.equal(probe(dir).nb_frames, "4");
  assert.equal(probe(dir).avg_frame_rate, "30000/1001");
  assert.throws(
    () => compare(a, clip("small", "scale=32:32"), root),
    /Resolution/,
  );
});
test("CLI review gate distinguishes unexpected edits from usage errors", (t) => {
  const root = output(t);
  const cli = ["src/cli.js", "examples/a.mp4", "examples/b.mp4"].map((x) =>
    join(process.cwd(), x),
  );
  const run = (interval) =>
    execFileSync(process.execPath, [...cli, "--allow", interval], {
      cwd: root,
      stdio: "pipe",
      encoding: "utf8",
    });
  assert.match(run("96:120"), /24\/240/);
  assert.throws(
    () => run("96:119"),
    (err) => err.status === 1 && /Unexpected changes/.test(err.stderr),
  );
  assert.throws(
    () => run("96:96"),
    (err) => err.status === 2,
  );
});
