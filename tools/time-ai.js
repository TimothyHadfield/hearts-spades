// time-ai.js — how long one Hard decision takes on this machine (the fastest of 5 tries per position,
// since other work shares the laptop). A phone is assumed about 3x slower per thread.
//   node tools/time-ai.js [positions]
const path = require("path");
const C = require(path.join(__dirname, "../js/cards.js"));
const H = require(path.join(__dirname, "../js/hearts.js"));
const HA = require(path.join(__dirname, "../js/hearts-ai.js"));
const S = require(path.join(__dirname, "../js/spades.js"));
const SA = require(path.join(__dirname, "../js/spades-ai.js"));
const N = +process.argv[2] || 12;
const best = (fn) => { let b = Infinity; for (let i = 0; i < 5; i++) { const t = process.hrtime.bigint(); fn(); b = Math.min(b, Number(process.hrtime.bigint() - t) / 1e6); } return b; };
const stats = (xs) => { xs.sort((a, b) => a - b); return { median: +xs[xs.length >> 1].toFixed(1), max: +xs[xs.length - 1].toFixed(1) }; };
const out = { heartsPass: [], heartsMove: [], spadesBid: [], spadesMove: [] };
for (let k = 0; k < N; k++) {
  const rnd = C.makeRng(100 + k);
  const g = H.newGame({}); g.handNo = k % 3; H.deal(g, rnd);
  const ctx = { offset: g.hand.passOffset, players: 4, opts: g.opts };
  out.heartsPass.push(best(() => HA.choosePass(g.hand.hands[1], "hard", C.makeRng(1), ctx)));
  for (let s = 0; s < 4; s++) H.submitPass(g, s, HA.choosePass(g.hand.hands[s], "medium"));
  const stop = 3 + (k * 5) % 20;
  for (let i = 0; i < stop; i++) H.play(g, g.hand.turn, HA.mediumMove(g.hand, g.hand.turn));
  const hs = g.hand.turn;
  out.heartsMove.push(best(() => HA.chooseMove(g.hand, hs, "hard", C.makeRng(1), g.opts)));
  const sg = S.newGame({}); sg.dealer = k % 4; S.deal(sg, rnd);
  out.spadesBid.push(best(() => SA.chooseBid(sg, sg.hand.bidTurn, "hard", C.makeRng(1))));
  while (sg.hand.phase === "bid") S.submitBid(sg, sg.hand.bidTurn, SA.mediumBid(sg, sg.hand.bidTurn), false);
  for (let i = 0; i < stop; i++) S.play(sg, sg.hand.turn, SA.mediumMove(sg.hand, sg.hand.turn));
  out.spadesMove.push(best(() => SA.chooseMove(sg, sg.hand.turn, "hard", C.makeRng(1))));
}
const res = {};
for (const k in out) res[k + "Ms"] = stats(out[k]);
console.log(JSON.stringify(res));
