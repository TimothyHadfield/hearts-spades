// What each GitHub step plays (docs/look-ahead-plan.md). Every part is one job: one or more calls of tools/arena.js.
//   node tools/strong/job.js plan          -> step=... and parts=[...] for the workflow (step from .github/strong-run.json)
//   node tools/strong/job.js run <part>    -> plays the part, writes out/<part>.json
//   node tools/strong/job.js merge <dir>   -> one line a row; parts of the same row (equal sizes, other seeds) are pooled
"use strict";
const fs = require("fs"), path = require("path"), os = require("os");
const { execFileSync } = require("child_process");

// Same time a card, measured with tools/strong/time.js: deep's number of deals, and Hard's.
const H_DEEP = "x:hard@deep=13,worlds=40", H_SAME = "new:hard@worlds=1480";
const S_DEEP = "x:hard@deep=13,worlds=50", S_SAME = "new:hard@worlds=2210";

// part: [[row, arena mode, blocks of games on the same cards, player A, player B, seed], ...]
const STEPS = {
  room: {
    "hearts-peek": [["hearts-peek", "hearts-games", 200, "x:hard@peek=1", "new:hard", 4101]],
    "hearts-peek-deep": [["hearts-peek-deep", "hearts-games", 200, "x:hard@peek=1,deep=13,passDeep=13", "new:hard", 4101]],
    "spades-peek": [["spades-peek", "spades", 400, "x:hard@peek=1", "new:hard", 4102]],
    "spades-peek-deep": [["spades-peek-deep", "spades", 400, "x:hard@peek=1,deep=13,bidDeep=13,nilBias=0", "new:hard", 4102]],
  },
  honest: {
    "hearts-deep-1": [["hearts-deep", "hearts-games", 150, H_DEEP, H_SAME, 4301]],
    "hearts-deep-2": [["hearts-deep", "hearts-games", 150, H_DEEP, H_SAME, 4302]],
    "spades-deep-1": [["spades-deep", "spades", 200, S_DEEP, S_SAME, 4311]],
    "spades-deep-2": [["spades-deep", "spades", 200, S_DEEP, S_SAME, 4312]],
    "spades-deep-3": [["spades-deep", "spades", 200, S_DEEP, S_SAME, 4313]],
    "win-and-control": [
      ["hearts-one-deal", "hearts-games", 50, "x:hard@worlds=1,passWorlds=1", "new:hard", 4101],
      ["spades-one-deal", "spades", 100, "x:hard@worlds=1,bidWorlds=1", "new:hard", 4102],
      ["spades-peek-bid-only", "spades", 100, "x:hard@peek=1,peekOnly=bid", "new:hard", 4102],
      ["spades-peek-play-only", "spades", 100, "x:hard@peek=1,peekOnly=play", "new:hard", 4102],
      ["hearts-win", "hearts-games", 500, "x:hard@win=1", "new:hard", 4321],
      ["spades-win", "spades", 1000, "x:hard@win=1", "new:hard", 4331],
    ],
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
  const part = process.argv[3], done = [];
  fs.mkdirSync("out", { recursive: true });
  for (const [row, mode, n, A, B, seed] of STEPS[step][part]) {
    const text = execFileSync(process.execPath, [path.join(root, "tools/arena.js"), mode, n, A, B, seed, os.cpus().length].map(String), { maxBuffer: 1e8, stdio: ["ignore", "pipe", "inherit"] }).toString();
    done.push(Object.assign({ row }, JSON.parse(text)));
    fs.writeFileSync("out/" + part + ".json", JSON.stringify(done, null, 1));
    console.log(row + " played in " + done[done.length - 1].seconds + " s");
  }
} else if (cmd === "merge") {
  const rows = {};
  for (const d of fs.readdirSync(process.argv[3]).sort()) for (const f of fs.readdirSync(path.join(process.argv[3], d))) {
    for (const r of JSON.parse(fs.readFileSync(path.join(process.argv[3], d, f), "utf8"))) (rows[r.row] = rows[r.row] || []).push(r);
  }
  for (const [name, rs] of Object.entries(rows)) {
    const k = rs.length, games = rs.reduce((a, r) => a + r.games, 0);
    if (rs.some((r) => r.games * k !== games)) throw new Error(name + ": parts of different sizes");
    const mean = rs.reduce((a, r) => a + r.gamesWonA, 0) / k;
    const half = Math.sqrt(rs.reduce((a, r) => a + ((r.won95[1] - r.won95[0]) / 2) ** 2, 0)) / k;
    console.log(`**${name}**: ${(100 * mean).toFixed(1)}% of ${games} games (${(100 * (mean - half)).toFixed(1)} to ${(100 * (mean + half)).toFixed(1)}); ms a card ${rs.map((r) => r.moveTimeA.avgMs + " against " + r.moveTimeB.avgMs).join(", ")}\n`);
    for (const r of rs) console.log("`" + JSON.stringify(r) + "`\n");
  }
}
