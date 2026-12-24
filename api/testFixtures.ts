import { randomUUID } from "node:crypto";
import request from "supertest";
import type { RowDataPacket } from "mysql2/promise";
import { __testClearEmailDryRuns, __testGetEmailDryRuns, createServer, pool } from "./index";

export const app = createServer();

export async function sessionFor(email: string) {
  __testClearEmailDryRuns();
  const requested = await request(app).post("/api/auth/request-otp").send({ email });
  if (requested.status !== 200) throw new Error(`request-otp ${requested.status} for ${email}`);
  const code = __testGetEmailDryRuns().find((row) => row.to === email)?.html.match(/>(\d{6})</)?.[1];
  if (!code) throw new Error(`No sign-in code for ${email}`);
  const verified = await request(app).post("/api/auth/verify-otp").send({ email, code });
  if (verified.status !== 200) throw new Error(`verify-otp ${verified.status} for ${email}`);
  const raw = verified.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : [String(raw)];
  return list.map((item) => item.split(";")[0]).join("; ");
}

/**
 * One throwaway tenant per test file. Files run in parallel against the shared TiDB, so a file only
 * ever touches and removes its own tenant. The full sweep lives in testGlobalSetup.ts.
 */
export async function createTestTenant(area: string, options: { openingCases?: number } = {}) {
  const stamp = `${area}-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const slug = `po-${stamp}`;
  const tenantId = randomUUID();
  const ownerId = randomUUID();
  const salesId = randomUUID();
  const ownerEmail = `po-${stamp}-owner@example.test`;
  const salesEmail = `po-${stamp}-sales@example.test`;
  const openingCases = options.openingCases ?? 250;
  await pool.query(
    `INSERT INTO tenants (
      id, slug, name, legal_name, email, phone, address_line1, city, state, postal_code,
      zelle_tag, warehouse_name, warehouse_email, ops_contact_name, ops_notify_email, next_invoice_number
    ) VALUES (?, ?, 'Test Tea', 'Test Tea Inc', ?, '555', '1 Dock', 'Whittier', 'CA', '90603', 'testtea', 'Yard', ?, 'Ops', ?, 5000)`,
    [tenantId, slug, `ops@${stamp}.example.test`, `yard-${stamp}@example.test`, `ops-${stamp}@example.test`],
  );
  await pool.query(
    `INSERT INTO users (id, email, first_name, last_name, status) VALUES (?, ?, 'Owner', 'Test', 'active'), (?, ?, 'Sales', 'Test', 'active')`,
    [ownerId, ownerEmail, salesId, salesEmail],
  );
  await pool.query(
    `INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES (?, ?, 'owner'), (?, ?, 'sales')`,
    [tenantId, ownerId, tenantId, salesId],
  );
  await pool.query(
    `INSERT INTO products (
      id, tenant_id, sku, name, size_label, invoice_label, bottles_per_case, cases_per_pallet, price_per_case_cents, reorder_cases
    ) VALUES
    (?, ?, 'JZ-169', 'Original', '16.9 oz', 'Jaztea 12 / 16.9oz', 12, 125, 1800, 1000),
    (?, ?, 'JZ-64', 'Original', '64 oz', 'Jaztea 6 / 64oz', 6, 100, NULL, 500)`,
    [randomUUID(), tenantId, randomUUID(), tenantId],
  );
  if (openingCases) {
    await pool.query(
      `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference) VALUES (?, 'JZ-169', 'receipt', ?, 'seed')`,
      [tenantId, openingCases],
    );
  }
  await pool.query(
    `INSERT INTO subcontractors (tenant_id, name, pallet_capacity, rate_cents, status, service_states, zip_prefixes)
     VALUES (?, 'SoCal Test', 8, 12000, 'active', 'CA', '917')`,
    [tenantId],
  );
  const ownerCookie = await sessionFor(ownerEmail);

  /** Removes this file's rows only: other files are still running. */
  async function dispose() {
    await pool.query(`DELETE FROM tenants WHERE id = ?`, [tenantId]);
    await pool.query(`DELETE FROM otp_codes WHERE email IN (?, ?)`, [ownerEmail, salesEmail]);
    await pool.query(`DELETE FROM users WHERE id IN (?, ?)`, [ownerId, salesId]);
    await pool.end();
  }

  return { stamp, slug, tenantId, ownerEmail, salesEmail, ownerCookie, dispose };
}

export type TestTenant = Awaited<ReturnType<typeof createTestTenant>>;
