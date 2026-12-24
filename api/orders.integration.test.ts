import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __testClearEmailDryRuns, __testGetEmailDryRuns, pool } from "./index";
import { app, createTestTenant, sessionFor, type TestTenant } from "./testFixtures";

describe("orders and invoices", () => {
  let tenant: TestTenant;
  let stamp = "";
  let tenantId = "";
  let salesEmail = "";
  let ownerCookie = "";

  beforeAll(async () => {
    tenant = await createTestTenant("orders");
    ({ stamp, tenantId, salesEmail, ownerCookie } = tenant);
  });

  afterAll(async () => {
    await tenant?.dispose();
  });

  it("rejects anonymous, fractional, empty, and oversold pallet orders", async () => {
    const anon = await request(app).get("/api/orders");
    expect(anon.status).toBe(401);
    const fractional = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [{ sku: "JZ-169", pallets: 1.5 }],
      ship: { state: "CA", postal: "90603" },
    });
    expect(fractional.status).toBe(400);
    expect(fractional.body.error).toBe("validation.pallets");
    const empty = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [],
    });
    expect(empty.status).toBe(400);
    const over = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [{ sku: "JZ-169", pallets: 9 }],
      ship: { state: "CA", postal: "90603" },
    });
    expect(over.status).toBe(409);
    expect(over.body.error).toBe("orders.insufficientStock");
    expect(over.body.detail.availablePallets).toBe(2);
  });

  it("blocks an unpriced SKU and a sales user from receiving stock", async () => {
    const unpriced = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "zelle",
      lines: [{ sku: "JZ-64", pallets: 1 }],
      ship: { state: "CA", postal: "90603" },
    });
    expect(unpriced.status).toBe(400);
    expect(unpriced.body.error).toBe("products.priceRequired");
    const salesCookie = await sessionFor(salesEmail);
    const receive = await request(app).post("/api/inventory/receive").set("Cookie", salesCookie).send({
      series: `Magnum-${stamp}`,
      lines: [{ sku: "JZ-169", cases: 10 }],
    });
    expect(receive.status).toBe(403);
  });

  it("issues invoice 5000 once, assigns a covered delivery, and does not repeat an idempotent pay", async () => {
    const key = `po-${stamp}-idem`;
    const body = {
      markPaid: true,
      deliveryPreference: "delivery",
      paymentMethod: "zelle",
      idempotencyKey: key,
      lines: [{ sku: "JZ-169", pallets: 1 }],
      ship: { name: "Harbor", line1: "10 Main", city: "Ontario", state: "CA", postal: "91761" },
      contact: { name: "Harbor", email: `harbor-${stamp}@example.test` },
    };
    __testClearEmailDryRuns();
    const first = await request(app).post("/api/orders").set("Cookie", ownerCookie).send(body);
    expect(first.status).toBe(201);
    expect(first.body.order.invoiceNumber).toBe(5000);
    expect(first.body.order.status).toBe("assigned");
    expect(first.body.order.subcontractorName).toBe("SoCal Test");
    const second = await request(app).post("/api/orders").set("Cookie", ownerCookie).send(body);
    expect(second.status).toBe(200);
    expect(second.body.order.id).toBe(first.body.order.id);
    const [stock] = await pool.query<RowDataPacket[]>(
      `SELECT SUM(cases_delta) AS cases FROM inventory_movements WHERE tenant_id = ? AND sku = 'JZ-169'`,
      [tenantId],
    );
    expect(Number(stock[0].cases)).toBe(125);
    const [invoices] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM invoices WHERE tenant_id = ? AND number = 5000`, [tenantId]);
    expect(Number(invoices[0].n)).toBe(1);
    const subjects = __testGetEmailDryRuns().map((row) => row.subject);
    expect(subjects.some((subject) => subject.startsWith("Invoice 5000"))).toBe(true);
    expect(subjects.some((subject) => subject.includes("SoCal Test"))).toBe(true);
    const pdf = await request(app).get(`/api/invoices/${first.body.order.invoiceId}/pdf`).set("Cookie", ownerCookie);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
  });

  it("holds a public Zelle checkout without invoicing, then pays it once", async () => {
    const slugRow = await pool.query<RowDataPacket[]>(`SELECT slug FROM tenants WHERE id = ?`, [tenantId]);
    const slug = String(slugRow[0][0].slug);
    const card = await request(app).post(`/api/public/${slug}/checkout`).send({
      contact: { name: "Card Buyer", email: `card-${stamp}@example.test` },
      ship: { line1: "1 St", city: "Whittier", state: "CA", postal: "90603" },
      deliveryPreference: "pickup",
      paymentMethod: "card",
      lines: [{ sku: "JZ-169", pallets: 1 }],
    });
    expect(card.status).toBe(409);
    expect(card.body.error).toBe("payments.processorUnconfigured");
    const held = await request(app).post(`/api/public/${slug}/checkout`).send({
      idempotencyKey: `po-${stamp}-hold`,
      contact: { name: "Zelle Buyer", email: `zelle-${stamp}@example.test` },
      ship: { line1: "9 Pine", city: "Portland", state: "OR", postal: "97201" },
      deliveryPreference: "delivery",
      paymentMethod: "zelle",
      lines: [{ sku: "JZ-169", pallets: 1 }],
    });
    expect(held.status).toBe(201);
    expect(held.body.order.status).toBe("awaiting_payment");
    expect(held.body.order.invoiceNumber).toBeNull();
    const paid = await request(app).post(`/api/orders/${held.body.order.id}/pay`).set("Cookie", ownerCookie).send({ paymentMethod: "zelle" });
    expect(paid.status).toBe(200);
    expect(paid.body.order.paymentStatus).toBe("paid");
    expect(paid.body.order.status).toBe("paid");
    expect(paid.body.order.invoiceNumber).toBe(5001);
    const again = await request(app).post(`/api/orders/${held.body.order.id}/pay`).set("Cookie", ownerCookie).send({ paymentMethod: "zelle" });
    expect(again.status).toBe(200);
    expect(again.body.order.invoiceNumber).toBe(5001);
    const [moves] = await pool.query<RowDataPacket[]>(
      `SELECT movement_type, SUM(cases_delta) AS cases FROM inventory_movements WHERE order_id = ? GROUP BY movement_type`,
      [held.body.order.id],
    );
    expect(moves.map((row) => row.movement_type).sort()).toEqual(["sale"]);
    expect(Number(moves[0].cases)).toBe(-125);
  });
});
