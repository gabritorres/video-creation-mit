import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function run(tool, args) {
  const proc = spawnSync(tool, ["-v", "error", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (proc.error?.code === "ENOENT")
    throw Error("Install FFmpeg 7+ with ffprobe on PATH.");
  if (proc.error) throw proc.error;
  if (proc.status !== 0) throw Error(proc.stderr.trim() || tool + " failed");
  return proc.stdout;
}

function readVideo(file) {
  const path = realpathSync(file);
  const info = JSON.parse(
    run("ffprobe", [
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,avg_frame_rate,time_base",
      "-of",
      "json",
      path,
    ]),
  );
  const stream = info.streams[0];
  if (!stream) throw Error("Missing video stream in " + path);
  const { width, height, avg_frame_rate: rate } = stream;
  const [num, den] = rate.split("/").map(Number);
  const [a, b] = stream.time_base.split("/").map(Number);
  if (!(num > 0 && den > 0)) throw Error("Unknown frame rate in " + path);
  const hashes = run("ffmpeg", [
    "-nostdin",
    "-noautorotate",
    "-i",
    path,
    "-map",
    "0:v:0",
    "-fps_mode",
    "passthrough",
    "-enc_time_base:v",
    "demux",
    "-pix_fmt",
    "rgb24",
    "-f",
    "framehash",
    "-",
  ]);
  const frames = [];
  let start;
  for (const row of hashes.split("\n")) {
    if (!row || row.startsWith("#")) continue;
    const fields = row.split(",");
    const pts = Number(fields[2]);
    start ??= pts;
    const expected = (frames.length * den * b) / (num * a);
    if (!Number.isFinite(pts) || Math.abs(pts - start - expected) > 1.01)
      throw Error(
        "Variable timing detected. Export constant frame rate inputs.",
      );
    frames.push(fields[5].trim());
  }
  if (!frames.length) throw Error("Empty video in " + path);
  return { path, width, height, rate, frames, fps: num / den };
}

// All frame intervals use [start, end), matching JS slice.
export function ranges(left, right) {
  if (left.length !== right.length)
    throw Error("Frame counts differ. Match the cuts first.");
  const result = [];
  for (let i = 0; i < left.length; i++) {
    if (left[i] === right[i]) continue;
    const prev = result.at(-1);
    if (prev?.end === i) prev.end++;
    else result.push({ start: i, end: i + 1 });
  }
  return result;
}

export function visibleRanges(edits, limit = 15) {
  return {
    shown: edits.slice(0, limit),
    omitted: Math.max(0, edits.length - limit),
  };
}

export function compare(before, after, out = "review") {
  const a = readVideo(before),
    b = readVideo(after);
  if (a.width !== b.width || a.height !== b.height || a.rate !== b.rate)
    throw Error("Resolution or frame rate differs. Match the exports first.");
  const edits = ranges(a.frames, b.frames);
  const changed = edits.reduce((total, e) => total + e.end - e.start, 0);
  const report = {
    width: a.width,
    height: a.height,
    fps: a.rate,
    total: a.frames.length,
    changed,
    unchanged: a.frames.length - changed,
    ranges: edits.map(({ start, end }) => ({
      start,
      end,
      startSeconds: start / a.fps,
      endSeconds: end / a.fps,
    })),
  };
  mkdirSync(out, { recursive: true });
  const dir = mkdtempSync(join(out, "cut-"));
  if (changed) {
    const filter = edits
      .map((e) => "between(n," + e.start + "," + (e.end - 1) + ")")
      .join("+");
    const graph =
      [0, 1]
        .map(
          (i) =>
            "[" +
            i +
            ":v:0]select='" +
            filter +
            "',settb=AVTB,setpts=N/(" +
            a.rate +
            "*TB),setsar=1[v" +
            i +
            "];",
        )
        .join("") +
      "[v0][v1]hstack=inputs=2,pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[out]";
    const script = join(dir, "review.ffgraph");
    writeFileSync(script, graph);
    run("ffmpeg", [
      "-nostdin",
      "-noautorotate",
      "-i",
      a.path,
      "-noautorotate",
      "-i",
      b.path,
      "-/filter_complex",
      script,
      "-map",
      "[out]",
      "-an",
      "-r",
      a.rate,
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-movflags",
      "+faststart",
      join(dir, "changes.mp4"),
    ]);
  }
  writeFileSync(
    join(dir, "report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  return { dir, report };
}
