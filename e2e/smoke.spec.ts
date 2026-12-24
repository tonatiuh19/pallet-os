import { test, expect, asRole, noHorizontalScroll, noRawI18nKeys } from "./helpers";

const PAGES = ["/dashboard", "/inventory", "/orders", "/customers", "/leads", "/invoices", "/shipments", "/subcontractors", "/conversations", "/contacts", "/templates", "/settings", "/profile"];

test.describe("owner can open every page @mobile", () => {
  test.use(asRole("owner"));
  for (const p of PAGES) {
    test(`renders ${p}`, async ({ page }) => {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await expect(page).toHaveURL(new RegExp(p));
      await noRawI18nKeys(page);
      await noHorizontalScroll(page);
    });
  }
});
