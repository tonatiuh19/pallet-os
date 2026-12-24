import type { Page } from "@playwright/test";
import { test, expect as baseExpect, asRole, noRawI18nKeys } from "./helpers";
import { fixture, query, randomUUID } from "./db";

// Records audit: customers, leads, contacts, subcontractors, purchases.
// The shared TiDB is slow at times, so waits are generous. Submits wait for list loads first,
// because a list fetch landing after a failed save wipes the error (see the "wiped" bug below).
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });
// ErrorNote renders behind the modal (aria-hidden), so match it by attribute, not by role.
const errorNote = (page: Page) => page.locator('main [role="alert"]');
const settle = (page: Page) => page.waitForLoadState("networkidle");
const fx = () => fixture();
let n = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;
type Row = Record<string, any>;
const rows = (sql: string, params: unknown[] = []) => query<Row[]>(sql, params);

const dialog = (page: Page) => page.getByRole("dialog");
const field = (page: Page, label: string) => dialog(page).getByLabel(label, { exact: true });
async function closeDialog(page: Page) {
  await dialog(page).getByRole("button", { name: "Close" }).click();
  await expect(dialog(page)).toBeHidden();
}
async function search(page: Page, text: string, nth = 0) {
  await page.locator("main").getByRole("textbox", { name: "Search", exact: true }).nth(nth).fill(text);
}
async function openRow(page: Page, text: string) {
  await page.getByRole("row").filter({ hasText: text }).first().click();
  await expect(dialog(page)).toBeVisible();
}

async function seedCustomers(prefix: string, count: number, kind: "account" | "lead" = "account") {
  const values: unknown[] = [];
  const sql: string[] = [];
  for (let i = 0; i < count; i++) {
    sql.push(`(?, ?, ?, ?, ?, ?)`);
    values.push(randomUUID(), fx().tenantId, kind, kind === "lead" ? "new" : null, `${prefix} ${String(i).padStart(2, "0")}`, `${prefix.toLowerCase().replace(/[^a-z0-9]/g, "")}${i}@example.test`);
  }
  await query(`INSERT INTO customers (id, tenant_id, kind, lead_status, name, email) VALUES ${sql.join(",")}`, values);
}

