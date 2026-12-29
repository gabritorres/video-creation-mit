import { read, home, sceneId } from "./state.js";
import { render } from "./render.js";
import { join } from "node:path";
const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
  console.log(
    [
      "Usage: npm run render -- [scene]",
      `Scenes: ${sceneId.options.join(", ")}`,
      "Default scene: main",
      "Layer renders are silent.",
    ].join("\n"),
  );
} else {
  const scene = sceneId.safeParse(args[0] ?? "main");
  if (!scene.success || args.length > 1) {
  console.error(
    `Choose a scene with npm run render -- <${sceneId.options.join("|")}>.`,
  );
    process.exitCode = 2;
  } else {
    console.log(join(home, "exports", await render(read(scene.data))));
  }
}
