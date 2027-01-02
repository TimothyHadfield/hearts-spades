// paired.js: two arena row files on the same decks: games won by each, and the difference pair by pair.
//   node tools/paired.js <rows A.json> <rows B.json>     (or one file: games won with its interval)
"use strict";
const fs = require("fs");
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
const show = (xs) => {
  const n = xs.length, m = xs.reduce((s, x) => s + x, 0) / n, half = 1.96 * Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1) / n);
  return `${(100 * m).toFixed(1)} (${(100 * (m - half)).toFixed(1)} to ${(100 * (m + half)).toFixed(1)})`;
};
for (const f of [a, b]) if (f) console.log(`${f.A}${f.partner ? " with " + f.partner : ""} against ${f.B}, seed ${f.seed}: ${show(f.rows.map((r) => r.win))} % of ${f.rows.length * 2} games`);
if (b) {
  if (a.seed !== b.seed || a.B !== b.B || a.partner !== b.partner || a.rows.length !== b.rows.length || a.rows.some((r, i) => r.d !== b.rows[i].d)) throw new Error("not the same decks and seats");
  console.log(`difference, pair by pair: ${show(a.rows.map((r, i) => r.win - b.rows[i].win))} points`);
}
