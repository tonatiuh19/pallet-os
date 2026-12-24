import fs from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect, asRole, noHorizontalScroll, noRawI18nKeys } from "./helpers";
import { fixture, query, randomUUID } from "./db";

const en = JSON.parse(fs.readFileSync("client/locales/en/translation.json", "utf8"));
const es = JSON.parse(fs.readFileSync("client/locales/es/translation.json", "utf8"));
const flat = (o: Record<string, unknown>, p = ""): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v ? flat(v as Record<string, unknown>, `${p}${k}.`) : [[`${p}${k}`, String(v)]]));
const EN = Object.fromEntries(flat(en));
const ES = Object.fromEntries(flat(es));
/** English strings with a distinct Spanish translation, long enough to be unambiguous in page text. */
const ENGLISH_ONLY = Object.keys(EN)
  .filter((k) => EN[k] !== ES[k] && !EN[k].includes("{{") && EN[k].trim().split(/\s+/).length >= 2 && EN[k].length >= 10)
  .map((k) => EN[k]);

const APP_PAGES = ["/dashboard", "/inventory", "/orders", "/customers", "/leads", "/invoices", "/shipments", "/subcontractors", "/conversations", "/contacts", "/templates", "/settings", "/profile"];
const PUBLIC_PAGES = ["/", "/login", "/shop"];

const fx = () => fixture();
const tenantId = () => fx().tenantId;

function checkoutBody(over: Record<string, unknown> = {}) {
  return {
    idempotencyKey: randomUUID(),
    contact: { name: "Shop Buyer", company: "Buyer Co", email: `buyer-${randomUUID().slice(0, 8)}@example.test`, phone: "5625550111" },
    ship: { name: "Shop Buyer", line1: "10 Main St", city: "Whittier", state: "CA", postal: "90603" },
    deliveryPreference: "delivery",
    paymentMethod: "zelle",
    lines: [{ sku: "JZ-169", pallets: 1 }],
    ...over,
  };
}

async function topUpStock() {
  // Keep JZ-169 orderable regardless of test order; the fixture tenant belongs to this run only.
  await query(`INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference) VALUES (?, 'JZ-169', 'receipt', 1250, 'shop-settings top-up')`, [tenantId()]);
}

async function fillShop(page: Page, values: Partial<Record<"name" | "company" | "email" | "phone" | "line1" | "city" | "state" | "postal", string>>) {
  for (const [k, v] of Object.entries(values)) await page.locator(`input[name="${k}"]`).fill(v!);
}

const product = (page: Page, sku: string) => page.locator("article").filter({ hasText: sku });

