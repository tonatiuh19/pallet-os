import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "./index";
import { app } from "./testFixtures";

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

describe("demo events", () => {
  let demo: Awaited<ReturnType<typeof openDemo>>;
  const made: { tenantId: string; id: string }[] = [];

  beforeAll(async () => {
    demo = await openDemo();
    made.push(demo.user);
  });
  afterAll(async () => {
    for (const user of made) {
      await pool.query(`DELETE FROM tenants WHERE id = ? AND demo_expires_at IS NOT NULL`, [user.tenantId]);
      await pool.query(`DELETE FROM users WHERE id = ?`, [user.id]);
    }
    await pool.end();
  });

  it("plays a full cycle of events through the real order and stock code", async () => {
    const kinds: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      const res = await request(app).post("/api/demo/pulse").set("Cookie", demo.cookie);
      expect(res.status).toBe(200);
      kinds.push(res.body.event.kind);
    }
    expect(kinds).toEqual(["order", "message", "paid", "picked_up", "lead", "order", "delivered", "shipment"]);
    const [ledger] = await rows(`SELECT MIN(total) AS low FROM (SELECT SUM(cases_delta) AS total FROM inventory_movements WHERE tenant_id = ? GROUP BY sku) x`, [demo.user.tenantId]);
    expect(Number(ledger.low)).toBeGreaterThanOrEqual(0);
    const stock = await request(app).get("/api/inventory").set("Cookie", demo.cookie);
    expect(stock.body.products.find((item: any) => item.sku === "SV-TAM16").orderable).toBe(true);
  });

  it("answers a message the visitor sends", async () => {
    const desk = await request(app).get("/api/conversations").set("Cookie", demo.cookie);
    const thread = desk.body.threads.find((row: any) => row.channel === "sms");
    const sent = await request(app).post(`/api/conversations/${thread.id}/messages`).set("Cookie", demo.cookie).send({ body: "On our way", kind: "message" });
    expect(sent.status).toBeLessThan(300);
    const pulse = await request(app).post("/api/demo/pulse").set("Cookie", demo.cookie);
    expect(pulse.body.event).toMatchObject({ kind: "message", name: thread.contactName });
    const opened = await request(app).get(`/api/conversations/${thread.id}`).set("Cookie", demo.cookie);
    expect(opened.body.messages.at(-1).direction).toBe("in");
  });
});
