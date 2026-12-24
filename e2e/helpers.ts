import { test as base, expect, type Page } from "@playwright/test";
import path from "node:path";
import { STATE_DIR, type Role } from "./db";

export const asRole = (role: Role) => ({ storageState: path.join(STATE_DIR, `${role}.json`) });

/** Fails the test on uncaught page errors, console errors, and 5xx API responses. */
export const test = base.extend<{ watch: { errors: string[] } }>({
  watch: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
      });
      page.on("response", (r) => {
        if (r.url().includes("/api/") && r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
      });
      await use({ errors });
      expect(errors, "page/console/API errors").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "document horizontal overflow (px)").toBeLessThanOrEqual(0);
}

/** Raw i18n keys leaking into the UI look like `section.someKey`. */
/** Dotted tokens that are intentional copy, not raw i18n keys (e.g. the landing page's "order.paid" event). */
const I18N_KEY_ALLOWLIST = new Set(["order.paid"]);

export async function noRawI18nKeys(page: Page) {
  const text = await page.locator("body").innerText();
  const leaks =
    text
      .match(/\b[a-z]+(?:\.[a-z][A-Za-z0-9]+){1,3}\b/g)
      ?.filter((s) => !/\.(com|test|net|org|io|pdf|png|jpg)$/.test(s) && !s.includes("@") && !I18N_KEY_ALLOWLIST.has(s)) ?? [];
  expect(leaks, "raw i18n keys visible").toEqual([]);
}
