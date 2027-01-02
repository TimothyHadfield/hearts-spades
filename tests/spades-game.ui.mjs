// Spades against Hard in the real page: the computers answer from the worker with the new file, a reload
// carries the saved game on, and the Lab tab shows the measured numbers.
//   node tests/spades-game.ui.mjs [shotDir]   (serves itself; ENGINE=chromium for Chrome)
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), OUT = process.argv[2];
const pw = createRequire(join(homedir(), ".claude/tools/package.json"))("playwright");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const asked = [];
const server = createServer(async (req, res) => {
  asked.push(req.url);
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  try { const b = await readFile(join(ROOT, p)); res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = `http://127.0.0.1:${server.address().port}/`;
let bad = 0;
const check = (name, good, more) => { console.log((good ? "  PASS " : "  FAIL ") + name + (good || !more ? "" : ": " + more)); if (!good) bad++; };
const b = await pw[process.env.ENGINE || "webkit"].launch();
for (const [size, width, height] of [["phone", 393, 659], ["laptop", 1280, 800]]) {
  console.log(size);
  const p = await b.newPage({ viewport: { width, height }, serviceWorkers: "block" }), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.goto(url + "#spades"); await p.waitForTimeout(1000);
  await p.evaluate(() => { if (window.COACH) COACH.closeOffer(); Store.data.spades.level = "hard"; Store.data.spades.speed = "fast"; Store.save(); App.go("spades"); });
  await p.click('#view-spades [data-act="deal"]');
  const mine = () => p.waitForFunction(() => { const s = SpadesUI.state, h = s && s.game.hand; return h && !s.busy && (h.phase === "done" || (h.phase === "bid" ? h.bidTurn === 0 : h.turn === 0)); }, null, { timeout: 60000 });
  await mine();
  const level = await p.evaluate(() => SpadesUI.state.level);
  // Close to the end of the game, where the new play differs most.
  await p.evaluate(() => { const g = SpadesUI.state.game; g.scores = [430, 455]; g.bags = [6, 8]; });
  await p.evaluate(() => { const ask = Think.run; window.__asked = []; Think.run = (fn, ...a) => { window.__asked.push(fn); return ask(fn, ...a); }; });
  const act = () => p.evaluate(() => { const s = SpadesUI.state, h = s.game.hand, el = (q) => document.querySelector("#view-spades " + q); if (h.phase === "bid") { const x = el('[data-bid="3"]'); x.click(); const ok = el('[data-act="bid"]'); if (ok) ok.click(); return "bid"; } const c = Spades.legal(h, 0)[0], q = '.hc[data-card="' + c + '"]'; el(q).click(); if (el(q) && s.game.hand.hands[0].includes(c)) el(q).click(); return "card " + c; });
  const count = () => p.evaluate(() => { const h = SpadesUI.state.game.hand; return h.bids.filter((x) => x !== null).length * 100 + h.trickNo * 10 + h.trick.length; });
  const steps = async (n) => { for (let i = 0; i < n; i++) { const was = await count(); await act(); await p.waitForFunction((w) => { const s = SpadesUI.state, h = s.game.hand; return h.bids.filter((x) => x !== null).length * 100 + h.trickNo * 10 + h.trick.length !== w; }, was, { timeout: 20000 }); await mine(); } };
  await steps(4);
  check("Hard bids and plays on, near the end of a game", level === "hard" && (await count()) >= 420, level + " " + (await count()));
  check("the computers were asked through the worker", await p.evaluate(() => window.__asked.includes("spadesMove")));
  await p.evaluate(() => Store.saveNow());
  const before = await p.evaluate(() => JSON.stringify([SpadesUI.state.game.scores, SpadesUI.state.game.hand.hands[0]]));
  await p.reload(); await p.waitForTimeout(1200); await p.evaluate(() => App.go("spades")); await mine();
  check("after a reload the saved game is the same", before === await p.evaluate(() => JSON.stringify([SpadesUI.state.game.scores, SpadesUI.state.game.hand.hands[0]])));
  await steps(2);
  check("and goes on", (await count()) >= 440);
  if (OUT) await p.screenshot({ path: join(OUT, "spades-" + size + ".png") });
  await p.evaluate(() => App.go("lab")); await p.waitForTimeout(400);
  const text = await p.evaluate(() => document.querySelector("#view-lab").innerText.replace(/\s+/g, " "));
  check("Lab shows the measured numbers", text.includes("Hard: 4,000 games · Beat the old Hard in 58.9% of 3,000 computer games to 500, standard rules") && text.includes("93%"), text.slice(0, 600));
  check("nothing sticks out sideways", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("#view-lab .bars ~ p, #view-lab .sec")].every((e) => e.getBoundingClientRect().right <= innerWidth + 0.5)));
  await p.evaluate(() => { const h = [...document.querySelectorAll("#view-lab h3")].find((x) => /How strong\? · Spades/.test(x.textContent)); h.scrollIntoView({ block: "start" }); });
  if (OUT) await p.screenshot({ path: join(OUT, "lab-" + size + ".png") });
  check("no errors", !errors.length, errors.join(" | "));
  await p.close();
}
check("page and worker load the same new computer", asked.some((u) => /\/js\/spades-ai\.js\?v=20270102b/.test(u)) && asked.some((u) => /\/js\/spades-ai\.js\?v=2027-01-02b/.test(u)), asked.filter((u) => /spades-ai|worker/.test(u)).join(" "));
await b.close(); server.close();
console.log(bad ? bad + " failed" : "all passed");
process.exit(bad ? 1 : 0);
