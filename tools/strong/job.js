// What each GitHub step plays (docs/look-ahead-plan.md). Every row is one job and one call of tools/arena.js.
//   node tools/strong/job.js plan          -> step=... and parts=[...] for the workflow (step from .github/strong-run.json)
//   node tools/strong/job.js run <row>     -> plays the row, writes out/<row>.json
//   node tools/strong/job.js merge <dir>   -> one table of all rows
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");

// name: [arena mode, blocks of games on the same cards, player A, player B, seed]
const STEPS = {
  room: {
    "hearts-peek": ["hearts-games", 200, "x:hard@peek=1", "new:hard", 4101],
    "hearts-peek-deep": ["hearts-games", 200, "x:hard@peek=1,deep=13,passDeep=13", "new:hard", 4101],
    "spades-peek": ["spades", 400, "x:hard@peek=1", "new:hard", 4102],
    "spades-peek-deep": ["spades", 400, "x:hard@peek=1,deep=13,bidDeep=13,nilBias=0", "new:hard", 4102],
  },
};

const root = path.join(__dirname, "../..");
const cmd = process.argv[2];
const step = JSON.parse(fs.readFileSync(path.join(root, ".github/strong-run.json"), "utf8")).step;
if (!STEPS[step]) throw new Error("unknown step " + step);
if (cmd === "plan") {
  console.log("step=" + step);
  console.log("parts=" + JSON.stringify(Object.keys(STEPS[step])));
} else if (cmd === "run") {
  const row = process.argv[3], [mode, n, A, B, seed] = STEPS[step][row];
  const text = execFileSync(process.execPath, [path.join(root, "tools/arena.js"), mode, n, A, B, seed, os.cpus().length].map(String), { maxBuffer: 1e8, stdio: ["ignore", "pipe", "inherit"] }).toString();
  fs.mkdirSync("out", { recursive: true });
  fs.writeFileSync("out/" + row + ".json", text);
  console.log(text);
} else if (cmd === "merge") {
  for (const d of fs.readdirSync(process.argv[3]).sort()) for (const f of fs.readdirSync(path.join(process.argv[3], d))) console.log("`" + f.replace(".json", "") + "` " + fs.readFileSync(path.join(process.argv[3], d, f), "utf8").trim() + "\n");
}
