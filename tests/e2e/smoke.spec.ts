import { expect, test } from "@playwright/test";

test("landing: team name, leaderboard, and the way in", async ({ page }) => {
  await page.goto("/");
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
  await page.goto("/e/demo");
  const gate = page.getByRole("heading", { name: "Who’s there?" });
  await expect(gate).toBeVisible();
  await expect(page.getByText(/game server isn’t connected/)).toBeVisible();
  await page.getByRole("button", { name: "Just look around" }).click();
  await expect(gate).toBeHidden({ timeout: 15_000 }); // fades out; slow on the CPU-only GPU in CI
});

test.describe("static view", () => {
  // the list is about reachability, not animation; on-demand rendering keeps the software GPU in CI responsive
  test.use({ reducedMotion: "reduce" });
  test("viewer: every branch reachable from the keyboard list", async ({
    page,
  }) => {
    await page.goto("/e/demo");
    await page.getByRole("button", { name: "Just look around" }).click();
    await page.getByRole("button", { name: "Branch list" }).click();
    const dialog = page.getByRole("dialog", { name: "Branches" });
    await expect(dialog).toBeVisible();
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

test("snow globe toggle reveals shake", async ({ page }) => {
  await page.goto("/e/demo");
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
  await page.goto("/");
  await page.getByRole("link", { name: "Step inside the tree" }).click();
  await page.getByRole("button", { name: "Just look around" }).click();
  await page.getByRole("button", { name: "Skip intro" }).click();
  await expect(page.getByRole("button", { name: "Branch list" })).toBeVisible();
  await page.goBack();
  await expect.poll(sceneOpacity, { timeout: 15_000 }).toBe(1);
  await page.goForward();
  await expect(page.getByRole("button", { name: "Skip intro" })).toBeVisible(); // replays on every entry
  await expect.poll(sceneOpacity, { timeout: 15_000 }).toBe(1);
});
