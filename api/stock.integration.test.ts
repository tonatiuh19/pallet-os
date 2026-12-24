import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "./index";
import { app, createTestTenant, type TestTenant } from "./testFixtures";

describe("stock holds and delisting", () => {
  let tenant: TestTenant;
  let stamp = "";
  let tenantId = "";
  let ownerCookie = "";

  beforeAll(async () => {
    tenant = await createTestTenant("stock", { openingCases: 0 });
    ({ stamp, tenantId, ownerCookie } = tenant);
  });

  afterAll(async () => {
    await tenant?.dispose();
  });

  it("delists a SKU at zero pallets and cancels a hold back into stock", async () => {
    await pool.query(`UPDATE products SET reorder_cases = 1000, price_per_case_cents = 1800 WHERE tenant_id = ? AND sku = 'JZ-64'`, [tenantId]);
    await pool.query(
      `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference) VALUES (?, 'JZ-64', 'receipt', 100, 'one-pallet')`,
      [tenantId],
    );
    const sold = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [{ sku: "JZ-64", pallets: 1 }],
      ship: { state: "CA", postal: "90603" },
    });
    expect(sold.status).toBe(201);
    const [product] = await pool.query<RowDataPacket[]>(
      `SELECT website_listed FROM products WHERE tenant_id = ? AND sku = 'JZ-64'`,
      [tenantId],
    );
    expect(Number(product[0].website_listed)).toBe(0);
    await pool.query(
      `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference) VALUES (?, 'JZ-169', 'receipt', 125, 'restore-one')`,
      [tenantId],
    );
    const hold = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: false,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [{ sku: "JZ-169", pallets: 1 }],
      ship: { state: "CA", postal: "90603" },
      contact: { name: "Hold", email: `hold-${stamp}@example.test` },
    });
    expect(hold.status).toBe(201);
    expect(hold.body.order.status).toBe("awaiting_payment");
    const blocked = await request(app).post("/api/orders").set("Cookie", ownerCookie).send({
      markPaid: true,
      deliveryPreference: "pickup",
      paymentMethod: "check",
      lines: [{ sku: "JZ-169", pallets: 1 }],
      ship: { state: "CA", postal: "90603" },
    });
    expect(blocked.status).toBe(409);
    const cancelled = await request(app).post(`/api/orders/${hold.body.order.id}/cancel`).set("Cookie", ownerCookie).send({});
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe("cancelled");
    const again = await request(app).post(`/api/orders/${hold.body.order.id}/cancel`).set("Cookie", ownerCookie).send({});
    expect(again.status).toBe(409);
    const [stock] = await pool.query<RowDataPacket[]>(
      `SELECT SUM(cases_delta) AS cases FROM inventory_movements WHERE tenant_id = ? AND sku = 'JZ-169'`,
      [tenantId],
    );
    expect(Number(stock[0].cases)).toBe(125);
    const [moves] = await pool.query<RowDataPacket[]>(
      `SELECT movement_type, SUM(cases_delta) AS cases FROM inventory_movements WHERE order_id = ? GROUP BY movement_type`,
      [hold.body.order.id],
    );
    const byType = Object.fromEntries(moves.map((row) => [row.movement_type, Number(row.cases)]));
    expect(byType.reserve).toBe(-125);
    expect(byType.release).toBe(125);
  });
});
