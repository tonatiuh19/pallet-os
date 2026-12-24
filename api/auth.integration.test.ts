import { createHash } from "node:crypto";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { __testClearEmailDryRuns, __testGetEmailDryRuns, pool } from "./index";
import { app, createTestTenant, type TestTenant } from "./testFixtures";

const JAZTEA = "11111111-1111-4111-8111-111111111111";

describe("jaztea opening books", () => {
  it("matches the October 20, 2026 inventory report and continues invoices at 1062", async () => {
    const [stock] = await pool.query<RowDataPacket[]>(
      `SELECT sku, SUM(cases_delta) AS cases FROM inventory_movements WHERE tenant_id = ? GROUP BY sku`,
      [JAZTEA],
    );
    const bySku = Object.fromEntries(stock.map((row) => [row.sku, Number(row.cases)]));
    expect(bySku["JZ-169"]).toBe(370);
    expect(bySku["JZ-64"]).toBe(178);
    const [tenant] = await pool.query<RowDataPacket[]>(`SELECT next_invoice_number FROM tenants WHERE slug = 'jaztea'`);
    expect(Number(tenant[0].next_invoice_number)).toBe(1062);
    const [invoice] = await pool.query<RowDataPacket[]>(
      `SELECT total_cents, paid_cents, status FROM invoices WHERE tenant_id = ? AND number = 1001`,
      [JAZTEA],
    );
    expect(Number(invoice[0].total_cents)).toBe(225000);
    expect(Number(invoice[0].paid_cents)).toBe(225000);
    const [outstanding] = await pool.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(invoiced_cents),0) AS cents FROM purchase_orders WHERE tenant_id = ? AND status = 'outstanding'`,
      [JAZTEA],
    );
    expect(Number(outstanding[0].cents)).toBe(6_345_000);
  });
});

describe("passwordless auth", () => {
  let tenant: TestTenant;
  let stamp = "";
  let ownerEmail = "";

  beforeAll(async () => {
    tenant = await createTestTenant("auth");
    ({ stamp, ownerEmail } = tenant);
  });

  afterAll(async () => {
    await tenant?.dispose();
  });

  it("does not email an unknown address and locks a code after five misses", async () => {
    __testClearEmailDryRuns();
    const missing = await request(app).post("/api/auth/request-otp").send({ email: `nobody-${stamp}@example.test` });
    expect(missing.body).toEqual({ ok: true });
    expect(__testGetEmailDryRuns().filter((row) => row.to.includes("nobody-"))).toHaveLength(0);
    __testClearEmailDryRuns();
    await request(app).post("/api/auth/request-otp").send({ email: ownerEmail });
    const code = __testGetEmailDryRuns().find((row) => row.to === ownerEmail)!.html.match(/>(\d{6})</)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    const statuses: string[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await request(app).post("/api/auth/verify-otp").send({ email: ownerEmail, code: wrong });
      statuses.push(res.body.error);
    }
    expect(statuses.slice(0, 4)).toEqual(["auth.invalidCode", "auth.invalidCode", "auth.invalidCode", "auth.invalidCode"]);
    expect(statuses[4]).toBe("auth.tooManyAttempts");
    const expired = await request(app).post("/api/auth/verify-otp").send({ email: ownerEmail, code });
    expect(expired.status).toBe(400);
  });

  it("keeps a 30 day server session, renews it near the end, and revokes it on sign-out", async () => {
    const anon = await request(app).get("/api/auth/me");
    expect(anon.status).toBe(401);
    __testClearEmailDryRuns();
    await request(app).post("/api/auth/request-otp").send({ email: ownerEmail });
    const code = __testGetEmailDryRuns().find((row) => row.to === ownerEmail)!.html.match(/>(\d{6})</)![1];
    const verified = await request(app).post("/api/auth/verify-otp").send({ email: ownerEmail, code });
    expect(verified.status).toBe(200);
    const header = ([] as string[]).concat(verified.headers["set-cookie"] || []).join(";");
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).toMatch(/Expires=/);
    const maxAge = Number(header.match(/Max-Age=(\d+)/)?.[1]);
    expect(maxAge).toBeGreaterThan(20 * 24 * 60 * 60);
    const pair = header.split(";")[0];
    const token = decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
    const hash = createHash("sha256").update(token).digest("hex");
    const me = await request(app).get("/api/auth/me").set("Cookie", pair);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(ownerEmail);
    expect(([] as string[]).concat(me.headers["set-cookie"] || []).join(";")).toMatch(/Max-Age=/);

    await pool.query(`UPDATE user_sessions SET expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 DAY) WHERE token_hash = ?`, [hash]);
    const slid = await request(app).get("/api/auth/me").set("Cookie", pair);
    expect(slid.status).toBe(200);
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT expires_at, is_active FROM user_sessions WHERE token_hash = ?`, [hash]);
    const expiresAt = new Date(`${String(rows[0].expires_at).replace(" ", "T")}Z`).getTime();
    expect(expiresAt).toBeGreaterThan(Date.now() + 20 * 24 * 60 * 60 * 1000);

    const forged = await request(app).get("/api/auth/me").set("Cookie", "pallet_session=not-a-session");
    expect(forged.status).toBe(401);
    const out = await request(app).post("/api/auth/logout").set("Cookie", pair);
    expect(out.status).toBe(200);
    expect(([] as string[]).concat(out.headers["set-cookie"] || []).join(";")).toMatch(/Max-Age=0/);
    const gone = await request(app).get("/api/auth/me").set("Cookie", pair);
    expect(gone.status).toBe(401);
    const [dead] = await pool.query<RowDataPacket[]>(`SELECT is_active FROM user_sessions WHERE token_hash = ?`, [hash]);
    expect(Number(dead[0].is_active)).toBe(0);
  });
});