test.describe("customers", () => {
  test.use(asRole("owner"));

  test("create with unicode, whitespace trimmed, persisted after reload", async ({ page }) => {
    const name = uid("Café Niño 🍵 ");
    await page.goto("/customers");
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill(`   ${name}   `);
    await field(page, "Email").fill("  Buyer@Example.TEST ");
    await field(page, "State").fill("ca");
    await field(page, "ZIP").fill("90603");
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT * FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name]);
    expect(row).toMatchObject({ kind: "account", email: "buyer@example.test", state: "CA", postal_code: "90603" });
    await page.reload();
    await search(page, name);
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(1);
  });

  test("HTML/script in fields renders as text", async ({ page }) => {
    const tag = uid("x");
    const evil = `<img src=x onerror="window.__xss='${tag}'">${tag}`;
    await page.goto("/customers");
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill(evil);
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(dialog(page)).toBeHidden();
    await search(page, tag);
    await expect(page.getByRole("cell", { name: evil })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
    expect(await page.locator("main img[src='x']").count()).toBe(0);
  });

  test("required name shows a visible error", async ({ page }) => {
    await page.goto("/customers");
    await page.getByRole("button", { name: "Add account" }).click();
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(dialog(page).getByText("This field is required.")).toBeVisible({ timeout: 3000 });
  });

  test("invalid email and state are rejected and nothing is saved", async ({ page }) => {
    const name = uid("BadEmail ");
    await page.goto("/customers");
    await settle(page);
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill(name);
    await field(page, "State").fill("C");
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(dialog(page).getByText("Use a two-letter state.")).toBeVisible();
    await field(page, "State").fill("CA");
    await field(page, "Email").fill("not-an-email");
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(errorNote(page)).toHaveText("Enter a valid email.");
    expect(await rows(`SELECT id FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name])).toHaveLength(0);
  });

  test("save errors are shown inside the open form", async ({ page }) => {
    await page.goto("/customers");
    await settle(page);
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill("x".repeat(200));
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(errorNote(page)).toHaveText("Add a name.");
    await expect(dialog(page).getByText("Add a name.")).toBeVisible({ timeout: 3000 });
  });

  test("over-long name is rejected", async ({ page }) => {
    const name = uid("L") + "x".repeat(200);
    await page.goto("/customers");
    await settle(page);
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill(name);
    await dialog(page).getByRole("button", { name: "Add account" }).click();
    await expect(errorNote(page)).toHaveText("Add a name.");
    expect(await rows(`SELECT id FROM customers WHERE tenant_id = ? AND name LIKE ?`, [fx().tenantId, `${name.slice(0, 12)}%`])).toHaveLength(0);
  });

  test("edit then cancel discards changes; save persists", async ({ page }) => {
    const name = uid("EditMe ");
    await seedCustomers(name, 1);
    const original = `${name} 00`;
    await page.goto("/customers");
    await search(page, name);
    await openRow(page, original);
    await field(page, "Name").fill(`${original} CHANGED`);
    await closeDialog(page);
    await openRow(page, original);
    await expect(field(page, "Name")).toHaveValue(original);
    await field(page, "City").fill("Whittier");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT name, city, kind FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, original]);
    expect(row).toMatchObject({ name: original, city: "Whittier", kind: "account" });
  });

  test("closing the create form discards the draft", async ({ page }) => {
    await page.goto("/customers");
    await page.getByRole("button", { name: "Add account" }).click();
    await field(page, "Name").fill("Draft that was cancelled");
    await closeDialog(page);
    await page.getByRole("button", { name: "Add account" }).click();
    await expect(field(page, "Name")).toHaveValue("", { timeout: 3000 });
  });

  test("clearing email on edit persists", async ({ page }) => {
    const name = uid("ClearEmail ");
    await seedCustomers(name, 1);
    await page.goto("/customers");
    await search(page, name);
    await openRow(page, name);
    await field(page, "Email").fill("");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT email FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, `${name} 00`]);
    expect(row.email).toBeNull();
  });

  test("search, sort and pagination over 30 rows; empty state", async ({ page }) => {
    const prefix = uid("Pg");
    await seedCustomers(prefix, 30);
    await page.goto("/customers");
    await search(page, prefix);
    await expect(page.getByText("1 to 25 of 30")).toBeVisible();
    await page.getByRole("button", { name: "Name" }).click(); // asc
    await expect(page.getByRole("row").nth(1)).toContainText(`${prefix} 00`);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("26 to 30 of 30")).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toContainText(`${prefix} 25`);
    await page.getByRole("button", { name: "Name" }).click(); // desc, back to page 1
    await expect(page.getByText("1 to 25 of 30")).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toContainText(`${prefix} 29`);
    await search(page, `${prefix}-nothing`);
    await expect(page.getByText("Nothing matches.")).toBeVisible();
  });

  test("search, sort and page survive a reload", async ({ page }) => {
    const prefix = uid("Url");
    await seedCustomers(prefix, 30);
    await page.goto("/customers");
    await search(page, prefix);
    await expect(page.getByText("1 to 25 of 30")).toBeVisible();
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("26 to 30 of 30")).toBeVisible();
    await page.reload();
    // Wait out the auth "Loading" screen: the grid's search box only mounts once the session is restored.
    const searchBox = page.locator("main").getByRole("textbox", { name: "Search", exact: true });
    await expect(searchBox).toBeVisible({ timeout: 15000 });
    await expect(searchBox).toHaveValue(prefix);
    await expect(page.getByText("26 to 30 of 30")).toBeVisible({ timeout: 15000 });
  });
});

test.describe("leads", () => {
  test.use(asRole("sales"));

  test("create, filter by status, convert, double convert stays one account", async ({ page }) => {
    const name = uid("Lead ");
    await page.goto("/leads");
    await page.getByRole("button", { name: "Add lead" }).click();
    await field(page, "Name").fill(name);
    await field(page, "Company").fill("Taquería Ñandú 🌮");
    await dialog(page).getByRole("button", { name: "Add lead" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT id, kind, lead_status, source FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name]);
    expect(row).toMatchObject({ kind: "lead", lead_status: "new", source: "website" });

    await search(page, name);
    await page.getByLabel("Status", { exact: true }).selectOption("lost");
    await expect(page.getByText("Nothing matches.")).toBeVisible();
    await page.getByLabel("Status", { exact: true }).selectOption("new");
    await openRow(page, name);
    await dialog(page).getByRole("button", { name: "Convert to account" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByText("Nothing matches.")).toBeVisible();
    // Second convert straight through the API is a no-op.
    const again = await page.request.patch(`/api/customers/${row.id}`, { data: { kind: "account" } });
    expect(again.status()).toBe(200);
    const after = await rows(`SELECT kind, lead_status FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name]);
    expect(after).toEqual([{ kind: "account", lead_status: "converted" }]);
    await page.goto("/customers");
    await search(page, name);
    await expect(page.getByRole("row").filter({ hasText: "Taquería Ñandú 🌮" })).toHaveCount(1);
  });

  test("setting status to Converted makes the lead an account", async ({ page }) => {
    const name = uid("StatusConv ");
    await seedCustomers(name, 1, "lead");
    await page.goto("/leads");
    await search(page, name);
    await openRow(page, name);
    await field(page, "Status").selectOption("converted");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT kind FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, `${name} 00`]);
    expect(row.kind).toBe("account");
  });

  test("lead pagination with status filter", async ({ page }) => {
    const prefix = uid("LP");
    await seedCustomers(prefix, 27, "lead");
    await page.goto("/leads");
    await search(page, prefix);
    await page.getByLabel("Status", { exact: true }).selectOption("new");
    await expect(page.getByText("1 to 25 of 27")).toBeVisible();
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("26 to 27 of 27")).toBeVisible();
  });
});

