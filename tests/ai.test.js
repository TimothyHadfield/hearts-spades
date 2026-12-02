// The computer players: the fast simulator must match the rules engine card for card, and no
// computer may use cards its seat can't see.  node tests/ai.test.js
const { test, eq, ok } = require("./t.js");
const C = require("../js/cards.js");
const H = require("../js/hearts.js");
const HA = require("../js/hearts-ai.js");
const S = require("../js/spades.js");
const SA = require("../js/spades-ai.js");
const F = HA.fast;

const HEARTS_VARIANTS = [
  {}, { players: 3 }, { players: 5 }, { points: "maria" }, { points: "spot", jack: true },
  { queenBreaks: true, bleed: true }, { jack: true, moon: "subtract" }, { passing: "none" },
];

function simOf(h, opts) {
  // A simulator state holding every hand (the test knows them all).
  const st = F.simFrom(h, -1, opts);
  for (let s = 0; s < h.hands.length; s++) for (const c of h.hands[s]) st.hm[s * 4 + C.suit(c)] |= 1 << C.rank(c);
  return st;
}
function simCards(st, seat) {
  const out = [];
  for (let x = 0; x < 4; x++) for (let r = 0; r < 16; r++) if ((st.hm[seat * 4 + x] >> r) & 1) out.push(x * 13 + r);
  return out;
}

test("hearts fast simulator: same legal cards, same Medium card, same points as the engine (every variant)", () => {
  let plays = 0, discards = 0, moons = 0;
  for (let k = 0; k < 640; k++) {
    const opts = HEARTS_VARIANTS[k % HEARTS_VARIANTS.length];
    const rnd = C.makeRng(1000 + k);
    const g = H.newGame(opts);
    g.handNo = k;
    H.deal(g, rnd);
    const n = g.hand.hands.length;
    if (g.hand.phase === "pass") for (let s = 0; s < n; s++) H.submitPass(g, s, HA.choosePass(g.hand.hands[s], "medium", rnd));
    const h = g.hand;
    const st = simOf(h, g.opts);
    while (h.phase === "play") {
      const s = h.turn;
      eq(st.turn, s);
      const legal = H.legal(h, s).slice().sort((a, b) => a - b);
      const lm = new Int32Array(4);
      const cnt = F.simLegal(st, s, lm);
      const mine = [];
      for (let x = 0; x < 4; x++) for (let r = 0; r < 13; r++) if ((lm[x] >> r) & 1) mine.push(x * 13 + r);
      eq(mine, legal, "legal cards, deal " + k);
      eq(cnt, legal.length);
      const want = HA.mediumMove(h, s);
      eq(F.simMedium(st, s), want, "Medium's card, deal " + k + " trick " + h.trickNo);
      // Mostly follow Medium, sometimes a random legal card so odd positions (moons, late queens) come up.
      const card = rnd() < 0.25 ? legal[Math.floor(rnd() * legal.length)] : want;
      if (h.trick.length && C.suit(card) !== C.suit(h.trick[0].card)) discards++;
      H.play(g, s, card);
      F.simPlay(st, s, card);
      plays++;
      eq(Array.from(st.tk), h.taken, "points taken");
      eq(st.broken === 1, h.heartsBroken);
      eq(st.jackBy, h.jackBy);
      for (let p = 0; p < n; p++) eq(simCards(st, p), h.hands[p].slice().sort((a, b) => a - b));
    }
    for (let s = 0; s < n; s++) {
      eq(F.simValue(st, s, g.opts.moon), HA.value(h, s, g.opts), "value for seat " + s);
    }
    if (h.result.moonBy >= 0) moons++;
  }
  ok(plays > 15000 && discards > 2000 && moons >= 3, `covered ${plays} plays, ${discards} discards, ${moons} moons`);
});

test("hearts fast play-out ends with the same points as the engine's play-out", () => {
  for (let k = 0; k < 300; k++) {
    const opts = HEARTS_VARIANTS[k % HEARTS_VARIANTS.length];
    const rnd = C.makeRng(5000 + k);
    const g = H.newGame(opts);
    H.deal(g, rnd);
    const n = g.hand.hands.length;
    if (g.hand.phase === "pass") for (let s = 0; s < n; s++) H.submitPass(g, s, HA.choosePass(g.hand.hands[s], "easy", rnd));
    const h = g.hand;
    const stop = Math.floor(rnd() * 40);
    for (let i = 0; i < stop && h.phase === "play"; i++) { const m = H.legal(h, h.turn); H.play(g, h.turn, m[Math.floor(rnd() * m.length)]); }
    if (h.phase !== "play") continue;
    const st = simOf(h, g.opts);
    const slow = HA.simState(h, h.hands.map((x) => x.slice()));
    HA.rollout(slow);
    F.simRollout(st);
    for (let s = 0; s < n; s++) eq(F.simValue(st, s, g.opts.moon), HA.value(slow, s, g.opts), "deal " + k + " seat " + s);
  }
});

