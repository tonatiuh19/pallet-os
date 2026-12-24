import { randomUUID } from "node:crypto";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "./index";
import { app, createTestTenant, type TestTenant } from "./testFixtures";

describe("profile and list filters", () => {
  let tenant: TestTenant;
  let stamp = "";
  let tenantId = "";
  let ownerEmail = "";
  let ownerCookie = "";

  beforeAll(async () => {
    tenant = await createTestTenant("lists");
    ({ stamp, tenantId, ownerEmail, ownerCookie } = tenant);
  });

  afterAll(async () => {
    await tenant?.dispose();
  });

  it("updates a profile, rejects a bad photo, and pages the customer grid", async () => {
    const anon = await request(app).patch("/api/me").send({ firstName: "A", lastName: "B", preferredLanguage: "en" });
    expect(anon.status).toBe(401);
    const badPhone = await request(app).patch("/api/me").set("Cookie", ownerCookie).send({
      firstName: "Owner",
      lastName: "Test",
      phone: "123",
      preferredLanguage: "es",
    });
    expect(badPhone.status).toBe(400);
    expect(badPhone.body.error).toBe("validation.phone");
    const saved = await request(app).patch("/api/me").set("Cookie", ownerCookie).send({
      firstName: "Ada",
      lastName: "Floor",
      phone: "2135550199",
      preferredLanguage: "es",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.user.firstName).toBe("Ada");
    expect(saved.body.user.lastName).toBe("Floor");
    expect(saved.body.user.preferredLanguage).toBe("es");
    expect(saved.body.user.email).toBe(ownerEmail);
    const badImage = await request(app).post("/api/me/avatar").set("Cookie", ownerCookie).send({ image: "nope" });
    expect(badImage.status).toBe(400);
    const previous = process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCfAA//2Q==";
    const missing = await request(app).post("/api/me/avatar").set("Cookie", ownerCookie).send({ image: jpeg });
    if (previous) process.env.BLOB_READ_WRITE_TOKEN = previous;
    expect(missing.status).toBe(503);
    const page = await request(app).get("/api/customers?kind=account&limit=1&sort=name&dir=asc").set("Cookie", ownerCookie);
    expect(page.status).toBe(200);
    expect(page.body.page.limit).toBe(1);
    expect(page.body.page.totalPages).toBeGreaterThanOrEqual(1);
    expect(page.body.customers.length).toBeLessThanOrEqual(1);
  });

  it("filters every list on the server and clears a profile photo without blob", async () => {
    for (const path of ["/api/orders", "/api/customers", "/api/invoices", "/api/shipments", "/api/purchases", "/api/subcontractors", "/api/inbox"]) {
      const anon = await request(app).get(path);
      expect(anon.status).toBe(401);
    }

    const language = await request(app).patch("/api/me").set("Cookie", ownerCookie).send({ preferredLanguage: "en" });
    expect(language.status).toBe(200);
    expect(language.body.user.preferredLanguage).toBe("en");
    expect(language.body.user.email).toBe(ownerEmail);
    expect(language.body.user.firstName).toBeTruthy();
    const badLanguage = await request(app).patch("/api/me").set("Cookie", ownerCookie).send({ preferredLanguage: "fr" });
    expect(badLanguage.status).toBe(400);
    expect(badLanguage.body.error).toBe("validation.language");
    const cleared = await request(app).patch("/api/me").set("Cookie", ownerCookie).send({
      firstName: "Ada",
      lastName: "Floor",
      phone: "",
      preferredLanguage: "en",
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.user.phone).toBeFalsy();
    const me = await request(app).get("/api/auth/me").set("Cookie", ownerCookie);
    expect(me.status).toBe(200);
    expect(me.body.user.preferredLanguage).toBe("en");

    const anonPhoto = await request(app).delete("/api/me/avatar");
    expect(anonPhoto.status).toBe(401);
    await pool.query(`UPDATE users SET avatar_url = ? WHERE email = ?`, ["https://example.test/avatar.jpg", ownerEmail]);
    const removed = await request(app).delete("/api/me/avatar").set("Cookie", ownerCookie);
    expect(removed.status).toBe(200);
    expect(removed.body.user.avatarUrl).toBeFalsy();
    const again = await request(app).delete("/api/me/avatar").set("Cookie", ownerCookie);
    expect(again.status).toBe(200);
    expect(again.body.user.avatarUrl).toBeFalsy();

    const accountId = randomUUID();
    const leadId = randomUUID();
    const literalId = randomUUID();
    const decoyId = randomUUID();
    await pool.query(
      `INSERT INTO customers (id, tenant_id, kind, lead_status, name, company, email) VALUES
       (?, ?, 'account', NULL, 'Dock Buyer', 'Dock Co', ?),
       (?, ?, 'lead', 'lost', 'Lost Lead', 'Gone Co', ?),
       (?, ?, 'account', NULL, 'A_B Yard', NULL, NULL),
       (?, ?, 'account', NULL, 'AXB Yard', NULL, NULL)`,
      [accountId, tenantId, `dock-${stamp}@example.test`, leadId, tenantId, `lost-${stamp}@example.test`, literalId, tenantId, decoyId, tenantId],
    );
    const found = await request(app).get("/api/customers?kind=account&q=Dock%20Buyer&sort=name&dir=asc").set("Cookie", ownerCookie);
    expect(found.status).toBe(200);
    expect(found.body.customers.map((row: { name: string }) => row.name)).toEqual(["Dock Buyer"]);
    const leads = await request(app).get("/api/customers?kind=lead&status=lost").set("Cookie", ownerCookie);
    expect(leads.body.customers.map((row: { name: string }) => row.name)).toEqual(["Lost Lead"]);
    const accounts = await request(app).get("/api/customers?kind=account&q=Lost").set("Cookie", ownerCookie);
    expect(accounts.body.customers).toHaveLength(0);
    const literal = await request(app).get("/api/customers?kind=account&q=" + encodeURIComponent("A_B")).set("Cookie", ownerCookie);
    expect(literal.body.customers.map((row: { name: string }) => row.name)).toEqual(["A_B Yard"]);
    const wildcard = await request(app).get("/api/customers?kind=account&q=" + encodeURIComponent("%")).set("Cookie", ownerCookie);
    expect(wildcard.body.page.total).toBe(0);
    const badSort = await request(app).get("/api/customers?kind=account&sort=id;drop&dir=asc&limit=5").set("Cookie", ownerCookie);
    expect(badSort.status).toBe(200);
    expect(badSort.body.page.limit).toBe(5);

    const before = await request(app).get("/api/orders?limit=1").set("Cookie", ownerCookie);
    const [openSql] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM orders WHERE tenant_id = ? AND status NOT IN ('delivered','cancelled')`,
      [tenantId],
    );
    expect(before.body.open).toBe(Number(openSql[0].total));
    const openRef = `PO${stamp}`.slice(0, 28) + "A";
    const doneRef = `PO${stamp}`.slice(0, 28) + "B";
    await pool.query(
      `INSERT INTO orders (tenant_id, customer_id, public_ref, status, delivery_preference, payment_method, payment_status, total_cents, ship_name)
       VALUES (?, ?, ?, 'awaiting_payment', 'pickup', 'zelle', 'unpaid', 1800, 'Dock Buyer'),
              (?, NULL, ?, 'delivered', 'pickup', 'check', 'paid', 900, 'Done')`,
      [tenantId, accountId, openRef, tenantId, doneRef],
    );
    const searched = await request(app).get(`/api/orders?q=${encodeURIComponent(openRef)}&sort=not_a_column`).set("Cookie", ownerCookie);
    expect(searched.status).toBe(200);
    expect(searched.body.orders.map((row: { publicRef: string }) => row.publicRef)).toEqual([openRef]);
    expect(searched.body.open).toBe(Number(openSql[0].total) + 1);
    const delivered = await request(app).get("/api/orders?status=delivered&limit=100").set("Cookie", ownerCookie);
    expect(delivered.body.orders.every((row: { status: string }) => row.status === "delivered")).toBe(true);
    expect(delivered.body.orders.some((row: { publicRef: string }) => row.publicRef === doneRef)).toBe(true);
    expect(delivered.body.orders.some((row: { publicRef: string }) => row.publicRef === openRef)).toBe(false);
    const ignored = await request(app).get("/api/orders?status=nope&limit=1").set("Cookie", ownerCookie);
    expect(ignored.body.page.total).toBeGreaterThan(delivered.body.page.total);

    await pool.query(
      `INSERT INTO invoices (tenant_id, number, status, source, issue_on, total_cents, paid_cents, bill_name)
       VALUES (?, 9101, 'paid', 'import', '2026-01-01', 100, 100, 'Dock Buyer'),
              (?, 9102, 'void', 'import', '2026-01-02', 50, 0, 'Voided Yard')`,
      [tenantId, tenantId],
    );
    const voids = await request(app).get("/api/invoices?status=void&q=Voided").set("Cookie", ownerCookie);
    expect(voids.body.invoices.map((row: { number: number }) => row.number)).toEqual([9102]);
    const paidOnly = await request(app).get("/api/invoices?status=paid&q=Dock").set("Cookie", ownerCookie);
    expect(paidOnly.body.invoices.map((row: { number: number }) => row.number)).toContain(9101);
    expect(paidOnly.body.invoices.some((row: { number: number }) => row.number === 9102)).toBe(false);

    await pool.query(
      `INSERT INTO inbound_shipments (tenant_id, series, vendor, received_on) VALUES (?, ?, 'Dock Vendor', '2026-02-01')`,
      [tenantId, `S${stamp}`.slice(0, 32)],
    );
    const ships = await request(app).get("/api/shipments?q=Dock%20Vendor&sort=vendor&dir=asc").set("Cookie", ownerCookie);
    expect(ships.body.shipments.some((row: { vendor: string }) => row.vendor === "Dock Vendor")).toBe(true);

    await pool.query(
      `INSERT INTO purchase_orders (tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, status) VALUES
       (?, ?, 'Paid Mill', 'Desk', 5000, 5000, 'paid'),
       (?, ?, 'Open Mill', 'Desk', 8000, 0, 'outstanding')`,
      [tenantId, `P${stamp}`.slice(0, 30) + "A", tenantId, `P${stamp}`.slice(0, 30) + "B"],
    );
    const paidPurchases = await request(app).get("/api/purchases?status=paid&limit=100").set("Cookie", ownerCookie);
    expect(paidPurchases.body.purchases.every((row: { status: string }) => row.status === "paid")).toBe(true);
    expect(paidPurchases.body.page.total).toBe(1);
    expect(paidPurchases.body.summary).toEqual({ invoicedCents: 13000, paidCents: 5000, outstandingCents: 8000 });

    await pool.query(
      `INSERT INTO subcontractors (tenant_id, name, pallet_capacity, rate_cents, status, service_states, zip_prefixes)
       VALUES (?, 'Paused Crew', 2, 1000, 'paused', 'CA', '900')`,
      [tenantId],
    );
    const paused = await request(app).get("/api/subcontractors?status=paused&q=Paused").set("Cookie", ownerCookie);
    expect(paused.body.subcontractors.map((row: { name: string }) => row.name)).toEqual(["Paused Crew"]);
    const anyStatus = await request(app).get("/api/subcontractors?status=nope").set("Cookie", ownerCookie);
    expect(anyStatus.body.page.total).toBeGreaterThan(paused.body.page.total);

    await pool.query(
      `INSERT INTO inbox_threads (tenant_id, channel, contact_name, status) VALUES
       (?, 'whatsapp', 'Dock Thread', 'open'),
       (?, 'website', 'Closed Thread', 'closed')`,
      [tenantId, tenantId],
    );
    const closed = await request(app).get("/api/inbox?status=closed&q=Closed").set("Cookie", ownerCookie);
    expect(closed.body.threads.map((row: { contactName: string }) => row.contactName)).toEqual(["Closed Thread"]);
    const openThreads = await request(app).get("/api/inbox?status=open&q=Dock").set("Cookie", ownerCookie);
    expect(openThreads.body.threads.map((row: { contactName: string }) => row.contactName)).toEqual(["Dock Thread"]);
  });
});
