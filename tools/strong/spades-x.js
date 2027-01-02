// spades-x.js: today's Hard (js/spades-ai.js, untouched) with switches, for measuring only. Not on the site.
// With every switch off it picks the same card and the same bid as Hard (tests/strong.test.js).
//   peek=1   TESTING ONLY: it is handed the true hands. Needs the arena's extra argument `truth`.
//   deep=k   in the play-outs, the next k tricks (the running one included) are played by seats that each
//            try every card with a Medium play-out in that made-up deal, instead of by Medium itself.
//   win=1    a finished play-out is judged by the chance to win the game from the score, not by points.
//   bidDeep  like deep, for the bid.
"use strict";
const path = require("path");
const C = require(path.join(__dirname, "../../js/cards.js"));
const S = require(path.join(__dirname, "../../js/spades.js"));
const AI = require(path.join(__dirname, "../../js/spades-ai.js"));
const F = AI.fast;
const { suit, rank } = C;
const LEVELS = { hard: Object.assign({}, AI.LEVELS.hard, { peek: 0, deep: 0, win: 0, bidDeep: 0 }) };

const low = (m) => 31 - Math.clz32(m & -m);

// ------------------------------------------------------------ better play-outs
const LM = new Int32Array(4);
function tryCard(st, tmp, seat, card, score, blind) {
  F.copySim(tmp, st);
  F.simPlay(tmp, seat, card);
  F.simRollout(tmp);
  return score(tmp, seat, blind);
}
/** The card `st.turn` picks when it tries each of its cards with a Medium play-out. Sees the made-up deal only. */
function deepPick(st, tmp, score, blind) {
  const seat = st.turn, cnt = F.simLegal(st, seat, LM);
  const base = F.simMedium(st, seat);
  if (cnt === 1) return base;
  let best = base, bestV = tryCard(st, tmp, seat, base, score, blind);
  for (let s = 0; s < 4; s++) {
    let m = LM[s];
    if (!m) continue;
    // Neighbouring cards with nothing between them are the same card: try the lowest of each run.
    let out = 8191 & ~st.pm[s] & ~st.hm[seat * 4 + s];
    for (let i = 0; i < st.tlen; i++) if (suit(st.tc[i]) === s) out |= 1 << rank(st.tc[i]);
    let prev = -1;
    while (m) {
      const r = low(m); m &= m - 1;
      const c = s * 13 + r;
      const same = prev >= 0 && !(out & ((1 << r) - 1) & ~((2 << prev) - 1));
      prev = r;
      if (same || c === base) continue;
      const v = tryCard(st, tmp, seat, c, score, blind);
      if (v > bestV + 1e-9) { bestV = v; best = c; }
    }
  }
  return best;
}
function rollout(st, tmp, deep, score, blind) {
  if (deep) {
    const until = Math.min(13, st.trickNo + deep);
    while (st.trickNo < until) F.simPlay(st, st.turn, deepPick(st, tmp, score, blind));
  }
  F.simRollout(st);
}

// ------------------------------------------------- the chance to win the game
/** Chance to win from the score after this hand. Fixed by reasoning, not fitted: the gap between two teams
 *  moves by about 90 a hand (sd), the leader gains about 40 a hand, a bag costs 3 (Hard's own number). */
function winChance(a, b, bagsA, bagsB, target) {
  if (a >= target || b >= target) return a === b ? 0.5 : a > b ? 1 : 0;
  const n = Math.max(0.6, (target - Math.max(a, b)) / 40);
  return 1 / (1 + Math.exp(-((a - 3 * bagsA) - (b - 3 * bagsB)) / (50 * Math.sqrt(n))));
}
/** Higher is better. `bias` = points taken off a nil bid (Hard's nilBias). */
function makeJudge(cfg, game) {
  const score = F.makeScorer(game);
  if (!cfg.win) return (st, seat, blind, bias) => score(st, seat, blind) - bias;
  const o = game.opts, out = [0, 0, 0, 0];
  const team = (st, x, blind, k) => {
    let pts = 0, bg = 0, contract = 0, made = 0;
    for (const s of [x, x + 2]) {
      const bid = st.bids[s], tr = st.tricks[s];
      if (bid === 0) { const v = blind[s] ? 200 : 100; pts += tr === 0 ? v : -v; if (o.nilCounts) made += tr; else bg += tr; } else { contract += bid; made += tr; }
    }
    if (contract > 0) { if (made >= contract) { pts += 10 * contract; bg += made - contract; } else pts -= 10 * contract; } else bg += made;
    pts += bg;
    let after = game.bags[x] + bg;
    if (o.bagLimit > 0) while (after >= o.bagLimit) { after -= o.bagLimit; pts -= o.bagPenalty; }
    out[k] = game.scores[x] + pts; out[k + 1] = o.bagLimit > 0 ? after : 0;
  };
  return (st, seat, blind, bias) => {
    const t = seat & 1;
    team(st, t, blind, 0); team(st, 1 - t, blind, 2);
    return winChance(out[0] - bias, out[2], out[1], out[3], o.target);
  };
}

