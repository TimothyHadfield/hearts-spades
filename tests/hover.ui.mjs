// Every button stays readable while it is pointed at or just tapped (a phone keeps :hover on the last button tapped).
//   node tests/hover.ui.mjs [shotDir]     ROOT=<other checkout> tests that one
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const ROOT = process.env.ROOT || join(dirname(fileURLToPath(import.meta.url)), ".."), OUT = process.argv[2];
const pw = createRequire(join(homedir(), ".claude/tools/package.json"))("playwright");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  try { const d = await readFile(join(ROOT, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(d); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
let bad = 0;
const ok = (good, name) => { if (!good) bad++; console.log((good ? "ok   " : "FAIL ") + name); };
setTimeout(() => { console.log("FAIL out of time"); process.exit(3); }, 120000).unref();

// text on fill, WCAG contrast; a see-through fill is laid over the dark page
const contrast = (el) => {
  const rgba = (s) => { const n = s.match(/[\d.]+/g).map(Number); return n.length > 3 ? n : [...n, 1]; };
  const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const cs = getComputedStyle(el), bg = rgba(cs.backgroundColor), page = [15, 17, 23];
  const fill = bg.slice(0, 3).map((v, i) => v * bg[3] + page[i] * (1 - bg[3])), a = lum(fill), b = lum(rgba(cs.color));
  return { c: Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 10) / 10, on: el.matches(":hover"), fill: cs.backgroundColor };
};
const PLACES = ["", "pad"]; // the dark page, and the cream score pad
for (const [tag, engine, opt] of [["393", "webkit", { viewport: { width: 393, height: 659 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }], ["1440", "chromium", { viewport: { width: 1440, height: 900 } }]]) {
  const b = await pw[engine].launch();
  try {
    const c = await b.newContext({ ...opt, serviceWorkers: "block" }), p = await c.newPage(); p.setDefaultTimeout(8000);
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p.goto(`http://127.0.0.1:${server.address().port}/#hearts`); await p.waitForFunction(() => window.App && window.HeartsUI); await p.waitForTimeout(500);
    await p.evaluate(() => { if (window.COACH) COACH.closeOffer(); });
    const see = async (sel, name) => { await p.hover(sel); await p.waitForTimeout(300); const r = await p.$eval(sel, contrast); ok(r.on && r.c >= 4.5, `${tag}: ${name} pointed at (contrast ${r.c}, fill ${r.fill})`); };
    // the real ones: Deal, then Pass with three cards picked
    await see('#view-hearts [data-act="deal"]', "Deal");
    if (OUT) await p.screenshot({ path: `${OUT}/${tag}-deal.png` });
    await p.click('#view-hearts [data-act="deal"]');
    await p.waitForFunction(() => { const h = HeartsUI.state.game && HeartsUI.state.game.hand; return h && h.phase === "pass"; });
    await p.evaluate(() => { for (const i of [0, 1, 2]) document.querySelector(`#view-hearts .hc[data-card="${HeartsUI.state.game.hand.hands[0][i]}"]`).click(); });
    await see('#view-hearts [data-act="pass"]:not([disabled])', "Pass");
    if (OUT) await p.screenshot({ path: `${OUT}/${tag}-pass.png` });
    // and every kind of button there is
    for (const place of PLACES) for (const cls of ["", "primary", "warm", "ghost", "sm primary"]) {
      await p.evaluate(([place, cls]) => { document.getElementById("t-w")?.remove(); const w = document.createElement("div"); w.id = "t-w"; w.className = place; w.style.cssText = "position:fixed;left:20px;top:80px;padding:8px;z-index:99999"; w.innerHTML = `<button class="btn ${cls}" id="t-b">Button</button>`; document.body.append(w); }, [place, cls]);
      await see("#t-b", `.btn ${cls || "(plain)"}${place ? " on ." + place : ""}`);
    }
  } catch (e) { ok(false, `${tag}: ${e.message.split("\n")[0]}`); }
  await b.close();
}
server.close();
console.log(bad ? `\n${bad} failed` : "\nall ok");
process.exit(bad ? 1 : 0);