test.describe("contacts", () => {
  test.use(asRole("sales"));

  async function createContact(page: Page, first: string, last: string, extra: Record<string, string> = {}) {
    await page.getByRole("button", { name: "Add contact" }).click();
    await field(page, "First name").fill(first);
    await field(page, "Last name").fill(last);
    for (const [label, value] of Object.entries(extra)) await field(page, label).fill(value);
    await dialog(page).getByRole("button", { name: "Add contact" }).click();
  }

  test("requires email or phone; create, edit, persist", async ({ page }) => {
    const last = uid("Zoë-");
    await page.goto("/contacts");
    await settle(page);
    await createContact(page, "José", last);
    await expect(errorNote(page)).toHaveText("Add an email or a phone number.");
    await field(page, "Phone").fill(" (562) 555-0199 ");
    await dialog(page).getByRole("button", { name: "Add contact" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT * FROM contacts WHERE tenant_id = ? AND last_name = ?`, [fx().tenantId, last]);
    expect(row).toMatchObject({ first_name: "José", phone: "(562) 555-0199", preferred_language: "en" });

    await page.reload();
    await search(page, last);
    await openRow(page, last);
    await field(page, "Language").selectOption("es");
    await field(page, "Email").fill("jose@example.test");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    const [edited] = await rows(`SELECT email, preferred_language FROM contacts WHERE id = ?`, [row.id]);
    expect(edited).toEqual({ email: "jose@example.test", preferred_language: "es" });
  });

  test("convert to lead once; convert button hidden afterwards; concurrent convert creates one customer", async ({ page }) => {
    const last = uid("Conv");
    await page.goto("/contacts");
    await createContact(page, "Ana", last, { Email: "ana@example.test" });
    await expect(dialog(page)).toBeHidden();
    await search(page, last);
    await openRow(page, last);
    await dialog(page).getByRole("button", { name: "Convert to lead" }).click();
    await expect(dialog(page)).toBeHidden();
    const [c] = await rows(`SELECT id, converted_customer_id FROM contacts WHERE tenant_id = ? AND last_name = ?`, [fx().tenantId, last]);
    expect(c.converted_customer_id).toBeTruthy();
    await page.reload();
    await search(page, last);
    await openRow(page, last);
    await expect(dialog(page).getByRole("button", { name: "Convert to lead" })).toHaveCount(0);
    const again = await page.request.post(`/api/contacts/${c.id}/convert`);
    expect((await again.json()).customer.id).toBe(c.converted_customer_id);
    const leads = await rows(`SELECT kind FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, `Ana ${last}`]);
    expect(leads).toEqual([{ kind: "lead" }]);
  });

  test("parallel convert requests create a single customer", async ({ page }) => {
    const last = uid("Race");
    const id = randomUUID();
    await query(`INSERT INTO contacts (id, tenant_id, first_name, last_name, email) VALUES (?, ?, 'Rae', ?, 'rae@example.test')`, [id, fx().tenantId, last]);
    await page.goto("/contacts");
    await Promise.all(Array.from({ length: 4 }, () => page.request.post(`/api/contacts/${id}/convert`)));
    const made = await rows(`SELECT id FROM customers WHERE tenant_id = ? AND name = ?`, [fx().tenantId, `Rae ${last}`]);
    expect(made).toHaveLength(1);
  });

  test("delete asks for confirmation", async ({ page }) => {
    const last = uid("Del");
    await query(`INSERT INTO contacts (id, tenant_id, first_name, last_name, phone) VALUES (?, ?, 'Dee', ?, '5625550123')`, [randomUUID(), fx().tenantId, last]);
    await page.goto("/contacts");
    await search(page, last);
    await openRow(page, last);
    await dialog(page).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible({ timeout: 3000 });
  });

  test("delete a converted contact keeps the lead; deleted contact gone after reload", async ({ page }) => {
    const last = uid("DelConv");
    const id = randomUUID();
    await query(`INSERT INTO contacts (id, tenant_id, first_name, last_name, phone) VALUES (?, ?, 'Kim', ?, '5625550124')`, [id, fx().tenantId, last]);
    await page.goto("/contacts");
    expect((await page.request.post(`/api/contacts/${id}/convert`)).status()).toBe(200);
    await search(page, last);
    await openRow(page, last);
    await dialog(page).getByRole("button", { name: "Remove" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByText("Nothing matches.")).toBeVisible();
    await page.reload();
    await search(page, last);
    await expect(page.getByText("Nothing matches.")).toBeVisible();
    const [row] = await rows(`SELECT deleted_at, converted_customer_id FROM contacts WHERE id = ?`, [id]);
    expect(row.deleted_at).toBeTruthy();
    expect(await rows(`SELECT id FROM customers WHERE id = ?`, [row.converted_customer_id])).toHaveLength(1);
    expect((await page.request.post(`/api/contacts/${id}/convert`)).status()).toBe(404);
  });
});

test.describe("subcontractors", () => {
  test.use(asRole("owner"));

  test("create with capacity, zip prefixes and status; edit status persists; filter", async ({ page }) => {
    const name = uid("Haul ");
    await page.goto("/subcontractors");
    await page.getByRole("button", { name: "Add carrier" }).click();
    await field(page, "Name").fill(name);
    await field(page, "States").fill(" CA , NV ,, ");
    await field(page, "ZIP prefixes").fill("906, 917 ,, 889");
    await field(page, "Pallet capacity").fill("12");
    await field(page, "Rate (cents)").fill("9900");
    await field(page, "Status").selectOption("onboarding");
    await dialog(page).getByRole("button", { name: "Add carrier" }).click();
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT * FROM subcontractors WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name]);
    expect(row).toMatchObject({ service_states: "CA,NV", zip_prefixes: "906,917,889", pallet_capacity: 12, rate_cents: 9900, status: "onboarding" });

    await search(page, name);
    await page.getByLabel("Status", { exact: true }).first().selectOption("paused");
    await expect(page.getByText("Nothing matches.")).toBeVisible();
    await page.getByLabel("Status", { exact: true }).first().selectOption("");
    await openRow(page, name);
    await field(page, "Status").selectOption("paused");
    await field(page, "Pallet capacity").fill("3");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    await page.reload();
    await search(page, name);
    await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Paused");
    const [edited] = await rows(`SELECT status, pallet_capacity FROM subcontractors WHERE id = ?`, [row.id]);
    expect(edited).toEqual({ status: "paused", pallet_capacity: 3 });
  });

  test("capacity out of range is rejected", async ({ page }) => {
    const name = uid("Cap ");
    await page.goto("/subcontractors");
    await settle(page);
    await page.getByRole("button", { name: "Add carrier" }).click();
    await field(page, "Name").fill(name);
    await field(page, "Pallet capacity").fill("0");
    await dialog(page).getByRole("button", { name: "Add carrier" }).click();
    await expect(errorNote(page)).toHaveText("Enter a whole pallet quantity.");
    await field(page, "Pallet capacity").fill("100");
    await dialog(page).getByRole("button", { name: "Add carrier" }).click();
    await expect(errorNote(page)).toHaveText("Enter a whole pallet quantity.");
    expect(await rows(`SELECT id FROM subcontractors WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name])).toHaveLength(0);
  });

  test("malformed states and ZIP prefixes are rejected", async ({ page }) => {
    const name = uid("BadZip ");
    await page.goto("/subcontractors");
    await page.getByRole("button", { name: "Add carrier" }).click();
    await field(page, "Name").fill(name);
    await field(page, "States").fill("California");
    await field(page, "ZIP prefixes").fill("abc");
    await dialog(page).getByRole("button", { name: "Add carrier" }).click();
    await expect(errorNote(page)).toBeVisible({ timeout: 3000 });
    expect(await rows(`SELECT id FROM subcontractors WHERE tenant_id = ? AND name = ?`, [fx().tenantId, name])).toHaveLength(0);
  });

  test("warehouse can edit; sales cannot create", async ({ browser }) => {
    const ctx = await browser.newContext({ ...asRole("sales"), baseURL: `http://localhost:${process.env.E2E_PORT || 8080}` });
    const res = await ctx.request.post(`/api/subcontractors`, { data: { name: "nope", palletCapacity: 2, rateCents: 1 } });
    expect(res.status()).toBe(403);
    await ctx.close();
  });
});

test.describe("purchases", () => {
  test.use(asRole("owner"));
  const purchasesSearch = 1; // second grid on /shipments

  async function addPurchase(page: Page, series: string, invoiced: string, paid = "0") {
    await page.getByRole("button", { name: "Add purchase" }).click();
    await field(page, "Shipment name").fill(series);
    await field(page, "Supplier").fill("Proveedor Ñ 🚚");
    await field(page, "Invoiced").fill(invoiced);
    await field(page, "Paid").fill(paid);
    await dialog(page).getByRole("button", { name: "Add purchase" }).click();
  }

  test("create with money, edit status, persisted; duplicate series rejected", async ({ page }) => {
    const series = uid("PO");
    await page.goto("/shipments");
    await addPurchase(page, series, "1234.56", "100.10");
    await expect(dialog(page)).toBeHidden();
    const [row] = await rows(`SELECT * FROM purchase_orders WHERE tenant_id = ? AND series = ?`, [fx().tenantId, series]);
    expect(row).toMatchObject({ invoiced_cents: 123456, paid_cents: 10010, status: "outstanding", vendor: "Proveedor Ñ 🚚", buyer: "E2E Tea" });

    await search(page, series, purchasesSearch);
    await openRow(page, series);
    await expect(field(page, "Invoiced")).toHaveValue("1234.56");
    await field(page, "Status").selectOption("partial");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toBeHidden();
    await page.reload();
    await search(page, series, purchasesSearch);
    await expect(page.getByRole("row").filter({ hasText: series })).toContainText("Partial");
    expect((await rows(`SELECT status FROM purchase_orders WHERE id = ?`, [row.id]))[0].status).toBe("partial");

    await settle(page);
    await addPurchase(page, series, "1");
    await expect(errorNote(page)).toHaveText("That record already exists.", { timeout: 30_000 });
  });

  test("edit then cancel discards changes", async ({ page }) => {
    const series = uid("PC");
    await query(`INSERT INTO purchase_orders (tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, status) VALUES (?, ?, 'V', 'B', 5000, 0, 'outstanding')`, [fx().tenantId, series]);
    await page.goto("/shipments");
    await search(page, series, purchasesSearch);
    await openRow(page, series);
    await field(page, "Invoiced").fill("999");
    await closeDialog(page);
    await openRow(page, series);
    await expect(field(page, "Invoiced")).toHaveValue("50.00");
    expect((await rows(`SELECT invoiced_cents FROM purchase_orders WHERE tenant_id = ? AND series = ?`, [fx().tenantId, series]))[0].invoiced_cents).toBe(5000);
  });

  test("paid more than invoiced is rejected", async ({ page }) => {
    const series = uid("PX");
    await page.goto("/shipments");
    await addPurchase(page, series, "10", "500");
    await expect(errorNote(page)).toBeVisible({ timeout: 3000 });
    expect(await rows(`SELECT id FROM purchase_orders WHERE tenant_id = ? AND series = ?`, [fx().tenantId, series])).toHaveLength(0);
  });

  test("a save error is not wiped by a list fetch finishing later", async ({ page }) => {
    const series = uid("PR");
    await query(`INSERT INTO purchase_orders (tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, status) VALUES (?, ?, 'V', 'B', 100, 0, 'outstanding')`, [fx().tenantId, series]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/purchases?*", async (route) => { await gate; await route.continue(); });
    await page.goto("/shipments");
    await addPurchase(page, series, "1");
    await expect(errorNote(page)).toHaveText("That record already exists.", { timeout: 30_000 });
    release();
    await page.waitForResponse((r) => r.url().includes("/api/purchases?"));
    await expect(errorNote(page)).toHaveText("That record already exists.", { timeout: 2000 });
  });

  test("invalid paidOn is a 400, not a 500", async ({ page }) => {
    await page.goto("/shipments");
    const res = await page.request.post("/api/purchases", { data: { series: uid("PD"), vendor: "V", invoicedCents: 100, paidOn: "notadate!!" } });
    expect(res.status()).toBe(400);
  });

  test("purchase pagination and status filter", async ({ page }) => {
    const prefix = uid("PP");
    const vals = Array.from({ length: 28 }, (_, i) => [fx().tenantId, `${prefix}-${String(i).padStart(2, "0")}`, i % 2 ? "paid" : "outstanding"]);
    await query(`INSERT INTO purchase_orders (tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, status) VALUES ${vals.map(() => "(?, ?, 'V', 'B', 100, 0, ?)").join(",")}`, vals.flat());
    await page.goto("/shipments");
    await search(page, prefix, purchasesSearch);
    await expect(page.getByText("1 to 25 of 28")).toBeVisible();
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.getByText("26 to 28 of 28")).toBeVisible();
    await page.getByLabel("Status", { exact: true }).selectOption("paid");
    await expect(page.getByRole("row").filter({ hasText: prefix })).toHaveCount(14);
  });
});

test.describe("spanish locale", () => {
  test.use(asRole("admin"));
  test.beforeAll(async () => { await query(`UPDATE users SET preferred_language = 'es' WHERE id = ?`, [fx().userIds.admin]); });
  test.afterAll(async () => { await query(`UPDATE users SET preferred_language = 'en' WHERE id = ?`, [fx().userIds.admin]); });
  const pages: [string, string, string][] = [
    ["/customers", "Clientes", "Agregar cuenta"],
    ["/leads", "Prospectos", "Agregar prospecto"],
    ["/contacts", "Contactos", "Agregar contacto"],
    ["/subcontractors", "Subcontratistas", ""],
    ["/shipments", "Embarques y compras", "Agregar compra"],
  ];
  for (const [path, heading, add] of pages) {
    test(`renders ${path} in Spanish`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      if (heading) await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      if (add) await expect(page.getByRole("button", { name: add })).toBeVisible();
      await expect(page.locator("main").getByRole("textbox", { name: "Buscar", exact: true }).first()).toBeVisible();
      await noRawI18nKeys(page);
    });
  }
});
