// arena.js — measures one computer player against another with the real rules engines.
// Seeded and repeatable; every deal is replayed with the seats swapped so luck cancels.
//
//   node tools/arena.js hearts        <deals>  [A] [B] [seed] [workers]
//       One A player against three B players. Each deal is played 4 times, A in every seat.
//       Prints average points per hand (lower is better) for A and for B, and the gap with a 95% interval.
//   node tools/arena.js hearts-games  <blocks> [A] [B] [seed] [workers]
//       Whole games to 100. Each block = 4 games on the same decks, A in every seat. Fair share = 25%.
//   node tools/arena.js spades        <pairs>  [A] [B] [seed] [workers]
//       Whole games to 500, team A against team B. Each pair = 2 games on the same decks, teams swapped.
//       Prints games won, points per hand and bid accuracy (set rate, tricks over the bid, nils made).
//       A last argument (JSON) {"opts":{"target":200}} plays other rules; {"partner":"new:medium"} gives A that
//       partner in place of a second A; {"rows":"file.json"} saves every pair of games (d = the decks' number).
//   node tools/arena.js spades-hands  <pairs>  [A] [B] [seed] [workers]
//       Single hands from 0-0 (faster, for tuning): points per hand gap with a 95% interval.
//
// A player is "<which>:<level>": which = new (js/*-ai.js), base (tools/baseline/*-ai.js, the frozen
// computers from before the 2026-12-01 strength pass) or a path to another AI file.
// "new:hard@worlds=60,infer=0" overrides numbers in that file's LEVELS entry (new files only).
// Defaults: A = new:hard, B = base:hard, seed 1, 2 workers (keep it at 2: other work shares the laptop).
// Every computer is handed only what its seat may see (other hands are blanked), like an online room.
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const path = require("path");
const C = require(path.join(__dirname, "../js/cards.js"));

const GAMES = { hearts: "hearts", "hearts-games": "hearts", spades: "spades", "spades-hands": "spades" };

function mix(a, b, c) {           // small integer hash -> seed
  let x = (a * 0x9E3779B1 + b * 0x85EBCA6B + (c || 0) * 0xC2B2AE35 + 0x27D4EB2F) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 0x2C1B3C6D); x ^= x >>> 12; x = Math.imul(x, 0x297A2D39); x ^= x >>> 15;
  return (x >>> 0) || 1;
}

function loadPlayer(spec, game) {
  const m = /^([^:]+):([^@]+)(?:@(.*))?$/.exec(spec);
  if (!m) throw new Error("bad player " + spec);
  const file = m[1] === "new" ? path.join(__dirname, "../js/" + game + "-ai.js")
    : m[1] === "base" ? path.join(__dirname, "baseline/" + game + "-ai.js") : path.resolve(m[1]);
  const AI = require(file);
  let level = m[2];
  if (m[3]) {
    const over = {};
    for (const kv of m[3].split(",")) { const [k, v] = kv.split("="); over[k] = isNaN(+v) ? v : +v; }
    level = m[2] + "@" + m[3];
    AI.LEVELS[level] = Object.assign({}, AI.LEVELS[m[2]], over);
  }
  return { AI, level, spec, ms: 0, calls: 0, maxMs: 0, times: [] };
}
function timed(p, fn) {
  const t0 = process.hrtime.bigint();
  const r = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  p.ms += ms; p.calls++; if (ms > p.maxMs) p.maxMs = ms;
  if (p.times.length < 4000) p.times.push(ms);
  return r;
}

