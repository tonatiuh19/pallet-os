import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __testClearEmailDryRuns, __testGetEmailDryRuns, pool } from "./index";
import { app, createTestTenant } from "./testFixtures";

type Tenant = Awaited<ReturnType<typeof createTestTenant>>;

function cookieOf(res: request.Response) {
  const raw = res.headers["set-cookie"] as unknown as string[];
  return raw.map((item) => item.split(";")[0]).join("; ");
}

async function openDemo(language: "en" | "es" = "en") {
  const res = await request(app).post("/api/auth/demo").send({ language });
  expect(res.status).toBe(201);
  return { user: res.body.user, cookie: cookieOf(res) };
}

const rows = async (sql: string, params: unknown[]) => (await pool.query<RowDataPacket[]>(sql, params))[0];

describe("demo desk", () => {
  let tenant: Tenant;
  let demo: Awaited<ReturnType<typeof openDemo>>;
  const made: { tenantId: string; id: string }[] = [];

  beforeAll(async () => {
    [tenant, demo] = await Promise.all([createTestTenant("demo"), openDemo()]);
    made.push(demo.user);
  });
  afterAll(async () => {
    for (const user of made) {
      await pool.query(`DELETE FROM tenants WHERE id = ? AND demo_expires_at IS NOT NULL`, [user.tenantId]);
      await pool.query(`DELETE FROM users WHERE id = ?`, [user.id]);
    }
    await tenant.dispose();
  });

  it("opens a signed-in owner desk that expires in a day", () => {
    expect(demo.user.role).toBe("owner");
    expect(demo.user.superAdmin).toBe(false);
    const hours = (new Date(demo.user.demo.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.5);
    expect(hours).toBeLessThan(24.1);
  });

  it("fills every page with records whose numbers agree", async () => {
    const get = (path: string) => request(app).get(path).set("Cookie", demo.cookie);
    const [stock, orders, customers, leads, invoices, shipments, purchases, subs, desk, contacts, templates] = await Promise.all([
      get("/api/inventory"), get("/api/orders?limit=100"), get("/api/customers?kind=account"), get("/api/customers?kind=lead"), get("/api/invoices?limit=100"),
      get("/api/shipments"), get("/api/purchases"), get("/api/subcontractors"), get("/api/conversations"), get("/api/contacts"), get("/api/templates"),
    ]);
    const by = Object.fromEntries(stock.body.products.map((item: any) => [item.sku, item]));
    expect(by["SV-HIB16"].casesOnHand).toBe(1240);
    expect(by["SV-HOR64"].belowReorder).toBe(true);
    expect(by["SV-TAM16"].orderable).toBe(false);
    expect(new Set(orders.body.orders.map((row: any) => row.status))).toEqual(new Set(["awaiting_payment", "paid", "assigned", "picked_up", "delivered", "cancelled"]));
    for (const row of orders.body.orders) {
      expect(row.lines.reduce((sum: number, line: any) => sum + line.lineTotalCents, 0)).toBe(row.totalCents);
      if (row.paymentStatus === "paid") expect(row.invoiceNumber).toBeGreaterThan(2000);
      if (row.status === "assigned") expect(row.subcontractorName).toBeTruthy();
    }
    const top = Math.max(...invoices.body.invoices.map((row: any) => row.number));
    expect(stock.body.nextInvoiceNumber).toBe(top + 1);
    for (const [res, key] of [[customers, "customers"], [leads, "customers"], [shipments, "shipments"], [purchases, "purchases"], [subs, "subcontractors"], [desk, "threads"], [contacts, "contacts"], [templates, "templates"]] as const) {
      expect(res.status).toBe(200);
      expect(res.body[key].length, key).toBeGreaterThan(2);
    }
    expect(desk.body.unread).toBe(4);
  });

  it("blocks invites, uploads and sign-in codes, and only simulates the shop email", async () => {
    const invite = await request(app).post("/api/team").set("Cookie", demo.cookie).send({ firstName: "A", lastName: "B", email: "real-person@example.test", role: "sales" });
    expect(invite.status).toBe(403);
    expect(invite.body.error).toBe("demo.unavailable");
    expect(await rows(`SELECT id FROM users WHERE email = 'real-person@example.test'`, [])).toHaveLength(0);
    const image = `data:image/png;base64,${Buffer.from("fake").toString("base64")}`;
    const avatar = await request(app).post("/api/me/avatar").set("Cookie", demo.cookie).send({ image });
    expect(avatar.body.error).toBe("demo.unavailable");
    const phone = await request(app).get("/api/conversations").set("Cookie", demo.cookie);
    expect(phone.body.lineConfigured).toBe(false);
    __testClearEmailDryRuns();
    expect((await request(app).post("/api/auth/request-otp").send({ email: demo.user.email })).status).toBe(200);
    expect(__testGetEmailDryRuns()).toHaveLength(0);

    const checkout = await request(app).post(`/api/public/${demo.user.tenantSlug}/checkout`).send({
      contact: { name: "Lead", email: "lead@example.test" },
      ship: { name: "Lead", line1: "1 Main", city: "Fresno", state: "CA", postal: "93701" },
      deliveryPreference: "delivery",
      paymentMethod: "zelle",
      lines: [{ sku: "SV-HIB16", pallets: 1 }],
    });
    expect(checkout.status).toBe(201);
    const notes = await rows(`SELECT status FROM notifications WHERE tenant_id = ?`, [demo.user.tenantId]);
    expect(notes.length).toBeGreaterThan(0);
    expect(new Set(notes.map((row) => row.status))).toEqual(new Set(["dry_run"]));
  });

  it("keeps real tenants out: no pulse, and no session swap", async () => {
    expect((await request(app).post("/api/demo/pulse").set("Cookie", tenant.ownerCookie)).status).toBe(403);
    expect((await request(app).post("/api/demo/pulse")).status).toBe(401);
    const swap = await request(app).post("/api/auth/demo").set("Cookie", tenant.ownerCookie).send({});
    expect(swap.status).toBe(409);
    expect(swap.body.error).toBe("demo.signedIn");
    const again = await request(app).post("/api/auth/demo").set("Cookie", demo.cookie).send({});
    expect(again.body.user.tenantId).toBe(demo.user.tenantId);
    const me = await request(app).get("/api/auth/me").set("Cookie", tenant.ownerCookie);
    expect(me.body.user.demo).toBeNull();
  });

  it("gives each visitor a separate desk, ends it on sign-out, and purges only expired demos", async () => {
    const other = await openDemo("es");
    made.push(other.user);
    expect(other.user.tenantId).not.toBe(demo.user.tenantId);
    const stock = await request(app).get("/api/inventory").set("Cookie", other.cookie);
    expect(stock.body.products.map((item: any) => item.name)).toContain("Agua de manantial");
    const foreign = await request(app).get(`/api/orders?limit=1`).set("Cookie", demo.cookie);
    expect((await request(app).post(`/api/orders/${foreign.body.orders[0].id}/pay`).set("Cookie", other.cookie).send({ paymentMethod: "zelle" })).status).toBe(404);

    expect((await request(app).post("/api/auth/logout").set("Cookie", other.cookie)).status).toBe(200);
    expect((await request(app).get("/api/inventory").set("Cookie", other.cookie)).status).toBe(401);
    await pool.query(`UPDATE tenants SET demo_expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = ?`, [other.user.tenantId]);
    expect((await request(app).get(`/api/public/${other.user.tenantSlug}/catalog`)).status).toBe(404);

    const third = await openDemo();
    made.push(third.user);
    const left = await rows(`SELECT id FROM tenants WHERE id IN (?)`, [[other.user.tenantId, demo.user.tenantId, tenant.tenantId]]);
    expect(left.map((row) => row.id).sort()).toEqual([demo.user.tenantId, tenant.tenantId].sort());
    expect(await rows(`SELECT id FROM users WHERE id = ?`, [other.user.id])).toHaveLength(0);
  });
});
