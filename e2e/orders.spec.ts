import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, asRole, noRawI18nKeys } from "./helpers";
import { fixture, query } from "./db";

// Inventory, orders, invoices, shipments and dashboard audit.
// Every test that changes stock uses its own fresh SKU so the ledger math is isolated.

// The shared TiDB is remote and each request takes seconds; give flows room.
test.describe.configure({ timeout: 300_000 });
const SLOW = { timeout: 60_000 };

const fx = fixture();
let seq = 0;
const uniq = (p = "T") => `${p}${Date.now().toString(36).toUpperCase()}${(seq++).toString(36).toUpperCase()}`;

async function onHand(sku: string) {
  const rows = await query<any[]>(`SELECT COALESCE(SUM(cases_delta),0) AS c FROM inventory_movements WHERE tenant_id = ? AND sku = ?`, [fx.tenantId, sku]);
  return Number(rows[0].c);
}
async function nextInvoice() {
  const rows = await query<any[]>(`SELECT next_invoice_number AS n FROM tenants WHERE id = ?`, [fx.tenantId]);
  return Number(rows[0].n);
}
async function orderCount(sku: string) {
  const rows = await query<any[]>(`SELECT COUNT(DISTINCT o.id) AS n FROM orders o JOIN order_lines l ON l.order_id = o.id WHERE o.tenant_id = ? AND l.sku = ?`, [fx.tenantId, sku]);
  return Number(rows[0].n);
}

/** Creates a SKU ($18/case, 125 cases/pallet unless overridden) and receives `cases` into it. */
async function makeSku(api: APIRequestContext, cases = 500, extra: Record<string, unknown> = {}) {
  const sku = uniq();
  const res = await api.post("/api/products", {
    data: { sku, name: "Audit", sizeLabel: "16.9 oz", invoiceLabel: `Audit ${sku}`, bottlesPerCase: 12, casesPerPallet: 125, pricePerCaseCents: 1800, reorderCases: 100, ...extra },
  });
  expect(res.status(), await res.text()).toBe(201);
  if (cases > 0) {
    const r = await api.post("/api/inventory/receive", { data: { series: uniq("S"), lines: [{ sku, cases }] } });
    expect(r.status(), await r.text()).toBe(201);
  }
  return sku;
}

async function order(api: APIRequestContext, sku: string, pallets: number, extra: Record<string, unknown> = {}) {
  return api.post("/api/orders", { data: { deliveryPreference: "pickup", paymentMethod: "zelle", markPaid: false, lines: [{ sku, pallets }], ...extra } });
}
async function newOrder(api: APIRequestContext, sku: string, pallets = 1, extra: Record<string, unknown> = {}) {
  const res = await order(api, sku, pallets, extra);
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).order as { id: number; publicRef: string; totalCents: number; status: string; invoiceNumber: number | null; invoiceId: number | null };
}

async function openOrder(page: Page, ref: string) {
  await page.goto("/orders");
  await page.getByRole("textbox", { name: "Search" }).fill(ref);
  await page.getByRole("cell", { name: ref }).click(SLOW);
}

