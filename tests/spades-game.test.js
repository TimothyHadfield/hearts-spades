// Spades' Hard plays for the game, not for the hand's points.  node tests/spades-game.test.js
// 1. Standard rules: the same card and bid as the player that was measured, on a fixed set.
// 2. Everything else is as it was: Easy, Medium, Hearts, and Hard under every other Spades rule.
// 3. Planted faults in the new code are all caught by these checks.
const fs = require("fs"), path = require("path"), Module = require("module");
const { test, eq, ok } = require("./t.js");
const C = require("../js/cards.js"), S = require("../js/spades.js");
const SA = require("../js/spades-ai.js"), HA = require("../js/hearts-ai.js"), NET = require("../js/net-games.js");
const Q = require("./fixed-questions.js"), A = require("./fixed-answers.json");
const MEASURED = [];   // rules besides the standard ones where the new play was measured too
/** The fixed questions answered wrongly. A card: the fixed answer. A bid: the tested player's, unless its bid
 *  was one of several equally good for the game; then the one of those with the most points. */
function wrong(AI, got) {
  return got.map((x, k) => k).filter((k) => {
    if (A.tested[k] === null) return got[k] !== null;
    if (k % 2) return got[k] !== A.cards[k];
    if (got[k] === A.tested[k]) return false;
    const q = Q.spades(k), list = [];
    AI.fast.fastBid(S.view(q.g, q.seat), q.seat, AI.LEVELS.hard, C.makeRng(k + 1), list);
    const top = Math.max(...list.map((r) => r.ev)), tied = list.filter((r) => r.ev > top - 1e-9), of = (b) => tied.find((r) => r.bid === b);
    return !(of(A.tested[k]) && of(got[k]) && of(got[k]).pts >= Math.max(...tied.map((r) => r.pts)) - 1e-9);
  });
}

/** The engine's own score and end of the game, for a hand played out from a question. */
function judgeIsEngine(AI, n) {
  let ends = 0, nils = 0;
  for (let k = 1; k < n; k += 2) {
    const q = Q.spades(k);
    if (!q) continue;
    const g = q.g, h = g.hand, judge = AI.fast.makeGameJudge({ opts: g.opts, scores: g.scores.slice(), bags: g.bags.slice() });
    while (h.phase === "play") S.play(g, h.turn, SA.mediumMove(h, h.turn));
    for (let s = 0; s < 4; s++) {
      const t = s % 2, got = judge({ bids: h.bids, tricks: h.tricks }, s, 0);
      const want = g.over ? (g.winner === t ? 1 : 0) : AI.fast.winChance(g.scores[t], g.scores[1 - t], g.bags[t], g.bags[1 - t], g.opts.target);
      if (Math.abs(got - want) > 1e-12) return "deal " + k + " seat " + s + ": " + got + " for " + want;
    }
    if (g.over) ends++;
    if (h.bids.includes(0)) nils++;
  }
  return ends > 15 && nils > 15 ? "" : "too few ends (" + ends + ") or nils (" + nils + ")";
}

