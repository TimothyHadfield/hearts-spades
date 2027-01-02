/* spades-ai.js — Spades computer players, the bid advisor, hints and "points lost".
 *  Easy   : bids by a rough count with noise, half its plays random. Never bids nil.
 *  Medium : bids by counting likely winners; plays by rules of thumb (win when the team
 *           still needs tricks, duck to avoid bags, cover a partner's nil, duck under a nil).
 *  Hard   : bids by simulation (deals the unseen cards many times, plays them out, picks the
 *           bid with the best expected score, nil included) and plays by look-ahead
 *           (tries each card against many deals of the hidden cards, keeps the best).
 *           "Best" is the chance to win the game from the score, not the points of the hand,
 *           under the rules where that was measured (playsForGame); elsewhere it is the points.
 * Everything here uses only what the seat could know. */
(function (root) {
  "use strict";
  const isNode = typeof module !== "undefined" && module.exports;
  const C = isNode ? require("./cards.js") : root.Cards;
  const S = isNode ? require("./spades.js") : root.Spades;
  const { suit, rank, SPADES } = C;
  const team = S.team;

  const LEVELS = { easy: { random: 0.5 }, medium: {}, hard: { samples: 30, bidSims: 120, worlds: 150, bidWorlds: 300, bidInfer: 0.5, nilBias: 60, playInfer: 1, win: 1 } };

  const maxBy = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a));
  const minBy = (arr, f) => arr.reduce((a, b) => (f(b) < f(a) ? b : a));
  // Card strength in a trick: spades above everything, then rank.
  const power = (c) => rank(c) + (suit(c) === SPADES ? 13 : 0);
  const hi = (arr) => maxBy(arr, power);
  const lo = (arr) => minBy(arr, power);

  // ------------------------------------------------------------------ bidding
  // House rules put up to three spades above the ace (Big Joker 15, Little Joker 14, high 2♠ 13).
  // For counting, rank spades by place from the top, so the top spade in play always counts as an "ace".
  function spadeRanker(opts) {
    const o = opts || {};
    const highs = [];
    if (o.jokers) highs.push(15, 14);
    if (o.deucesHigh) highs.push(13);
    return (r) => (r >= 13 ? 12 - highs.indexOf(r) : r - highs.length);
  }

  /** Rough count of tricks a hand should take (used by Medium and as Hard's starting point). */
  function countTricks(hand, opts) {
    const sr = spadeRanker(opts);
    const bySuit = [[], [], [], []];
    for (const c of hand) bySuit[suit(c)].push(suit(c) === SPADES ? sr(rank(c)) : rank(c));
    for (const s of bySuit) s.sort((a, b) => b - a);
    let t = 0;
    for (let s = 0; s < 4; s++) {
      if (s === SPADES) continue;
      const r = bySuit[s], n = r.length;
      if (r.includes(12)) t += n <= 6 ? 0.95 : 0.7;
      if (r.includes(11)) t += n >= 2 && n <= 5 ? 0.75 : n === 1 ? 0.1 : 0.4;
      if (r.includes(10) && n >= 3 && n <= 4 && (r.includes(12) || r.includes(11))) t += 0.3;
    }
    const sp = bySuit[SPADES], ns = sp.length;
    let spTricks = 0;
    if (sp.includes(12)) spTricks += 1;
    if (sp.includes(11)) spTricks += ns >= 2 ? 0.9 : 0.4;
    if (sp.includes(10)) spTricks += ns >= 3 ? 0.65 : 0.2;
    if (sp.includes(9)) spTricks += ns >= 4 ? 0.35 : 0;
    if (ns > 3) spTricks += (ns - 3) * 0.75;
    t += spTricks;
    // Ruffing short suits with spare spades.
    let spare = Math.max(0, ns - 2);
    for (let s = 0; s < 4 && spare > 0; s++) {
      if (s === SPADES) continue;
      const n = bySuit[s].length;
      const v = n === 0 ? 0.8 : n === 1 ? 0.5 : n === 2 ? 0.15 : 0;
      if (v) { t += v; spare--; }
    }
    return t;
  }

  /** Is this hand a sensible nil? */
  function nilLooksGood(hand, opts) {
    const sr = spadeRanker(opts);
    const sp = hand.filter((c) => suit(c) === SPADES);
    if (sp.some((c) => sr(rank(c)) >= 9) || sp.length > 3) return false;
    for (let s = 0; s < 4; s++) {
      const r = hand.filter((c) => suit(c) === s).map((c) => (s === SPADES ? sr(rank(c)) : rank(c)));
      if (r.includes(12) || (r.includes(11) && r.length < 4)) return false;
      if (r.length && Math.min(...r) >= 7 && r.length <= 2) return false;
    }
    return countTricks(hand, opts) < 1.6;
  }

  function mediumBid(game, seat) {
    const h = game.hand, hand = h.hands[seat];
    if (game.opts.nil && nilLooksGood(hand, game.opts) && h.bids[(seat + 2) % 4] !== 0) return 0;
    let b = Math.round(countTricks(hand, game.opts));
    if (h.bids[(seat + 2) % 4] === 0) b += 1;         // partner is nil: we carry the team
    b = Math.max(game.opts.nil ? 1 : 1, Math.min(13, b));
    return b;
  }

  function easyBid(game, seat, rnd) {
    let b = Math.round(countTricks(game.hand.hands[seat], game.opts) + (rnd() * 2 - 1));
    return Math.max(1, Math.min(13, b));
  }

  // ------------------------------------------------------------- the trick state
  function current(h) {
    const led = suit(h.trick[0].card);
    let w = h.trick[0];
    for (const t of h.trick) {
      const ws = suit(w.card), ts = suit(t.card);
      if (ts === ws ? rank(t.card) > rank(w.card) : ts === SPADES) w = t;
    }
    return { led, win: w };
  }
  const beats = (c, w) => (suit(c) === suit(w) ? rank(c) > rank(w) : suit(c) === SPADES);

  // The cards in this hand's deck (house rules swap some cards for jokers / a high 2♠).
  const deckOf = (h) => h.deck || C.deck();

  /** Highest card still unplayed in a suit, excluding `exceptHand` cards? */
  function isBoss(h, c, hand) {
    const s = suit(c), r = rank(c);
    for (const x of deckOf(h)) {
      if (suit(x) === s && rank(x) > r && !h.played[x] && !hand.includes(x)) return false;
    }
    return true;
  }

  function teamNeed(h, t) {
    let contract = 0, made = 0;
    for (const s of [t, t + 2]) if (h.bids[s] > 0) { contract += h.bids[s]; made += h.tricks[s]; }
    return contract - made;
  }

  // ------------------------------------------------------------ medium player
  function mediumMove(h, seat) {
    const moves = S.legal(h, seat);
    if (moves.length === 1) return moves[0];
    const hand = h.hands[seat];
    const t = team(seat), partner = (seat + 2) % 4;
    if (h.bids[seat] === 0) return nilMove(h, seat, moves);
    const partnerNil = h.bids[partner] === 0 && h.tricks[partner] === 0;
    const need = teamNeed(h, t);
    const want = need > 0 || partnerNil;
    const oppNil = [1, 3].map((o) => (seat + o) % 4).filter((o) => h.bids[o] === 0 && h.tricks[o] === 0);

    if (h.trick.length === 0) {
      if (partnerNil) {
        const side = moves.filter((c) => suit(c) !== SPADES);
        return hi(side.length ? side : moves);
      }
      if (want) {
        const boss = moves.filter((c) => isBoss(h, c, hand));
        const bossSide = boss.filter((c) => suit(c) !== SPADES);
        if (bossSide.length) return hi(bossSide);
        if (boss.length) return hi(boss);
        // Lead low from the shortest side suit, to ruff it later.
        const side = moves.filter((c) => suit(c) !== SPADES);
        if (side.length) {
          const len = [0, 0, 0, 0];
          for (const c of hand) len[suit(c)]++;
          return minBy(side, (c) => len[suit(c)] * 20 + rank(c));
        }
        return lo(moves);
      }
      const side = moves.filter((c) => suit(c) !== SPADES);
      return lo(side.length ? side : moves);
    }

    const { led, win } = current(h);
    const last = h.trick.length === 3;
    const winners = moves.filter((c) => beats(c, win.card));
    const losers = moves.filter((c) => !beats(c, win.card));
    const following = suit(moves[0]) === led;

    if (oppNil.includes(win.seat) && losers.length) return hi(losers);   // let the nil bidder win it
    if (win.seat === partner) {
      if (partnerNil) return winners.length ? lo(winners) : (losers.length ? hi(losers) : lo(moves));
      if (losers.length) return following ? lo(losers) : lo(losers.filter((c) => suit(c) !== SPADES).length ? losers.filter((c) => suit(c) !== SPADES) : losers);
      return lo(moves);
    }
    // An opponent (or nobody we care about) is winning.
    if (want && winners.length) {
      if (last) return lo(winners);
      const bossW = winners.filter((c) => suit(c) === led && isBoss(h, c, hand));
      if (bossW.length) return lo(bossW);
      return following ? hi(winners) : lo(winners);
    }
    if (losers.length) {
      if (!want) return hi(losers);              // dodge bags, shed high cards
      const side = losers.filter((c) => suit(c) !== SPADES);
      return lo(side.length ? side : losers);
    }
    return last ? hi(moves) : lo(moves);
  }

  function nilMove(h, seat, moves) {
    if (h.trick.length === 0) {
      const side = moves.filter((c) => suit(c) !== SPADES);
      return lo(side.length ? side : moves);
    }
    const { win } = current(h);
    const losers = moves.filter((c) => !beats(c, win.card));
    if (losers.length) return hi(losers);
    return h.trick.length === 3 ? hi(moves) : lo(moves);
  }

  function easyMove(h, seat, rnd) {
    const moves = S.legal(h, seat);
    if (rnd() < LEVELS.easy.random) return moves[Math.floor(rnd() * moves.length)];
    return mediumMove(h, seat);
  }

  // --------------------------------------------------------------- look-ahead
  function sampleWorld(h, seat, rnd) {
    const mine = new Set(h.hands[seat]);
    const fixed = [[], [], [], []], known = new Set();
    const x = h.exchange;
    if (x && x.given && x.back) {
      // Both partners saw the swap: each knows where the other's 2 cards went.
      const partner = (x.nilSeat + 2) % 4;
      // given: nil bidder -> partner; back: partner -> nil bidder.
      if (seat === x.nilSeat) for (const c of x.given) if (!h.played[c]) { fixed[partner].push(c); known.add(c); }
      if (seat === partner) for (const c of x.back) if (!h.played[c]) { fixed[x.nilSeat].push(c); known.add(c); }
    }
    const unseen = [];
    for (const c of deckOf(h)) if (!h.played[c] && !mine.has(c) && !known.has(c)) unseen.push(c);
    const need = [0, 1, 2, 3].map((s) => (s === seat ? 0 : h.hands[s].length));
    const hands = C.dealUnseen(unseen, need, fixed, h.voids, rnd);
    hands[seat] = h.hands[seat].slice();
    return hands;
  }

  function simState(h, hands) {
    return {
      hands, bids: h.bids.slice(), blind: h.blind.slice(), trick: h.trick.slice(), leader: h.leader, turn: h.turn,
      trickNo: h.trickNo, tricks: h.tricks.slice(), spadesBroken: h.spadesBroken, spadesLead: h.spadesLead, deck: h.deck,
      firstLead2c: h.firstLead2c, played: h.played.slice(), plays: null, voids: h.voids.map((v) => v.slice()), phase: "play",
    };
  }

  function rollout(st) {
    while (st.trickNo < 13) S.playRaw(st, st.turn, mediumMove(st, st.turn));
  }

  /** Our hand score minus theirs, with a small shadow cost per bag. */
  function value(st, seat, game) {
    const t = team(seat), o = 1 - t;
    const sc = [t, o].map((x) => S.scoreTeam([st.bids[x], st.bids[x + 2]], [st.blind[x], st.blind[x + 2]],
      [st.tricks[x], st.tricks[x + 2]], game.bags[x], game.opts));
    const shadow = game.opts.bagLimit > 0 ? 0.3 * game.opts.bagPenalty / game.opts.bagLimit : 0;
    return (sc[0].points - shadow * sc[0].bagsAdded) - (sc[1].points - shadow * sc[1].bagsAdded);
  }

  /** Expected (our - their) hand points for each legal card, best first (higher is better). */
  function evaluate(game, seat, samples, rnd) {
    const h = game.hand;
    rnd = rnd || Math.random;
    const moves = S.legal(h, seat);
    const sums = new Array(moves.length).fill(0);
    for (let k = 0; k < samples; k++) {
      const world = sampleWorld(h, seat, rnd);
      for (let i = 0; i < moves.length; i++) {
        const st = simState(h, world.map((x) => x.slice()));
        S.playRaw(st, seat, moves[i]);
        rollout(st);
        sums[i] += value(st, seat, game);
      }
    }
    return moves.map((card, i) => ({ card, ev: sums[i] / samples })).sort((a, b) => b.ev - a.ev);
  }

  /**
   * Bid advisor: deals the unseen cards `sims` times and plays each hand out.
   * Returns {dist[0..13] chance of taking k tricks, expected, nilChance, best:{bid, ev}, evs:{bid: ev}}.
   */
  function adviseBid(game, seat, sims, rnd) {
    rnd = rnd || Math.random;
    const h = game.hand;
    const mine = h.hands[seat];
    const unseen = [];
    const mset = new Set(mine);
    for (const c of deckOf(h)) if (!mset.has(c)) unseen.push(c);
    const base = Math.max(1, Math.round(countTricks(mine, game.opts)));
    const dist = new Array(14).fill(0);
    const partner = (seat + 2) % 4;
    const runs = [];      // finished play-outs with our rough bid
    let nilOk = 0, nilEvSum = 0, nilSims = 0;
    const tryNil = game.opts.nil && h.bids[partner] !== 0;
    for (let k = 0; k < sims; k++) {
      const hands = C.dealUnseen(unseen, [0, 1, 2, 3].map((s) => (s === seat ? 0 : 13)), null, null, rnd);
      hands[seat] = mine.slice();
      const fake = { hands, bids: h.bids.slice() };
      for (let s = 0; s < 4; s++) if (fake.bids[s] === null && s !== seat) fake.bids[s] = mediumBid({ hand: fake, opts: game.opts }, s);
      const bidsN = fake.bids.slice(); bidsN[seat] = base;
      const st = playOut(hands, bidsN, h, game);
      dist[st.tricks[seat]]++;
      runs.push({ bids: st.bids, blind: st.blind, tricks: st.tricks });
      if (tryNil && (k % 2 === 0)) {
        const bidsZ = fake.bids.slice(); bidsZ[seat] = 0;
        const sz = playOut(hands, bidsZ, h, game);
        if (sz.tricks[seat] === 0) nilOk++;
        nilEvSum += value(sz, seat, game);
        nilSims++;
      }
    }
    let expected = 0;
    for (let i = 0; i < 14; i++) { dist[i] /= sims; expected += i * dist[i]; }
    // Expected hand score for each sensible bid, from the same play-outs.
    const evs = {};
    const lo = Math.max(1, Math.min(base, Math.round(expected)) - 2), hiB = Math.min(13, Math.max(base, Math.round(expected)) + 2);
    for (let b = lo; b <= hiB; b++) {
      let sum = 0;
      for (const r of runs) { const bb = r.bids.slice(); bb[seat] = b; sum += value({ bids: bb, blind: r.blind, tricks: r.tricks }, seat, game); }
      evs[b] = sum / sims;
    }
    if (nilSims) evs[0] = nilEvSum / nilSims;
    let best = null;
    for (const b in evs) if (!best || evs[b] > best.ev) best = { bid: +b, ev: evs[b] };
    return { dist, expected, nilChance: nilSims ? nilOk / nilSims : null, best, evs, rough: base };
  }

  function playOut(hands, bids, h, game) {
    const st = {
      hands: hands.map((x) => x.slice()), bids, blind: h.blind.slice(), trick: [], trickNo: 0,
      tricks: [0, 0, 0, 0], spadesBroken: false, spadesLead: game.opts.spadesLead, firstLead2c: game.opts.firstLead === "2c",
      deck: h.deck, played: new Array(55).fill(0), plays: null, voids: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], phase: "play",
    };
    let lead = (h.dealer + 1) % 4;
    if (st.firstLead2c) for (let s = 0; s < 4; s++) if (st.hands[s].includes(0)) lead = s;
    st.leader = st.turn = lead;
    rollout(st);
    return st;
  }

  function hardBid(game, seat, rnd, level) {
    const L = LEVELS[level || "hard"] || LEVELS.hard;
    if (L.bidWorlds) return fastBid(game, seat, L, rnd || Math.random);
    const a = adviseBid(game, seat, L.bidSims, rnd);
    return a.best.bid;
  }

  function chooseBid(game, seat, level, rnd) {
    rnd = rnd || Math.random;
    const L = LEVELS[level] || LEVELS.medium;
    const b = level === "easy" ? easyBid(game, seat, rnd) : (L.bidWorlds || L.bidSims) ? hardBid(game, seat, rnd, level) : mediumBid(game, seat);
    // Bidding variants (Whiz, Mirror, Suicide) limit the bids: take the allowed one nearest the
    // bid we'd like (a tie goes to the lower bid).
    const ok = S.allowedBids ? S.allowedBids(game, seat) : null;
    if (!ok || !ok.length || ok.includes(b)) return b;
    return ok.reduce((a, x) => (Math.abs(x - b) < Math.abs(a - b) ? x : a));
  }

  function chooseMove(game, seat, level, rnd) {
    rnd = rnd || Math.random;
    const h = game.hand;
    if (level === "easy") return easyMove(h, seat, rnd);
    const L = LEVELS[level];
    if (L && (L.worlds || L.samples)) {
      const moves = S.legal(h, seat);
      if (moves.length === 1) return moves[0];
      if (L.worlds) return search(game, seat, L, rnd)[0].card;
      return evaluate(game, seat, L.samples, rnd)[0].card;
    }
    return mediumMove(h, seat);
  }

  /** Blind nil swap: the nil bidder hands over its two highest cards; the partner returns its two lowest. */
  function chooseExchange(hand, isNilBidder) {
    const sorted = hand.slice().sort((a, b) => power(a) - power(b));
    return isNilBidder ? sorted.slice(-2) : sorted.slice(0, 2);
  }

  /** Chance the viewer's team makes its bid (and each live nil survives), played out from here. */
  function makeChance(h, viewer, N, rnd) {
    rnd = rnd || Math.random;
    const mate = (viewer + 2) % 4;
    let made = 0;
    const nilOk = [0, 0, 0, 0];
    const contract = (h.bids[viewer] || 0) + (h.bids[mate] || 0);
    for (let i = 0; i < N; i++) {
      const w = sampleWorld(h, viewer, rnd);
      const st = Object.assign({}, h, { hands: w, trick: h.trick.slice(), tricks: h.tricks.slice(), played: h.played.slice(), plays: null, voids: h.voids.map((v) => v.slice()) });
      while (st.trickNo < 13) S.playRaw(st, st.turn, mediumMove(st, st.turn));
      const won = (h.bids[viewer] ? st.tricks[viewer] : 0) + (h.bids[mate] ? st.tricks[mate] : 0);
      if (won >= contract) made++;
      for (let s = 0; s < 4; s++) if (h.bids[s] === 0 && st.tricks[s] === 0) nilOk[s]++;
    }
    return { bid: contract > 0 ? made / N : null, nil: nilOk.map((x) => x / N) };
  }

  // ====================================================================== fast simulator
  // The same rules and the same Medium rules of thumb as above, on bit masks (per seat and suit,
  // bit = rank 0..15, so jokers and the high 2♠ fit), with no allocation. Hard runs thousands of
  // play-outs per decision. tests/ai.test.js checks it card for card against the code above.
  const SU = new Int8Array(55), RK = new Int8Array(55), ID = new Int16Array(64).fill(-1);
  for (let c = 0; c < 55; c++) { SU[c] = suit(c); RK[c] = rank(c); ID[SU[c] * 16 + RK[c]] = c; }
  const POP = new Uint8Array(65536);
  for (let i = 1; i < 65536; i++) POP[i] = POP[i >> 1] + (i & 1);
  const top = (m) => 31 - Math.clz32(m);
  const low = (m) => 31 - Math.clz32(m & -m);
  const above = (r) => ~((2 << r) - 1);   // bits strictly above rank r

  function newSim() {
    return {
      hm: new Int32Array(16), pm: new Int32Array(4), dm: new Int32Array(4), vd: new Int32Array(4),
      bids: new Int32Array(4), tricks: new Int32Array(4), ts: new Int32Array(4), tc: new Int32Array(4),
      tlen: 0, leader: 0, turn: 0, trickNo: 0, broken: 0, anyLead: 0, first2c: 0,
      lm: new Int32Array(4), wm: new Int32Array(4), xm: new Int32Array(4),
    };
  }
  function copySim(d, s) {
    d.hm.set(s.hm); d.pm.set(s.pm); d.dm.set(s.dm); d.vd.set(s.vd); d.bids.set(s.bids); d.tricks.set(s.tricks);
    d.ts.set(s.ts); d.tc.set(s.tc);
    d.tlen = s.tlen; d.leader = s.leader; d.turn = s.turn; d.trickNo = s.trickNo; d.broken = s.broken; d.anyLead = s.anyLead; d.first2c = s.first2c;
    return d;
  }
  const addCard = (m, seat, c) => { m[seat * 4 + SU[c]] |= 1 << RK[c]; };

  /** What `seat` can see of hand `h` as a simulator state (other hands empty; seat -1 = none). */
  function simFrom(h, seat) {
    const st = newSim();
    if (seat >= 0) for (const c of h.hands[seat]) addCard(st.hm, seat, c);
    for (const c of deckOf(h)) { st.dm[SU[c]] |= 1 << RK[c]; if (h.played[c]) st.pm[SU[c]] |= 1 << RK[c]; }
    for (let s = 0; s < 4; s++) {
      st.bids[s] = h.bids[s] === null || h.bids[s] === undefined ? -1 : h.bids[s];
      st.tricks[s] = h.tricks[s];
      for (let x = 0; x < 4; x++) if (h.voids[s][x]) st.vd[s] |= 1 << x;
    }
    for (const t of h.trick) { st.ts[st.tlen] = t.seat; st.tc[st.tlen] = t.card; st.tlen++; }
    st.leader = h.leader; st.turn = h.turn; st.trickNo = h.trickNo; st.broken = h.spadesBroken ? 1 : 0;
    st.anyLead = h.spadesLead === "any" ? 1 : 0; st.first2c = h.firstLead2c ? 1 : 0;
    return st;
  }

  /** Legal cards into lm; returns how many. Same rules as Spades.legal. */
  function simLegal(st, seat, lm) {
    const hm = st.hm, b = seat * 4;
    const h0 = hm[b], h1 = hm[b + 1], h2 = hm[b + 2], h3 = hm[b + 3];
    if (st.tlen === 0) {
      if (st.trickNo === 0 && st.first2c && (h0 & 1)) { lm[0] = 1; lm[1] = lm[2] = lm[3] = 0; return 1; }
      if (!st.broken && !st.anyLead && (h0 | h1 | h3)) { lm[0] = h0; lm[1] = h1; lm[2] = 0; lm[3] = h3; return POP[h0] + POP[h1] + POP[h3]; }
    } else {
      const led = SU[st.tc[0]], f = hm[b + led];
      if (f) { lm[0] = lm[1] = lm[2] = lm[3] = 0; lm[led] = f; return POP[f]; }
    }
    lm[0] = h0; lm[1] = h1; lm[2] = h2; lm[3] = h3;
    return POP[h0] + POP[h1] + POP[h2] + POP[h3];
  }

  function simPlay(st, seat, card) {
    const s = SU[card], r = RK[card];
    st.hm[seat * 4 + s] &= ~(1 << r);
    if (st.tlen && SU[st.tc[0]] !== s) st.vd[seat] |= 1 << SU[st.tc[0]];
    if (s === SPADES) st.broken = 1;
    st.pm[s] |= 1 << r;
    st.ts[st.tlen] = seat; st.tc[st.tlen] = card; st.tlen++;
    st.turn = (seat + 1) & 3;
    if (st.tlen < 4) return;
    let w = 0;
    for (let i = 1; i < 4; i++) {
      const bs = SU[st.tc[w]], ts = SU[st.tc[i]];
      if (ts === bs ? RK[st.tc[i]] > RK[st.tc[w]] : ts === SPADES) w = i;
    }
    const ws = st.ts[w];
    st.tricks[ws]++; st.tlen = 0; st.trickNo++; st.leader = ws; st.turn = ws;
  }

  // hi / lo as in mediumMove: spades rank above everything; among side suits a tie goes to the lower suit.
  function hiOf(m0, m1, m2, m3) {
    if (m2) return ID[32 + top(m2)];
    let best = -1, r = -1;
    if (m0) { r = top(m0); best = r; }
    if (m1 && top(m1) > r) { r = top(m1); best = 16 + r; }
    if (m3 && top(m3) > r) { r = top(m3); best = 48 + r; }
    return ID[best];
  }
  function loOf(m0, m1, m2, m3) {
    let best = -1, r = 99;
    if (m0) { r = low(m0); best = r; }
    if (m1 && low(m1) < r) { r = low(m1); best = 16 + r; }
    if (m3 && low(m3) < r) { r = low(m3); best = 48 + r; }
    if (best < 0) return ID[32 + low(m2)];
    return ID[best];
  }

  /** The Medium player's card (identical choices to mediumMove on a sorted hand). */
  function simMedium(st, seat) {
    const lm = st.lm, hm = st.hm, b = seat * 4;
    const cnt = simLegal(st, seat, lm);
    if (cnt === 1) return lm[0] ? ID[top(lm[0])] : lm[1] ? ID[16 + top(lm[1])] : lm[2] ? ID[32 + top(lm[2])] : ID[48 + top(lm[3])];
    const bids = st.bids, tricks = st.tricks, partner = (seat + 2) & 3;
    const tlen = st.tlen;
    // Winning card of the trick so far.
    let wSeat = -1, wS = -1, wR = -1;
    if (tlen) {
      let w = 0;
      for (let i = 1; i < tlen; i++) {
        const bs = SU[st.tc[w]], ts = SU[st.tc[i]];
        if (ts === bs ? RK[st.tc[i]] > RK[st.tc[w]] : ts === SPADES) w = i;
      }
      wSeat = st.ts[w]; wS = SU[st.tc[w]]; wR = RK[st.tc[w]];
    }
    const wm = st.wm, xm = st.xm;   // winners / losers among the legal cards
    if (tlen) {
      for (let x = 0; x < 4; x++) wm[x] = 0;
      if (wS === SPADES) wm[2] = lm[2] & above(wR);
      else { wm[wS] = lm[wS] & above(wR); wm[2] = lm[2]; }
      for (let x = 0; x < 4; x++) xm[x] = lm[x] & ~wm[x];
    }
    if (bids[seat] === 0) {   // nil
      if (!tlen) return (lm[0] | lm[1] | lm[3]) ? loOf(lm[0], lm[1], 0, lm[3]) : loOf(0, 0, lm[2], 0);
      if (xm[0] | xm[1] | xm[2] | xm[3]) return hiOf(xm[0], xm[1], xm[2], xm[3]);
      return tlen === 3 ? hiOf(lm[0], lm[1], lm[2], lm[3]) : loOf(lm[0], lm[1], lm[2], lm[3]);
    }
    const partnerNil = bids[partner] === 0 && tricks[partner] === 0;
    const t = seat & 1;
    let need = 0;
    if (bids[t] > 0) need += bids[t] - tricks[t];
    if (bids[t + 2] > 0) need += bids[t + 2] - tricks[t + 2];
    const want = need > 0 || partnerNil;
    const sideAny = lm[0] | lm[1] | lm[3];
    if (!tlen) {
      if (partnerNil) return sideAny ? hiOf(lm[0], lm[1], 0, lm[3]) : hiOf(0, 0, lm[2], 0);
      if (want) {
        // Boss cards: nothing higher of that suit left outside this hand.
        let bs0 = 0, bs1 = 0, bs2 = 0, bs3 = 0;
        for (let x = 0; x < 4; x++) {
          let m = lm[x]; if (!m) continue;
          const outside = st.dm[x] & ~st.pm[x] & ~hm[b + x];
          let bm = 0;
          while (m) { const r = low(m); m &= m - 1; if (!(outside & above(r))) bm |= 1 << r; }
          if (x === 0) bs0 = bm; else if (x === 1) bs1 = bm; else if (x === 2) bs2 = bm; else bs3 = bm;
        }
        if (bs0 | bs1 | bs3) return hiOf(bs0, bs1, 0, bs3);
        if (bs2) return ID[32 + top(bs2)];
        if (sideAny) {
          let best = -1, bestK = Infinity;
          for (const x of SIDE) {
            const m = lm[x]; if (!m) continue;
            const k = POP[hm[b + x]] * 20 + low(m);
            if (k < bestK) { bestK = k; best = x * 16 + low(m); }
          }
          return ID[best];
        }
        return loOf(lm[0], lm[1], lm[2], lm[3]);
      }
      return sideAny ? loOf(lm[0], lm[1], 0, lm[3]) : loOf(0, 0, lm[2], 0);
    }
    const last = tlen === 3;
    const anyW = wm[0] | wm[1] | wm[2] | wm[3], anyL = xm[0] | xm[1] | xm[2] | xm[3];
    const led = SU[st.tc[0]];
    const following = (hm[b + led]) !== 0;
    // Opponent nil winning: let them have it.
    if (anyL && wSeat !== -1 && (wSeat & 1) !== t && bids[wSeat] === 0 && tricks[wSeat] === 0) return hiOf(xm[0], xm[1], xm[2], xm[3]);
    if (wSeat === partner) {
      if (partnerNil) return anyW ? loOf(wm[0], wm[1], wm[2], wm[3]) : anyL ? hiOf(xm[0], xm[1], xm[2], xm[3]) : loOf(lm[0], lm[1], lm[2], lm[3]);
      if (anyL) {
        if (following) return loOf(xm[0], xm[1], xm[2], xm[3]);
        return (xm[0] | xm[1] | xm[3]) ? loOf(xm[0], xm[1], 0, xm[3]) : loOf(xm[0], xm[1], xm[2], xm[3]);
      }
      return loOf(lm[0], lm[1], lm[2], lm[3]);
    }
    if (want && anyW) {
      if (last) return loOf(wm[0], wm[1], wm[2], wm[3]);
      const m = wm[led];
      if (m) {
        const outside = st.dm[led] & ~st.pm[led] & ~hm[b + led];
        let bm = 0, mm = m;
        while (mm) { const r = low(mm); mm &= mm - 1; if (!(outside & above(r))) bm |= 1 << r; }
        if (bm) return ID[led * 16 + low(bm)];
      }
      return following ? hiOf(wm[0], wm[1], wm[2], wm[3]) : loOf(wm[0], wm[1], wm[2], wm[3]);
    }
    if (anyL) {
      if (!want) return hiOf(xm[0], xm[1], xm[2], xm[3]);
      return (xm[0] | xm[1] | xm[3]) ? loOf(xm[0], xm[1], 0, xm[3]) : loOf(xm[0], xm[1], xm[2], xm[3]);
    }
    return last ? hiOf(lm[0], lm[1], lm[2], lm[3]) : loOf(lm[0], lm[1], lm[2], lm[3]);
  }
  const SIDE = [0, 1, 3];

  function simRollout(st) {
    while (st.trickNo < 13) simPlay(st, st.turn, simMedium(st, st.turn));
  }

  /** The same number as value(): our hand points minus theirs, with the bag shadow cost. */
  function makeScorer(game) {
    const o = Object.assign({}, S.DEFAULTS, game.opts || {});
    const shadow = o.bagLimit > 0 ? 0.3 * o.bagPenalty / o.bagLimit : 0;
    const bags = (game.bags || [0, 0]).slice();
    function team1(st, x, blind) {
      let pts = 0, bg = 0, contract = 0, made = 0, nilT = 0;
      for (const s of [x, x + 2]) {
        const bid = st.bids[s], tr = st.tricks[s];
        if (bid === 0) {
          const v = blind[s] ? 200 : 100;
          pts += tr === 0 ? v : -v;
          if (o.nilCounts) made += tr; else nilT += tr;
        } else { contract += bid; made += tr; }
      }
      if (contract > 0) {
        if (made >= contract) { pts += 10 * contract + (made - contract); bg += made - contract; }
        else pts -= 10 * contract;
      } else nilT += made;
      if (nilT > 0) { pts += nilT; bg += nilT; }
      if (o.bagLimit > 0) { let after = bags[x] + bg; while (after >= o.bagLimit) { after -= o.bagLimit; pts -= o.bagPenalty; } }
      return pts - shadow * bg;
    }
    return (st, seat, blind) => { const t = seat & 1; return team1(st, t, blind) - team1(st, 1 - t, blind); };
  }

  // ------------------------------------------------- playing for the game, not the hand's points
  // Measured 2027-01-02 under the standard rules (docs/ai-strength.md). Any other rule that changes the
  // play, the bids, the scoring or the end of the game keeps the points: it wasn't measured there.
  const GAME_TARGETS = [500];
  const GAME_RULES = ["nil", "blindNil", "bagLimit", "bagPenalty", "nilCounts", "spadesLead", "loseAt", "firstLead", "bidding", "jokers", "deucesHigh", "minTeam"];
  function playsForGame(game) {
    const o = game.opts || {}, D = S.DEFAULTS;
    if (!GAME_TARGETS.includes(o.target) || !Array.isArray(game.scores) || !Array.isArray(game.bags)) return false;
    return GAME_RULES.every((k) => o[k] === undefined || o[k] === D[k]);   // a rule an old saved game doesn't know is off
  }
  /** Chance that the team with `a` points and `bagsA` bags beats the other one, from the score after a hand.
   *  Reasoned, not fitted: the gap moves by about 90 a hand, the leader gains about 40 a hand, a bag costs 3. */
  function winChance(a, b, bagsA, bagsB, target) {
    if (a >= target || b >= target) return a === b ? 0.5 : a > b ? 1 : 0;
    const n = Math.max(0.6, (target - Math.max(a, b)) / 40);
    return 1 / (1 + Math.exp(-((a - 3 * bagsA) - (b - 3 * bagsB)) / (50 * Math.sqrt(n))));
  }
  /** Judge of a finished play-out: `seat`'s chance to win the game. `bias` = points taken off (a nil bid). */
  function makeGameJudge(game) {
    const o = game.opts, limit = S.DEFAULTS.bagLimit, penalty = S.DEFAULTS.bagPenalty, out = [0, 0, 0, 0];
    const team1 = (st, x, k) => {
      let pts = 0, bg = 0, contract = 0, made = 0;
      for (const s of [x, x + 2]) {
        const bid = st.bids[s], tr = st.tricks[s];
        if (bid === 0) { pts += tr === 0 ? 100 : -100; bg += tr; } else { contract += bid; made += tr; }
      }
      if (contract > 0) { if (made >= contract) { pts += 10 * contract; bg += made - contract; } else pts -= 10 * contract; } else bg += made;
      pts += bg;
      let after = game.bags[x] + bg;
      while (after >= limit) { after -= limit; pts -= penalty; }
      out[k] = game.scores[x] + pts; out[k + 1] = after;
    };
    return (st, seat, bias) => {
      const t = seat & 1;
      team1(st, t, 0); team1(st, 1 - t, 2);
      return winChance(out[0] - bias, out[2], out[1], out[3], o.target);
    };
  }

  /** Which of `ev` (higher is better) to take: the first best one, or, where several are equally good for
   *  the game (it is won or lost whatever they do), the one among them with the most points. */
  function bestOf(ev, pts) {
    let best = 0;
    for (let i = 1; i < ev.length; i++) if (ev[i] > ev[best]) best = i;
    if (pts) { const m = ev[best]; for (let i = 0; i < ev.length; i++) if (ev[i] > m - 1e-9 && pts[i] > pts[best] + 1e-9) best = i; }
    return best;
  }

  /** Who needs how many hidden cards, and which are already placed (blind-nil swap). */
  function knowledge(h, seat) {
    const mine = new Set(h.hands[seat]);
    const fixed = [[], [], [], []], known = new Set();
    const x = h.exchange;
    if (x && x.given && x.back) {
      const partner = (x.nilSeat + 2) % 4;
      if (seat === x.nilSeat) for (const c of x.given) if (!h.played[c] && !mine.has(c)) { fixed[partner].push(c); known.add(c); }
      if (seat === partner) for (const c of x.back) if (!h.played[c] && !mine.has(c)) { fixed[x.nilSeat].push(c); known.add(c); }
    }
    const unseen = [];
    for (const c of deckOf(h)) if (!h.played[c] && !mine.has(c) && !known.has(c)) unseen.push(c);
    const need = [0, 1, 2, 3].map((s) => (s === seat ? 0 : h.hands[s].length));
    const okSuit = new Int32Array(4);
    for (let z = 0; z < 4; z++) for (let s = 0; s < 4; s++) if (s !== seat && need[s] - fixed[s].length > 0 && !h.voids[s][z]) okSuit[z] |= 1 << s;
    return { seat, need, fixed, unseen, okSuit, left: new Int32Array(4), pool: new Int32Array(55) };
  }

  /** Deal the unseen cards into st.hm for the other seats, keeping voids (most constrained suits first). */
  function dealInto(st, K, rnd) {
    const hm = st.hm, left = K.left, pool = K.pool, m = K.unseen.length;
    for (let attempt = 0; attempt < 40; attempt++) {
      for (let s = 0; s < 4; s++) {
        if (s === K.seat) continue;
        hm[s * 4] = hm[s * 4 + 1] = hm[s * 4 + 2] = hm[s * 4 + 3] = 0;
        left[s] = K.need[s];
        for (const c of K.fixed[s]) { addCard(hm, s, c); left[s]--; }
      }
      left[K.seat] = 0;
      for (let i = 0; i < m; i++) pool[i] = K.unseen[i];
      for (let i = m - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
      // Cards of suits fewer seats may hold go first.
      let failed = false;
      for (let want = 1; want <= 3 && !failed; want++) {
        for (let i = 0; i < m; i++) {
          const c = pool[i], ok = K.okSuit[SU[c]];
          if (POP[ok] !== want && !(want === 3 && POP[ok] > 3)) continue;
          let total = 0;
          for (let s = 0; s < 4; s++) if ((ok >> s) & 1) total += left[s];
          if (total <= 0) { failed = true; break; }
          let pick = rnd() * total, chosen = -1;
          for (let s = 0; s < 4; s++) {
            if (!((ok >> s) & 1) || left[s] <= 0) continue;
            chosen = s; pick -= left[s];
            if (pick < 0) break;
          }
          addCard(hm, chosen, c); left[chosen]--;
        }
      }
      // A suit nobody may hold can't happen in a real hand; treat it as a failed deal.
      for (let i = 0; i < m && !failed; i++) if (!K.okSuit[SU[pool[i]]]) failed = true;
      if (!failed) return true;
    }
    // Nothing fits (shouldn't happen): ignore voids so play can go on.
    for (let s = 0; s < 4; s++) {
      if (s === K.seat) continue;
      hm[s * 4] = hm[s * 4 + 1] = hm[s * 4 + 2] = hm[s * 4 + 3] = 0;
      left[s] = K.need[s];
      for (const c of K.fixed[s]) { addCard(hm, s, c); left[s]--; }
    }
    let s = 0;
    for (let i = 0; i < m; i++) { while (s === K.seat || left[s] <= 0) s++; addCard(hm, s, pool[i]); left[s]--; }
    return false;
  }

  /** Hard's play: each legal card tried in `worlds` deals of the hidden cards, played out; best expected score. */
  function search(game, seat, cfg, rnd) {
    const h = game.hand;
    const moves = S.legal(h, seat);
    const root = simFrom(h, seat), K = knowledge(h, seat), score = makeScorer(game);
    const judge = cfg.win && playsForGame(game) ? makeGameJudge(game) : null;
    const world = newSim(), st = newSim();
    const sums = new Float64Array(moves.length), pts = judge ? new Float64Array(moves.length) : null;
    const fit = cfg.playInfer && cfg.playInfer < 1 ? bidFit(game, seat, cfg.playInfer) : null;
    let wsum = 0;
    for (let k = 0; k < cfg.worlds; k++) {
      copySim(world, root);
      dealInto(world, K, rnd);
      const w = fit ? fit(world.hm) : 1;
      wsum += w;
      for (let i = 0; i < moves.length; i++) {
        copySim(st, world);
        simPlay(st, seat, moves[i]);
        simRollout(st);
        const p = w * score(st, seat, h.blind);
        if (judge) { sums[i] += w * judge(st, seat, 0); pts[i] += p; } else sums[i] += p;
      }
    }
    if (judge) {
      const i = bestOf(sums.map((x) => x / wsum), pts);
      return [i].concat(moves.map((c, j) => j).filter((j) => j !== i).sort((a, b) => sums[b] - sums[a])).map((j) => ({ card: moves[j], ev: sums[j] / wsum, pts: pts[j] / wsum }));
    }
    return moves.map((card, i) => ({ card, ev: sums[i] / wsum })).sort((a, b) => b.ev - a.ev);
  }

  /**
   * How well a dealt world explains the bids the others made: rebuild each other seat's starting
   * hand (its dealt cards plus the cards it has played, all public) and compare its bid with what
   * the rough count would bid. Returns world masks -> weight in (0, 1].
   */
  function bidFit(game, seat, f) {
    const h = game.hand;
    if (!h.plays || h.exchange) return null;   // blind-nil swaps move cards: skip the guess
    const playedBy = [[], [], [], []];
    for (const p of h.plays) playedBy[p.seat].push(p.card);
    const others = [0, 1, 2, 3].filter((s) => s !== seat && h.bids[s] !== null && h.bids[s] !== undefined && !h.blind[s]);
    return (hm) => {
      let w = 1;
      for (const s of others) {
        const cards = playedBy[s].slice();
        for (let x = 0; x < 4; x++) { let m = hm[s * 4 + x]; while (m) { const r = low(m); m &= m - 1; cards.push(ID[x * 16 + r]); } }
        const bid = h.bids[s];
        if (bid === 0) { if (!nilLooksGood(cards, game.opts)) w *= f * f; continue; }
        const d = Math.abs(Math.max(1, Math.round(countTricks(cards, game.opts))) - bid);
        for (let i = 0; i < d; i++) w *= f;
      }
      return w;
    };
  }

  /** Hard's bid: deal the unseen cards many times, play each deal out once per candidate bid, best expected score. */
  function fastBid(game, seat, cfg, rnd, out) {   // `out` (tests) gets every bid's values
    const h = game.hand, mine = h.hands[seat];
    const mset = new Set(mine), unseen = [];
    for (const c of deckOf(h)) if (!mset.has(c)) unseen.push(c);
    const partner = (seat + 2) % 4;
    const ok = S.allowedBids ? S.allowedBids(game, seat) : null;
    const rough = Math.max(1, Math.round(countTricks(mine, game.opts)));
    let cands = [];
    for (let b = Math.max(1, rough - 3); b <= Math.min(13, rough + 3); b++) cands.push(b);
    if (game.opts.nil && h.bids[partner] !== 0) cands.push(0);
    if (ok && ok.length) { cands = cands.filter((b) => ok.includes(b)); if (!cands.length) cands = ok.slice(); }
    if (cands.length === 1) return cands[0];
    const score = makeScorer(game), judge = cfg.win && playsForGame(game) ? makeGameJudge(game) : null;
    const st = newSim(), base = newSim();
    const sums = new Float64Array(cands.length), pts = judge ? new Float64Array(cands.length) : null;
    let wsum = 0;
    const lead0 = (h.dealer + 1) % 4;
    const dm = new Int32Array(4);
    for (const c of deckOf(h)) dm[SU[c]] |= 1 << RK[c];
    const blind = h.blind.slice();
    const fake = { hand: { hands: null, bids: h.bids.slice() }, opts: game.opts };
    for (let k = 0; k < cfg.bidWorlds; k++) {
      C.shuffle(unseen, rnd);
      const hands = [];
      for (let s = 0, j = 0; s < 4; s++) hands.push(s === seat ? mine : C.sortCards(unseen.slice(j * 13, ++j * 13)));
      fake.hand.hands = hands;
      // Weight the deal by how well it explains the bids already made (as a Medium bidder would bid).
      let w = 1;
      const bids = h.bids.slice();
      for (let s = 0; s < 4; s++) {
        if (s === seat) continue;
        const mb = mediumBid(fake, s);
        if (bids[s] === null || bids[s] === undefined) bids[s] = mb;
        else if (cfg.bidInfer < 1 && !h.blind[s]) {
          const d = Math.abs(mb - bids[s]);
          for (let i = 0; i < d; i++) w *= cfg.bidInfer;
        }
      }
      wsum += w;
      // Set up the deal once.
      base.hm.fill(0); base.pm.fill(0); base.vd.fill(0); base.tricks.fill(0); base.dm.set(dm);
      for (let s = 0; s < 4; s++) for (const c of hands[s]) addCard(base.hm, s, c);
      base.tlen = 0; base.trickNo = 0; base.broken = 0;
      base.anyLead = game.opts.spadesLead === "any" ? 1 : 0; base.first2c = game.opts.firstLead === "2c" ? 1 : 0;
      let lead = lead0;
      if (base.first2c) for (let s = 0; s < 4; s++) if (hands[s].includes(0)) lead = s;
      base.leader = base.turn = lead;
      for (let i = 0; i < cands.length; i++) {
        copySim(st, base);
        for (let s = 0; s < 4; s++) st.bids[s] = bids[s];
        st.bids[seat] = cands[i];
        simRollout(st);
        const p = w * score(st, seat, blind);
        if (judge) { sums[i] += w * judge(st, seat, cands[i] === 0 ? cfg.nilBias || 0 : 0); pts[i] += p; } else sums[i] += p;
      }
    }
    const evs = (x, bias) => Array.from(x, (v, i) => v / wsum - (cands[i] === 0 ? bias : 0));
    if (judge) {
      const ev = evs(sums, 0), pv = evs(pts, cfg.nilBias || 0);
      if (out) cands.forEach((bid, i) => out.push({ bid, ev: ev[i], pts: pv[i] }));
      return cands[bestOf(ev, pv)];
    }
    // Play-outs use Medium for everyone, which sets a nil less often than a strong table does:
    // a nil must beat the best number bid by `nilBias` points a hand.
    return cands[bestOf(evs(sums, cfg.nilBias || 0), null)];
  }

  const fast = { newSim, copySim, simFrom, simLegal, simPlay, simMedium, simRollout, makeScorer, knowledge, dealInto, search, fastBid, playsForGame, winChance, makeGameJudge };

  const api = {
    fast,
    LEVELS, countTricks, nilLooksGood, mediumBid, easyBid, hardBid, chooseBid, chooseMove, chooseExchange,
    mediumMove, evaluate, adviseBid, sampleWorld, value, makeChance,
  };
  if (isNode) module.exports = api;
  else root.SpadesAI = api;
})(typeof self !== "undefined" ? self : globalThis);
