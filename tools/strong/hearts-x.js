// hearts-x.js: today's Hard (js/hearts-ai.js, untouched) with switches, for measuring only. Not on the site.
// With every switch off it picks the same card and the same pass as Hard (tests/strong.test.js).
//   peek=1   TESTING ONLY: it is handed the true hands. Needs the arena's extra argument `truth`.
//   deep=k   in the play-outs, the next k tricks (the running one included) are played by seats that each
//            try every card with a Medium play-out in that made-up deal, instead of by Medium itself.
//   win=1    a finished play-out is judged by the chance to win the game from the score, not by points.
//   passDeep like deep, for the pass.
"use strict";
const path = require("path");
const C = require(path.join(__dirname, "../../js/cards.js"));
const H = require(path.join(__dirname, "../../js/hearts.js"));
const AI = require(path.join(__dirname, "../../js/hearts-ai.js"));
const F = AI.fast;
const { suit, rank } = C;
const SPADES = C.SPADES, QS = H.QS;
const LEVELS = { hard: Object.assign({}, AI.LEVELS.hard, { peek: 0, deep: 0, win: 0, passDeep: 0 }) };

const low = (m) => 31 - Math.clz32(m & -m);

// ------------------------------------------------------------ better play-outs
const LM = new Int32Array(4);
/** The card `st.turn` picks when it tries each of its cards with a Medium play-out. Sees the made-up deal only. */
function deepPick(st, tmp, moon) {
  const seat = st.turn, cnt = F.simLegal(st, seat, LM);
  const base = F.simMedium(st, seat);
  if (cnt === 1) return base;
  let best = base, bestV = tryCard(st, tmp, seat, base, moon);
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
      const same = prev >= 0 && c !== QS && s * 13 + prev !== QS && !(out & ((1 << r) - 1) & ~((2 << prev) - 1));
      prev = r;
      if (same || c === base) continue;
      const v = tryCard(st, tmp, seat, c, moon);
      if (v < bestV - 1e-9) { bestV = v; best = c; }
    }
  }
  return best;
}
function tryCard(st, tmp, seat, card, moon) {
  F.copySim(tmp, st);
  F.simPlay(tmp, seat, card);
  F.simRollout(tmp);
  return F.simValue(tmp, seat, moon);
}
function rollout(st, tmp, deep, moon) {
  if (deep) {
    const until = Math.min(st.T, st.trickNo + deep);
    while (st.trickNo < until) {
      if (st.tot === st.total && st.tlen === 0 && !st.jackOn) break;
      F.simPlay(st, st.turn, deepPick(st, tmp, moon));
    }
  }
  F.simRollout(st);
}

// ------------------------------------------------- the chance to win the game
/** Chance that `seat` ends the game lowest, from the score after this hand. Fixed by reasoning, not fitted:
 *  a hand moves a player's score by about 7 (sd), the highest score rises about 8 a hand. */
function winChance(totals, seat, target) {
  let max = -Infinity, min = Infinity;
  for (const t of totals) { if (t > max) max = t; if (t < min) min = t; }
  if (max >= target) {
    if (totals[seat] !== min) return 0;
    let k = 0;
    for (const t of totals) if (t === min) k++;
    return 1 / k;
  }
  const T = 0.78 * 7 * Math.sqrt(Math.max(0.7, (target - max) / 8));
  let sum = 0;
  for (const t of totals) sum += Math.exp(-(t - min) / T);
  return Math.exp(-(totals[seat] - min) / T) / sum;
}
/** Lower is better, as in simValue. */
function makeJudge(cfg, opts, scores) {
  const o = opts || {};
  if (!cfg.win || !scores) return (st, seat) => F.simValue(st, seat, o.moon);
  const tot = new Array(scores.length);
  return (st, seat) => {
    const n = st.n, T = st.total;
    let moonBy = -1;
    for (let s = 0; s < n; s++) if (st.tk[s] === T) { moonBy = s; break; }
    for (let s = 0; s < n; s++) {
      let p = st.tk[s];
      if (moonBy >= 0) p = o.moon === "subtract" ? (s === moonBy ? -T : 0) : (s === moonBy ? 0 : T);
      if (st.jackOn && st.jackBy === s) p -= 10;
      tot[s] = scores[s] + p;
    }
    return 1 - winChance(tot, seat, o.target || 100);
  };
}