test("standard rules: Hard bids and plays exactly like the player that was measured", () => {
  const got = Q.spadesAnswers(SA, "hard", Q.N);
  eq(wrong(SA, got), []);
  const real = got.filter((x) => x !== null).length, changed = got.filter((x, i) => x !== A.oldHard[i]).length;
  const ties = got.filter((x, i) => x !== A.tested[i]).length;
  ok(real > 350 && changed > 40, real + " questions, " + changed + " answered differently from the old Hard");
  ok(ties >= 5, ties + " ties decided by points");
  console.log(`  ${real} questions: ${changed} answers differ from the old Hard, ${ties} from the tested player, all of them ties decided by points`);
});
test("the switch off gives the old Hard, so nothing else changed in it", () => {
  SA.LEVELS.points = Object.assign({}, SA.LEVELS.hard, { win: 0 });
  eq(Q.spadesAnswers(SA, "points", Q.N), A.oldHard);
});
test("Spades Easy and Medium, and Hearts Easy, Medium and Hard (cards and passes): unchanged", () => {
  for (const l of ["easy", "medium"]) eq(Q.spadesAnswers(SA, l, Q.N), A.spades[l], "Spades " + l);
  for (const l of ["easy", "medium", "hard"]) eq(Q.heartsAnswers(HA, l, 120), A.hearts[l], "Hearts " + l);
});
test("every rule in Settings: new play only where it was measured, the old play everywhere else", () => {
  ok(SA.fast.playsForGame(S.newGame({})), "standard rules to 500");
  Q.OPTIONS.forEach((o, i) => {
    const on = SA.fast.playsForGame(S.newGame(o)), name = JSON.stringify(o);
    eq(on, MEASURED.includes(name), name);
    if (!on) eq(Q.spadesAnswers(SA, "hard", Q.N_OPTION, o), A.options[i], name);
  });
  // The list above really covers the Settings screen.
  const app = fs.readFileSync(path.join(__dirname, "../js/app.js"), "utf8"), block = app.slice(app.indexOf('["spades", "Spades rules"'), app.indexOf('["', app.indexOf('["minTeam"') + 10));
  const keys = [...block.matchAll(/^\s+\["(\w+)", "/gm)].map((m) => m[1]);
  ok(keys.length >= 10, "found " + keys);
  for (const k of keys) ok(k === "bagPenalty" || Q.OPTIONS.some((o) => k in o), "no question with the rule " + k);
});

test("the judge: the engine's own score, bags and winner; fair at level scores; more points and fewer bags help", () => {
  eq(judgeIsEngine(SA, 400), "");
  const w = SA.fast.winChance;
  eq(w(100, 100, 4, 4, 500), 0.5); eq(w(510, 505, 0, 0, 500), 1); eq(w(490, 505, 0, 0, 500), 0);
  ok(w(210, 200, 0, 0, 500) > w(200, 200, 0, 0, 500) && w(200, 200, 0, 5, 500) > 0.5);
});
test("saved and online games go on: a game without newer rules, and a room's view, get the same answers", () => {
  let n = 0;
  const want = Q.spadesAnswers(SA, "hard", 60);   // checked against the fixed answers above
  for (let k = 0; k < 60; k++) {
    const q = Q.spades(k);
    if (!q) continue;
    const old = JSON.parse(JSON.stringify(q.g));
    for (const key of ["jokers", "deucesHigh", "minTeam", "bidding", "blindNil", "nilCounts", "loseAt", "firstLead"]) delete old.opts[key];
    eq(Q.askSpades(SA, { g: old, seat: q.seat, kind: q.kind }, "hard", k), want[k], "saved game " + k);
    const room = { g: JSON.parse(JSON.stringify(q.g)), humans: [], names: ["a", "b", "c", "d"], level: "hard" };
    const a = NET.spades.bot({ pub: JSON.parse(JSON.stringify(NET.spades.publicView(room))), mine: JSON.parse(JSON.stringify(NET.spades.privateView(room, q.seat))) }, q.seat, C.makeRng(k + 1));
    eq(q.kind === "bid" ? a.bid : a.card, want[k], "room " + k); n++;
  }
  ok(n > 50, n + " games");
});
test("a game without scores (never saved by the site) still gets a legal answer", () => {
  const q = Q.spades(1); delete q.g.scores;
  ok(S.legal(q.g.hand, q.seat).includes(SA.chooseMove(q.g, q.seat, "hard", C.makeRng(1))));
});

// ------------------------------------------------------------- planted faults
const FILE = path.join(__dirname, "../js/spades-ai.js"), SRC = fs.readFileSync(FILE, "utf8");
function planted(from, to) {
  ok(SRC.split(from).length === 2, "the fault's place must exist once: " + from);
  const m = new Module(FILE, null);
  m.filename = FILE; m.paths = [];
  m._compile(SRC.replace(from, () => to), FILE);
  return m.exports;
}
const FAULTS = [
  ["still plays for points", "playInfer: 1, win: 1 }", "playInfer: 1, win: 0 }"],
  ["the other team's score counts as ours", "team1(st, t, 0); team1(st, 1 - t, 2);", "team1(st, 1 - t, 0); team1(st, t, 2);"],
  ["scores before the hand forgotten", "out[k] = game.scores[x] + pts;", "out[k] = pts;"],
  ["bags before the hand forgotten", "let after = game.bags[x] + bg;", "let after = bg;"],
  ["no penalty for ten bags", "after -= limit; pts -= penalty;", "after -= limit;"],
  ["a failed nil costs nothing", "pts += tr === 0 ? 100 : -100;", "pts += tr === 0 ? 100 : 0;"],
  ["a set bid costs nothing", "else pts -= 10 * contract; } else bg += made;", "} else bg += made;"],
  ["reaching the target isn't the end", "if (a >= target || b >= target) return a === b ? 0.5 : a > b ? 1 : 0;", ""],
  ["the 60 points against a nil forgotten", "judge(st, seat, cands[i] === 0 ? cfg.nilBias || 0 : 0)", "judge(st, seat, 0)"],
  ["bids for the game, plays for points", "sums[i] += w * judge(st, seat, 0); pts[i] += p;", "sums[i] += p; pts[i] += p;"],
  ["a tied card: the first legal one", "bestOf(sums.map((x) => x / wsum), pts)", "bestOf(sums.map((x) => x / wsum), null)"],
  ["a tied card: the fewest points", "pts[i] > pts[best] + 1e-9", "pts[i] < pts[best] - 1e-9"],
  ["points decide without a tie", "ev[i] > m - 1e-9", "ev[i] > m - 0.05"],
  ["new play under every rule", "return GAME_RULES.every((k) => o[k] === undefined || o[k] === D[k]);", "return true;"],
  ["new play at every target", "!GAME_TARGETS.includes(o.target) || ", ""],
];
for (const key of ["nil", "blindNil", "bagLimit", "nilCounts", "spadesLead", "loseAt", "firstLead", "bidding", "jokers", "deucesHigh", "minTeam"]) FAULTS.push(["rule forgotten: " + key, null, key]);
test("planted faults are all caught", () => {
  eq(judgeIsEngine(planted("const GAME_TARGETS", "const GAME_TARGETS"), 400), "", "the unchanged file passes");
  const list = SRC.match(/const GAME_RULES = (\[.*\]);/)[1];
  const MASK = (AI) => JSON.stringify(Q.OPTIONS.map((o) => AI.fast.playsForGame(S.newGame(o))));
  const good = MASK(SA);
  for (const [name, from, to] of FAULTS) {
    const AI = from === null ? planted(list, JSON.stringify(JSON.parse(list).filter((x) => x !== to))) : planted(from, to);
    const caught = MASK(AI) !== good || judgeIsEngine(AI, 200) !== "" || wrong(AI, Q.spadesAnswers(AI, "hard", Q.N)).length > 0;
    ok(caught, "not caught: " + name);
  }
});