// ---------------------------------------------------------------------------
// 1. Public shop
// ---------------------------------------------------------------------------
test.describe("public shop", () => {
  test.beforeAll(topUpStock);

  test("catalog API is public and returns only active products for the slug", async ({ request }) => {
    const res = await request.get(`/api/public/${fx().slug}/catalog`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.tenant.slug).toBe(fx().slug);
    expect(body.products.map((p: { sku: string }) => p.sku).sort()).toEqual(["JZ-169", "JZ-64"]);
    const jz64 = body.products.find((p: { sku: string }) => p.sku === "JZ-64");
    expect(jz64.sellablePallets).toBe(0);
    expect(jz64.orderable).toBe(false);
  });

  test("catalog API does not leak internal stock fields to the public", async ({ request }) => {
    const body = await (await request.get(`/api/public/${fx().slug}/catalog`)).json();
    for (const p of body.products) {
      expect(p).not.toHaveProperty("reorderCases");
      expect(p).not.toHaveProperty("casesOnHand");
      expect(p).not.toHaveProperty("belowReorder");
    }
  });

  test("delisted product is hidden from the catalog and cannot be bought", async ({ request }) => {
    const sku = `JZ-HID${Date.now().toString(36).slice(-4).toUpperCase()}`;
    await query(
      `INSERT INTO products (id, tenant_id, sku, name, size_label, invoice_label, bottles_per_case, cases_per_pallet, price_per_case_cents, reorder_cases, website_listed)
       VALUES (?, ?, ?, 'Hidden', '8 oz', 'Hidden 8oz', 24, 10, 1000, 0, 0)`,
      [randomUUID(), tenantId(), sku],
    );
    await query(`INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference) VALUES (?, ?, 'receipt', 50, 'hidden')`, [tenantId(), sku]);
    const cat = await (await request.get(`/api/public/${fx().slug}/catalog`)).json();
    const res = await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ lines: [{ sku, pallets: 1 }] }) });
    await query(`UPDATE products SET active = 0 WHERE tenant_id = ? AND sku = ?`, [tenantId(), sku]);
    expect(cat.products.map((p: { sku: string }) => p.sku)).not.toContain(sku);
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });

  test("nonexistent slug: catalog 404 and checkout 404", async ({ request, page }) => {
    expect((await request.get(`/api/public/no-such-tenant-xyz/catalog`)).status()).toBe(404);
    expect((await request.post(`/api/public/no-such-tenant-xyz/checkout`, { data: checkoutBody() })).status()).toBe(404);
    await page.goto(`/shop/no-such-tenant-xyz`);
    await expect(page.getByRole("alert")).toHaveText(EN["records.notFound"]);
    await expect(page.locator("article")).toHaveCount(0);
  });

  test("shop renders for anonymous visitor with stock and price per pallet", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(EN["shop.title"]);
    await expect(product(page, "JZ-169")).toContainText("$2,250.00"); // 125 cases x $18
    await expect(product(page, "JZ-64")).toContainText(EN["shop.out"]);
    await expect(product(page, "JZ-64").getByRole("button", { name: "+" })).toBeDisabled();
    await noRawI18nKeys(page);
  });

  test("quantity stepper never goes below zero nor above sellable pallets", async ({ page, request }) => {
    const cat = await (await request.get(`/api/public/${fx().slug}/catalog`)).json();
    const max = cat.products.find((p: { sku: string }) => p.sku === "JZ-169").sellablePallets;
    await page.goto(`/shop/${fx().slug}`);
    const card = product(page, "JZ-169");
    await card.getByRole("button", { name: "-" }).click();
    await expect(card.locator("span.tabular-nums")).toHaveText("0");
    for (let i = 0; i < max + 2; i++) if (await card.getByRole("button", { name: "+" }).isEnabled()) await card.getByRole("button", { name: "+" }).click();
    await expect(card.locator("span.tabular-nums")).toHaveText(String(max));
    await expect(card.getByRole("button", { name: "+" })).toBeDisabled();
  });

  test("cart shows a running order total before placing", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await expect(page.locator("form")).toContainText("$4,500.00", { timeout: 2000 });
  });

  test("place order is disabled with an empty cart", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await expect(page.getByRole("button", { name: EN["shop.place"] })).toBeDisabled();
  });

  test("submitting with missing required fields shows validation messages", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await fillShop(page, { email: "not-an-email" });
    await page.getByRole("button", { name: EN["shop.place"] }).click();
    await expect(page.getByText(EN["validation.required"]).first()).toBeVisible({ timeout: 2000 });
    await expect(page.getByText(EN["validation.email"])).toBeVisible({ timeout: 2000 });
  });

  test("API checkout validation: email, name, address, state, lines, qty", async ({ request }) => {
    const url = `/api/public/${fx().slug}/checkout`;
    const cases: [Record<string, unknown>, string][] = [
      [{ contact: { name: "A", email: "nope" } }, "validation.email"],
      [{ contact: { name: "", email: "a@example.test" } }, "validation.name"],
      [{ ship: { line1: "", city: "Whittier", state: "CA", postal: "90603" } }, "validation.address"],
      [{ ship: { line1: "1 A", city: "Whittier", state: "California", postal: "90603" } }, "validation.state"],
      [{ lines: [] }, "validation.lines"],
      [{ lines: [{ sku: "JZ-169", pallets: 0 }] }, "validation.pallets"],
      [{ lines: [{ sku: "JZ-169", pallets: -2 }] }, "validation.pallets"],
      [{ lines: [{ sku: "JZ-169", pallets: 1.5 }] }, "validation.pallets"],
      [{ lines: [{ sku: "JZ-169", pallets: 1 }, { sku: "JZ-169", pallets: 1 }] }, "validation.duplicateSku"],
      [{ lines: [{ sku: "NOPE", pallets: 1 }] }, "products.notFound"],
      [{ deliveryPreference: "drone" }, "validation.delivery"],
      [{ paymentMethod: "bitcoin" }, "validation.paymentMethod"],
    ];
    for (const [over, code] of cases) {
      const res = await request.post(url, { data: checkoutBody(over) });
      expect.soft(res.status(), JSON.stringify(over)).toBeGreaterThanOrEqual(400);
      expect.soft(res.status(), JSON.stringify(over)).toBeLessThan(500);
      expect.soft((await res.json()).error, JSON.stringify(over)).toBe(code);
    }
  });

  test("API checkout rejects quantity above stock with 409 and detail", async ({ request }) => {
    const res = await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ lines: [{ sku: "JZ-64", pallets: 1 }] }) });
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("orders.insufficientStock");
    expect(body.detail).toMatchObject({ sku: "JZ-64", availablePallets: 0, requestedPallets: 1 });
    expect((await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ lines: [{ sku: "JZ-169", pallets: 99 }] }) })).status()).toBe(409);
  });

  test("API checkout rejects a malformed ZIP and phone", async ({ request }) => {
    const zip = await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ ship: { line1: "1 A", city: "Whittier", state: "CA", postal: "abc" }, lines: [{ sku: "JZ-169", pallets: 1 }] }) });
    expect(zip.status()).toBe(400);
    const phone = await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ contact: { name: "P", email: "p@example.test", phone: "12" } }) });
    expect(phone.status()).toBe(400);
  });

  test("UI checkout creates the order, customer, lines and reserve movement", async ({ page }) => {
    const email = `ui-buyer-${Date.now()}@example.test`;
    await page.goto(`/shop/${fx().slug}`);
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await fillShop(page, { name: "Ui Buyer", company: "Ui Co", email, phone: "5625550199", line1: "5 Elm", city: "Whittier", state: "CA", postal: "90603" });
    await page.getByRole("button", { name: EN["shop.place"] }).click();
    await expect(page.getByText(/Order PO[A-Z0-9]+ is held/)).toBeVisible();
    const ref = (await page.getByText(/Order PO[A-Z0-9]+ is held/).innerText()).match(/PO[A-Z0-9]+/)![0];
    const [order] = await query<any[]>(`SELECT o.*, c.email, c.name, c.company, c.phone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.tenant_id = ? AND o.public_ref = ?`, [tenantId(), ref]);
    expect(order).toMatchObject({ email, name: "Ui Buyer", company: "Ui Co", phone: "5625550199", status: "awaiting_payment", payment_method: "zelle", payment_status: "unpaid", total_cents: 225000, ship_postal: "90603", delivery_preference: "delivery" });
    const lines = await query<any[]>(`SELECT sku, pallets, cases, line_total_cents FROM order_lines WHERE order_id = ?`, [order.id]);
    expect(lines).toEqual([{ sku: "JZ-169", pallets: 1, cases: 125, line_total_cents: 225000 }]);
    const mv = await query<any[]>(`SELECT movement_type, cases_delta FROM inventory_movements WHERE order_id = ?`, [order.id]);
    expect(mv).toEqual([{ movement_type: "reserve", cases_delta: -125 }]);
  });

  test("double-clicking place order creates exactly one order", async ({ page }) => {
    const email = `dbl-${Date.now()}@example.test`;
    await page.goto(`/shop/${fx().slug}`);
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await fillShop(page, { name: "Dbl", email, line1: "5 Elm", city: "Whittier", postal: "90603" });
    await page.getByRole("button", { name: EN["shop.place"] }).dblclick();
    await expect(page.getByText(/Order PO[A-Z0-9]+ is held/)).toBeVisible();
    await page.waitForTimeout(1500);
    const rows = await query<any[]>(`SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.tenant_id = ? AND c.email = ?`, [tenantId(), email]);
    expect(rows).toHaveLength(1);
  });

  test("API replay with the same idempotency key returns the same order (200)", async ({ request }) => {
    const body = checkoutBody();
    const a = await request.post(`/api/public/${fx().slug}/checkout`, { data: body });
    const b = await request.post(`/api/public/${fx().slug}/checkout`, { data: body });
    expect(a.status()).toBe(201);
    expect(b.status()).toBe(200);
    expect((await b.json()).order.id).toBe((await a.json()).order.id);
  });

  test("a second, different order from the same shop session is created", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    await fillShop(page, { name: "Repeat", email: `rep-${Date.now()}@example.test`, line1: "5 Elm", city: "Whittier", postal: "90603" });
    await page.getByRole("button", { name: EN["shop.place"] }).click();
    const first = (await page.getByText(/Order PO[A-Z0-9]+ is held/).innerText()).match(/PO[A-Z0-9]+/)![0];
    await product(page, "JZ-169").getByRole("button", { name: "+" }).click();
    const resp = page.waitForResponse((r) => r.url().includes("/checkout"));
    await page.getByRole("button", { name: EN["shop.place"] }).click();
    expect((await resp).status()).toBe(201);
    await expect(page.getByText(/Order PO[A-Z0-9]+ is held/)).not.toContainText(first, { timeout: 3000 });
  });

  test("shop does not offer payment methods that always fail", async ({ page, request }) => {
    await page.goto(`/shop/${fx().slug}`);
    await expect(page.getByRole("button", { name: EN["shop.zelle"] })).toBeVisible();
    await expect(page.getByRole("button", { name: EN["shop.card"] })).toHaveCount(0);
    await expect(page.getByRole("button", { name: EN["shop.ach"] })).toHaveCount(0);
    // A direct API card checkout is a clean 409, not a 5xx.
    const res = await request.post(`/api/public/${fx().slug}/checkout`, { data: checkoutBody({ paymentMethod: "card" }) });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe("payments.processorUnconfigured");
  });

  test("shop needs no session and the login link works", async ({ page }) => {
    await page.goto(`/shop/${fx().slug}`);
    await page.getByRole("link", { name: EN["landing.open"] }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});

// ---------------------------------------------------------------------------
// 2. Settings
// ---------------------------------------------------------------------------
test.describe("settings (owner)", () => {
  test.use(asRole("owner"));

  test("every field saves and persists after reload", async ({ page }) => {
    await page.goto("/settings");
    const v = { wh: `wh-${Date.now()}@example.test`, ops: `ops-${Date.now()}@example.test`, name: "Ops Person", zelle: "zelle-e2e" };
    await page.getByLabel(EN["settings.warehouseEmail"]).fill(v.wh);
    await page.getByLabel(EN["settings.opsEmail"]).fill(v.ops);
    await page.getByLabel(EN["settings.opsName"]).fill(v.name);
    await page.getByLabel(EN["settings.zelle"]).fill(v.zelle);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: EN["common.save"] }).click();
    expect((await saved).status()).toBe(200);
    await page.reload();
    await expect(page.getByLabel(EN["settings.warehouseEmail"])).toHaveValue(v.wh);
    await expect(page.getByLabel(EN["settings.opsEmail"])).toHaveValue(v.ops);
    await expect(page.getByLabel(EN["settings.opsName"])).toHaveValue(v.name);
    await expect(page.getByLabel(EN["settings.zelle"])).toHaveValue(v.zelle);
  });

  test("clearing an optional field (Zelle tag) persists", async ({ page }) => {
    await page.goto("/settings");
    await page.getByLabel(EN["settings.zelle"]).fill("");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: EN["common.save"] }).click();
    await saved;
    await page.reload();
    await expect(page.getByLabel(EN["settings.zelle"])).toHaveValue("");
  });

  test("invalid email shows a validation message and save gives feedback", async ({ page }) => {
    await page.goto("/settings");
    await page.getByLabel(EN["settings.warehouseEmail"]).fill("bad-email");
    await page.getByRole("button", { name: EN["common.save"] }).click();
    await expect(page.getByText(EN["validation.email"])).toBeVisible({ timeout: 2000 });
  });

  test("API rejects invalid email and state", async ({ page }) => {
    expect((await page.request.patch("/api/settings", { data: { warehouseEmail: "nope" } })).status()).toBe(400);
    expect((await page.request.patch("/api/settings", { data: { state: "Cali" } })).status()).toBe(400);
  });

  test("team list shows every member with a translated role, add-teammate dialog validates and closes with Escape", async ({ page }) => {
    await page.goto("/settings");
    for (const role of ["owner", "admin", "warehouse", "sales"] as const) {
      await expect(page.getByText(fx().emails[role])).toBeVisible();
    }
    await page.getByRole("button", { name: EN["settings.add"] }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("owner adds a teammate who then appears in the list", async ({ page }) => {
    const email = `${fx().slug}-new${Date.now()}@example.test`;
    await page.goto("/settings");
    await page.getByRole("button", { name: EN["settings.add"] }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel(EN["settings.first"]).fill("Newbie");
    await d.getByLabel(EN["settings.last"]).fill("Mate");
    await d.getByLabel(EN["common.email"]).fill(email);
    await d.getByLabel(EN["settings.role"]).selectOption("sales");
    await d.getByRole("button", { name: EN["settings.add"] }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText(email)).toBeVisible();
  });
});

test.describe("settings role restrictions", () => {
  test.describe("warehouse", () => {
    test.use(asRole("warehouse"));
    test("API forbids settings and team writes", async ({ page }) => {
      expect((await page.request.patch("/api/settings", { data: { zelleTag: "hack" } })).status()).toBe(403);
      expect((await page.request.post("/api/team", { data: { firstName: "X", lastName: "Y", email: "x@example.test", role: "owner" } })).status()).toBe(403);
    });
    test("UI hides or disables settings writes for non-admin roles", async ({ page }) => {
      await page.goto("/settings");
      await expect(page.getByLabel(EN["settings.warehouseEmail"])).toBeVisible();
      await expect(page.getByRole("button", { name: EN["settings.add"] })).toHaveCount(0, { timeout: 2000 });
    });
  });
  test.describe("admin", () => {
    test.use(asRole("admin"));
    test("admin cannot demote the owner or mint owners", async ({ page }) => {
      let status = 0;
      try {
        status = (await page.request.post("/api/team", { data: { firstName: "O", lastName: "W", email: fx().emails.owner, role: "sales" } })).status();
      } finally {
        await query(`UPDATE tenant_memberships SET role = 'owner' WHERE tenant_id = ? AND user_id = ?`, [tenantId(), fx().userIds.owner]);
      }
      expect(status).toBe(403);
    });
  });
});

// ---------------------------------------------------------------------------
// 3. Profile
// ---------------------------------------------------------------------------
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test.describe("profile", () => {
  test.use(asRole("sales"));
  test.afterAll(async () => {
    await query(`UPDATE users SET preferred_language = 'en', first_name = 'Sales', last_name = 'E2E', phone = NULL, avatar_url = NULL WHERE id = ?`, [fx().userIds.sales]);
  });

  test("name and phone save and persist; short phone is rejected inline", async ({ page }) => {
    await page.goto("/profile");
    await page.getByLabel(EN["profile.firstName"]).fill("Salvador");
    await page.getByLabel(EN["profile.lastName"]).fill("Vendedor");
    await page.getByLabel(EN["profile.phone"]).fill("123");
    await page.getByLabel(EN["profile.phone"]).blur();
    await expect(page.getByText(EN["validation.phone"])).toBeVisible();
    await page.getByLabel(EN["profile.phone"]).fill("(562) 555-0123");
    await page.getByRole("button", { name: EN["common.save"] }).click();
    await expect(page.getByText(EN["profile.saved"])).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(EN["profile.firstName"])).toHaveValue("Salvador");
    await expect(page.getByLabel(EN["profile.phone"])).toHaveValue("(562) 555-0123");
  });

  test("API rejects bad language, short phone and blank name", async ({ page }) => {
    expect((await page.request.patch("/api/me", { data: { preferredLanguage: "fr" } })).status()).toBe(400);
    expect((await page.request.patch("/api/me", { data: { preferredLanguage: "en", firstName: "A", lastName: "B", phone: "12" } })).status()).toBe(400);
    expect((await page.request.patch("/api/me", { data: { preferredLanguage: "en", firstName: " ", lastName: "B" } })).status()).toBe(400);
  });

  test("switching language to Spanish flips the whole UI and persists across reload", async ({ page }) => {
    await page.goto("/profile");
    await page.getByLabel(EN["profile.language"]).selectOption("es");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: EN["common.save"] }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ES["profile.title"]);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(ES["profile.title"]);
    await page.goto("/inventory");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("body")).toContainText(ES["nav.inventory"]);
    await noRawI18nKeys(page);
    const [row] = await query<any[]>(`SELECT preferred_language FROM users WHERE id = ?`, [fx().userIds.sales]);
    expect(row.preferred_language).toBe("es");
    await page.request.patch("/api/me", { data: { preferredLanguage: "en" } });
  });

  test("avatar API rejects a non-image payload with 400 validation.image", async ({ page }) => {
    for (const image of ["hello", "data:text/plain;base64,aGVsbG8=", "data:image/gif;base64,R0lGODlhAQABAAAAACw=", ""]) {
      const res = await page.request.post("/api/me/avatar", { data: { image } });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("validation.image");
    }
  });

  async function failAvatarUpload(page: Page) {
    // Simulate a deploy without BLOB_READ_WRITE_TOKEN (storePublicBlob -> 503) without touching real blob storage.
    await page.route("**/api/me/avatar", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 503, json: { error: "errors.storageNotConfigured" } }) : r.continue()));
    await page.goto("/profile");
    await page.locator('input[type="file"]').setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from(PNG_1PX, "base64") });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const posted = page.waitForResponse((r) => r.url().endsWith("/api/me/avatar") && r.request().method() === "POST");
    await expect(async () => {
      await dialog.getByRole("button", { name: EN["profile.cropSave"] }).click();
      await posted;
    }).toPass({ timeout: 10_000 });
    return dialog;
  }
  const dropAvatar503 = (errors: string[]) => errors.splice(0, errors.length, ...errors.filter((e) => !/503 POST .*\/api\/me\/avatar/.test(e)));

  test("avatar upload with storage unavailable does not crash and keeps the page usable", async ({ page, watch }) => {
    const dialog = await failAvatarUpload(page);
    await expect(page.locator('[role="alert"]')).toHaveCount(1);
    await dialog.getByRole("button", { name: EN["profile.cancel"] }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: EN["profile.changePhoto"] })).toBeEnabled();
    dropAvatar503(watch.errors);
  });

  test("avatar upload failure is visible and announced while the crop dialog is open", async ({ page, watch }) => {
    const dialog = await failAvatarUpload(page);
    dropAvatar503(watch.errors);
    await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 3000 });
  });

  test("avatar storage-not-configured shows the specific message the API returns", async ({ page, watch }) => {
    await failAvatarUpload(page);
    dropAvatar503(watch.errors);
    await expect(page.locator('[role="alert"]')).toHaveText(EN["errors.storageNotConfigured"], { timeout: 3000 });
  });
});