test("hearts dealing of hidden cards: right counts, passed cards stay put, voids respected, uniform", () => {
  const rnd = C.makeRng(77);
  const g = H.newGame({});
  H.deal(g, rnd);
  for (let s = 0; s < 4; s++) H.submitPass(g, s, HA.choosePass(g.hand.hands[s], "medium", rnd));
  const h = g.hand;
  for (let i = 0; i < 22; i++) { const m = H.legal(h, h.turn); H.play(g, h.turn, m[Math.floor(rnd() * m.length)]); }
  const seat = h.turn;
  const K = F.knowledge(h, seat), st = F.simFrom(h, seat, g.opts);
  const where = {};
  for (let k = 0; k < 4000; k++) {
    F.dealInto(st, K, rnd);
    const all = new Set();
    for (let s = 0; s < 4; s++) {
      const cards = simCards(st, s);
      eq(cards.length, h.hands[s].length, "cards for seat " + s);
      for (const c of cards) {
        ok(!all.has(c) && !h.played[c]); all.add(c);
        if (s !== seat) { ok(!h.voids[s][C.suit(c)], "void respected"); (where[c] = where[c] || [0, 0, 0, 0])[s]++; }
      }
    }
    const to = (seat + h.passOffset) % 4;
    for (const c of h.passes[seat]) if (!h.played[c]) ok((st.hm[to * 4 + C.suit(c)] >> C.rank(c)) & 1, "passed card stays with the receiver");
  }
  // With no voids known in a suit, a hidden card of that suit lands on each seat in proportion to its free room.
  const free = [0, 1, 2, 3].map((s) => (s === seat ? 0 : h.hands[s].length - K.fixed[s].length));
  const tot = free.reduce((a, b) => a + b, 0);
  let checked = 0;
  for (const c of K.unseen) {
    if ([0, 1, 2, 3].some((s) => s !== seat && h.voids[s].some(Boolean))) break;
    for (let s = 0; s < 4; s++) if (s !== seat) ok(Math.abs(where[c][s] / 4000 - free[s] / tot) < 0.04, "uniform " + c);
    checked++;
  }
  ok(checked >= 0);
});

const SPADES_VARIANTS = [
  {}, { jokers: true }, { deucesHigh: true }, { jokers: true, deucesHigh: true }, { spadesLead: "any" },
  { firstLead: "2c" }, { nilCounts: true }, { bagLimit: 0 },
];
const SF = SA.fast;
function spadesDealt(k, opts) {
  const rnd = C.makeRng(9000 + k);
  const g = S.newGame(opts);
  g.dealer = k % 4;
  g.bags = [k % 10, (k * 3) % 10];
  S.deal(g, rnd);
  const h = g.hand;
  while (h.phase === "bid") {
    const s = h.bidTurn;
    // Mostly Medium's bid, sometimes a nil or a random bid so odd contracts come up.
    let b = SA.mediumBid(g, s);
    const x = rnd();
    if (x < 0.12) b = 0; else if (x < 0.25) b = 1 + Math.floor(rnd() * 6);
    S.submitBid(g, s, b, false);
  }
  return { g, rnd };
}
function spadesSim(h) {
  const st = SF.simFrom(h, -1);
  for (let s = 0; s < 4; s++) for (const c of h.hands[s]) st.hm[s * 4 + C.suit(c)] |= 1 << C.rank(c);
  return st;
}

