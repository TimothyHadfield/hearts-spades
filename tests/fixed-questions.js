// A fixed set of Hearts and Spades decisions, always the same (rules engine + seeds only, no computer player).
// Used by tests/spades-game.test.js and tools/make-answers.js.
"use strict";
const C = require("../js/cards.js"), H = require("../js/hearts.js"), S = require("../js/spades.js");

/** Every rule the Settings screen offers for Spades, one change at a time, and a few together. */
const OPTIONS = [
  { target: 200 }, { target: 300 }, { nil: false }, { blindNil: true }, { blindNil: true, blindNilBehind: 0 }, { bagLimit: 0 },
  { nilCounts: true }, { spadesLead: "any" }, { loseAt: 200 }, { firstLead: "2c" }, { bidding: "whiz" }, { bidding: "mirror" },
  { bidding: "suicide" }, { jokers: true }, { deucesHigh: true }, { minTeam: 4 }, { jokers: true, deucesHigh: true, minTeam: 4, target: 300 },
];
const pick = (list, rnd) => list[Math.floor(rnd() * list.length)];

/** One Spades decision: k even = a bid, k odd = a card. Scores and bags from everywhere, close finishes included. */
function spades(k, opts) {
  const rnd = C.makeRng(50000 + k * 7), g = S.newGame(opts || {});
  const T = g.opts.target;
  g.dealer = k % 4;
  const near = k % 3 === 0;
  g.scores = [0, 1].map(() => Math.floor(near ? T - 1 - rnd() * 120 : rnd() * (T - 1 + 150) - 150));
  if (k % 6 < 2) g.scores[k % 4 < 2 ? 0 : 1] = Math.floor(rnd() * 150);   // one side nearly home, the other far behind
  g.bags = [Math.floor(rnd() * 10), Math.floor(rnd() * 10)];
  S.deal(g, rnd);
  const h = g.hand, bids = k % 2 ? 4 : Math.floor(k / 2) % 4;
  for (let b = 0; b < bids; b++) {
    const s = h.bidTurn, ok = S.allowedBids(g, s);
    if (S.blindNilAllowed(g, s) && !h.blind.some(Boolean) && rnd() < 0.5) { S.submitBid(g, s, 0, true); continue; }
    const usual = ok.filter((x) => x >= 2 && x <= 4);
    S.submitBid(g, s, ok.includes(0) && rnd() < 0.12 ? 0 : pick(usual.length ? usual : ok, rnd), false);
  }
  if (!(k % 2)) return h.phase === "bid" ? { g, seat: h.bidTurn, kind: "bid" } : null;
  while (h.phase === "exchange") { const x = h.exchange, s = x.step === "nil" ? x.nilSeat : (x.nilSeat + 2) % 4; S.submitExchange(g, s, h.hands[s].slice(0, 2)); }
  for (let n = Math.floor(rnd() * 44); n > 0; n--) S.play(g, h.turn, pick(S.legal(h, h.turn), rnd));
  while (h.phase === "play" && S.legal(h, h.turn).length < 2) S.play(g, h.turn, S.legal(h, h.turn)[0]);
  return h.phase === "play" ? { g, seat: h.turn, kind: "card" } : null;
}
/** One Hearts decision: k % 4 === 0 = a pass, otherwise a card. */
function hearts(k) {
  const rnd = C.makeRng(70000 + k * 7), g = H.newGame({});
  g.handNo = k % 4 === 0 ? (k / 4) % 3 : k;
  H.deal(g, rnd);
  const h = g.hand;
  if (k % 4 === 0) return { g, seat: (k / 4) % 4, kind: "pass" };
  if (h.phase === "pass") for (let s = 0; s < 4; s++) H.submitPass(g, s, C.shuffle(h.hands[s].slice(), rnd).slice(0, 3));
  for (let n = Math.floor(rnd() * 44); n > 0; n--) H.play(g, h.turn, pick(H.legal(h, h.turn), rnd));
  while (h.phase === "play" && H.legal(h, h.turn).length < 2) H.play(g, h.turn, H.legal(h, h.turn)[0]);
  return h.phase === "play" ? { g, seat: h.turn, kind: "card" } : null;
}

const askSpades = (AI, q, level, k) => (q.kind === "bid" ? AI.chooseBid(S.view(q.g, q.seat), q.seat, level, C.makeRng(k + 1)) : AI.chooseMove(S.view(q.g, q.seat), q.seat, level, C.makeRng(k + 1)));
const askHearts = (AI, q, level, k) => {
  if (q.kind === "pass") return AI.choosePass(q.g.hand.hands[q.seat].slice(), level, C.makeRng(k + 1), { offset: q.g.hand.passOffset, players: 4, opts: q.g.opts }).join();
  return AI.chooseMove(H.view(q.g, q.seat).hand, q.seat, level, C.makeRng(k + 1), q.g.opts);
};
/** All answers of one computer: null where the question doesn't exist. */
const spadesAnswers = (AI, level, n, opts) => Array.from({ length: n }, (_, k) => { const q = spades(k, opts); return q && askSpades(AI, q, level, k); });
const heartsAnswers = (AI, level, n) => Array.from({ length: n }, (_, k) => { const q = hearts(k); return q && askHearts(AI, q, level, k); });

module.exports = { OPTIONS, spades, hearts, askSpades, spadesAnswers, heartsAnswers, N: 700, N_OPTION: 24 };
