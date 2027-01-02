// make-answers.js: writes tests/fixed-answers.json, the answers the fixed questions must get.
//   node tools/make-answers.js <tested player's spades-x.js> <folder with main's js files from before this change>
// "tested" = the player that won 59% of 2,000 games (branch look-ahead, 213ca3a, x:hard@win=1);
// everything else comes from the computers as they were on main (b9e0e30).
"use strict";
const fs = require("fs"), path = require("path");
const Q = require("../tests/fixed-questions.js"), C = require("../js/cards.js"), S = require("../js/spades.js");
const X = require(path.resolve(process.argv[2])), old = path.resolve(process.argv[3]);
const SA = require(path.join(old, "spades-ai.js")), HA = require(path.join(old, "hearts-ai.js"));
X.LEVELS.tested = Object.assign({}, X.LEVELS.hard, { win: 1 });
/** The tested player's card, and where several cards were equally good for it, the one with the most points
 *  (the auditor's change), worked out from its own two searches in the same made-up deals. */
function withPoints(k) {
  const q = Q.spades(k);
  if (!q || q.kind === "bid") return null;
  const v = S.view(q.g, q.seat), moves = S.legal(q.g.hand, q.seat), rnd = () => C.makeRng(k + 1);
  const by = (win) => { const m = {}; for (const r of X.search(v, q.seat, Object.assign({}, X.LEVELS.hard, { win }), rnd())) m[r.card] = r.ev; return m; };
  const game = by(1), points = by(0), top = Math.max(...moves.map((c) => game[c]));
  return moves.filter((c) => game[c] > top - 1e-9).reduce((a, c) => (points[c] > points[a] + 1e-9 ? c : a));
}
const out = {
  tested: Q.spadesAnswers(X, "tested", Q.N),
  cards: Array.from({ length: Q.N }, (_, k) => withPoints(k)),
  oldHard: Q.spadesAnswers(SA, "hard", Q.N),
  spades: {}, hearts: {},
  options: Q.OPTIONS.map((o) => Q.spadesAnswers(SA, "hard", Q.N_OPTION, o)),
};
for (const l of ["easy", "medium"]) out.spades[l] = Q.spadesAnswers(SA, l, Q.N);
for (const l of ["easy", "medium", "hard"]) out.hearts[l] = Q.heartsAnswers(HA, l, 120);
fs.writeFileSync(path.join(__dirname, "../tests/fixed-answers.json"), JSON.stringify(out) + "\n");
const diff = out.tested.filter((x, i) => x !== out.oldHard[i]).length;
console.log(`${out.tested.filter((x) => x !== null).length} Spades questions, the tested player answers ${diff} of them differently from the old Hard`);