// ------------------------------------------------------------------ Hearts
function heartsView(h, seat) {
  const o = Object.assign({}, h);
  o.hands = h.hands.map((x, s) => (s === seat ? x : new Array(x.length).fill(null)));
  o.start = null;
  o.passes = h.passes.map((p, s) => (s === seat ? p : null));
  // Others' received cards are hidden; a blank placeholder keeps "the pass has happened" visible.
  o.received = h.received.map((p, s) => (s === seat ? p : p ? [null, null, null] : null));
  return o;
}
function heartsHand(H, g, deck, players, rnd, opts) {
  H.deal(g, null, deck);
  const n = players.length;
  if (g.hand.phase === "pass") {
    const picks = [];
    for (let s = 0; s < n; s++) {
      const p = players[s];
      picks.push(timed(p.pass, () => p.AI.choosePass(g.hand.hands[s].slice(), p.level, rnd, { offset: g.hand.passOffset, players: n, opts: g.opts, scores: g.scores.slice(), seat: s })));
    }
    for (let s = 0; s < n; s++) H.submitPass(g, s, picks[s]);
  }
  while (g.hand.phase === "play") {
    const s = g.hand.turn, p = players[s];
    const view = heartsView(g.hand, s);
    const card = H.legal(g.hand, s).length === 1 ? H.legal(g.hand, s)[0] : timed(p, () => p.AI.chooseMove(view, s, p.level, rnd, opts, g.scores));
    H.play(g, s, card);
  }
}
function heartsChunk({ mode, idx, A, B, seed }) {
  const H = require(path.join(__dirname, "../js/hearts.js"));
  const pa = loadPlayer(A, "hearts"), pb = loadPlayer(B, "hearts");
  pa.pass = { ms: 0, calls: 0, maxMs: 0, times: [] }; pb.pass = { ms: 0, calls: 0, maxMs: 0, times: [] };
  const rows = [];
  for (const d of idx) {
    if (mode === "hearts") {
      const deck = C.shuffle(C.deck(), C.makeRng(mix(seed, d, 1)));
      let a = 0, b = 0, moonsA = 0, moonsB = 0;
      for (let r = 0; r < 4; r++) {
        const g = H.newGame({ target: 1e9 });
        g.handNo = d;              // the passing direction cycles with the deal number
        const players = [0, 1, 2, 3].map((s) => (s === r ? pa : pb));
        heartsHand(H, g, deck, players, C.makeRng(mix(seed, d, 10 + r)), g.opts);
        const res = g.hand.result;
        for (let s = 0; s < 4; s++) if (s === r) a += res.pts[s]; else b += res.pts[s];
        if (res.moonBy >= 0) { if (res.moonBy === r) moonsA++; else moonsB++; }
      }
      rows.push({ a: a / 4, b: b / 12, moonsA, moonsB });
    } else {
      let winA = 0, hands = 0, ptsA = 0, ptsB = 0;
      for (let r = 0; r < 4; r++) {
        const deal = C.makeRng(mix(seed, d, 1)), rnd = C.makeRng(mix(seed, d, 10 + r));
        const g = H.newGame({});
        const players = [0, 1, 2, 3].map((s) => (s === r ? pa : pb));
        let guard = 0;
        while (!g.over && guard++ < 300) {
          heartsHand(H, g, C.shuffle(C.deck(), deal), players, rnd, g.opts);
          hands++;
          for (let s = 0; s < 4; s++) if (s === r) ptsA += g.hand.result.pts[s]; else ptsB += g.hand.result.pts[s];
        }
        if (g.over && g.winners[0] === r) winA++;
      }
      rows.push({ win: winA / 4, hands, ptsA, ptsB });
    }
  }
  return { rows, time: [pa, pb].map((p) => ({ ms: p.ms, calls: p.calls, maxMs: p.maxMs, times: p.times, pass: p.pass })) };
}

