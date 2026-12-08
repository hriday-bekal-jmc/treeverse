// Flicker probe on the REAL GPU (SwiftShader hides driver bugs like NaN from sqrt(<0)).
// node scripts/flicker.mjs [baseUrl] [outDir] [tag] [viewerStateJson]
// Captures every frame via CDP screencast. maxGlobalSwing = whole-frame brightness jump (should be < 1);
// flickerScore = back-and-forth per-pixel change. Writes <outDir>/<tag>-<page>.png: last frame + heatmap.
import { chromium } from "@playwright/test";
const [base = "http://localhost:3000", out = ".", tag = "probe", lsJson] = process.argv.slice(2);
const gpu = process.platform === "win32" ? "--use-angle=d3d11" : "--use-angle=default";
const b = await chromium.launch({ args: [gpu, "--enable-gpu", "--ignore-gpu-blocklist"] });
const ctx = await b.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1.5 });
if (lsJson) await ctx.addInitScript((v) => localStorage.setItem("tv:view:v2", v), lsJson);
const page = await ctx.newPage();
const probe = await b.newPage();
async function run(name, path, frac) {
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.evaluate((f) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f), frac);
  await page.waitForTimeout(7000);
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => { frames.push(f.data); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: 480, maxHeight: 300 });
  await page.waitForTimeout(2500);
  await cdp.send("Page.stopScreencast");
  const res = await probe.evaluate(async (frames) => {
    const L = await Promise.all(frames.map(async (b64) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data; const l = new Float32Array(d.length / 4);
      for (let i = 0; i < l.length; i++) l[i] = 0.2126 * d[i*4] + 0.7152 * d[i*4+1] + 0.0722 * d[i*4+2];
      return { l, w: img.width, h: img.height };
    }));
    const { w, h } = L[0]; const n = w * h;
    const means = L.map((f) => f.l.reduce((a, b) => a + b, 0) / n);
    let swing = 0; for (let f = 1; f < means.length; f++) swing = Math.max(swing, Math.abs(means[f] - means[f-1]));
    // flicker = back-and-forth: sum of |d| minus |net change| (motion is mostly one-way, flicker reverses)
    const heat = new Float32Array(n); let tot = 0;
    for (let i = 0; i < n; i++) { let s = 0; for (let f = 1; f < L.length; f++) s += Math.abs(L[f].l[i] - L[f-1].l[i]); const net = Math.abs(L[L.length-1].l[i] - L[0].l[i]); heat[i] = (s - net) / (L.length - 1); tot += heat[i]; }
    const c = new OffscreenCanvas(w, h * 2); const g = c.getContext("2d");
    const im = g.createImageData(w, h);
    for (let i = 0; i < n; i++) { const v = Math.min(255, heat[i] * 6); im.data[i*4] = v; im.data[i*4+1] = v * 0.4; im.data[i*4+2] = 0; im.data[i*4+3] = 255; }
    g.putImageData(im, 0, h);
    const img = new Image(); img.src = "data:image/png;base64," + frames[frames.length - 1]; await img.decode(); g.drawImage(img, 0, 0);
    const blob = await c.convertToBlob(); const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (const x of buf) s += String.fromCharCode(x);
    return { frames: L.length, maxGlobalSwing: +swing.toFixed(2), flickerScore: +(tot / n).toFixed(2), png: btoa(s) };
  }, frames);
  const fs = await import("node:fs");
  fs.writeFileSync(`${out}/${tag}-${name}.png`, Buffer.from(res.png, "base64"));
  delete res.png;
  console.log(tag, name.padEnd(8), JSON.stringify(res));
}
await run("hero", "/", 0);
await run("star", "/", 0.68);
await run("viewer", "/e/demo", 0);
await b.close();