// ------------------------------------------------------------------- the card
function search(game, seat, cfg, rnd, truth) {
  const h = game.hand, moves = S.legal(h, seat);
  const root = F.simFrom(h, seat), K = F.knowledge(h, seat), judge = makeJudge(cfg, game), score = F.makeScorer(game);
  const world = F.newSim(), st = F.newSim(), tmp = F.newSim();
  const sums = new Float64Array(moves.length);
  const worlds = cfg.peek ? 1 : cfg.worlds;
  for (let k = 0; k < worlds; k++) {
    F.copySim(world, root);
    if (cfg.peek) { for (let s = 0; s < 4; s++) if (s !== seat) for (const c of truth[s]) world.hm[s * 4 + suit(c)] |= 1 << rank(c); }
    else F.dealInto(world, K, rnd);
    for (let i = 0; i < moves.length; i++) {
      F.copySim(st, world);
      F.simPlay(st, seat, moves[i]);
      rollout(st, tmp, cfg.deep, score, h.blind);
      sums[i] += judge(st, seat, h.blind, 0);
    }
  }
  return moves.map((card, i) => ({ card, ev: sums[i] / worlds })).sort((a, b) => b.ev - a.ev);
}

// -------------------------------------------------------------------- the bid
/** Standard bidding and deck only (what the arena plays). */
function bid(game, seat, cfg, rnd, truth) {
  const h = game.hand, mine = h.hands[seat], mset = new Set(mine), unseen = [];
  for (const c of h.deck) if (!mset.has(c)) unseen.push(c);
  const partner = (seat + 2) % 4;
  const rough = Math.max(1, Math.round(AI.countTricks(mine, game.opts)));
  const cands = [];
  for (let b = Math.max(1, rough - 3); b <= Math.min(13, rough + 3); b++) cands.push(b);
  if (game.opts.nil && h.bids[partner] !== 0) cands.push(0);
  const judge = makeJudge(cfg, game), score = F.makeScorer(game);
  const base = F.newSim(), st = F.newSim(), tmp = F.newSim();
  for (const c of h.deck) base.dm[suit(c)] |= 1 << rank(c);
  const sums = new Float64Array(cands.length), blind = h.blind.slice();
  const fake = { hand: { hands: null, bids: h.bids.slice() }, opts: game.opts };
  let wsum = 0;
  for (let k = 0; k < (cfg.peek ? 1 : cfg.bidWorlds); k++) {
    if (!cfg.peek) C.shuffle(unseen, rnd);
    const hands = [];
    for (let s = 0, j = 0; s < 4; s++) hands.push(s === seat ? mine : cfg.peek ? truth[s] : C.sortCards(unseen.slice(j * 13, ++j * 13)));
    fake.hand.hands = hands;
    let w = 1;
    const bids = h.bids.slice();
    for (let s = 0; s < 4; s++) {
      if (s === seat) continue;
      const mb = AI.mediumBid(fake, s);
      if (bids[s] === null || bids[s] === undefined) bids[s] = mb;
      else if (cfg.bidInfer < 1 && !h.blind[s]) { const d = Math.abs(mb - bids[s]); for (let i = 0; i < d; i++) w *= cfg.bidInfer; }
    }
    wsum += w;
    base.hm.fill(0);
    for (let s = 0; s < 4; s++) for (const c of hands[s]) base.hm[s * 4 + suit(c)] |= 1 << rank(c);
    base.leader = base.turn = (h.dealer + 1) % 4;
    for (let i = 0; i < cands.length; i++) {
      F.copySim(st, base);
      for (let s = 0; s < 4; s++) st.bids[s] = bids[s];
      st.bids[seat] = cands[i];
      rollout(st, tmp, cfg.bidDeep, score, blind);
      sums[i] += w * judge(st, seat, blind, cands[i] === 0 && cfg.win ? cfg.nilBias : 0);
    }
  }
  const ev = (i) => sums[i] / wsum - (cands[i] === 0 && !cfg.win ? cfg.nilBias : 0);
  let best = 0;
  for (let i = 1; i < cands.length; i++) if (ev(i) > ev(best)) best = i;
  return cands[best];
}

// peekOnly=bid or play: the true hands for that half only, the other half is today's Hard (finds a fault).
const part = (cfg, half) => (cfg.peek && cfg.peekOnly && cfg.peekOnly !== half ? Object.assign({}, cfg, { peek: 0 }) : cfg);
function chooseBid(game, seat, level, rnd, truth) { return bid(game, seat, part(LEVELS[level], "bid"), rnd, truth); }
function chooseMove(game, seat, level, rnd, truth) {
  const moves = S.legal(game.hand, seat);
  if (moves.length === 1) return moves[0];
  return search(game, seat, part(LEVELS[level], "play"), rnd, truth)[0].card;
}
module.exports = { LEVELS, chooseBid, chooseMove, chooseExchange: AI.chooseExchange, search, winChance, makeJudge, deepPick };
