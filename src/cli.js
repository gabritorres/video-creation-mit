import { compare, visibleRanges } from "./compare.js";
const args = process.argv.slice(2);
const usage = "Usage: node src/cli.js before.mp4 after.mp4 [--allow START:END]";
function run() {
  if (args.includes("--help")) return console.log(usage);
  const [a, b, flag, value] = args;
  const guard =
    args.length === 4 && flag === "--allow" && /^\d+:\d+$/.test(value);
  if (!guard && args.length !== 2) throw Error(usage);
  const [start, end] = guard ? value.split(":").map(Number) : [];
  if (guard && (!Number.isSafeInteger(end) || start >= end)) throw Error(usage);
  const { dir, report: r } = compare(a, b);
  console.log(
    r.changed +
      "/" +
      r.total +
      " frames changed. " +
      r.unchanged +
      " skipped in review.",
  );
  const { shown, omitted } = visibleRanges(r.ranges);
  for (const edit of shown)
    console.log(
      "  [" +
        edit.start +
        ", " +
        edit.end +
        ")  " +
        edit.startSeconds.toFixed(3) +
        "s – " +
        edit.endSeconds.toFixed(3) +
        "s",
    );
  if (omitted > 0)
    console.log("  ... " + omitted + " more intervals omitted; see " + dir + "/report.json");
  console.log(
    dir +
      (r.changed
        ? "/changes.mp4 (A left, B right) + report.json"
        : "/report.json"),
  );
  if (guard && end > r.total)
    throw Error("Allowed range extends beyond the video.");
  if (guard && r.ranges.some((edit) => edit.start < start || edit.end > end)) {
    console.error("Unexpected changes outside [" + start + ", " + end + ").");
    process.exitCode = 1;
  }
}
try {
  run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
