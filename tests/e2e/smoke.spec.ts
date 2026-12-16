import { expect, test, type Page } from "@playwright/test";

// the 3D pages sit behind a loading screen until models and shaders are ready; on CI's software GPU that runs to
// its 15 s cap, so wait for it like a person would and give each test room for it
test.describe.configure({ timeout: 60_000 });
const LOADER = /^(Loading|読み込み中)/;
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole("status", { name: LOADER }).waitFor({ state: "detached", timeout: 25_000 });
}

// the app defaults to Japanese; these checks read the English text, so pick English the way a visitor would
// (the toggle saves it on the device), except in the language test itself
test.beforeEach(async ({ page }, info) => {
  if (info.title.startsWith("language")) return;
  await page.addInitScript(() => localStorage.setItem("tv:lang", JSON.stringify({ state: { lang: "en" }, version: 0 })));
});

test("language: Japanese by default, one tap to English, remembered", async ({ page }) => {
  await open(page, "/");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.getByRole("heading", { name: "ランキング" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
  await page.getByRole("button", { name: "日本語に切り替え" }).click();
  await expect(page.getByRole("heading", { name: "ランキング" })).toBeVisible();
});

test("landing: team name, leaderboard, and the way in", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Team Snowflake");
  await expect(page.getByRole("heading", { name: "Leaderboard" })).toBeVisible();
  // CI builds without the game server: the board says so instead of pretending
  await expect(page.getByText("The leaderboard appears once the game server is connected.")).toBeVisible();
  const cta = page.getByRole("link", { name: "Step inside the tree" });
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toBeInViewport();
  await cta.click();
  await expect(page).toHaveURL(/\/e\/demo$/, { timeout: 15_000 }); // client nav loads the 3D chunk; slow on CPU-only GPUs
});

test("tree page asks for a name; without a server you can still look around", async ({ page }) => {
  await open(page, "/e/demo");
  const gate = page.getByRole("heading", { name: "Who’s there?" });
  await expect(gate).toBeVisible();
  await expect(page.getByText(/game server isn’t connected/)).toBeVisible();
  await page.getByRole("button", { name: "Just look around" }).click();
  await expect(gate).toBeHidden({ timeout: 15_000 }); // fades out; slow on the CPU-only GPU in CI
});

test.describe("static view", () => {
  // Reduce Motion on: no entrance or sway, but the frame loop must keep running (on-demand frames lagged on iPhones)
  test.use({ reducedMotion: "reduce" });
  test("reduce motion: says so, with where to turn it off; OK puts it away", async ({ page }) => {
    await open(page, "/e/demo");
    await page.getByRole("button", { name: "Just look around" }).click(); // the name box is modal: it comes first
    const note = page.getByRole("note", { name: "Reduce Motion is on" });
    await expect(note).toBeVisible();
    await expect(note).toContainText("Accessibility");
    await note.getByRole("button", { name: "Got it" }).click();
    await expect(note).toBeHidden();
    await page.reload();
    await expect(page.getByRole("status", { name: LOADER })).toBeHidden({ timeout: 25_000 });
    await expect(note).toBeHidden(); // once per visit
  });
  test("phones get a walk stick that moves the view; computers don't", async ({ page, isMobile }) => {
    await open(page, "/e/demo?debug");
    await page.getByRole("button", { name: "Just look around" }).click();
    await page.getByRole("button", { name: "Got it" }).click(); // the Reduce Motion note
    const pad = page.getByRole("application", { name: /Walk stick/ });
    if (!isMobile) return void (await expect(pad).toHaveCount(0));
    await expect(pad).toBeVisible();
    const cam = async () => (await page.locator("pre").last().innerText()).match(/camera (.*)/)![1];
    await page.waitForTimeout(1500);
    const before = await cam();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y); // push forward
    await page.waitForTimeout(1500);
    await page.mouse.up();
    await page.waitForTimeout(800);
    expect(await cam()).not.toBe(before);
    const stopped = await cam();
    await page.waitForTimeout(800);
    expect(await cam()).toBe(stopped); // let go: stands still
  });

  test("reduce motion: the scene keeps drawing frames", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __draws: number };
      w.__draws = 0;
      for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
        const clear = C.prototype.clear;
        C.prototype.clear = function (mask) {
          w.__draws++;
          return clear.call(this, mask);
        };
      }
    });
    await open(page, "/e/demo");
    const draws = () => page.evaluate(() => (window as unknown as { __draws: number }).__draws);
    const before = await draws();
    await page.waitForTimeout(2000); // nobody touching anything
    expect((await draws()) - before).toBeGreaterThan(5);
  });
  test("viewer: every branch reachable from the keyboard list", async ({
    page,
  }) => {
    await open(page, "/e/demo");
    await page.getByRole("button", { name: "Just look around" }).click();
    await page.getByRole("button", { name: "Branch list" }).click();
    const dialog = page.getByRole("dialog", { name: "Branches" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close branch list" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Branch list" }).click();
    await dialog.getByRole("tab", { name: "Back" }).click();
    const first = dialog.getByRole("button", { name: /^a\d{3}$/ }).first();
    const key = (await first.textContent())!;
    await first.click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("region", { name: `Branch ${key}` }),
    ).toBeVisible();
  });
});