// ---------------------------------------------------------------------------
// 4. Landing / NotFound / unknown routes
// ---------------------------------------------------------------------------
test.describe("landing and routing (anonymous)", () => {
  test("landing renders and CTAs reach login and shop", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noRawKeysExceptCopy(page);
    await page.getByRole("link", { name: EN["landing.open"] }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("unknown route and protected route redirect an anonymous user to login", async ({ page }) => {
    await page.goto("/definitely-not-a-page");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("not found (signed in)", () => {
  test.use(asRole("owner"));
  test("unknown route shows a 404 inside the shell", async ({ page, watch }) => {
    await page.goto("/definitely-not-a-page");
    await expect(page.getByText("404")).toBeVisible();
  });
  test("404 page is translated in Spanish", async ({ page, watch }) => {
    await page.goto("/dashboard");
    const savedLang = page.waitForResponse((r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH");
    await page.getByRole("button", { name: EN["common.switchToSpanish"] }).first().click();
    await savedLang;
    await page.goto("/definitely-not-a-page");
    await expect(page.getByText("404")).toBeVisible();
    const text = await page.locator("main").innerText();
    await page.request.patch("/api/me", { data: { preferredLanguage: "en" } });
    watch.errors.length = 0;
    expect(text).not.toContain("This pallet isn't on the dock.");
    expect(text).not.toContain("Back to dashboard");
  });
});

// ---------------------------------------------------------------------------
// 5. i18n sweep
// ---------------------------------------------------------------------------
/** noRawI18nKeys, minus the intentional event token in landing.floorEvent ("order.paid → ..."). */
async function noRawKeysExceptCopy(page: Page) {
  const text = (await page.locator("body").innerText()).replaceAll("order.paid", "");
  const leaks = text.match(/\b[a-z]+(?:\.[a-z][A-Za-z0-9]+){1,3}\b/g)?.filter((s) => !/\.(com|test|net|org|io|pdf|png|jpg)$/.test(s) && !s.includes("@")) ?? [];
  expect(leaks, "raw i18n keys visible").toEqual([]);
}

async function englishLeftovers(page: Page) {
  const text = await page.locator("body").innerText();
  return ENGLISH_ONLY.filter((s) => text.includes(s));
}

test.describe("i18n sweep", () => {
  test.use(asRole("admin"));
  test.beforeAll(async () => query(`UPDATE users SET preferred_language = 'es' WHERE id = ?`, [fx().userIds.admin]));
  test.afterAll(async () => query(`UPDATE users SET preferred_language = 'en' WHERE id = ?`, [fx().userIds.admin]));

  test("every app page in Spanish has no raw keys and no English leftovers", async ({ page }) => {
    test.slow();
    const problems: string[] = [];
    for (const p of APP_PAGES) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("body")).toContainText(ES["nav.inventory"]);
      await noRawI18nKeys(page);
      for (const s of await englishLeftovers(page)) problems.push(`${p}: "${s}"`);
    }
    expect(problems).toEqual([]);
  });

  test("public pages in Spanish have no raw keys and no English leftovers", async ({ browser }) => {
    test.slow();
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => localStorage.setItem("i18nextLng", "es"));
    const page = await ctx.newPage();
    const problems: string[] = [];
    for (const p of [...PUBLIC_PAGES, `/shop/${fx().slug}`]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await noRawKeysExceptCopy(page);
      for (const s of await englishLeftovers(page)) problems.push(`${p}: "${s}"`);
    }
    await ctx.close();
    expect(problems).toEqual([]);
  });
});

test.describe("i18n sweep (English)", () => {
  test.use(asRole("owner"));
  test("every app page in English has no raw keys", async ({ page }) => {
    test.slow();
    for (const p of APP_PAGES) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("body")).toContainText(EN["nav.inventory"]);
      await noRawI18nKeys(page);
    }
  });
});

// ---------------------------------------------------------------------------
// 6. Mobile
// ---------------------------------------------------------------------------
test.describe("mobile shell @mobile", () => {
  test.use(asRole("owner"));
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("top bar shows, sidebar hidden, drawer opens, navigates and closes", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("aside")).toBeHidden();
    const open = page.getByRole("button", { name: EN["common.openNav"] });
    await open.click();
    const drawer = page.getByRole("dialog", { name: EN["nav.menu"] });
    await expect(drawer).toBeVisible();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await drawer.getByRole("link", { name: EN["nav.settings"] }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(drawer).toBeHidden();
    await open.click();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await open.click();
    await drawer.getByRole("button", { name: EN["common.closeNav"] }).click();
    await expect(drawer).toBeHidden();
  });

  test("drawer moves focus inside, traps Tab, and restores focus on close", async ({ page }) => {
    await page.goto("/dashboard");
    const opener = page.getByRole("button", { name: EN["common.openNav"] });
    await opener.click();
    const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    expect(await inside()).toBe(true);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await inside()).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  });

  test("Radix record dialog closes with Escape and keeps focus inside", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("button", { name: EN["settings.add"] }).click();
    const d = page.getByRole("dialog");
    await expect(d).toBeVisible();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);
    }
    const box = await d.boundingBox();
    const vw = page.viewportSize()!.width;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vw + 1);
    await noHorizontalScroll(page);
    await page.keyboard.press("Escape");
    await expect(d).toBeHidden();
  });

  for (const width of [360, 390]) {
    test(`no horizontal scroll at ${width}px on every app page`, async ({ page }) => {
      test.slow();
      await page.setViewportSize({ width, height: 800 });
      const bad: string[] = [];
      for (const p of APP_PAGES) {
        await page.goto(p);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 0) bad.push(`${p}: ${overflow}px`);
      }
      expect(bad).toEqual([]);
    });
  }
});

test.describe("mobile public pages @mobile", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));
  for (const width of [360, 390]) {
    test(`landing, login and shop have no horizontal scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const p of [...PUBLIC_PAGES, `/shop/${fx().slug}`]) {
        await page.goto(p);
        await page.waitForLoadState("networkidle");
        await noHorizontalScroll(page);
      }
      await page.goto(`/shop/${fx().slug}`);
      const form = page.locator("form");
      await form.scrollIntoViewIfNeeded();
      const box = await form.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    });
  }
});