// ------------------------------------------------------------------ Spades
function spadesView(g, seat) {
  const h = g.hand;
  const hv = Object.assign({}, h);
  hv.hands = h.hands.map((x, s) => (s === seat ? x : new Array(x.length).fill(null)));
  if (h.exchange) {
    const x = h.exchange, mate = (x.nilSeat + 2) % 4;
    hv.exchange = seat === x.nilSeat || seat === mate ? x : { nilSeat: x.nilSeat, step: x.step };
  }
  return Object.assign({}, g, { hand: hv });
}
function spadesHand(S, g, deck, players, rnd, tally) {
  S.deal(g, null, deck);
  const h = g.hand;
  while (h.phase === "bid") {
    const s = h.bidTurn, p = players[s];
    const view = spadesView(g, s);
    S.submitBid(g, s, timed(p.bid, () => p.AI.chooseBid(view, s, p.level, rnd)), false);
  }
  while (h.phase === "exchange") {
    const x = h.exchange, s = x.step === "nil" ? x.nilSeat : (x.nilSeat + 2) % 4;
    S.submitExchange(g, s, players[s].AI.chooseExchange(h.hands[s], s === x.nilSeat));
  }
  while (h.phase === "play") {
    const s = h.turn, p = players[s];
    const moves = S.legal(h, s);
    const card = moves.length === 1 ? moves[0] : timed(p, () => p.AI.chooseMove(spadesView(g, s), s, p.level, rnd));
    S.play(g, s, card);
  }
  for (let t = 0; t < 2; t++) {
    const T = tally[[players[t], players[t + 2]].includes(players.A) ? "A" : "B"];
    T.hands++; T.pts += h.result[t].points;
    let contract = 0, made = 0;
    for (const s of [t, t + 2]) {
      // A Medium partner's nils (players.mate) are counted apart, so `nils` are the measured player's own.
      if (h.bids[s] === 0) { const N = players[s] === players.mate ? tally.mate : T; N.nils++; if (h.tricks[s] === 0) N.nilsMade++; }
      else { contract += h.bids[s]; made += h.tricks[s]; }
    }
    if (contract > 0) {
      T.contracts++; T.bidSum += contract; T.over += made - contract; T.absErr += Math.abs(made - contract);
      if (made < contract) T.sets++; else T.bags += made - contract;
      if (made === contract) T.exact++;
    }
  }
}
const newTally = () => ({ hands: 0, pts: 0, nils: 0, nilsMade: 0, contracts: 0, bidSum: 0, over: 0, absErr: 0, sets: 0, bags: 0, exact: 0 });
function spadesChunk({ mode, idx, A, B, seed, opts, partner }) {
  const S = require(path.join(__dirname, "../js/spades.js"));
  const pa = loadPlayer(A, "spades"), pb = loadPlayer(B, "spades");
  const pm = partner ? loadPlayer(partner, "spades") : null;
  if (pm) pm.bid = { ms: 0, calls: 0, maxMs: 0, times: [] };
  pa.bid = { ms: 0, calls: 0, maxMs: 0, times: [] }; pb.bid = { ms: 0, calls: 0, maxMs: 0, times: [] };
  const tally = { A: newTally(), B: newTally(), mate: newTally() };
  const rows = [];
  for (const d of idx) {
    let win = 0, diff = 0, games = 0;
    for (let r = 0; r < 2; r++) {
      const deal = C.makeRng(mix(seed, d, 1)), rnd = C.makeRng(mix(seed, d, 10 + r));
      // With a partner given, A sits in one seat of its team and the partner in the other, in turn.
      const seatA = r + 2 * ((d >> 2) & 1);
      const players = [0, 1, 2, 3].map((s) => (S.team(s) !== r ? pb : pm && s !== seatA ? pm : pa));
      players.A = pa; players.mate = pm;
      const g = S.newGame(opts || {});
      g.dealer = d % 4;
      if (mode === "spades-hands") {
        spadesHand(S, g, C.shuffle(S.deckFor(g.opts), deal), players, rnd, tally);
        diff += g.hand.result[r].points - g.hand.result[1 - r].points;
      } else {
        let guard = 0;
        while (!g.over && guard++ < 300) {
          spadesHand(S, g, C.shuffle(S.deckFor(g.opts), deal), players, rnd, tally);
          diff += g.hand.result[r].points - g.hand.result[1 - r].points;
        }
        games++;
        if (g.winner === r) win++;
      }
    }
    rows.push({ d, win: win / 2, diff: diff / 2, games });
  }
  return { rows, tally, time: [pa, pb].map((p) => ({ ms: p.ms, calls: p.calls, maxMs: p.maxMs, times: p.times, bid: p.bid })) };
}

// -------------------------------------------------------------------- main
function meanCI(xs) {
  const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n;
  const v = n > 1 ? xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1) : 0;
  const half = 1.96 * Math.sqrt(v / n);
  return { mean: m, lo: m - half, hi: m + half, half };
}
const f = (x, k) => +x.toFixed(k === undefined ? 2 : k);
function timeLine(t) {
  if (!t.calls) return null;
  const s = t.times.slice().sort((a, b) => a - b);
  return { decisions: t.calls, avgMs: f(t.ms / t.calls, 1), p95Ms: f(s[Math.floor(s.length * 0.95)] || 0, 1), maxMs: f(t.maxMs, 1) };
}
function mergeTime(a, b) {
  if (!a) return b;
  a.ms += b.ms; a.calls += b.calls; a.maxMs = Math.max(a.maxMs, b.maxMs); a.times = a.times.concat(b.times).slice(0, 8000);
  for (const k of ["pass", "bid"]) if (b[k]) a[k] = mergeTime(a[k], b[k]);
  return a;
}

