// Dev screenshot helper: node scripts/shots.mjs [baseUrl] [outDir]
import { chromium } from "@playwright/test";
const base = process.argv[2] ?? "http://localhost:3100";
const out = process.argv[3] ?? ".";
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
for (const [name, vp] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
  page.on("console", (m) => m.type() === "error" && console.log(`[${name} console]`, m.text().slice(0, 300)));
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message.slice(0, 300)));
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${out}/${name}-hero.png` });
  for (const [i, frac] of [[1, 0.27], [2, 0.5], [3, 0.74], [4, 1]]) {
    await page.evaluate((f) => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f), frac);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${out}/${name}-ch${i}.png` });
  }
  await page.goto(base + "/e/demo", { waitUntil: "networkidle" });
  await page.waitForTimeout(7000);
  await page.screenshot({ path: `${out}/${name}-event.png` });
  await page.mouse.click(vp.width * 0.5, vp.height * 0.5);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${name}-event-select.png` });
  await page.close();
}
await browser.close();