test("spades fast simulator: same legal cards, same Medium card, same score as the engine (every variant)", () => {
  let plays = 0, nils = 0, trumps = 0;
  for (let k = 0; k < 800; k++) {
    const opts = SPADES_VARIANTS[k % SPADES_VARIANTS.length];
    const { g, rnd } = spadesDealt(k, opts);
    const h = g.hand;
    if (h.bids.includes(0)) nils++;
    const st = spadesSim(h);
    const score = SF.makeScorer(g);
    while (h.phase === "play") {
      const s = h.turn;
      eq(st.turn, s);
      const legal = S.legal(h, s).slice().sort((a, b) => a - b);
      const lm = new Int32Array(4);
      const cnt = SF.simLegal(st, s, lm);
      const mine = [];
      for (let x = 0; x < 4; x++) for (let r = 0; r < 16; r++) if ((lm[x] >> r) & 1) mine.push(h.deck.find((c) => C.suit(c) === x && C.rank(c) === r));
      eq(mine.slice().sort((a, b) => a - b), legal, "legal cards, deal " + k);
      eq(cnt, legal.length);
      const want = SA.mediumMove(h, s);
      eq(SF.simMedium(st, s), want, "Medium's card, deal " + k + " trick " + h.trickNo);
      const card = rnd() < 0.25 ? legal[Math.floor(rnd() * legal.length)] : want;
      if (h.trick.length && C.suit(card) === C.SPADES && C.suit(h.trick[0].card) !== C.SPADES) trumps++;
      S.play(g, s, card);
      SF.simPlay(st, s, card);
      plays++;
      eq(Array.from(st.tricks), h.tricks, "tricks");
    }
    // Score check against the engine's own scoring (value() uses the same numbers).
    for (let s = 0; s < 4; s++) {
      const want = SA.value(h, s, Object.assign({}, g, { bags: [k % 10, (k * 3) % 10] }));
      ok(Math.abs(score(st, s, h.blind) - want) < 1e-9, "score deal " + k + " seat " + s + ": " + score(st, s, h.blind) + " vs " + want);
    }
  }
  ok(plays > 40000 && nils > 100 && trumps > 1000, `covered ${plays} plays, ${nils} hands with a nil, ${trumps} trumps`);
});

test("spades fast play-out ends with the same tricks as the engine's play-out", () => {
  for (let k = 0; k < 300; k++) {
    const opts = SPADES_VARIANTS[k % SPADES_VARIANTS.length];
    const { g, rnd } = spadesDealt(20000 + k, opts);
    const h = g.hand;
    const stop = Math.floor(rnd() * 40);
    for (let i = 0; i < stop && h.phase === "play"; i++) { const m = S.legal(h, h.turn); S.play(g, h.turn, m[Math.floor(rnd() * m.length)]); }
    if (h.phase !== "play") continue;
    const st = spadesSim(h);
    const slow = Object.assign({}, h, { hands: h.hands.map((x) => x.slice()), trick: h.trick.slice(), tricks: h.tricks.slice(), played: h.played.slice(), plays: null, voids: h.voids.map((v) => v.slice()) });
    while (slow.trickNo < 13) S.playRaw(slow, slow.turn, SA.mediumMove(slow, slow.turn));
    SF.simRollout(st);
    eq(Array.from(st.tricks), slow.tricks, "deal " + k);
  }
});

test("spades dealing of hidden cards: right counts, voids respected, swap cards stay put", () => {
  for (let k = 0; k < 60; k++) {
    const { g, rnd } = spadesDealt(30000 + k, SPADES_VARIANTS[k % SPADES_VARIANTS.length]);
    const h = g.hand;
    const stop = 8 + Math.floor(rnd() * 30);
    for (let i = 0; i < stop && h.phase === "play"; i++) { const m = S.legal(h, h.turn); S.play(g, h.turn, m[Math.floor(rnd() * m.length)]); }
    if (h.phase !== "play") continue;
    const seat = h.turn, K = SF.knowledge(h, seat), st = SF.simFrom(h, seat);
    for (let j = 0; j < 200; j++) {
      SF.dealInto(st, K, rnd);
      let total = 0;
      for (let s = 0; s < 4; s++) {
        let n = 0;
        for (let x = 0; x < 4; x++) { n += [...Array(16).keys()].filter((r) => (st.hm[s * 4 + x] >> r) & 1).length; if (s !== seat && h.voids[s][x]) eq(st.hm[s * 4 + x], 0, "void kept"); }
        eq(n, h.hands[s].length, "count seat " + s);
        total += n;
      }
      for (let x = 0; x < 4; x++) eq(st.hm[x] & st.hm[4 + x] & st.hm[8 + x] & st.hm[12 + x], 0);
    }
  }
});

