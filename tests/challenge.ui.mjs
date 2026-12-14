// Challenge games + game log for both games, headless: node tests/challenge.ui.mjs <url> [shotDir]
import { check } from '../../_profile/tools/challenge-check.mjs';
for (const g of ['hearts', 'spades']) {
  const view = '#view-' + g + ' ', UI = g === 'hearts' ? 'HeartsUI' : 'SpadesUI';
  console.log('--- ' + g);
  await check({
    game: g, url: process.argv[2] + '#' + g, out: process.argv[3] && process.argv[3] + '/' + g,
    ready: async (p) => { const no = p.getByText('No thanks', { exact: true }); await p.waitForTimeout(500); if (await no.isVisible().catch(() => false)) await no.click(); await p.evaluate(() => { Store.data.hearts.speed = 'fast'; Store.save(); }); },
    setup: async (p) => { await p.click(view + '[data-level="easy"]'); },
    start: async (p) => { await p.click(view + '[data-act="deal"]'); await p.waitForTimeout(600); },
    off: (p) => p.evaluate((v) => !document.querySelector(v + '[data-act="hint"]') && !document.querySelector(v + '[data-act="undo"]'), view),
    move: async (p) => { await p.waitForTimeout(900); }, resume: () => {},
    leave: async (p) => { await p.click(view + '[data-act="menu"]'); await p.waitForTimeout(250); await p.click('[data-m="new"]'); await p.waitForTimeout(250); },
    lost: (kind) => { Store.data.games.hearts = null; Store.data.games.spades = null; Store.saveNow(); Store.saveNow = Store.save = () => {}; },
    finishMs: 5000,
    finish: async (p) => { for (let i = 0; i < 4000; i++) {
      const over = await p.evaluate(([ui, v]) => {
        const U = window[ui], S = U.state; if (!S || S.done) return 1; const q = (s) => document.querySelector(v + s); if (S.busy) return 0;
        S.game.scores.forEach((x, k) => { if (S.game.scores.length === 4 && x < 80 && k) S.game.scores[k] = 80; });   // a short game
        if (S.game.scores.length === 2 && S.game.scores[1] < 430) S.game.scores[1] = 430;
        const h = S.game.hand, me = 0;
        if (h.phase === 'done') { const n = q('[data-act="next"]'); if (n) n.click(); return 0; }
        if (h.phase === 'bid') { const l = q('[data-act="look"]'); if (l) { l.click(); return 0; } const b = q('[data-bid="3"]'); if (b) b.click(); const go = q('[data-act="bid"]'); if (go && !go.disabled) go.click(); return 0; }
        const tap = (c) => { const e = q('.hc[data-card="' + c + '"]'); if (e) e.click(); };
        if (h.phase === 'pass') { if (!h.passes[me]) { h.hands[me].slice(0, 3).forEach(tap); const g2 = q('[data-act="pass"]'); if (g2) g2.click(); } return 0; }
        if (h.phase === 'play' && h.turn === me) { const R = ui === 'HeartsUI' ? Hearts : Spades, L = R.legal(h, me); const c = L[Math.floor(Math.random() * L.length)]; tap(c); tap(c); }
        return 0;
      }, [UI, view]); if (over) return; await p.waitForTimeout(60); } },
    need: ['n', 'k', 'l', 'v', 'o', 'sc', 'os'], x: g === 'hearts' ? ['pph', 'clean', 'worst', 'place'] : ['con', 'bid', 'trk', 'bags'],
  });
}