if (isMainThread) {
  const mode = process.argv[2];
  if (!GAMES[mode]) { console.log("usage: node tools/arena.js hearts|hearts-games|spades|spades-hands <count> [A] [B] [seed] [workers]"); process.exit(1); }
  const count = +process.argv[3] || 100;
  const A = process.argv[4] || "new:hard", B = process.argv[5] || "base:hard";
  const seed = +process.argv[6] || 1;
  const workers = Math.max(1, Math.min(+process.argv[7] || 2, count));
  const { opts, partner, rows: rowsFile } = process.argv[8] ? JSON.parse(process.argv[8]) : {};
  const t0 = Date.now();
  const chunks = Array.from({ length: workers }, () => []);
  for (let i = 0; i < count; i++) chunks[i % workers].push(i);
  let done = 0;
  const rows = [], time = [null, null], tally = { A: newTally(), B: newTally() };
  for (let w = 0; w < workers; w++) {
    const wk = new Worker(__filename, { workerData: { mode, idx: chunks[w], A, B, seed, opts, partner } });
    wk.on("message", (r) => {
      rows.push(...r.rows);
      for (let i = 0; i < 2; i++) time[i] = mergeTime(time[i], r.time[i]);
      if (r.tally) for (const k of ["A", "B"]) for (const x in r.tally[k]) tally[k][x] += r.tally[k][x];
      if (++done < workers) return;
      if (rowsFile) require("fs").writeFileSync(rowsFile, JSON.stringify({ mode, A, B, partner, opts, seed, rows: rows.sort((a, b) => a.d - b.d) }));
      const out = { mode, A, B, partner, seed, opts, seconds: f((Date.now() - t0) / 1000, 1) };
      if (mode === "hearts") {
        const gap = meanCI(rows.map((x) => x.a - x.b));
        out.deals = rows.length; out.hands = rows.length * 4;
        out.pointsPerHandA = f(meanCI(rows.map((x) => x.a)).mean, 3);
        out.pointsPerHandB = f(meanCI(rows.map((x) => x.b)).mean, 3);
        out.gapAminusB = f(gap.mean, 3); out.gap95 = [f(gap.lo, 3), f(gap.hi, 3)];
        out.moonsA = rows.reduce((a, x) => a + x.moonsA, 0); out.moonsB = rows.reduce((a, x) => a + x.moonsB, 0);
      } else if (mode === "hearts-games") {
        const w = meanCI(rows.map((x) => x.win));
        out.games = rows.length * 4; out.gamesWonA = f(w.mean, 3); out.won95 = [f(w.lo, 3), f(w.hi, 3)]; out.fairShare = 0.25;
        const hands = rows.reduce((a, x) => a + x.hands, 0);
        out.hands = hands;
        out.pointsPerHandA = f(rows.reduce((a, x) => a + x.ptsA, 0) / hands, 3);
        out.pointsPerHandB = f(rows.reduce((a, x) => a + x.ptsB, 0) / hands / 3, 3);
      } else {
        const d = meanCI(rows.map((x) => x.diff / (mode === "spades" ? 1 : 1)));
        if (mode === "spades") {
          const w = meanCI(rows.map((x) => x.win));
          out.games = rows.length * 2; out.gamesWonA = f(w.mean, 3); out.won95 = [f(w.lo, 3), f(w.hi, 3)];
        } else { out.pairs = rows.length; out.gapPerHandAminusB = f(d.mean, 1); out.gap95 = [f(d.lo, 1), f(d.hi, 1)]; }
        for (const k of ["A", "B"]) {
          const T = tally[k];
          out["team" + k] = {
            hands: T.hands, pointsPerHand: f(T.pts / T.hands, 1), avgBid: f(T.bidSum / Math.max(1, T.contracts)),
            setRate: f(T.sets / Math.max(1, T.contracts), 3), exactRate: f(T.exact / Math.max(1, T.contracts), 3),
            tricksOverBid: f(T.over / Math.max(1, T.contracts)), avgMiss: f(T.absErr / Math.max(1, T.contracts)),
            bagsPerHand: f(T.bags / T.hands), nils: T.nils, nilsMade: T.nils ? f(T.nilsMade / T.nils) : null,
          };
        }
      }
      out.moveTimeA = timeLine(time[0]); out.moveTimeB = timeLine(time[1]);
      if (time[0].pass) { out.passTimeA = timeLine(time[0].pass); }
      if (time[0].bid) { out.bidTimeA = timeLine(time[0].bid); out.bidTimeB = timeLine(time[1].bid); }
      console.log(JSON.stringify(out));
    });
    wk.on("error", (e) => { console.error(e); process.exit(1); });
  }
} else {
  parentPort.postMessage(GAMES[workerData.mode] === "hearts" ? heartsChunk(workerData) : spadesChunk(workerData));
}
