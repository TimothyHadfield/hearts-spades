// The guided first game of Hearts: its note never covers what the step asks you to tap.
// Plays the guided hand with real taps at four sizes: 3 cards, the middle of Pass, then three tricks.
// node tests/coach.ui.mjs [shotDir]   (ENGINE=chromium for Chrome; ONLY=phone for one size)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const ROOT = process.env.ROOT || join(dirname(fileURLToPath(import.meta.url)), "..");
const pw = createRequire(join(homedir(), ".claude/tools/package.json"))("playwright");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  try { const d = await readFile(join(ROOT, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(d); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL_ = `http://127.0.0.1:${server.address().port}/#hearts`, OUT = process.argv[2];
const SIZES = { phone: [393, 659], se: [320, 568], land: [659, 393], laptop: [1440, 900] };

let bad = 0;
const ok = (name, good, info = "") => { if (!good) bad++; console.log((good ? "ok   " : "FAIL ") + name + (info ? "  " + info : "")); };
setTimeout(() => { console.log("FAIL out of time"); process.exit(3); }, 240000).unref();
const b = await pw[process.env.ENGINE || "webkit"].launch();
for (const [name, [width, height]] of Object.entries(SIZES)) {
  if (process.env.ONLY && process.env.ONLY !== name) continue;
  const c = await b.newContext({ viewport: { width, height }, hasTouch: name !== "laptop", serviceWorkers: "block" }), p = await c.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.goto(URL_); await p.waitForFunction(() => window.App && window.HeartsUI);
  await p.evaluate(() => { Store.data.hearts.speed = "fast"; Store.save(); App.startTutorial(); });
  const title = () => p.evaluate(() => { const l = document.querySelector(".coach-layer"); return l && !l.classList.contains("coach-off") ? l.querySelector(".coach-title").textContent : ""; });
  const at = (t) => p.waitForFunction((t) => { const l = document.querySelector(".coach-layer"); return l && !l.classList.contains("coach-off") && l.querySelector(".coach-title").textContent === t; }, t, { timeout: 20000 });
  // how much of an element the note covers (px of height), and what a tap on its middle hits
  const cover = (sel) => p.evaluate((sel) => {
    const n = document.querySelector(".coach-bubble").getBoundingClientRect(); let over = 0, blocked = 0;
    const list = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent);
    for (const e of list) { const r = e.getBoundingClientRect(), w = Math.min(n.right, r.right) - Math.max(n.left, r.left), h = Math.min(n.bottom, r.bottom) - Math.max(n.top, r.top);
      if (w > 0 && h > 0) over = Math.max(over, Math.round(h));
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); if (hit && hit.closest(".coach-bubble")) blocked++; }
    return { n: list.length, over, blocked };
  }, sel);
  const clear = async (what, sel) => { await p.waitForTimeout(350); const r = await cover(sel); ok(`${name}: the note is clear of ${what}`, r.n && !r.over && !r.blocked, JSON.stringify(r)); };
  const tapMid = async (sel) => { const r = await p.locator(sel).first().boundingBox(); await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); };
  const tapCard = (i) => p.evaluate((i) => { const S = HeartsUI.state, h = S.game.hand, c = h.phase === "pass" ? h.hands[0][i] : Hearts.legal(h, 0)[0]; document.querySelector(`#view-hearts .hc[data-card="${c}"]`).click(); }, i);
  try {
    await at("Your first game of Hearts"); await p.click('[data-coach="next"]');
    await at("Pass three cards"); await clear("Pass (none picked)", '#view-hearts [data-act="pass"]');
    for (const i of [0, 1, 2]) await tapCard(i);
    await clear("Pass", '#view-hearts [data-act="pass"]'); await clear("the hand", "#view-hearts .hand-wrap");
    if (OUT) await p.screenshot({ path: `${OUT}/coach-pass-${name}.png` });
    await tapMid('#view-hearts [data-act="pass"]'); await p.waitForTimeout(300);
    ok(`${name}: a tap on the middle of Pass passes the cards`, await p.evaluate(() => { const h = HeartsUI.state.game.hand; return h.phase !== "pass" || !!h.passes[0]; }), await title());
    await at("Cards you got"); await clear("the hand", "#view-hearts .hand-wrap"); await p.click('[data-coach="next"]');
    for (let k = 0, seen = new Set(); k < 200 && !seen.has("Stuck?"); k++) {
      const t = await title();
      if (t && !seen.has(t)) { seen.add(t);
        if (t === "Follow suit" || t === "Stay low") { await clear(`the hand (${t})`, "#view-hearts .hand-wrap"); await tapCard(); await clear(`the line above it (${t})`, "#view-hearts .prompt"); if (OUT) await p.screenshot({ path: `${OUT}/coach-${t.replace(" ", "-")}-${name}.png` }); }
        if (t === "Stuck?") { await clear("Hint", "#view-hearts .hint-btn"); if (OUT) await p.screenshot({ path: `${OUT}/coach-hint-${name}.png` }); break; }
      }
      if (t === "Who takes the trick") await p.click('[data-coach="next"]');
      else await p.evaluate(() => { const S = HeartsUI.state, h = S.game.hand; if (h.phase === "play" && h.turn === 0 && !S.busy) { const c = Hearts.legal(h, 0)[0], q = () => document.querySelector(`#view-hearts .hc[data-card="${c}"]`); q() && q().click(); q() && q().click(); } });
      await p.waitForTimeout(250);
    }
    ok(`${name}: the guided hand reaches the Hint step`, (await title()) === "Stuck?", await title());
  } catch (e) { ok(`${name}: the guided game goes on`, false, (await title()) + " | " + e.message.split("\n")[0]); }
  ok(`${name}: no page errors`, !errs.length, errs.join(" | "));
  await c.close();
}
await b.close(); server.closeAllConnections(); server.close();
console.log(bad ? `FAILED ${bad}` : "PASS"); process.exit(bad ? 1 : 0);
