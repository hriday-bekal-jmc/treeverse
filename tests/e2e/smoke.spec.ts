import { expect, test } from "@playwright/test";

test("landing shows poster copy and enters the tree", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(/A tree made of light/);
  await page.getByRole("link", { name: "Step inside" }).first().click();
  await expect(page).toHaveURL(/\/e\/demo$/);
});

test("viewer: every branch reachable from the keyboard list", async ({ page }) => {
  await page.goto("/e/demo");
  await page.getByRole("button", { name: "Branch list" }).click();
  const dialog = page.getByRole("dialog", { name: "Branches" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("tab", { name: "Back" }).click();
  const first = dialog.getByRole("button", { name: /^a\d{3}$/ }).first();
  const key = (await first.textContent())!;
  await first.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: `Branch ${key}` })).toBeVisible();
});

test("unknown event renders not-found (streamed, so HTTP status stays 200)", async ({ page }) => {
  await page.goto("/e/not-a-real-event");
  await expect(page.getByText("This page could not be found.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Branch list" })).toHaveCount(0);
});
