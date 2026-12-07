// Flicker probe: node scripts/flicker.mjs [baseUrl]
// Captures consecutive frames; reports global brightness swing (whole-page pulsing)
// and mean per-pixel temporal change (local sparkle). Lower is calmer.
import { chromium } from "@playwright/test";
const base = process.argv[2] ?? "http://localhost:3100";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const probe = await browser.newPage();
async function measure(path, scrollFrac = 0) {
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.evaluate((f) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f), scrollFrac);
  await page.waitForTimeout(6000);
  const frames = [];
  for (let i = 0; i < 14; i++) {
    frames.push((await page.screenshot()).toString("base64"));
    await page.waitForTimeout(60);
  }
  return probe.evaluate(async (frames) => {
    const data = await Promise.all(frames.map(async (b64) => {
      const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
      const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data; const l = new Float32Array(d.length / 4);
      for (let i = 0; i < l.length; i++) l[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
      return l;
    }));
    const means = data.map((l) => l.reduce((a, b) => a + b, 0) / l.length);
    let px = 0, n = 0, big = 0;
    for (let f = 1; f < data.length; f++) for (let i = 0; i < data[f].length; i++) {
      const dd = Math.abs(data[f][i] - data[f - 1][i]); px += dd; n++; if (dd > 40) big++;
    }
    let swing = 0; for (let f = 1; f < means.length; f++) swing = Math.max(swing, Math.abs(means[f] - means[f - 1]));
    return { maxGlobalSwing: +swing.toFixed(2), meanPixelDelta: +(px / n).toFixed(2), flashingPx_pct: +((100 * big) / n).toFixed(3) };
  }, frames);
}
console.log("landing hero ", await measure("/"));
console.log("landing star ", await measure("/", 0.68));
console.log("viewer       ", await measure("/e/demo"));
await browser.close();