// ------------------------------------------------------------------- the card
function search(h, seat, cfg, rnd, opts, scores, truth) {
  const moves = H.legal(h, seat);
  const root = F.simFrom(h, seat, opts), K = F.knowledge(h, seat);
  let played = 0;
  for (let c = 0; c < 52; c++) if (h.played[c]) played++;
  const R = { root, seat, plays: h.plays && h.plays.length && h.plays.length === played ? h.plays : null };
  const world = F.newSim(root.n), st = F.newSim(root.n), tmp = F.newSim(root.n);
  const judge = makeJudge(cfg, opts, scores), moon = opts && opts.moon;
  const sums = new Float64Array(moves.length);
  const worlds = cfg.peek ? 1 : cfg.worlds;
  let wsum = 0;
  for (let k = 0; k < worlds; k++) {
    F.copySim(world, root);
    let w = 1;
    if (cfg.peek) { for (let s = 0; s < root.n; s++) if (s !== seat) for (const c of truth[s]) world.hm[s * 4 + suit(c)] |= 1 << rank(c); }
    else { F.dealInto(world, K, rnd); w = F.fitWeight(R, world, cfg); }
    wsum += w;
    for (let i = 0; i < moves.length; i++) {
      F.copySim(st, world);
      F.simPlay(st, seat, moves[i]);
      rollout(st, tmp, cfg.deep, moon);
      sums[i] += w * judge(st, seat);
    }
  }
  return moves.map((card, i) => ({ card, ev: sums[i] / wsum })).sort((a, b) => a.ev - b.ev);
}

// ------------------------------------------------------------------- the pass
function dangerOrder(hand) {   // as in js/hearts-ai.js
  const bySuit = [0, 0, 0, 0];
  for (const c of hand) bySuit[suit(c)]++;
  const lowSpades = hand.filter((c) => suit(c) === SPADES && rank(c) < 10).length;
  const danger = (c) => {
    const s = suit(c), r = rank(c);
    if (c === QS) return lowSpades >= 4 ? 2 : 40;
    if (s === SPADES && r > 10) return lowSpades >= 4 ? 3 : 35;
    if (s === SPADES) return r * 0.2;
    let d = r;
    if (s === C.HEARTS) d += 3;
    if (bySuit[s] <= 2 && s !== C.HEARTS) d += 5;
    return d;
  };
  return hand.slice().sort((a, b) => danger(b) - danger(a));
}
/** 4 players, standard rules. In here the passer is seat 0 and the others follow in turn order. */
function pass(hand, rnd, ctx, cfg, truth) {
  const n = 4, off = ctx.offset, opts = ctx.opts || {}, me = ctx.seat;
  const pool = dangerOrder(hand).slice(0, cfg.passPool);
  const cands = [];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (let k = j + 1; k < pool.length; k++) cands.push([pool[i], pool[j], pool[k]]);
  const mine = new Set(hand), unseen = [];
  for (let c = 0; c < 52; c++) if (!mine.has(c)) unseen.push(c);
  const to = off % n, from = (n - off) % n;
  const scores = ctx.scores && ctx.scores.map((_, i) => ctx.scores[(me + i) % n]);
  const judge = makeJudge(cfg, opts, scores);
  const sums = new Float64Array(cands.length), st = F.newSim(n), tmp = F.newSim(n), b0 = F.newSim(n);
  for (let w = 0; w < (cfg.peek ? 1 : cfg.passWorlds); w++) {
    if (!cfg.peek) C.shuffle(unseen, rnd);
    const hands = [hand.slice()];
    for (let s = 1; s < n; s++) hands.push(cfg.peek ? truth[(me + s) % n].slice() : C.sortCards(unseen.slice((s - 1) * 13, s * 13)));
    const passes = hands.map((x, s) => (s === 0 ? null : AI.choosePass(x, "medium")));
    const base = hands.map((x, s) => (s === 0 ? null : x.filter((c) => !passes[s].includes(c))));
    for (let s = 1; s < n; s++) { const t = (s + off) % n; if (t !== 0) base[t] = base[t].concat(passes[s]); }
    base[0] = hand.concat(passes[from]);
    b0.hm.fill(0);
    for (let s = 0; s < n; s++) for (const c of base[s]) { b0.hm[s * 4 + suit(c)] |= 1 << rank(c); if (c === H.TWO_CLUBS) b0.leader = b0.turn = s; }
    b0.leadCard = H.TWO_CLUBS;
    b0.qb = opts.queenBreaks ? 1 : 0; b0.bleed = opts.bleed ? 1 : 0; b0.jackOn = opts.jack ? 1 : 0;
    for (let i = 0; i < cands.length; i++) {
      F.copySim(st, b0);
      for (const c of cands[i]) { const bit = 1 << rank(c); st.hm[suit(c)] &= ~bit; st.hm[to * 4 + suit(c)] |= bit; }
      if (cands[i].includes(H.TWO_CLUBS)) st.leader = st.turn = to;
      rollout(st, tmp, cfg.passDeep, opts.moon);
      sums[i] += judge(st, 0);
    }
  }
  let best = 0;
  for (let i = 1; i < cands.length; i++) if (sums[i] < sums[best] - 1e-9) best = i;
  return cands[best].slice();
}

function choosePass(hand, level, rnd, ctx, truth) {
  const cfg = LEVELS[level];
  if (!ctx || !ctx.offset) return AI.choosePass(hand, "hard", rnd, ctx);
  return pass(hand, rnd, ctx, cfg, truth);
}
function chooseMove(h, seat, level, rnd, opts, scores, truth) {
  const moves = H.legal(h, seat);
  if (moves.length === 1) return moves[0];
  return search(h, seat, LEVELS[level], rnd, opts, scores, truth)[0].card;
}
module.exports = { LEVELS, choosePass, chooseMove, search, winChance, deepPick };
