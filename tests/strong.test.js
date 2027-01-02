// The look-ahead trials (tools/strong/*-x.js): same as Hard with the switches off, honest with them on,
// and the test-only peeking player is caught by the same check.   node tests/strong.test.js
const { test, eq, ok } = require("./t.js");
const { Worker, isMainThread, parentPort } = require("worker_threads");
if (isMainThread) {
  // arena.js runs a match when it is the main thread, so its views are tested from a worker.
  new Worker(__filename, { workerData: {} }).on("error", (e) => { console.error(e); process.exitCode = 1; }).on("message", (bad) => { if (bad) process.exitCode = 1; });
} else main();

function main() {
  const C = require("../js/cards.js"), H = require("../js/hearts.js"), S = require("../js/spades.js");
  const HA = require("../js/hearts-ai.js"), SA = require("../js/spades-ai.js");
  const HX = require("../tools/strong/hearts-x.js"), SX = require("../tools/strong/spades-x.js");
  const { heartsView, spadesView } = require("../tools/arena.js");
  let bad = 0;
  const check = (name, fn) => test(name, () => { try { fn(); } catch (e) { bad++; throw e; } });
  const set = (X, name, o) => { X.LEVELS[name] = Object.assign({}, X.LEVELS.hard, o); return name; };

  function heartsAt(k, stopAt) {
    const rnd = C.makeRng(400 + k), g = H.newGame({});
    g.handNo = k; g.scores = [k % 90, (k * 7) % 95, (k * 13) % 95, (k * 29) % 95];
    H.deal(g, rnd);
    const before = g.hand.hands.map((x) => x.slice());
    if (g.hand.phase === "pass") for (let s = 0; s < 4; s++) H.submitPass(g, s, HA.choosePass(g.hand.hands[s], "medium"));
    for (let i = 0; i < stopAt && g.hand.phase === "play"; i++) H.play(g, g.hand.turn, HA.mediumMove(g.hand, g.hand.turn));
    return { g, before, rnd };
  }
  function spadesAt(k, stopAt) {
    const rnd = C.makeRng(800 + k), g = S.newGame({});
    g.dealer = k % 4; g.scores = [(k * 37) % 480, (k * 53) % 480]; g.bags = [k % 10, (k * 3) % 10];
    S.deal(g, rnd);
    for (let b = 0; b < (stopAt < 0 ? k % 4 : 4); b++) S.submitBid(g, g.hand.bidTurn, k % 5 === b ? 0 : SA.mediumBid(g, g.hand.bidTurn), false);
    for (let i = 0; i < stopAt && g.hand.phase === "play"; i++) S.play(g, g.hand.turn, SA.mediumMove(g.hand, g.hand.turn));
    return { g, rnd };
  }

  check("switches off = today's Hard, Hearts: same card and same pass", () => {
    let n = 0, p = 0;
    for (let k = 0; k < 120; k++) {
      const { g, before } = heartsAt(k, 1 + (k * 5) % 45), h = g.hand;
      if (h.phase === "play" && H.legal(h, h.turn).length > 1) {
        const v = heartsView(h, h.turn);
        eq(HX.chooseMove(v, h.turn, "hard", C.makeRng(k), g.opts, g.scores), HA.chooseMove(v, h.turn, "hard", C.makeRng(k), g.opts)); n++;
      }
      if (h.passOffset && k < 24) {
        const ctx = { offset: h.passOffset, players: 4, opts: g.opts, scores: g.scores, seat: k % 4 };
        eq(HX.choosePass(before[k % 4], "hard", C.makeRng(k), ctx), HA.choosePass(before[k % 4], "hard", C.makeRng(k), ctx)); p++;
      }
    }
    ok(n > 60 && p > 15, n + " cards, " + p + " passes");
  });
  check("switches off = today's Hard, Spades: same card and same bid", () => {
    let n = 0, b = 0;
    for (let k = 0; k < 120; k++) {
      const { g } = spadesAt(k, 1 + (k * 5) % 45), h = g.hand;
      if (h.phase === "play" && S.legal(h, h.turn).length > 1) {
        const v = spadesView(g, h.turn);
        eq(SX.chooseMove(v, h.turn, "hard", C.makeRng(k)), SA.chooseMove(v, h.turn, "hard", C.makeRng(k))); n++;
      }
      if (k < 30) {
        const q = spadesAt(k, -1).g, s = q.hand.bidTurn, v = spadesView(q, s);
        eq(SX.chooseBid(v, s, "hard", C.makeRng(k)), SA.chooseBid(v, s, "hard", C.makeRng(k))); b++;
      }
    }
    ok(n > 60 && b === 30, n + " cards, " + b + " bids");
  });

  /** The hidden hands exchanged between the other seats, in line with the voids shown and `fixed` cards. */
  function swapHidden(h, seat, rnd, fixedTo, fixedCards) {
    const pool = [];
    for (let s = 0; s < 4; s++) if (s !== seat) pool.push(...h.hands[s]);
    for (let t = 0; t < 300; t++) {
      C.shuffle(pool, rnd);
      let k = 0, good = true;
      const hands = h.hands.map((x, s) => { if (s === seat) return x.slice(); const y = C.sortCards(pool.slice(k, k + x.length)); k += x.length; if (y.some((c) => h.voids[s][C.suit(c)])) good = false; return y; });
      if (good && fixedCards) for (const c of fixedCards) if (!h.played[c] && !h.hands[seat].includes(c) && !hands[fixedTo].includes(c)) good = false;
      if (good) return hands;
    }
    return null;
  }
  const HP = { honest: [["deep", { deep: 2, worlds: 12 }], ["win", { win: 1, worlds: 60 }]], peek: ["peek", { peek: 1 }] };

  check("honest, Hearts: same view and same card when the hidden hands are exchanged; the peeker is caught", () => {
    let n = 0, caught = 0;
    for (const [name, o] of HP.honest) set(HX, name, o);
    set(HX, "peek", HP.peek[1]);
    for (let k = 0; k < 60; k++) {
      const { g, rnd } = heartsAt(k, 4 + (k * 5) % 30), h = g.hand, s = h.turn;
      if (h.phase !== "play" || H.legal(h, s).length < 2) continue;
      const other = swapHidden(h, s, rnd, h.passOffset ? (s + h.passOffset) % 4 : -1, h.passOffset ? h.passes[s] : null);
      if (!other) continue;
      const h2 = Object.assign({}, h, { hands: other });
      const v1 = heartsView(h, s), v2 = heartsView(h2, s);
      eq(JSON.stringify(v2), JSON.stringify(v1), "the view shows something hidden");
      for (const [name] of HP.honest) eq(HX.chooseMove(v2, s, name, C.makeRng(3), g.opts, g.scores), HX.chooseMove(v1, s, name, C.makeRng(3), g.opts, g.scores), name);
      if (HX.chooseMove(v2, s, "peek", C.makeRng(3), g.opts, g.scores, other) !== HX.chooseMove(v1, s, "peek", C.makeRng(3), g.opts, g.scores, h.hands)) caught++;
      n++;
    }
    ok(n >= 30 && caught >= 5, n + " questions, peeker caught " + caught);
  });
  check("honest, Spades: same view, card and bid when the hidden hands are exchanged; the peeker is caught", () => {
    let n = 0, caught = 0, bids = 0, bidsCaught = 0;
    for (const [name, o] of HP.honest) set(SX, name, o);
    set(SX, "peek", HP.peek[1]);
    for (let k = 0; k < 60; k++) {
      for (const stop of [4 + (k * 5) % 30, -1]) {
        const { g, rnd } = spadesAt(k, stop), h = g.hand, bidding = h.phase === "bid", s = bidding ? h.bidTurn : h.turn;
        if (!bidding && (h.phase !== "play" || S.legal(h, s).length < 2)) continue;
        const other = swapHidden(h, s, rnd);
        if (!other) continue;
        const v1 = spadesView(g, s), v2 = spadesView(Object.assign({}, g, { hand: Object.assign({}, h, { hands: other }) }), s);
        eq(JSON.stringify(v2), JSON.stringify(v1), "the view shows something hidden");
        const ask = (v, name, truth) => (bidding ? SX.chooseBid(v, s, name, C.makeRng(3), truth) : SX.chooseMove(v, s, name, C.makeRng(3), truth));
        for (const [name] of HP.honest) eq(ask(v2, name), ask(v1, name), name);
        const c = ask(v2, "peek", other) !== ask(v1, "peek", h.hands) ? 1 : 0;
        if (bidding) { bids++; bidsCaught += c; } else { n++; caught += c; }
      }
    }
    ok(n >= 30 && caught >= 5 && bids >= 30 && bidsCaught >= 5, `${n} cards (${caught} caught), ${bids} bids (${bidsCaught} caught)`);
  });

  check("the peeker really has the true hands: among Medium players its forecast never gets worse and comes true exactly", () => {
    let n = 0;
    for (let k = 0; k < 40; k++) {
      { const { g } = heartsAt(k, 0), h = g.hand, me = k % 4; let last = null;
        while (h.phase === "play") {
          const s = h.turn;
          if (s !== me) { H.play(g, s, HA.mediumMove(h, s)); continue; }
          const r = HX.search(heartsView(h, s), s, HX.LEVELS.peek, C.makeRng(1), g.opts, null, h.hands)[0];
          ok(last === null || r.ev <= last + 1e-9, "Hearts forecast got worse"); last = r.ev; n++;
          H.play(g, s, r.card);
        }
        ok(Math.abs(last - HA.value(h, me, g.opts)) < 1e-9, "Hearts forecast " + last + " did not come true"); }
      { const { g } = spadesAt(k, 0), h = g.hand, me = k % 4, bags = g.bags.slice(); let last = null;
        while (h.phase === "play") {
          const s = h.turn;
          if (s !== me) { S.play(g, s, SA.mediumMove(h, s)); continue; }
          const r = SX.search(spadesView(g, s), s, SX.LEVELS.peek, C.makeRng(1), h.hands)[0];
          ok(last === null || r.ev >= last - 1e-9, "Spades forecast got worse"); last = r.ev; n++;
          S.play(g, s, r.card);
        }
        ok(Math.abs(last - SA.value(h, me, Object.assign({}, g, { bags }))) < 1e-9, "Spades forecast " + last + " did not come true"); }
    }
    ok(n > 900, n + " forecasts");
  });

  check("the chance to win: fair shares, exact at the end, more points help in Spades and hurt in Hearts", () => {
    const near = (a, b) => ok(Math.abs(a - b) < 1e-9, a + " vs " + b);
    near(HX.winChance([10, 10, 10, 10], 2, 100), 0.25);
    eq(HX.winChance([101, 40, 50, 60], 1, 100), 1); eq(HX.winChance([101, 40, 50, 60], 2, 100), 0); eq(HX.winChance([101, 40, 40, 60], 2, 100), 0.5);
    ok(HX.winChance([30, 40, 50, 60], 0, 100) > HX.winChance([35, 40, 50, 60], 0, 100));
    near(SX.winChance(100, 100, 3, 3, 500), 0.5);
    eq(SX.winChance(510, 505, 0, 0, 500), 1); eq(SX.winChance(480, 505, 0, 0, 500), 0);
    ok(SX.winChance(200, 180, 0, 0, 500) > SX.winChance(190, 180, 0, 0, 500));
    // The points behind it are the engine's own: judge a played-out hand both ways.
    for (let k = 0; k < 60; k++) {
      const { g } = spadesAt(k, 99), h = g.hand, before = { scores: [(k * 37) % 480, (k * 53) % 480], bags: [k % 10, (k * 3) % 10] };
      const st = { bids: h.bids, tricks: h.tricks };
      const j = SX.makeJudge({ win: 1 }, { opts: g.opts, scores: before.scores, bags: before.bags });
      for (let s = 0; s < 2; s++) near(j(st, s, h.blind, 0), SX.winChance(g.scores[s], g.scores[1 - s], g.bags[s], g.bags[1 - s], 500));
    }
  });
  parentPort.postMessage(bad);
}