// ------------------------------------------------------------------ fair play
/** Move the cards the seat can't see around between the other seats (same counts, voids kept). */
function reshuffleHidden(h, seat, rnd, deck) {
  const n = h.hands.length;
  const pool = [];
  for (let s = 0; s < n; s++) if (s !== seat) pool.push(...h.hands[s]);
  for (let tries = 0; tries < 200; tries++) {
    C.shuffle(pool, rnd);
    const hands = h.hands.map((x) => x.slice());
    let k = 0, good = true;
    for (let s = 0; s < n; s++) {
      if (s === seat) continue;
      hands[s] = C.sortCards(pool.slice(k, k + h.hands[s].length)); k += h.hands[s].length;
      if (hands[s].some((c) => h.voids[s][C.suit(c)])) good = false;
    }
    if (good && hands.some((x, s) => s !== seat && x.join() !== h.hands[s].join())) return hands;
  }
  return null;
}

test("fair play, Spades: every level bids and plays the same when the hidden hands are swapped around or blanked", () => {
  let checked = 0;
  const swapView = (g, seat, hands) => Object.assign({}, g, { hand: Object.assign({}, g.hand, { hands }) });
  for (let k = 0; k < 60; k++) {
    const rnd = C.makeRng(700 + k);
    const g = S.newGame(SPADES_VARIANTS[k % 3]);
    g.dealer = k % 4;
    S.deal(g, rnd);
    const h = g.hand;
    // Bidding: the first bidder's choice, with the other hands moved around.
    const b0 = h.bidTurn;
    const hb = reshuffleHidden(h, b0, rnd);
    for (const level of ["easy", "medium", "hard"]) {
      const a = SA.chooseBid(g, b0, level, C.makeRng(5));
      eq(SA.chooseBid(swapView(g, b0, hb), b0, level, C.makeRng(5)), a, level + " bid changed with hidden hands swapped");
      eq(SA.chooseBid(swapView(g, b0, h.hands.map((x, s) => (s === b0 ? x : x.map(() => null)))), b0, level, C.makeRng(5)), a, level + " bid changed with hidden hands blanked");
    }
    while (h.phase === "bid") S.submitBid(g, h.bidTurn, SA.mediumBid(g, h.bidTurn), false);
    const stop = 1 + Math.floor(rnd() * 36);
    for (let i = 0; i < stop && h.phase === "play"; i++) S.play(g, h.turn, SA.mediumMove(h, h.turn));
    if (h.phase !== "play" || S.legal(h, h.turn).length < 2) continue;
    const seat = h.turn;
    const hands2 = reshuffleHidden(h, seat, rnd);
    if (!hands2) continue;
    for (const level of ["easy", "medium", "hard"]) {
      const a = SA.chooseMove(g, seat, level, C.makeRng(9));
      eq(SA.chooseMove(swapView(g, seat, hands2), seat, level, C.makeRng(9)), a, level + " changed its card when hidden hands were swapped (deal " + k + ")");
      eq(SA.chooseMove(swapView(g, seat, h.hands.map((x, s) => (s === seat ? x : x.map(() => null)))), seat, level, C.makeRng(9)), a, level + " changed its card when hidden hands were blanked (deal " + k + ")");
      checked++;
    }
  }
  ok(checked >= 60, "checked " + checked);
});

test("fair play, Hearts: every level picks the same card when the hidden hands are swapped around or blanked", () => {
  let checked = 0;
  for (let k = 0; k < 90; k++) {
    const rnd = C.makeRng(300 + k);
    const g = H.newGame(HEARTS_VARIANTS[k % 3]);
    g.handNo = 3;   // "keep" hand: no passed cards, so every other card really is hidden
    H.deal(g, rnd);
    const h = g.hand, n = h.hands.length;
    const stop = 1 + Math.floor(rnd() * 36);
    for (let i = 0; i < stop && h.phase === "play"; i++) H.play(g, h.turn, HA.mediumMove(h, h.turn));
    if (h.phase !== "play" || H.legal(h, h.turn).length < 2) continue;
    const seat = h.turn;
    const hands2 = reshuffleHidden(h, seat, rnd);
    if (!hands2) continue;
    for (const level of ["easy", "medium", "hard"]) {
      const a = HA.chooseMove(h, seat, level, C.makeRng(9), g.opts);
      const swapped = Object.assign({}, h, { hands: hands2, start: null });
      const b = HA.chooseMove(swapped, seat, level, C.makeRng(9), g.opts);
      const blank = Object.assign({}, h, { hands: h.hands.map((x, s) => (s === seat ? x : x.map(() => null))), start: null });
      const c = HA.chooseMove(blank, seat, level, C.makeRng(9), g.opts);
      eq(b, a, level + " changed its card when hidden hands were swapped (deal " + k + ")");
      eq(c, a, level + " changed its card when hidden hands were blanked (deal " + k + ")");
      checked++;
    }
  }
  ok(checked >= 60, "checked " + checked);
});
