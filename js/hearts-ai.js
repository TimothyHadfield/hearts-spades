/* hearts-ai.js — the Hearts computer players, hints, "points lost" and the moon odds.
 *  Easy   : half its plays are random legal cards, passes 3 random cards.
 *  Medium : rules of thumb (duck under the winner, dump the queen, flush the queen,
 *           void short suits, block a moon, go for the moon when it's nearly there).
 *  Hard   : looks ahead. For each card it could play it deals the unseen cards at random
 *           many times (respecting known voids and the cards it passed), plays the rest of
 *           the hand out with Medium for everyone, and keeps the card with the fewest
 *           expected points.
 * The same look-ahead powers the hint, the "points lost" study and the moon warning,
 * and it only ever uses what the viewer could know (own hand, cards played, voids shown,
 * cards they passed). */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const C = isNode ? require("./cards.js") : root.Cards;
  const H = isNode ? require("./hearts.js") : root.Hearts;
  const { suit, rank, HEARTS, SPADES } = C;
  const QS = H.QS;
  const points = (c, h) => H.points(c, h && h.scheme);
  const nOf = (h) => h.hands.length;

  const LEVELS = {
    easy: { random: 0.5 },
    medium: {},
    hard: { samples: 40, worlds: 120, infer: 0.6, inferQ: 0.25, passWorlds: 60, passPool: 7 },
  };

  const maxBy = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a));
  const minBy = (arr, f) => arr.reduce((a, b) => (f(b) < f(a) ? b : a));
  const hi = (arr) => maxBy(arr, rank);
  const lo = (arr) => minBy(arr, rank);

  // ------------------------------------------------------------------ passing
  /** `ctx` (optional) = {offset, players, opts}: the pass direction lets Hard look ahead. */
  function choosePass(hand, level, rnd, ctx) {
    rnd = rnd || Math.random;
    if (level === "easy") return C.shuffle(hand.slice(), rnd).slice(0, 3);
    const L = LEVELS[level];
    if (L && L.passWorlds && ctx && ctx.offset) return hardPass(hand, rnd, ctx, L);
    const bySuit = [0, 0, 0, 0];
    for (const c of hand) bySuit[suit(c)]++;
    const lowSpades = hand.filter((c) => suit(c) === SPADES && rank(c) < 10).length;
    const danger = (c) => {
      const s = suit(c), r = rank(c);
      if (c === QS) return lowSpades >= 4 ? 2 : 40;
      if (s === SPADES && r > 10) return lowSpades >= 4 ? 3 : 35;
      if (s === SPADES) return r * 0.2;
      let d = r;
      if (s === HEARTS) d += 3;
      if (bySuit[s] <= 2 && s !== HEARTS) d += 5;   // helps make a void
      return d;
    };
    return hand.slice().sort((a, b) => danger(b) - danger(a)).slice(0, 3);
  }

  // ----------------------------------------------------------- moon awareness
  function moonMode(h, seat) {
    let tot = 0;
    for (let s = 0; s < nOf(h); s++) tot += h.taken[s];
    const res = { shoot: false, block: -1 };
    if (tot < H.totalPoints(h.scheme) / 2) return res;
    const holder = h.taken.findIndex((t) => t === tot);
    if (holder < 0) return res;
    if (holder === seat) {
      const mine = new Set(h.hands[seat]);
      let outHearts = 0;
      for (let r = 0; r < 13; r++) {
        const c = C.card(HEARTS, r);
        if (!h.played[c] && !mine.has(c)) outHearts++;
      }
      if (outHearts <= 2 && h.trickNo >= Math.round((h.tricksTotal || 13) * 0.46)) res.shoot = true;
    } else res.block = holder;
    return res;
  }

  // ------------------------------------------------------------ medium player
  function mediumMove(h, seat) {
    const moves = H.legal(h, seat);
    if (moves.length === 1) return moves[0];
    const hand = h.hands[seat];
    const qOut = !h.played[QS];
    const iHoldQ = hand.includes(QS);
    const mode = moonMode(h, seat);

    if (h.trick.length === 0) return leadMove(h, seat, moves, mode, qOut, iHoldQ);

    const led = suit(h.trick[0].card);
    let win = h.trick[0];
    for (const t of h.trick) if (suit(t.card) === led && rank(t.card) > rank(win.card)) win = t;
    let pts = 0;
    for (const t of h.trick) pts += points(t.card, h);
    const last = h.trick.length === nOf(h) - 1;

    if (suit(moves[0]) === led) {
      const under = moves.filter((c) => rank(c) < rank(win.card));
      const over = moves.filter((c) => rank(c) > rank(win.card));
      if (mode.shoot) return over.length ? hi(over) : lo(moves);
      if (mode.block >= 0 && win.seat === mode.block && pts > 0 && over.length) {
        const o = over.filter((c) => c !== QS);
        if (o.length) return last ? lo(o) : hi(o);
      }
      if (led === SPADES) {
        if (iHoldQ) {
          if (rank(win.card) > 10) return QS;       // king or ace is winning: drop the queen on it
          const rest = moves.filter((c) => c !== QS);
          if (!rest.length) return QS;
          const u = rest.filter((c) => rank(c) < rank(win.card));
          if (u.length) return hi(u);
          return last ? hi(rest) : lo(rest);
        }
        if (qOut && !last) return under.length ? hi(under) : lo(moves);
      }
      if (last && pts === 0) return hi(moves);       // safe to win: shed the highest
      if (under.length) return hi(under);
      if (last) return hi(moves);
      return led === HEARTS ? lo(moves) : hi(moves);
    }

    // Can't follow: discard.
    if (mode.shoot) {
      const non = moves.filter((c) => !H.isPoint(c));
      return non.length ? lo(non) : lo(moves);
    }
    if (mode.block >= 0 && win.seat === mode.block) {
      const non = moves.filter((c) => !H.isPoint(c));
      if (non.length) return hi(non);
    }
    if (moves.includes(QS)) return QS;
    const len = [0, 0, 0, 0];
    for (const c of hand) len[suit(c)]++;
    const danger = (c) => {
      let d = rank(c);
      if (suit(c) === SPADES && rank(c) > 10 && qOut && !iHoldQ) d += 30;
      if (suit(c) === HEARTS) d += 6;
      d -= len[suit(c)] * 0.7;
      return d;
    };
    return maxBy(moves, danger);
  }

  function leadMove(h, seat, moves, mode, qOut, iHoldQ) {
    if (mode.shoot) return hi(moves);
    const hand = h.hands[seat];
    const holdHighSpade = hand.some((c) => suit(c) === SPADES && rank(c) > 10);
    // Flush the queen out with low spades when we can't be caught by it.
    if (qOut && !iHoldQ && !holdHighSpade) {
      const sp = moves.filter((c) => suit(c) === SPADES);
      if (sp.length) return hi(sp);
    }
    let best = null, bestScore = Infinity;
    for (let s = 0; s < 4; s++) {
      const inSuit = moves.filter((c) => suit(c) === s);
      if (!inSuit.length) continue;
      const low = lo(inSuit);
      let score = rank(low);
      for (let o = 0; o < nOf(h); o++) if (o !== seat && h.voids[o][s]) score += 6;
      if (s === HEARTS) score += 2;
      if (s === SPADES && (iHoldQ || (holdHighSpade && qOut))) score += 50;
      if (score < bestScore) { bestScore = score; best = low; }
    }
    return best;
  }

  function easyMove(h, seat, rnd) {
    const moves = H.legal(h, seat);
    if (rnd() < LEVELS.easy.random) return moves[Math.floor(rnd() * moves.length)];
    return mediumMove(h, seat);
  }

  // ---------------------------------------------------------------- look-ahead
  /** Deal the cards `seat` can't see, consistent with what it knows. */
  function sampleWorld(h, seat, rnd) {
    const mine = new Set(h.hands[seat]);
    const n = nOf(h);
    const fixed = h.hands.map(() => []);
    const known = new Set();
    if (h.passOffset && h.passes[seat] && h.received[(seat + h.passOffset) % n]) {
      const to = (seat + h.passOffset) % n;
      for (const c of h.passes[seat]) if (!h.played[c]) { fixed[to].push(c); known.add(c); }
    }
    const unseen = [];
    const out = new Set(H.REMOVED[n] || []);
    for (let c = 0; c < 52; c++) if (!h.played[c] && !mine.has(c) && !known.has(c) && !out.has(c)) unseen.push(c);
    const need = h.hands.map((x, s) => (s === seat ? 0 : x.length));
    const hands = C.dealUnseen(unseen, need, fixed, h.voids, rnd);
    hands[seat] = h.hands[seat].slice();
    return hands;
  }

  function simState(h, hands) {
    return {
      hands, trick: h.trick.slice(), leader: h.leader, turn: h.turn, trickNo: h.trickNo,
      taken: h.taken.slice(), tricksWon: h.tricksWon.slice(), heartsBroken: h.heartsBroken,
      jackBy: h.jackBy, queenBreaks: h.queenBreaks, bleed: h.bleed,
      played: h.played.slice(), plays: null, voids: h.voids.map((v) => v.slice()),
      phase: "play", passOffset: h.passOffset, passes: h.hands.map(() => null), received: h.hands.map(() => null),
      tricksTotal: h.tricksTotal || 13, scheme: h.scheme, leadCard: h.leadCard,
    };
  }

  function rollout(st) {
    const T = st.tricksTotal || 13;
    while (st.trickNo < T) H.playRaw(st, st.turn, mediumMove(st, st.turn));
  }

  /** Points for `seat` that also count a moon: equals own points in a normal hand. */
  function value(st, seat, opts) {
    opts = opts || {};
    const n = st.taken.length, T = H.totalPoints(st.scheme);
    const p = H.handPoints(st.taken, opts.moon, opts.jack ? st.jackBy : -1, null, 100, T).pts;
    let others = 0;
    for (let s = 0; s < n; s++) if (s !== seat) others += p[s];
    // (n-1)/n of (mine - others' average) plus an even share: equals your own points in a normal hand.
    return ((n - 1) / n) * (p[seat] - others / (n - 1)) + T / n;
  }

  /**
   * Expected points for each legal card (lower is better), using `samples` random deals
   * of the hidden cards. Returns [{card, ev}] sorted best first.
   */
  function evaluate(h, seat, samples, rnd, opts) {
    const moves = H.legal(h, seat);
    rnd = rnd || Math.random;
    const sums = new Array(moves.length).fill(0);
    for (let k = 0; k < samples; k++) {
      const world = sampleWorld(h, seat, rnd);
      for (let i = 0; i < moves.length; i++) {
        const st = simState(h, world.map((x) => x.slice()));
        H.playRaw(st, seat, moves[i]);
        rollout(st);
        sums[i] += value(st, seat, opts);
      }
    }
    return moves.map((card, i) => ({ card, ev: sums[i] / samples })).sort((a, b) => a.ev - b.ev);
  }

  // ====================================================================== fast simulator
  // The same rules and the same Medium rules of thumb as above, on bit masks (one 13-bit mask per
  // seat and suit) with no allocation, so a hand plays out in a few microseconds. Hard runs
  // thousands of these per move. tests/ai.test.js checks it card for card against the code above.
  const POP = new Uint8Array(8192);
  for (let i = 1; i < 8192; i++) POP[i] = POP[i >> 1] + (i & 1);
  const top = (m) => 31 - Math.clz32(m);
  const low = (m) => 31 - Math.clz32(m & -m);
  const QBIT = 1 << 10, HIGHSP = (1 << 11) | (1 << 12), ALL13 = 8191;
  const JD = H.JD;
  const PTS = {};
  for (const sch of ["standard", "maria", "spot"]) { PTS[sch] = new Int16Array(52); for (let c = 0; c < 52; c++) PTS[sch][c] = H.points(c, sch); }

  function newSim(n) {
    return {
      n, T: 13, hm: new Int32Array(n * 4), pm: new Int32Array(4), tk: new Int32Array(n), vd: new Int32Array(n),
      ts: new Int32Array(n), tc: new Int32Array(n), tlen: 0, leader: 0, turn: 0, trickNo: 0, broken: 0, jackBy: -1,
      tot: 0, qb: 0, bleed: 0, leadCard: 0, PT: PTS.standard, total: 26, shootFrom: 6, jackOn: 0, lm: new Int32Array(4),
    };
  }
  function copySim(d, s) {
    d.hm.set(s.hm); d.pm.set(s.pm); d.tk.set(s.tk); d.vd.set(s.vd);
    if (s.tlen) { d.ts.set(s.ts); d.tc.set(s.tc); }
    d.tlen = s.tlen; d.leader = s.leader; d.turn = s.turn; d.trickNo = s.trickNo; d.broken = s.broken; d.jackBy = s.jackBy; d.tot = s.tot;
    d.T = s.T; d.qb = s.qb; d.bleed = s.bleed; d.leadCard = s.leadCard; d.PT = s.PT; d.total = s.total; d.shootFrom = s.shootFrom; d.jackOn = s.jackOn;
    return d;
  }

  /** Everything `seat` can see of hand `h`, as a simulator state (other hands left empty). */
  function simFrom(h, seat, opts) {
    const n = nOf(h), st = newSim(n);
    st.T = h.tricksTotal || 13;
    if (seat >= 0) for (const c of h.hands[seat]) st.hm[seat * 4 + suit(c)] |= 1 << rank(c);
    for (let c = 0; c < 52; c++) if (h.played[c]) st.pm[suit(c)] |= 1 << rank(c);
    for (let s = 0; s < n; s++) {
      st.tk[s] = h.taken[s]; st.tot += h.taken[s];
      for (let x = 0; x < 4; x++) if (h.voids[s][x]) st.vd[s] |= 1 << x;
    }
    for (const t of h.trick) { st.ts[st.tlen] = t.seat; st.tc[st.tlen] = t.card; st.tlen++; }
    st.leader = h.leader; st.turn = h.turn; st.trickNo = h.trickNo; st.broken = h.heartsBroken ? 1 : 0;
    st.jackBy = h.jackBy === undefined || h.jackBy === null ? -1 : h.jackBy;
    st.qb = h.queenBreaks ? 1 : 0; st.bleed = h.bleed ? 1 : 0;
    st.leadCard = h.leadCard != null && h.leadCard >= 0 ? h.leadCard : H.TWO_CLUBS;
    st.PT = PTS[h.scheme] || PTS.standard; st.total = H.totalPoints(h.scheme);
    st.shootFrom = Math.round(st.T * 0.46);
    st.jackOn = opts && opts.jack ? 1 : 0;
    return st;
  }

  /** Legal cards of `seat` into lm[suit]; returns how many. Same rules as Hearts.legal. */
  function simLegal(st, seat, lm) {
    const hm = st.hm, b = seat * 4;
    const h0 = hm[b], h1 = hm[b + 1], h2 = hm[b + 2], h3 = hm[b + 3];
    if (st.tlen === 0) {
      if (st.trickNo === 0) {
        const lc = st.leadCard, ls = (lc / 13) | 0, bit = 1 << (lc - ls * 13);
        if (hm[b + ls] & bit) { lm[0] = lm[1] = lm[2] = lm[3] = 0; lm[ls] = bit; return 1; }
      } else if (!st.broken && (h0 | h1 | h2)) { lm[0] = h0; lm[1] = h1; lm[2] = h2; lm[3] = 0; return POP[h0] + POP[h1] + POP[h2]; }
    } else {
      const led = (st.tc[0] / 13) | 0, f = hm[b + led];
      if (f) { lm[0] = lm[1] = lm[2] = lm[3] = 0; lm[led] = f; return POP[f]; }
      if (st.trickNo === 0 && !st.bleed) {
        const s2 = h2 & ~QBIT;
        if (h0 | h1 | s2) { lm[0] = h0; lm[1] = h1; lm[2] = s2; lm[3] = 0; return POP[h0] + POP[h1] + POP[s2]; }
        if (h3) { lm[0] = lm[1] = lm[2] = 0; lm[3] = h3; return POP[h3]; }
      }
    }
    lm[0] = h0; lm[1] = h1; lm[2] = h2; lm[3] = h3;
    return POP[h0] + POP[h1] + POP[h2] + POP[h3];
  }

  /** Play a card (no checks). Same effects as Hearts.playRaw. */
  function simPlay(st, seat, card) {
    const s = (card / 13) | 0, n = st.n;
    st.hm[seat * 4 + s] &= ~(1 << (card - s * 13));
    if (st.tlen) { const led = (st.tc[0] / 13) | 0; if (s !== led) st.vd[seat] |= 1 << led; }
    if (s === HEARTS || (card === QS && st.qb)) st.broken = 1;
    st.ts[st.tlen] = seat; st.tc[st.tlen] = card; st.tlen++;
    st.pm[s] |= 1 << (card - s * 13);
    if (st.tlen < n) { st.turn = seat + 1 === n ? 0 : seat + 1; return; }
    const tc = st.tc, PT = st.PT, led = (tc[0] / 13) | 0;
    let best = tc[0], w = st.ts[0], pts = PT[best], jd = best === JD;
    for (let i = 1; i < n; i++) {
      const c = tc[i];
      pts += PT[c];
      if (c === JD) jd = true;
      if (c > best && ((c / 13) | 0) === led) { best = c; w = st.ts[i]; }
    }
    st.tk[w] += pts; st.tot += pts;
    if (jd) st.jackBy = w;
    st.tlen = 0; st.trickNo++; st.leader = w; st.turn = w;
  }

  // Highest / lowest rank across suit masks; a tie goes to the lower suit number (as in a sorted hand).
  function hiAcross(a, b, c, d) {
    let best = -1, r = -1;
    if (a) { r = top(a); best = r; }
    if (b && top(b) > r) { r = top(b); best = 13 + r; }
    if (c && top(c) > r) { r = top(c); best = 26 + r; }
    if (d && top(d) > r) { r = top(d); best = 39 + r; }
    return best;
  }
  function loAcross(a, b, c, d) {
    let best = -1, r = 99;
    if (a) { r = low(a); best = r; }
    if (b && low(b) < r) { r = low(b); best = 13 + r; }
    if (c && low(c) < r) { r = low(c); best = 26 + r; }
    if (d && low(d) < r) { r = low(d); best = 39 + r; }
    return best;
  }

  /** The Medium player's card for `seat` (identical choices to mediumMove on a sorted hand). */
  function simMedium(st, seat) {
    const lm = st.lm, hm = st.hm, b = seat * 4, n = st.n;
    const cnt = simLegal(st, seat, lm);
    if (cnt === 1) return lm[0] ? top(lm[0]) : lm[1] ? 13 + top(lm[1]) : lm[2] ? 26 + top(lm[2]) : 39 + top(lm[3]);
    const qOut = !(st.pm[SPADES] & QBIT);
    const iHoldQ = (hm[b + SPADES] & QBIT) !== 0;
    let shoot = false, block = -1;
    if (st.tot >= st.total / 2) {
      let holder = -1;
      for (let s = 0; s < n; s++) if (st.tk[s] === st.tot) { holder = s; break; }
      if (holder === seat) {
        if (POP[ALL13 & ~st.pm[HEARTS] & ~hm[b + HEARTS]] <= 2 && st.trickNo >= st.shootFrom) shoot = true;
      } else block = holder;
    }
    if (st.tlen === 0) {
      if (shoot) return hiAcross(lm[0], lm[1], lm[2], lm[3]);
      const holdHigh = (hm[b + SPADES] & HIGHSP) !== 0;
      if (qOut && !iHoldQ && !holdHigh && lm[SPADES]) return 26 + top(lm[SPADES]);
      let best = -1, bestScore = Infinity;
      for (let s = 0; s < 4; s++) {
        const m = lm[s];
        if (!m) continue;
        const r = low(m);
        let score = r;
        for (let o = 0; o < n; o++) if (o !== seat && (st.vd[o] >> s) & 1) score += 6;
        if (s === HEARTS) score += 2;
        if (s === SPADES && (iHoldQ || (holdHigh && qOut))) score += 50;
        if (score < bestScore) { bestScore = score; best = s * 13 + r; }
      }
      return best;
    }
    const tc = st.tc, PT = st.PT, led = (tc[0] / 13) | 0;
    let wc = tc[0], ws = st.ts[0], pts = PT[wc];
    for (let i = 1; i < st.tlen; i++) {
      const c = tc[i];
      pts += PT[c];
      if (c > wc && ((c / 13) | 0) === led) { wc = c; ws = st.ts[i]; }
    }
    const last = st.tlen === n - 1;
    if (hm[b + led]) {
      const m = lm[led], wr = wc - led * 13, base = led * 13;
      const under = m & ((1 << wr) - 1), over = m & ~((2 << wr) - 1);
      if (shoot) return base + (over ? top(over) : low(m));
      if (block >= 0 && ws === block && pts > 0 && over) {
        const o = led === SPADES ? over & ~QBIT : over;
        if (o) return base + (last ? low(o) : top(o));
      }
      if (led === SPADES) {
        if (iHoldQ) {
          if (wr > 10) return QS;
          const rest = m & ~QBIT;
          if (!rest) return QS;
          const u = rest & ((1 << wr) - 1);
          if (u) return base + top(u);
          return base + (last ? top(rest) : low(rest));
        }
        if (qOut && !last) return base + (under ? top(under) : low(m));
      }
      if (last && pts === 0) return base + top(m);
      if (under) return base + top(under);
      if (last) return base + top(m);
      return base + (led === HEARTS ? low(m) : top(m));
    }
    // Can't follow: discard.
    const n2 = lm[2] & ~QBIT, anyNon = lm[0] | lm[1] | n2;
    if (shoot) return anyNon ? loAcross(lm[0], lm[1], n2, 0) : loAcross(lm[0], lm[1], lm[2], lm[3]);
    if (block >= 0 && ws === block && anyNon) return hiAcross(lm[0], lm[1], n2, 0);
    if (lm[SPADES] & QBIT) return QS;
    let best = -1, bestD = -Infinity;
    for (let s = 0; s < 4; s++) {
      const m = lm[s];
      if (!m) continue;
      const r = top(m);
      let d = r;
      if (s === SPADES && r > 10 && qOut && !iHoldQ) d += 30;
      if (s === HEARTS) d += 6;
      d -= POP[hm[b + s]] * 0.7;
      if (d > bestD) { bestD = d; best = s * 13 + r; }
    }
    return best;
  }

  /** Play the hand out with Medium in every seat (stops early once every point is taken). */
  function simRollout(st) {
    const T = st.T;
    while (st.trickNo < T) {
      if (st.tot === st.total && st.tlen === 0 && (!st.jackOn || (st.pm[1] & 512))) break;
      simPlay(st, st.turn, simMedium(st, st.turn));
    }
  }

  /** The same number as value(): `seat`'s points for the hand, a moon counted in. */
  function simValue(st, seat, moonRule) {
    const n = st.n, T = st.total, tk = st.tk;
    let moonBy = -1;
    for (let s = 0; s < n; s++) if (tk[s] === T) { moonBy = s; break; }
    let mine = 0, others = 0;
    for (let s = 0; s < n; s++) {
      let p = tk[s];
      if (moonBy >= 0) p = moonRule === "subtract" ? (s === moonBy ? -T : 0) : (s === moonBy ? 0 : T);
      if (st.jackOn && st.jackBy === s) p -= 10;
      if (s === seat) mine = p; else others += p;
    }
    return ((n - 1) / n) * (mine - others / (n - 1)) + T / n;
  }

  // ----------------------------------------------------- what the seat knows
  /** Everything needed to deal the hidden cards for `seat`: who needs how many, who can't hold what. */
  function knowledge(h, seat) {
    const n = nOf(h);
    const mine = new Set(h.hands[seat]);
    const need = new Int32Array(n), fixed = [];
    for (let s = 0; s < n; s++) { need[s] = s === seat ? 0 : h.hands[s].length; fixed.push([]); }
    const known = new Set();
    // The cards this seat passed are still where they went until they're played.
    if (h.passOffset && h.passes && h.passes[seat] && h.phase !== "pass") {
      const to = (seat + h.passOffset) % n;
      for (const c of h.passes[seat]) if (!h.played[c] && !mine.has(c)) { fixed[to].push(c); known.add(c); }
    }
    const out = new Set(H.REMOVED[n] || []);
    const unseen = [];
    for (let c = 0; c < 52; c++) if (!h.played[c] && !mine.has(c) && !known.has(c) && !out.has(c)) unseen.push(c);
    return { n, seat, need, fixed, unseen, voids: h.voids };
  }

  /** Deal the unseen cards into st.hm for every other seat (uniform when nothing is known). */
  function dealInto(st, K, rnd) {
    const n = K.n, hm = st.hm, unseen = K.unseen, m = unseen.length;
    const left = K._left || (K._left = new Int32Array(n)), pool = K._pool || (K._pool = new Int32Array(52)), ord = K._ord || (K._ord = new Int32Array(52));
    // Seats each suit may go to.
    if (!K.okSuit) {
      K.okSuit = new Int32Array(4);
      for (let x = 0; x < 4; x++) for (let s = 0; s < n; s++) if (s !== K.seat && K.need[s] - K.fixed[s].length > 0 && !(K.voids[s] && K.voids[s][x])) K.okSuit[x] |= 1 << s;
      K.tight = 0;
      for (let x = 0; x < 4; x++) if (POP[K.okSuit[x]] < n - 1) K.tight = 1;
    }
    for (let attempt = 0; attempt < 40; attempt++) {
      for (let s = 0; s < n; s++) {
        if (s === K.seat) continue;
        hm[s * 4] = hm[s * 4 + 1] = hm[s * 4 + 2] = hm[s * 4 + 3] = 0;
        left[s] = K.need[s];
        for (const c of K.fixed[s]) { hm[s * 4 + suit(c)] |= 1 << rank(c); left[s]--; }
      }
      left[K.seat] = 0;
      for (let i = 0; i < m; i++) pool[i] = unseen[i];
      for (let i = m - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
      // Most constrained suits first (fewest seats that may hold them).
      let k = 0;
      if (K.tight) {
        for (let want = 0; want <= n; want++) for (let i = 0; i < m; i++) if (POP[K.okSuit[(pool[i] / 13) | 0]] === want) ord[k++] = pool[i];
      } else for (; k < m; k++) ord[k] = pool[k];
      let failed = false;
      for (let i = 0; i < m && !failed; i++) {
        const c = ord[i], x = (c / 13) | 0, ok = K.okSuit[x];
        let total = 0;
        for (let s = 0; s < n; s++) if ((ok >> s) & 1) total += left[s];
        if (total <= 0) { failed = true; break; }
        let pick = rnd() * total, chosen = -1;
        for (let s = 0; s < n; s++) {
          if (!((ok >> s) & 1) || left[s] <= 0) continue;
          chosen = s;
          pick -= left[s];
          if (pick < 0) break;
        }
        hm[chosen * 4 + x] |= 1 << (c - x * 13);
        left[chosen]--;
      }
      if (!failed) return true;
    }
    // No deal fits what is known (shouldn't happen): deal ignoring voids so play can go on.
    for (let s = 0; s < n; s++) {
      if (s === K.seat) continue;
      hm[s * 4] = hm[s * 4 + 1] = hm[s * 4 + 2] = hm[s * 4 + 3] = 0;
      left[s] = K.need[s];
      for (const c of K.fixed[s]) { hm[s * 4 + suit(c)] |= 1 << rank(c); left[s]--; }
    }
    let s = 0;
    for (let i = 0; i < m; i++) {
      while (s === K.seat || left[s] <= 0) s++;
      const c = pool[i], x = (c / 13) | 0;
      hm[s * 4 + x] |= 1 << (c - x * 13); left[s]--;
    }
    return false;
  }

  /**
   * How well a dealt world fits the cards the others have actually played: replay the hand and,
   * at every choice another seat had, compare its card with what a sensible player holding those
   * cards would have played. Returns a weight in (0, 1]; worlds that make the play look odd count less.
   */
  function fitWeight(R, world, cfg) {
    const plays = R.plays;
    if (!plays || !plays.length || cfg.infer >= 1) return 1;
    const st = R.replay || (R.replay = newSim(R.root.n)), n = st.n, root = R.root;
    copySim(st, root);
    st.pm.fill(0); st.tk.fill(0); st.vd.fill(0);
    st.tlen = 0; st.trickNo = 0; st.broken = 0; st.jackBy = -1; st.tot = 0;
    st.hm.set(world.hm);
    for (const p of plays) st.hm[p.seat * 4 + suit(p.card)] |= 1 << rank(p.card);
    st.leader = st.turn = plays[0].seat;
    let w = 1;
    const me = R.seat, lm = st.lm;
    for (let i = 0; i < plays.length; i++) {
      const p = plays[i];
      if (p.seat !== me) {
        const want = simMedium(st, p.seat);
        if (want !== p.card) w *= want === QS ? cfg.inferQ : cfg.infer;
      }
      simPlay(st, p.seat, p.card);
    }
    return w;
  }

  // ------------------------------------------------------------- the Hard player
  /**
   * Expected points for each legal card (lower is better), best first: deals the hidden cards
   * `cfg.worlds` times (weighted by how well each deal explains the play so far) and plays each
   * card out in every deal.
   */
  function search(h, seat, cfg, rnd, opts) {
    const moves = H.legal(h, seat);
    const root = simFrom(h, seat, opts), K = knowledge(h, seat);
    const R = { root, seat, plays: h.plays && h.plays.length && h.plays.length === countPlayed(h) ? h.plays : null };
    const world = newSim(root.n), st = newSim(root.n);
    const moon = opts && opts.moon;
    const sums = new Float64Array(moves.length);
    let wsum = 0;
    for (let k = 0; k < cfg.worlds; k++) {
      copySim(world, root);
      dealInto(world, K, rnd);
      const w = fitWeight(R, world, cfg);
      wsum += w;
      for (let i = 0; i < moves.length; i++) {
        copySim(st, world);
        simPlay(st, seat, moves[i]);
        simRollout(st);
        sums[i] += w * simValue(st, seat, moon);
      }
    }
    return moves.map((card, i) => ({ card, ev: sums[i] / wsum })).sort((a, b) => a.ev - b.ev);
  }
  function countPlayed(h) { let k = 0; for (let c = 0; c < 52; c++) if (h.played[c]) k++; return k; }

  function hardMove(h, seat, rnd, opts, samples, level) {
    const moves = H.legal(h, seat);
    if (moves.length === 1) return moves[0];
    const cfg = LEVELS[level] || LEVELS.hard;
    if (cfg.old) return evaluate(h, seat, samples || cfg.samples, rnd, opts)[0].card;
    return search(h, seat, samples ? Object.assign({}, cfg, { worlds: samples }) : cfg, rnd, opts)[0].card;
  }

  // ------------------------------------------------------------- the Hard pass
  /** A simulator state at the first lead from full hands (seat 0 = the passer). */
  function simDealt(hands, opts, n, T) {
    const st = newSim(n);
    st.T = T;
    let lead = -1, lc = -1;
    for (const c of [H.TWO_CLUBS, 1]) { for (let s = 0; s < n && lead < 0; s++) if (hands[s].includes(c)) { lead = s; lc = c; } if (lead >= 0) break; }
    for (let s = 0; s < n; s++) for (const c of hands[s]) st.hm[s * 4 + suit(c)] |= 1 << rank(c);
    st.leader = st.turn = Math.max(0, lead); st.leadCard = lc >= 0 ? lc : H.TWO_CLUBS;
    st.qb = opts.queenBreaks ? 1 : 0; st.bleed = opts.bleed ? 1 : 0;
    st.PT = PTS[opts.points] || PTS.standard; st.total = H.totalPoints(opts.points);
    st.shootFrom = Math.round(st.T * 0.46); st.jackOn = opts.jack ? 1 : 0;
    return st;
  }

  /**
   * Pass by look-ahead: the cards the heuristic likes best are combined into candidate passes; each
   * is tried in the same `worlds` random deals of the unseen cards (the others pass with the Medium
   * rule), the hand is played out, and the pass with the fewest expected points wins.
   * Uses only the passer's own hand and the pass direction.
   */
  function hardPass(hand, rnd, ctx, cfg) {
    const n = ctx.players || (hand.length === 17 ? 3 : hand.length === 10 ? 5 : 4);
    const off = ctx.offset, opts = Object.assign({ points: "standard" }, ctx.opts || {});
    const pool = dangerOrder(hand).slice(0, cfg.passPool || 7);   // Medium's pass is the first three
    const cands = [];
    for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (let k = j + 1; k < pool.length; k++) cands.push([pool[i], pool[j], pool[k]]);
    const mine = new Set(hand), out = new Set(H.REMOVED[n] || []);
    const unseen = [];
    for (let c = 0; c < 52; c++) if (!mine.has(c) && !out.has(c)) unseen.push(c);
    const per = hand.length, to = off % n, from = (n - off) % n;
    const sums = new Float64Array(cands.length);
    const st = newSim(n);
    for (let w = 0; w < (cfg.passWorlds || 60); w++) {
      C.shuffle(unseen, rnd);
      const hands = [hand.slice()];
      for (let s = 1; s < n; s++) hands.push(C.sortCards(unseen.slice((s - 1) * per, s * per)));
      const passes = hands.map((x, s) => (s === 0 ? null : choosePass(x, "medium")));
      const base = hands.map((x, s) => (s === 0 ? null : x.filter((c) => !passes[s].includes(c))));
      for (let s = 1; s < n; s++) { const t = (s + off) % n; if (t !== 0) base[t] = base[t].concat(passes[s]); }
      base[0] = hand.concat(passes[from]);
      const b0 = simDealt(base, opts, n, per);   // before our 3 cards move
      for (let i = 0; i < cands.length; i++) {
        const p = cands[i];
        copySim(st, b0);
        for (const c of p) { const bit = 1 << rank(c); st.hm[suit(c)] &= ~bit; st.hm[to * 4 + suit(c)] |= bit; }
        if (p.includes(b0.leadCard)) st.leader = st.turn = to;
        simRollout(st);
        sums[i] += simValue(st, 0, opts.moon);
      }
    }
    let best = 0;
    for (let i = 1; i < cands.length; i++) if (sums[i] < sums[best] - 1e-9) best = i;
    return cands[best].slice();
  }
  /** The whole hand from most to least worth passing, by the Medium pass rule (same score, same order). */
  function dangerOrder(hand) {
    const bySuit = [0, 0, 0, 0];
    for (const c of hand) bySuit[suit(c)]++;
    const lowSpades = hand.filter((c) => suit(c) === SPADES && rank(c) < 10).length;
    const danger = (c) => {
      const s = suit(c), r = rank(c);
      if (c === QS) return lowSpades >= 4 ? 2 : 40;
      if (s === SPADES && r > 10) return lowSpades >= 4 ? 3 : 35;
      if (s === SPADES) return r * 0.2;
      let d = r;
      if (s === HEARTS) d += 3;
      if (bySuit[s] <= 2 && s !== HEARTS) d += 5;
      return d;
    };
    return hand.slice().sort((a, b) => danger(b) - danger(a));
  }

  function chooseMove(h, seat, level, rnd, opts) {
    rnd = rnd || Math.random;
    const L = LEVELS[level] || LEVELS.medium;
    if (L.random) return easyMove(h, seat, rnd);
    if (L.worlds) return hardMove(h, seat, rnd, opts, 0, level);
    return mediumMove(h, seat);
  }

  /** Chance that `target` takes all 26 this hand, seen from `viewer`'s knowledge. */
  function moonChance(h, viewer, target, samples, rnd) {
    let hits = 0;
    for (let k = 0; k < samples; k++) {
      const st = simState(h, sampleWorld(h, viewer, rnd));
      rollout(st);
      if (st.taken[target] === H.totalPoints(st.scheme)) hits++;
    }
    return hits / samples;
  }

  /** Is anyone (other than `viewer`) holding every point taken so far? Returns seat or -1. */
  function moonThreat(h, viewer, minPoints) {
    let tot = 0;
    for (let s = 0; s < nOf(h); s++) tot += h.taken[s];
    if (tot < (minPoints || 1)) return -1;
    const s = h.taken.findIndex((t) => t === tot);
    return s >= 0 && s !== viewer ? s : -1;
  }

  const fast = { newSim, copySim, simFrom, simLegal, simPlay, simMedium, simRollout, simValue, knowledge, dealInto, fitWeight };
  const api = { LEVELS, choosePass, mediumMove, easyMove, hardMove, chooseMove, evaluate, search, sampleWorld, simState, rollout, value, moonChance, moonThreat, moonMode, fast };
  if (isNode) module.exports = api;
  else root.HeartsAI = api;
})(typeof self !== "undefined" ? self : globalThis);
