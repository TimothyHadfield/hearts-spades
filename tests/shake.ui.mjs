// A tapped card you can't play must shake where it lies in the fan (it used to jump to the left edge).
// node tests/shake.ui.mjs <url>
import { createRequire } from "node:module"; import { homedir } from "node:os"; import { join } from "node:path";
const pw = createRequire(join(homedir(), ".claude/tools/") + "x.js")("playwright"); setTimeout(() => process.exit(3), 60000).unref();
const b = await pw.webkit.launch(), p = await b.newPage({ viewport: { width: 393, height: 659 }, serviceWorkers: "block" });
await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
await p.goto(process.argv[2]); await p.waitForTimeout(1200);
const r = await p.evaluate(async () => {
  window.COACH && COACH.closeOffer && COACH.closeOffer();
  const x = [...document.querySelectorAll("button")].find((e) => e.offsetParent && /^(Deal|Start|Play)\b/.test(e.textContent.trim()) && !e.closest("nav,#tabs")); x && x.click();
  await new Promise((k) => setTimeout(k, 4500));
  const c = [...document.querySelectorAll(".hand .hc")].pop(), x0 = c.getBoundingClientRect().x, f = c.querySelector(".pc"), f0 = f.getBoundingClientRect().x;
  GameFX.illegal(c); let move = 0, face = 0;
  for (let t = 0; t < 12; t++) { await new Promise((k) => setTimeout(k, 30)); move = Math.max(move, Math.abs(c.getBoundingClientRect().x - x0)); face = Math.max(face, Math.abs(f.getBoundingClientRect().x - f0)); }
  return { x0: Math.round(x0), move: Math.round(move), face: Math.round(face) };
});
const ok = r.move < 15 && r.face > 1 && r.face < 30;
console.log(ok ? "PASS" : "FAIL", JSON.stringify(r)); await b.close(); process.exit(ok ? 0 : 1);