test.describe("inventory", () => {
  test.use(asRole("owner"));

  test("receive through the UI updates DB ledger, inventory card and shipments grid", async ({ page }) => {
    const sku = await makeSku(page.request, 0);
    const series = uniq("RCV");
    await page.goto("/inventory");
    await page.getByRole("button", { name: "Receive a shipment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Shipment name").fill(series);
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("Cases").fill("260");
    await dialog.getByRole("button", { name: "Receive a shipment" }).click();
    await expect(dialog).toBeHidden(SLOW);
    expect(await onHand(sku)).toBe(260);
    const card = page.getByRole("button").filter({ hasText: sku });
    await expect(card).toContainText("260"); // cases on hand
    await expect(card).toContainText("10"); // loose = 260 % 125
    await page.goto("/shipments");
    await page.getByRole("textbox", { name: "Search" }).first().fill(series);
    await expect(page.getByRole("cell", { name: series })).toBeVisible(SLOW);
  });

  test("receive rejects zero, negative, decimal, huge, duplicate SKU line and duplicate series", async ({ page }) => {
    const sku = await makeSku(page.request, 0);
    for (const cases of [0, -5, 1.5, "abc", 1_000_001]) {
      const r = await page.request.post("/api/inventory/receive", { data: { series: uniq("S"), lines: [{ sku, cases }] } });
      expect(r.status(), `cases=${cases}`).toBe(400);
    }
    const dupLine = await page.request.post("/api/inventory/receive", { data: { series: uniq("S"), lines: [{ sku, cases: 1 }, { sku, cases: 1 }] } });
    expect(dupLine.status()).toBe(400);
    const series = uniq("S");
    expect((await page.request.post("/api/inventory/receive", { data: { series, lines: [{ sku, cases: 5 }] } })).status()).toBe(201);
    expect((await page.request.post("/api/inventory/receive", { data: { series, lines: [{ sku, cases: 5 }] } })).status()).toBe(409);
    expect(await onHand(sku)).toBe(5);
  });

  test("receive with an invalid receivedOn date is a 400, not a 500", async ({ page }) => {
    const sku = await makeSku(page.request, 0);
    const r = await page.request.post("/api/inventory/receive", { data: { series: uniq("S"), receivedOn: "2026-13-45", lines: [{ sku, cases: 5 }] } });
    expect(r.status()).toBe(400);
  });

  test("receive form shows a translated validation message for zero cases", async ({ page }) => {
    await page.goto("/inventory");
    await page.getByRole("button", { name: "Receive a shipment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Shipment name").fill(uniq("S"));
    await dialog.getByLabel("Cases").fill("0");
    await dialog.getByRole("button", { name: "Receive a shipment" }).click();
    await expect(dialog.getByText("Enter whole cases.")).toBeVisible({ timeout: 3000 });
  });

  test("physical count sets on-hand exactly, rejects negative, and raises/clears the reorder alert", async ({ page }) => {
    const sku = await makeSku(page.request, 300);
    await page.goto("/inventory");
    await page.getByRole("button", { name: "Physical count" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("Counted cases").fill("90");
    await dialog.getByRole("button", { name: "Physical count" }).click();
    await expect(dialog).toBeHidden(SLOW);
    expect(await onHand(sku)).toBe(90);
    const alerts = await query<any[]>(`SELECT kind FROM stock_alerts WHERE tenant_id = ? AND sku = ? AND closed_at IS NULL `, [fx.tenantId, sku]);
    expect(alerts.map((a) => String(a.kind)).sort()).toEqual(["delist", "reorder"]);
    const prod = await query<any[]>(`SELECT website_listed, auto_delisted FROM products WHERE tenant_id = ? AND sku = ?`, [fx.tenantId, sku]);
    expect([Number(prod[0].website_listed), Number(prod[0].auto_delisted)]).toEqual([0, 1]);

    const neg = await page.request.post("/api/inventory/count", { data: { sku, countedCases: -1 } });
    expect(neg.status()).toBe(400);
    expect(await onHand(sku)).toBe(90);

    expect((await page.request.post("/api/inventory/count", { data: { sku, countedCases: 250 } })).status()).toBe(200);
    const open = await query<any[]>(`SELECT COUNT(*) AS n FROM stock_alerts WHERE tenant_id = ? AND sku = ? AND closed_at IS NULL`, [fx.tenantId, sku]);
    expect(Number(open[0].n)).toBe(0);
    const relisted = await query<any[]>(`SELECT website_listed FROM products WHERE tenant_id = ? AND sku = ?`, [fx.tenantId, sku]);
    expect(Number(relisted[0].website_listed)).toBe(1);
  });

  test("counting physical stock while an unpaid hold exists does not create phantom stock on cancel", async ({ page }) => {
    const sku = await makeSku(page.request, 250);
    const o = await newOrder(page.request, sku, 1); // hold 125, ledger 125, floor still 250
    expect(await onHand(sku)).toBe(125);
    await page.request.post("/api/inventory/count", { data: { sku, countedCases: 250 } }); // warehouse counts the floor
    await page.request.post(`/api/orders/${o.id}/cancel`);
    expect(await onHand(sku)).toBe(250);
  });

  test("product create: duplicate SKU is a translated 409, invalid SKU rejected, null price is not orderable", async ({ page }) => {
    const sku = await makeSku(page.request, 0);
    const dup = await page.request.post("/api/products", {
      data: { sku: sku.toLowerCase(), name: "x", sizeLabel: "x", invoiceLabel: "x", bottlesPerCase: 1, casesPerPallet: 1 },
    });
    expect(dup.status()).toBe(409);
    expect((await dup.json()).error).toBe("records.duplicate");
    const bad = await page.request.post("/api/products", { data: { sku: "-BAD SKU", name: "x", sizeLabel: "x", invoiceLabel: "x", bottlesPerCase: 1, casesPerPallet: 1 } });
    expect(bad.status()).toBe(400);

    const nullSku = await makeSku(page.request, 250, { pricePerCaseCents: null });
    const inv = await (await page.request.get("/api/inventory")).json();
    const p = inv.products.find((x: any) => x.sku === nullSku);
    expect(p.pricePerCaseCents).toBeNull();
    expect(p.orderable).toBe(false);
    const res = await order(page.request, nullSku, 1);
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe("products.priceRequired");
    expect(await onHand(nullSku)).toBe(250);

    await page.goto("/inventory");
    await expect(page.getByRole("button").filter({ hasText: nullSku })).toContainText("Price on request");

    // UI duplicate: the translated message appears
    await page.getByRole("button", { name: "New SKU" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").fill(sku);
    await dialog.getByLabel("Name").fill("Dup");
    await dialog.getByLabel("Size").fill("1");
    await dialog.getByLabel("Invoice label").fill("Dup");
    await dialog.getByRole("button", { name: "New SKU" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alert")).toHaveText("That record already exists.", SLOW);
  });

  test("New SKU form: entering case price 18 stores $18.00", async ({ page }) => {
    const sku = uniq();
    await page.goto("/inventory");
    await page.getByRole("button", { name: "New SKU" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").fill(sku);
    await dialog.getByLabel("Name").fill("Price");
    await dialog.getByLabel("Size").fill("1 L");
    await dialog.getByLabel("Invoice label").fill("Price");
    await dialog.getByLabel("Case price").fill("18");
    await dialog.getByRole("button", { name: "New SKU" }).click();
    await expect(dialog).toBeHidden(SLOW);
    const rows = await query<any[]>(`SELECT price_per_case_cents AS p FROM products WHERE tenant_id = ? AND sku = ?`, [fx.tenantId, sku]);
    expect(Number(rows[0].p)).toBe(1800);
  });

  test("edit product: price/reorder persist; warehouse and sales cannot edit products", async ({ page, browser }) => {
    const sku = await makeSku(page.request, 250);
    const r = await page.request.patch(`/api/products/${sku}`, { data: { pricePerCaseCents: 2000, reorderCases: 300 } });
    expect(r.status()).toBe(200);
    const p = (await r.json()).products.find((x: any) => x.sku === sku);
    expect(p.pricePerCaseCents).toBe(2000);
    expect(p.palletPriceCents).toBe(250_000);
    expect(p.belowReorder).toBe(true);
    for (const bad of [0, -1, 1.5, "x"]) {
      expect((await page.request.patch(`/api/products/${sku}`, { data: { pricePerCaseCents: bad } })).status(), `price=${bad}`).toBe(400);
    }
    for (const role of ["warehouse", "sales"] as const) {
      const ctx = await browser.newContext(asRole(role));
      expect((await ctx.request.patch(`/api/products/${sku}`, { data: { pricePerCaseCents: 1 } })).status()).toBe(403);
      await ctx.close();
    }
    const ctx = await browser.newContext(asRole("sales"));
    expect((await ctx.request.post("/api/inventory/receive", { data: { series: uniq("S"), lines: [{ sku, cases: 1 }] } })).status()).toBe(403);
    await ctx.close();
  });
});

test.describe("orders", () => {
  test.use(asRole("owner"));

  test("UI: record a paid pickup order; money, stock, invoice number and dashboard all agree", async ({ page }) => {
    const sku = await makeSku(page.request, 400);
    const invBefore = await nextInvoice();
    await page.goto("/orders");
    await page.getByRole("button", { name: "Record an order" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("Pallets").fill("2");
    await dialog.getByLabel("State").fill("CA");
    await dialog.getByRole("button", { name: "Record an order" }).click();
    await expect(dialog).toBeHidden(SLOW);

    const rows = await query<any[]>(
      `SELECT o.id, o.status, o.payment_status, o.total_cents, i.number, i.total_cents AS inv_total, i.paid_cents, i.status AS inv_status
         FROM orders o JOIN order_lines l ON l.order_id = o.id LEFT JOIN invoices i ON i.order_id = o.id WHERE o.tenant_id = ? AND l.sku = ?`,
      [fx.tenantId, sku],
    );
    expect(rows).toHaveLength(1);
    const o = rows[0];
    expect(o.status).toBe("paid");
    expect(o.payment_status).toBe("paid");
    expect(Number(o.total_cents)).toBe(2 * 125 * 1800);
    expect(Number(o.inv_total)).toBe(450_000);
    expect(Number(o.paid_cents)).toBe(450_000);
    expect(o.inv_status).toBe("paid");
    expect(Number(o.number)).toBe(invBefore);
    expect(invBefore).toBeGreaterThanOrEqual(7000);
    expect(await nextInvoice()).toBe(invBefore + 1);
    expect(await onHand(sku)).toBe(150);
    const lines = await query<any[]>(`SELECT SUM(amount_cents) AS s, SUM(quantity_cases) AS c FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE i.order_id = ?`, [o.id]);
    expect(Number(lines[0].s)).toBe(450_000);
    expect(Number(lines[0].c)).toBe(250);
    await expect(page.getByRole("row").filter({ hasText: `${sku} × 2` })).toContainText("$4,500.00");

    await page.goto("/inventory");
    await expect(page.getByRole("button").filter({ hasText: sku })).toContainText("150");

    await page.goto("/dashboard");
    await expect(page.locator("article").filter({ hasText: "Next invoice" })).toContainText(String(invBefore + 1));
    const open = await query<any[]>(`SELECT COUNT(*) AS n FROM orders WHERE tenant_id = ? AND status NOT IN ('delivered','cancelled')`, [fx.tenantId]);
    await expect(page.locator("article").filter({ hasText: "Open orders" })).toContainText(String(open[0].n));
    const inv = await (await page.request.get("/api/inventory")).json();
    const below = inv.products.filter((p: any) => p.belowReorder).length;
    await expect(page.locator("article").filter({ hasText: "Below a full run" })).toContainText(String(below));
  });

  test("UI: a pickup order can be recorded without a ship-to state", async ({ page }) => {
    const sku = await makeSku(page.request, 250);
    await page.goto("/orders");
    await page.getByRole("button", { name: "Record an order" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByRole("button", { name: "Record an order" }).click();
    await expect(dialog).toBeHidden(SLOW); // markPaid runs invoice + email fan-out against shared TiDB
  });

  test("UI: zero pallets shows the translated pallet validation message", async ({ page }) => {
    await page.goto("/orders");
    await page.getByRole("button", { name: "Record an order" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Pallets").fill("0");
    await dialog.getByLabel("State").fill("CA");
    await dialog.getByRole("button", { name: "Record an order" }).click();
    await expect(dialog.getByText("Enter a whole pallet quantity.")).toBeVisible({ timeout: 3000 });
  });

  test("UI: ordering more than stock shows translated error and changes nothing", async ({ page }) => {
    const sku = await makeSku(page.request, 300); // 2 sellable pallets
    await page.goto("/orders");
    await page.getByRole("button", { name: "Record an order" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("Pallets").fill("3");
    await dialog.getByLabel("State").fill("CA");
    await dialog.getByRole("button", { name: "Record an order" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alert")).toHaveText(`Only 2 sellable pallets of ${sku} are on hand.`, SLOW);
    await noRawI18nKeys(page);
    expect(await onHand(sku)).toBe(300);
    expect(await orderCount(sku)).toBe(0);
  });

  test("API: invalid pallet quantities are 400 and leave stock alone", async ({ page }) => {
    const sku = await makeSku(page.request, 250);
    for (const pallets of [0, -1, 1.5, "2x", null, 100, 1e12]) {
      const r = await order(page.request, sku, pallets as number);
      expect(r.status(), `pallets=${pallets}`).toBe(400);
      expect((await r.json()).error).toBe("validation.pallets");
    }
    const unknown = await order(page.request, "NOPE-SKU", 1);
    expect(unknown.status()).toBe(404);
    expect(await onHand(sku)).toBe(250);
    expect(await orderCount(sku)).toBe(0);
  });

  test("API: a huge-but-valid quantity x price is rejected cleanly instead of overflowing INT columns", async ({ page }) => {
    const sku = await makeSku(page.request, 0, { casesPerPallet: 10_000, pricePerCaseCents: 10_000_000 });
    await page.request.post("/api/inventory/receive", { data: { series: uniq("S"), lines: [{ sku, cases: 1_000_000 }] } });
    const r = await order(page.request, sku, 99);
    expect(r.status()).toBeLessThan(500);
  });

  test("UI: double-clicking Record an order creates one order", async ({ page }) => {
    const sku = await makeSku(page.request, 1000);
    await page.goto("/orders");
    await page.getByRole("button", { name: "Record an order" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("State").fill("CA");
    await dialog.getByRole("button", { name: "Record an order" }).dblclick();
    await expect(dialog).toBeHidden(SLOW);
    await page.waitForLoadState("networkidle");
    expect(await orderCount(sku)).toBe(1);
    expect(await onHand(sku)).toBe(875);
  });

  test("API: sequential replay with the same idempotency key returns the same order", async ({ page }) => {
    const sku = await makeSku(page.request, 500);
    const key = uniq("K");
    const a = await order(page.request, sku, 1, { idempotencyKey: key });
    const b = await order(page.request, sku, 1, { idempotencyKey: key });
    expect(a.status()).toBe(201);
    expect(b.status()).toBe(200);
    expect((await a.json()).order.id).toBe((await b.json()).order.id);
    expect(await onHand(sku)).toBe(375);
  });

  test("API: two parallel creates with one idempotency key both succeed with the same order", async ({ page }) => {
    const sku = await makeSku(page.request, 500);
    const key = uniq("K");
    const [a, b] = await Promise.all([order(page.request, sku, 1, { idempotencyKey: key }), order(page.request, sku, 1, { idempotencyKey: key })]);
    expect(await orderCount(sku)).toBe(1);
    expect(await onHand(sku)).toBe(375);
    expect([a.status(), b.status()].sort()).toEqual([200, 201]);
  });

  test("API: parallel orders cannot oversell the last pallet", async ({ page }) => {
    const sku = await makeSku(page.request, 130); // one sellable pallet
    const results = await Promise.all(Array.from({ length: 4 }, () => order(page.request, sku, 1)));
    expect(results.filter((r) => r.status() === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status() === 409)).toHaveLength(3);
    expect(await onHand(sku)).toBe(5);
  });

  test("pay: parallel double pay settles once (one invoice, one payment, stock once)", async ({ page }) => {
    const sku = await makeSku(page.request, 500);
    const o = await newOrder(page.request, sku, 2);
    const invBefore = await nextInvoice();
    const [a, b] = await Promise.all([page.request.post(`/api/orders/${o.id}/pay`, { data: { paymentMethod: "check" } }), page.request.post(`/api/orders/${o.id}/pay`, { data: { paymentMethod: "check" } })]);
    expect([a.status(), b.status()]).toEqual([200, 200]);
    const again = await page.request.post(`/api/orders/${o.id}/pay`, { data: { paymentMethod: "zelle" } });
    expect(again.status()).toBe(200);
    const inv = await query<any[]>(`SELECT number, total_cents, paid_cents FROM invoices WHERE order_id = ?`, [o.id]);
    expect(inv).toHaveLength(1);
    expect(Number(inv[0].number)).toBe(invBefore);
    expect(Number(inv[0].paid_cents)).toBe(Number(inv[0].total_cents));
    const pays = await query<any[]>(`SELECT amount_cents, method FROM payments WHERE order_id = ?`, [o.id]);
    expect(pays).toHaveLength(1);
    expect(Number(pays[0].amount_cents)).toBe(450_000);
    expect(pays[0].method).toBe("check");
    expect(await nextInvoice()).toBe(invBefore + 1);
    expect(await onHand(sku)).toBe(250);
    const mv = await query<any[]>(`SELECT movement_type, SUM(cases_delta) AS d FROM inventory_movements WHERE order_id = ? GROUP BY movement_type`, [o.id]);
    expect(mv.map((m) => [m.movement_type, Number(m.d)])).toEqual([["sale", -250]]);
    expect((await page.request.post(`/api/orders/${o.id}/pay`, { data: { paymentMethod: "bitcoin" } })).status()).toBe(400);
  });

  test("pay: parallel double pay sends the warehouse dispatch email once", async ({ page }) => {
    const sku = await makeSku(page.request, 500);
    const o = await newOrder(page.request, sku, 1);
    await Promise.all([page.request.post(`/api/orders/${o.id}/pay`), page.request.post(`/api/orders/${o.id}/pay`)]);
    const n = await query<any[]>(`SELECT COUNT(*) AS n FROM notifications WHERE order_id = ? AND template_key IN ('pick_order','dispatch_needed')`, [o.id]);
    expect(Number(n[0].n)).toBe(1);
  });

  test("cancel: restores stock exactly once, even in parallel; cannot cancel paid or pay cancelled", async ({ page }) => {
    const sku = await makeSku(page.request, 400);
    const o = await newOrder(page.request, sku, 2);
    expect(await onHand(sku)).toBe(150);
    const res = await Promise.all([page.request.post(`/api/orders/${o.id}/cancel`), page.request.post(`/api/orders/${o.id}/cancel`)]);
    expect(res.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(await onHand(sku)).toBe(400);
    expect((await page.request.post(`/api/orders/${o.id}/cancel`)).status()).toBe(409);
    expect(await onHand(sku)).toBe(400);
    const pay = await page.request.post(`/api/orders/${o.id}/pay`);
    expect(pay.status()).toBe(409);
    expect((await pay.json()).error).toBe("orders.notPayable");
    expect(await onHand(sku)).toBe(400);
    expect(await query<any[]>(`SELECT id FROM invoices WHERE order_id = ?`, [o.id])).toHaveLength(0);

    const paid = await newOrder(page.request, sku, 1, { markPaid: true });
    const c = await page.request.post(`/api/orders/${paid.id}/cancel`);
    expect(c.status()).toBe(409);
    expect((await c.json()).error).toBe("orders.notCancellable");
    expect(await onHand(sku)).toBe(275);
  });

  test("UI: pay then cancel hold flows; stock and status in grid and DB", async ({ page }) => {
    const sku = await makeSku(page.request, 400);
    const a = await newOrder(page.request, sku, 1);
    const b = await newOrder(page.request, sku, 1);
    await openOrder(page, a.publicRef);
    await page.getByRole("dialog").getByRole("button", { name: "Mark paid" }).click();
    await expect(page.getByRole("dialog")).toBeHidden(SLOW);
    await expect(page.getByRole("row").filter({ hasText: a.publicRef })).toContainText("Paid", SLOW);
    await openOrder(page, b.publicRef);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel hold" }).click();
    await expect(page.getByRole("row").filter({ hasText: b.publicRef })).toContainText("Cancelled", SLOW);
    expect(await onHand(sku)).toBe(275);
    const st = await query<any[]>(`SELECT id, status FROM orders WHERE id IN (?, ?) ORDER BY id`, [a.id, b.id]);
    expect(st.map((s) => s.status)).toEqual(["paid", "cancelled"]);
    // refresh mid-flow: open the create surface, reload, nothing is created
    await page.getByRole("button", { name: "Record an order" }).click();
    await page.reload();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await orderCount(sku)).toBe(2);
  });

  test("UI: paying an order that was cancelled elsewhere shows the error", async ({ page }) => {
    const sku = await makeSku(page.request, 250);
    const o = await newOrder(page.request, sku, 1);
    await openOrder(page, o.publicRef);
    await page.request.post(`/api/orders/${o.id}/cancel`); // another tab
    await page.getByRole("dialog").getByRole("button", { name: "Mark paid" }).click();
    await expect(page.getByRole("alert")).toHaveText("That order cannot be marked paid.", { timeout: 4000 });
  });

  test("fulfillment transitions: only paid/assigned -> picked_up -> delivered", async ({ page, browser }) => {
    const sku = await makeSku(page.request, 500);
    const o = await newOrder(page.request, sku, 1);
    const adv = (id: number, status: string) => page.request.post(`/api/orders/${id}/fulfillment`, { data: { status } });
    expect((await adv(o.id, "picked_up")).status()).toBe(409);
    expect((await adv(o.id, "paid")).status()).toBe(400);
    await page.request.post(`/api/orders/${o.id}/pay`);
    expect((await adv(o.id, "delivered")).status()).toBe(409);
    const sales = await browser.newContext(asRole("sales"));
    expect((await sales.request.post(`/api/orders/${o.id}/fulfillment`, { data: { status: "picked_up" } })).status()).toBe(403);
    await sales.close();

    await openOrder(page, o.publicRef);
    await page.getByRole("dialog").getByRole("button", { name: "Picked up" }).click();
    await expect(page.getByRole("row").filter({ hasText: o.publicRef })).toContainText("Picked up", SLOW);
    await openOrder(page, o.publicRef);
    await page.getByRole("dialog").getByRole("button", { name: "Delivered" }).click();
    await expect(page.getByRole("row").filter({ hasText: o.publicRef })).toContainText("Delivered", SLOW);
    expect((await adv(o.id, "picked_up")).status()).toBe(409);
    expect((await adv(o.id, "delivered")).status()).toBe(409);
    expect((await query<any[]>(`SELECT status FROM orders WHERE id = ?`, [o.id]))[0].status).toBe("delivered");
    expect(await onHand(sku)).toBe(375);
  });

  test("delivery order in a served ZIP is auto-assigned to the subcontractor and assignment follows fulfillment", async ({ page }) => {
    const sku = await makeSku(page.request, 500);
    const o = await newOrder(page.request, sku, 1, { deliveryPreference: "delivery", markPaid: true, ship: { line1: "1 A St", city: "Whittier", state: "CA", postal: "90601" } });
    expect(o.status).toBe("assigned");
    await page.request.post(`/api/orders/${o.id}/fulfillment`, { data: { status: "picked_up" } });
    const a = await query<any[]>(`SELECT status FROM assignments WHERE order_id = ?`, [o.id]);
    expect(a[0].status).toBe("picked_up");
    const missing = await order(page.request, sku, 1, { deliveryPreference: "delivery", ship: { state: "CA" } });
    expect(missing.status()).toBe(400);
  });

  test("orders grid: search, status filter, sort and pagination", async ({ page }) => {
    const sku = await makeSku(page.request, 1000);
    const o = await newOrder(page.request, sku, 1);
    const asc = await (await page.request.get("/api/orders?sort=total&dir=asc&limit=100")).json();
    const totals = asc.orders.map((x: any) => x.totalCents);
    expect(totals).toEqual([...totals].sort((x: number, y: number) => x - y));
    const p1 = await (await page.request.get("/api/orders?limit=2&page=1")).json();
    const p2 = await (await page.request.get("/api/orders?limit=2&page=2")).json();
    expect(p1.page.totalPages).toBe(Math.ceil(p1.page.total / 2));
    expect(p1.orders.map((x: any) => x.id)).not.toContain(p2.orders[0]?.id);
    const filtered = await (await page.request.get("/api/orders?status=awaiting_payment&limit=100")).json();
    expect(filtered.orders.every((x: any) => x.status === "awaiting_payment")).toBe(true);
    const odd = await page.request.get("/api/orders?sort=1;DROP&dir=sideways&page=-4&limit=99999&q=%25_");
    expect(odd.status()).toBe(200);

    await page.goto("/orders");
    await page.getByRole("textbox", { name: "Search" }).fill(o.publicRef);
    await expect(page.getByRole("row")).toHaveCount(2, SLOW);
    await page.getByRole("textbox", { name: "Search" }).fill("");
    await page.getByRole("button", { name: "Total" }).click();
    await page.waitForLoadState("networkidle");
    await noRawI18nKeys(page);
  });
});

test.describe("invoices", () => {
  test.use(asRole("owner"));

  test("invoice numbers are sequential from next_invoice_number; grid totals and PDF are correct", async ({ page }) => {
    const sku = await makeSku(page.request, 1000);
    const start = await nextInvoice();
    const a = await newOrder(page.request, sku, 1, { markPaid: true });
    const b = await newOrder(page.request, sku, 3, { markPaid: true });
    expect([a.invoiceNumber, b.invoiceNumber]).toEqual([start, start + 1]);
    expect(b.totalCents).toBe(3 * 125 * 1800);

    const list = await (await page.request.get(`/api/invoices?q=${start + 1}`)).json();
    const inv = list.invoices.find((i: any) => i.number === start + 1);
    expect(inv.totalCents).toBe(675_000);
    expect(inv.paidCents).toBe(675_000);
    expect(inv.status).toBe("paid");
    const asc = await (await page.request.get("/api/invoices?sort=number&dir=asc&limit=100")).json();
    const nums = asc.invoices.map((i: any) => i.number);
    expect(nums).toEqual([...nums].sort((x: number, y: number) => x - y));

    const pdf = await page.request.get(`/api/invoices/${b.invoiceId}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
    expect(pdf.headers()["content-disposition"]).toContain(`Invoice-${start + 1}.pdf`);
    const body = await pdf.body();
    expect(body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(body.length).toBeGreaterThan(1000);
    expect((await page.request.get(`/api/invoices/999999999/pdf`)).status()).toBe(404);
    expect((await page.request.get(`/api/invoices/abc/pdf`)).status()).toBe(400);

    await page.goto("/invoices");
    await page.getByRole("textbox", { name: "Search" }).fill(String(start + 1));
    const row = page.getByRole("row").filter({ hasText: String(start + 1) });
    await expect(row).toContainText("$6,750.00");
    await expect(row).toContainText("$0.00");
    await expect(row).toBeVisible(SLOW);
    await row.getByRole("cell").first().click();
    await expect(page.getByRole("dialog")).toContainText("$6,750.00");
    await noRawI18nKeys(page);
  });

  test("another tenant's invoice PDF is not reachable", async ({ page }) => {
    const other = await query<any[]>(`SELECT id FROM invoices WHERE tenant_id <> ? LIMIT 1`, [fx.tenantId]);
    test.skip(!other.length, "no foreign invoice to probe");
    expect((await page.request.get(`/api/invoices/${other[0].id}/pdf`)).status()).toBe(404);
  });
});

test.describe("spanish locale", () => {
  // The profile language wins over localStorage, so flip the warehouse user to Spanish for this block.
  test.use(asRole("warehouse"));
  test.beforeAll(async () => {
    await query(`UPDATE users SET preferred_language = 'es' WHERE id = ?`, [fx.userIds.warehouse]);
  });
  test.afterAll(async () => {
    await query(`UPDATE users SET preferred_language = 'en' WHERE id = ?`, [fx.userIds.warehouse]);
  });
  const owner = async (browser: import("@playwright/test").Browser) => browser.newContext(asRole("owner"));

  test("inventory, invoices, dashboard render in Spanish without raw keys", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByText("Siguiente factura")).toBeVisible(SLOW);
    for (const p of ["/dashboard", "/inventory", "/orders", "/invoices", "/shipments"]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await noRawI18nKeys(page);
    }
  });

  test("server error messages come back translated in Spanish", async ({ page, browser }) => {
    const ctx = await owner(browser);
    const sku = await makeSku(ctx.request, 130);
    await ctx.close();
    await page.goto("/orders");
    await page.getByRole("button", { name: "Registrar pedido" }).click(SLOW);
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("SKU").selectOption(sku);
    await dialog.getByLabel("Tarimas").fill("5");
    await dialog.getByLabel("Estado").fill("CA");
    await dialog.getByRole("button", { name: "Registrar pedido" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alert")).toContainText(sku, SLOW);
    await expect(page.getByRole("alert")).not.toContainText("Only");
    await noRawI18nKeys(page);
  });

  test("orders grid shows payment status translated", async ({ page, browser }) => {
    const ctx = await owner(browser);
    const sku = await makeSku(ctx.request, 250);
    const o = await newOrder(ctx.request, sku, 1);
    await ctx.close();
    await page.goto("/orders");
    await page.getByRole("textbox", { name: "Buscar" }).fill(o.publicRef);
    const row = page.getByRole("row").filter({ hasText: o.publicRef });
    await expect(row).toContainText("Por pagar", SLOW);
    await expect(row).not.toContainText("unpaid");
  });
});
