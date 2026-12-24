import { test, expect, noHorizontalScroll, noRawI18nKeys } from "./helpers";
import type { Page } from "@playwright/test";

const SLOW = { timeout: 45_000 };

async function openDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Try the live demo/ }).click();
  await page.waitForURL("**/dashboard", SLOW);
  await expect(page.getByRole("heading", { name: "Latest orders" })).toBeVisible(SLOW);
}

const bar = (page: Page) => page.getByRole("button", { name: "Open the demo activity" });

test.describe("live demo @mobile", () => {
  test("a lead opens a desk, sees events arrive, and leaves", async ({ page }) => {
    test.setTimeout(150_000);
    await openDemo(page);
    await noHorizontalScroll(page);
    await expect(bar(page)).toContainText(/ordered \d+ pallet/, SLOW);
    await bar(page).click();
    const panel = page.getByRole("dialog", { name: "Live demo" });
    await expect(panel.getByRole("listitem").first()).toBeVisible();
    await noRawI18nKeys(page);
    await noHorizontalScroll(page);
    await panel.getByRole("button", { name: "Leave demo" }).click();
    await expect(page).toHaveURL(/\/login/, SLOW);
    await page.goto("/orders");
    await expect(page).toHaveURL(/\/login/, SLOW);
  });

  test("an order placed in the demo shop lands on the desk", async ({ page, context }) => {
    test.setTimeout(150_000);
    await openDemo(page);
    await bar(page).click();
    const [shop] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: /Place an order as a customer/ }).click()]);
    await shop.getByRole("button", { name: "+" }).first().click(SLOW);
    for (const [label, value] of [["Name", "Lead Buyer"], ["Email", "lead@example.test"], ["Street", "1 Main St"], ["City", "Fresno"], ["ZIP", "93701"]]) {
      await shop.getByLabel(label, { exact: false }).first().fill(value);
    }
    await shop.getByRole("button", { name: "Place order" }).click();
    await expect(shop.getByText(/Order PO[A-Z0-9]+ is held/)).toBeVisible(SLOW);
    await noHorizontalScroll(shop);
    await shop.close();
    await page.goto("/orders");
    await expect(page.getByText("Lead Buyer").locator("visible=true").first()).toBeVisible(SLOW);
  });

  test("the customer writes back after a reply", async ({ page }) => {
    test.setTimeout(150_000);
    await openDemo(page);
    await page.goto("/conversations");
    await page.getByRole("button", { name: /Hannah Cole/ }).click(SLOW);
    const incoming = page.locator(".pallet-bubble-in");
    await expect(incoming).toHaveCount(1, SLOW);
    await page.getByLabel("Reply").fill("See you Friday");
    await page.getByRole("button", { name: "Save reply" }).click();
    await expect(page.getByText("See you Friday").locator("visible=true").first()).toBeVisible(SLOW);
    await expect(incoming).toHaveCount(2, SLOW);
    await noHorizontalScroll(page);
  });
});

test.describe("phone sheets", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the More menu and a record sheet close with a downward swipe", async ({ page }) => {
    test.setTimeout(120_000);
    await openDemo(page);
    const swipe = async (x: number, y: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 8; step += 1) await page.mouse.move(x, y + step * 28);
      await page.mouse.up();
    };
    await page.getByRole("button", { name: "Open navigation" }).click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    await expect(menu).toBeVisible();
    await page.waitForTimeout(700);
    let box = (await menu.boundingBox())!;
    await swipe(box.x + 60, box.y + 14);
    await expect(menu).toHaveCount(0);

    await bar(page).click();
    const sheet = page.getByRole("dialog", { name: "Live demo" });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(700);
    box = (await sheet.boundingBox())!;
    await swipe(box.x + 60, box.y + 20);
    await expect(sheet).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});

test.describe("reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("numbers and rows are there at once", async ({ page }) => {
    test.setTimeout(120_000);
    await openDemo(page);
    await expect(page.getByText("On the floor")).toBeVisible();
    const running = await page.evaluate(() => document.getAnimations().filter((item) => item.playState === "running" && Number(item.effect?.getComputedTiming().duration) > 50).length);
    expect(running).toBe(0);
  });
});
