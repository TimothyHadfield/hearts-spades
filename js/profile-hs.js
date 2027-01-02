/* profile-hs.js — Hearts & Spades' part of the player profile (shared kit: js/profile.js, never edit that one here):
 * each game's computer ratings, achievements, Daily game and turning a finished game into a result.
 * Hearts and Spades keep separate stats ("profile:hearts", "profile:spades"); use(game) switches the kit over.
 *
 * What counts as one game: a whole game to the target score. Leaving a game before the end (New game)
 * counts as a loss. A game where you used Hint, Undo or Replay counts as "with help" and isn't rated. */
(function (root) {
  "use strict";
  // Elo of each level from whole games between the levels (tools/sim-hearts-games.js and tools/sim-spades.js,
  // 2026-10-27): difference = 400·log10(p / (1 − p)), rounded to 10. Easy anchored at 1200.
  //   Hearts, 4 players, 2 v 2 seats: Medium 98.3% of games vs Easy (+700), Hard 71.5% vs Medium (+160).
  //   Spades, team v team: Medium 87.5% vs Easy (+340), Hard 93.4% vs Medium (+460; 2027-01-02, docs/spades-game-plan.md).
  const LEVELS = {
    hearts: [{ id: "easy", name: "Easy", rating: 1200 }, { id: "medium", name: "Medium", rating: 1900 }, { id: "hard", name: "Hard", rating: 2060 }],
    spades: [{ id: "easy", name: "Easy", rating: 1200 }, { id: "medium", name: "Medium", rating: 1540 }, { id: "hard", name: "Hard", rating: 2000 }],
  };
  const RANK = { easy: 0, medium: 1, hard: 2 };
  const won = (c) => !!(c.last && c.last.won);
  const ex = (c) => (c.last && c.last.extra) || {};
  const ACH = {
    hearts: [
      { id: "first", title: "First win", desc: "Win a game of Hearts", test: (c) => c.stats.wins >= 1 },
      { id: "medium", title: "Getting good", desc: "Win against Medium", test: (c) => won(c) && RANK[c.last.level] >= 1 },
      { id: "hard", title: "Shark", desc: "Win against Hard", test: (c) => won(c) && c.last.level === "hard" },
      { id: "moon", title: "Shoot the moon", desc: "Take every point card in one hand", test: (c) => ex(c).moons >= 1 },
      { id: "clean", title: "Clean sheet", desc: "Win a game with under 20 points", test: (c) => won(c) && ex(c).score < 20 },
      { id: "three", title: "Three at the table", desc: "Win a 3-player game", test: (c) => won(c) && ex(c).players === 3 },
      { id: "five", title: "Full table", desc: "Win a 5-player game", test: (c) => won(c) && ex(c).players === 5 },
      { id: "maria", title: "Black Maria", desc: "Win with Black Maria or Spot Hearts points", test: (c) => won(c) && ex(c).points && ex(c).points !== "standard" },
      { id: "streak", title: "Hat trick", desc: "Win 3 in a row", test: (c) => c.stats.bestStreak >= 3 },
      { id: "daily", title: "Daily player", desc: "3-day Daily streak", test: (c) => c.daily.streak >= 3 },
    ],
    spades: [
      { id: "first", title: "First win", desc: "Win a game of Spades", test: (c) => c.stats.wins >= 1 },
      { id: "medium", title: "Getting good", desc: "Win against Medium", test: (c) => won(c) && RANK[c.last.level] >= 1 },
      { id: "hard", title: "Shark", desc: "Win against Hard", test: (c) => won(c) && c.last.level === "hard" },
      { id: "nil", title: "Nil made", desc: "Bid nil and take no tricks", test: (c) => ex(c).nils >= 1 },
      { id: "blind", title: "Blind nil", desc: "Make a blind nil", test: (c) => ex(c).blindNils >= 1 },
      { id: "rout", title: "Rout", desc: "Win by 200 or more", test: (c) => won(c) && ex(c).margin >= 200 },
      { id: "variant", title: "Odd bids", desc: "Win with Whiz, Mirror or Suicide bidding", test: (c) => won(c) && ex(c).bidding && ex(c).bidding !== "standard" },
      { id: "streak", title: "Hat trick", desc: "Win 3 in a row", test: (c) => c.stats.bestStreak >= 3 },
      { id: "daily", title: "Daily player", desc: "3-day Daily streak", test: (c) => c.daily.streak >= 3 },
    ],
  };

  // Today's Daily game: the same deals for everyone that day. Standard rules, Medium computers, a short game.
  const DAILY = {
    hearts: { level: "medium", opts: { target: 50, moon: "add", jack: false, queenBreaks: false, bleed: false, passing: "cycle4", players: 4, points: "standard" } },
    spades: { level: "medium", opts: { target: 200 } },
  };

  /* ------------ the game log (kit 2.0): names for the Stats tab, and one game's numbers ------------ */
  const NOTE = "No undo, hints or study help. Quitting is a loss.";
  const LOG = {
    hearts: { scoreName: "Points", othersName: "Best opponent", low: true, roundsName: "Hands", note: NOTE,
      x: { pph: { name: "Points per hand", dp: 1 }, clean: { name: "Hands with no points", pct: true }, worst: { name: "Worst hand" }, moon: { name: "Moons shot", dp: 2 }, place: { name: "Finished in place", dp: 1 } } },
    spades: { scoreName: "Team points", othersName: "Their points", roundsName: "Hands", note: NOTE, par: () => 0.5,
      x: { con: { name: "Team bid made", pct: true }, bid: { name: "Your bid", dp: 1 }, trk: { name: "Your tricks", dp: 1 }, bags: { name: "Bags per hand", dp: 1 }, nil: { name: "Nils made", dp: 2 }, nilx: { name: "Nils failed", dp: 2 } } },
  };
  const VAR = { standard: "", maria: "Black Maria", spot: "Spot Hearts", whiz: "Whiz", mirror: "Mirror", suicide: "Suicide" };
  const variant = (game, o) => ["To " + o.target, VAR[game === "hearts" ? o.points : o.bidding], game === "spades" && o.jokers ? "Jokers" : ""].filter(Boolean).join(", ");
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  /** g = the engine's game, me = my seat. */
  function details(game, g, me) {
    const H = g.history || [];
    const base = { rounds: H.length, variant: variant(game, g.opts) };
    if (game === "hearts") {
      const pts = H.map((x) => x.pts[me]), others = g.scores.filter((_, i) => i !== me);
      return Object.assign(base, { score: g.scores[me], others, players: g.scores.length,
        x: { pph: mean(pts), clean: mean(pts.map((p) => (p <= 0 ? 1 : 0))), worst: pts.length ? Math.max(...pts) : null, moon: H.filter((x) => x.moonBy === me).length, place: g.over ? 1 + others.filter((o) => o < g.scores[me]).length : null } });
    }
    const us = me % 2, pal = (me + 2) % 4, n = (b) => (b > 0 ? b : 0);
    const team = H.map((h) => ({ bid: n(h.bids[me]) + n(h.bids[pal]), got: h.tricks[me] + h.tricks[pal] })), nils = H.filter((h) => h.bids[me] === 0);
    return Object.assign(base, { score: g.scores[us], others: [g.scores[1 - us]], players: 4,
      x: { con: mean(team.filter((t) => t.bid).map((t) => (t.got >= t.bid ? 1 : 0))), bid: mean(H.filter((h) => h.bids[me] > 0).map((h) => h.bids[me])), trk: mean(H.map((h) => h.tricks[me])),
        bags: mean(team.map((t) => Math.max(0, t.got - t.bid))), nil: nils.filter((h) => !h.tricks[me]).length, nilx: nils.filter((h) => h.tricks[me]).length } });
  }
  /** Keeps the log in step with the table; called on every redraw (the kit ignores repeats).
   *  S = the table (or null), R = the online room, saved = a local game waits in storage. Returns: is this a challenge game? */
  function sync(game, onPlay, S, R, saved, me) {
    const P = root.Profile;
    if (!use(game, onPlay)) return false;
    if (!R && !(root.OnlineUI && root.OnlineUI.savedRoom(game))) P.settle(false, "online");
    if (!S) { if (!R && !saved) P.settle(false); return false; }
    const g = S.game, n = g.scores.length === 2 ? 4 : g.scores.length;
    if (S.online) {
      if (!R || !R.snap) return false;
      if (g.over) { if (P.openGame("online")) { const w = game === "hearts" ? g.winners.includes(me) : g.winner === me % 2, tie = game === "hearts" && w && g.winners.length > 1;
        P.recordResult({ mode: "online", won: w && !tie, draw: tie, log: Object.assign(details(game, g, me), { slot: "online" }) }); } return P.isChallenge("online"); }
      const cpu = (R.snap.seats || []).filter((x) => x.kind === "computer").length;
      P.begin({ slot: "online", key: R.snap.code, mode: "online", players: n, variant: variant(game, g.opts), opp: cpu ? Array(cpu).fill(S.level) : null });
      return P.isChallenge("online");
    }
    if (S.tutorial) return false;
    if (S.done) return !!S.chal;
    const seat = game === "spades" && g.hand && !g.handNo ? ((me - g.hand.dealer + 3) % 4) + 1 : null;
    P.begin({ key: S.id, mode: "computer", level: S.level, players: n, seat, opp: Array(game === "hearts" ? n - 1 : 2).fill(S.level), variant: variant(game, g.opts), daily: !!S.daily, challenge: S.isNew ? undefined : false });
    return P.isChallenge();
  }

  /** Asks once before a challenge game is lost (the sheet's buttons can fire twice). */
  let asking = null;
  function ask(slot) { return asking || (asking = (root.Profile ? root.Profile.confirmQuit(slot) : Promise.resolve(true)).finally(() => { asking = null; })); }

  let active = null;
  /** Point the profile kit at this game's stats (Hearts and Spades are kept apart). */
  function use(game, onPlay) {
    if (!root.Profile) return false;
    if (active === game) return true;
    active = game;
    root.Profile.init({
      game, levels: LEVELS[game], achievements: ACH[game],
      modes: { computer: { name: "vs computer" }, help: { name: "With help" }, online: { name: "Online" } }, log: LOG[game],
      daily: { title: "Daily game", onPlay: () => onPlay && onPlay() },
    });
    return true;
  }

  /** The finished (or abandoned) game -> Profile.recordResult input.
   *  Hearts g: { game: "hearts", over, winners, me, scores, level, helped, daily, players, points, moons }
   *  Spades g: { game: "spades", over, winner, us, scores, level, helped, daily, nils, blindNils, bidding } */
  function result(g) {
    const mode = g.helped ? "help" : "computer";
    let w = false, draw = false, score = 0, extra = {};
    if (g.game === "hearts") {
      const mine = g.scores[g.me];
      if (g.over) {
        w = g.winners.includes(g.me);
        if (w && g.winners.length > 1) { draw = true; w = false; }
      }
      score = mine;
      extra = { players: g.players, points: g.points || "standard", moons: g.moons || 0, score: mine };
    } else {
      const them = 1 - g.us;
      if (g.over) w = g.winner === g.us;
      score = g.scores[g.us];
      extra = { margin: g.scores[g.us] - g.scores[them], nils: g.nils || 0, blindNils: g.blindNils || 0, bidding: g.bidding || "standard" };
    }
    if (!g.over) extra.quit = true;
    return { mode, level: mode === "computer" ? g.level : null, won: w, draw, score, daily: !!g.daily, extra };
  }

  const api = { LEVELS, ACH, DAILY, RANK, LOG, use, result, variant, details, sync, ask };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HSProfile = api;
})(typeof window !== "undefined" ? window : globalThis);
