import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import mysql from "mysql2/promise";
import fs from "node:fs";
import path from "node:path";

export const STATE_DIR = path.resolve(`e2e/.state/${process.env.E2E_PORT || 8080}`);
export const FIXTURE_FILE = path.join(STATE_DIR, "fixture.json");
export const OTP = "246810";
export const ROLES = ["owner", "admin", "warehouse", "sales"] as const;
export type Role = (typeof ROLES)[number];

export type Fixture = { tenantId: string; slug: string; stamp: string; emails: Record<Role, string>; userIds: Record<Role, string> };

export function db() {
  return mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" },
    dateStrings: true,
  });
}

export function fixture(): Fixture {
  return JSON.parse(fs.readFileSync(FIXTURE_FILE, "utf8"));
}

/** Replaces the live OTP for an email with a known code, so the UI can type it. */
export async function plantOtp(email: string, code = OTP) {
  const conn = await db();
  try {
    const hash = createHash("sha256").update(code).digest("hex");
    const [res] = await conn.query<mysql.ResultSetHeader>(
      `UPDATE otp_codes SET code_hash = ? WHERE email = ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`,
      [hash, email],
    );
    return res.affectedRows;
  } finally {
    await conn.end();
  }
}

export async function query<T = mysql.RowDataPacket[]>(sql: string, params: unknown[] = []): Promise<T> {
  const conn = await db();
  try {
    const [rows] = await conn.query(sql, params);
    return rows as T;
  } finally {
    await conn.end();
  }
}

/** Removes one run's fixture, or every e2e fixture older than 6 hours when stamp is omitted. */
export async function purge(conn: mysql.Connection, stamp?: string) {
  const prefixes = stamp
    ? [`po-e2e-${stamp}`]
    : ((await conn.query<mysql.RowDataPacket[]>(`SELECT slug FROM tenants WHERE slug LIKE 'po-e2e-%' AND created_at < UTC_TIMESTAMP() - INTERVAL 6 HOUR`))[0]).map((r) => String(r.slug));
  for (const p of prefixes) {
    await conn.query(`DELETE FROM tenants WHERE slug = ?`, [p]);
    await conn.query(`DELETE FROM otp_codes WHERE email LIKE ?`, [`${p}-%@example.test`]);
    await conn.query(`DELETE FROM users WHERE email LIKE ?`, [`${p}-%@example.test`]);
  }
}

export { randomUUID };