test("unknown event renders not-found (streamed, so HTTP status stays 200)", async ({
  page,
}) => {
  await page.goto("/e/not-a-real-event");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Branch list" })).toHaveCount(
    0,
  );
});

test("controls tile: this device's gestures, goes on touch, ? brings it back", async ({ page, isMobile }) => {
  await open(page, "/e/demo");
  await page.getByRole("button", { name: "Just look around" }).click();
  await page.getByRole("button", { name: "Skip intro" }).click().catch(() => {});
  const tile = page.getByRole("status", { name: "Controls" });
  await expect(tile).toBeVisible({ timeout: 15_000 }); // comes up by itself once the entrance is over
  await expect(tile).toContainText(isMobile ? "Pinch with two fingers" : "Scroll");
  await page.mouse.click(30, 500); // touching the scene puts it away
  await expect(tile).toBeHidden();
  await page.getByRole("button", { name: "Show controls" }).click();
  await expect(tile).toBeVisible();
});

test("no Reduce Motion notice when the setting is off", async ({ page }) => {
  await open(page, "/e/demo");
  await page.waitForTimeout(500);
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("flying Santa: catch him, his present lands, it holds an omikuji", async ({ page }) => {
  test.setTimeout(180_000); // he crosses the sky every 45 s
  await open(page, "/e/demo?debug");
  await page.getByRole("button", { name: "Just look around" }).click();
  await page.getByRole("button", { name: "Skip intro" }).click().catch(() => {});
  // where a named object is on screen (the ?debug page exposes the scene), or null if hidden/off-screen
  const onScreen = (name: string) =>
    page.evaluate((name) => {
      type V = { x: number; y: number; z: number; project(c: unknown): V };
      type O = { visible: boolean; position: { y: number }; getWorldPosition(v: V): V };
      const tv = (window as unknown as { __tv?: { scene: { getObjectByName(n: string): O | undefined }; camera: unknown } }).__tv;
      const o = tv?.scene.getObjectByName(name);
      if (!tv || !o?.visible || o.position.y < -100) return null;
      const v = o.getWorldPosition(new (o.position.constructor as new () => V)()).project(tv.camera);
      if (v.z > 1 || Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9) return null;
      const c = [...document.querySelectorAll("canvas")].find((el) => el.offsetParent !== null)!.getBoundingClientRect();
      return { x: c.left + ((v.x + 1) / 2) * c.width, y: c.top + ((1 - v.y) / 2) * c.height };
    }, name);

  await expect.poll(() => onScreen("flying-santa"), { timeout: 120_000, intervals: [500] }).not.toBeNull();
  await expect(page.locator(".santa-hint")).toHaveText(/Tap Santa/); // nudge until he's been caught
  // he's moving and swiftshader frames are slow under load: aim again if a click lands where he just was
  await expect(async () => {
    const santa = await onScreen("flying-santa");
    if (santa) await page.mouse.click(santa.x, santa.y);
    await expect(page.locator(".ho")).toBeVisible({ timeout: 1_000 }); // "Ho Ho Ho!" in the sky
  }).toPass({ timeout: 10_000 });
  await expect(page.locator(".santa-hint")).toHaveCount(0);

  await page.waitForTimeout(7_500); // the present parachutes down
  const gift = await onScreen("santa-gift");
  expect(gift).not.toBeNull();
  await page.mouse.click(gift!.x, gift!.y - 8);
  const slip = page.getByRole("dialog", { name: /^(大吉|中吉|小吉|吉|末吉)$/ });
  await expect(slip).toBeVisible();
  await slip.getByRole("button", { name: "Thank you" }).click();
  await expect(slip).toBeHidden();
});

test("snow globe toggle reveals shake", async ({ page }) => {
  await open(page, "/e/demo");
  await page.getByRole("button", { name: "Just look around" }).click();
  await page.getByRole("button", { name: "Display settings" }).click();
  await page.getByRole("switch", { name: "Snow globe" }).click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Shake the snow globe" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Play the finale" }),
  ).toBeVisible();
});

test("tree stays visible across back/forward (pages are kept alive by Activity); intro is skippable", async ({
  page,
}) => {
  const sceneOpacity = () =>
    page.evaluate(() => {
      const c = [...document.querySelectorAll("canvas")].find(
        (el) => el.offsetParent !== null,
      );
      return c
        ? Number(getComputedStyle(c.closest(".transition-opacity")!).opacity)
        : 0;
    });
  await open(page, "/");
  await page.getByRole("link", { name: "Step inside the tree" }).click();
  await page.getByRole("status", { name: LOADER }).waitFor({ state: "detached", timeout: 25_000 });
  await page.getByRole("button", { name: "Just look around" }).click();
  await page.getByRole("button", { name: "Skip intro" }).click();
  await expect(page.getByRole("button", { name: "Branch list" })).toBeVisible();
  await page.goBack();
  await expect.poll(sceneOpacity, { timeout: 15_000 }).toBe(1);
  await page.goForward();
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible(); // replays on every entry
  await expect.poll(sceneOpacity, { timeout: 15_000 }).toBe(1);
});
