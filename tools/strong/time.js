// How many deals today's Hard may have to use the same time a card as `deep` (docs/look-ahead-plan.md).
//   node tools/strong/time.js   (one process, under a minute; both play every position, in turn)
"use strict";
const { Worker, isMainThread } = require("worker_threads");
if (isMainThread) new Worker(__filename, { workerData: {} });
else {
  const C = require("../../js/cards.js"), H = require("../../js/hearts.js"), S = require("../../js/spades.js");
  const HA = require("../../js/hearts-ai.js"), SA = require("../../js/spades-ai.js");
  const HX = require("./hearts-x.js"), SX = require("./spades-x.js");
  const { heartsView, spadesView } = require("../arena.js");
  const ms = (f) => { const t = process.hrtime.bigint(); f(); return Number(process.hrtime.bigint() - t) / 1e6; };
  for (const [game, E, A, X, worlds, n] of [["hearts", H, HA, HX, 40, 1500], ["spades", S, SA, SX, 50, 1800]]) {
    X.LEVELS.deep = Object.assign({}, X.LEVELS.hard, { deep: 13, worlds });
    A.LEVELS.more = Object.assign({}, A.LEVELS.hard, { worlds: n });
    let deep = 0, more = 0, k = 0, maxDeep = 0;
    for (let d = 0; d < 8; d++) {
      const rnd = C.makeRng(60 + d), g = E.newGame({});
      if (game === "hearts") g.handNo = d;
      E.deal(g, rnd);
      const h = g.hand;
      if (h.phase === "pass") for (let s = 0; s < 4; s++) H.submitPass(g, s, HA.choosePass(h.hands[s], "medium"));
      while (h.phase === "bid") S.submitBid(g, h.bidTurn, SA.mediumBid(g, h.bidTurn), false);
      while (h.phase === "play") {
        const s = h.turn;
        if (E.legal(h, s).length > 1) {
          const r = C.makeRng(k);
          const pick = (Y, level) => (game === "hearts" ? Y.chooseMove(heartsView(h, s), s, level, r, g.opts, g.scores) : Y.chooseMove(spadesView(g, s), s, level, r));
          const a = ms(() => pick(X, "deep")), b = ms(() => pick(A, "more"));
          if (d > 0) { deep += a; more += b; k++; if (a > maxDeep) maxDeep = a; }   // the first deal warms up
        }
        E.play(g, s, A.mediumMove(h, s));
      }
    }
    console.log(`${game}: deep with ${worlds} deals ${(deep / k).toFixed(1)} ms a card (slowest ${maxDeep.toFixed(0)}), Hard with ${n} deals ${(more / k).toFixed(1)} ms; the same time = ${Math.round(n * deep / more)} deals`);
  }
}
