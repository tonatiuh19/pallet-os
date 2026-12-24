import type { RowDataPacket } from "mysql2/promise";
import { pool } from "./index";

/** Removes Vitest rows. Only `po-*` tenant slugs and @example.com / @example.test users. */
export async function purgeTestLeftovers() {
  const tenants = (await pool.query<RowDataPacket[]>(`SELECT id, slug FROM tenants WHERE slug LIKE 'po-%'`))[0];
  if (tenants.length) {
    await pool.query(`DELETE FROM tenants WHERE slug LIKE 'po-%'`);
  }
  await pool.query(`DELETE FROM otp_codes WHERE email LIKE '%@example.test' OR email LIKE '%@example.com'`);
  await pool.query(`DELETE FROM users WHERE email LIKE '%@example.test' OR email LIKE '%@example.com'`);
  return { tenants: tenants.map((row) => String(row.slug)) };
}
