import { chromium, type FullConfig } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { db, FIXTURE_FILE, plantOtp, purge, randomUUID, ROLES, STATE_DIR, OTP, type Fixture, type Role } from "./db";

export default async function globalSetup(config: FullConfig) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const stamp = `${Date.now().toString(36)}${process.env.E2E_PORT || 8080}`;
  const slug = `po-e2e-${stamp}`;
  const tenantId = randomUUID();
  const emails = Object.fromEntries(ROLES.map((r) => [r, `po-e2e-${stamp}-${r}@example.test`])) as Record<Role, string>;
  const userIds = Object.fromEntries(ROLES.map((r) => [r, randomUUID()])) as Record<Role, string>;

  const conn = await db();
  try {
    await purge(conn);
    await conn.query(
      `INSERT INTO tenants (id, slug, name, legal_name, email, phone, address_line1, city, state, postal_code,
        zelle_tag, warehouse_name, warehouse_email, ops_contact_name, ops_notify_email, next_invoice_number)
       VALUES (?, ?, 'E2E Tea', 'E2E Tea Inc', ?, '5625550100', '1 Dock', 'Whittier', 'CA', '90603', 'e2etea', 'Yard', ?, 'Ops', ?, 7000)`,
      [tenantId, slug, `ops-${stamp}@example.test`, `yard-${stamp}@example.test`, `opsn-${stamp}@example.test`],
    );
    for (const role of ROLES) {
      await conn.query(`INSERT INTO users (id, email, first_name, last_name, status) VALUES (?, ?, ?, 'E2E', 'active')`, [
        userIds[role], emails[role], role[0].toUpperCase() + role.slice(1),
      ]);
      await conn.query(`INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES (?, ?, ?)`, [tenantId, userIds[role], role]);
    }
    await conn.query(
      `INSERT INTO products (id, tenant_id, sku, name, size_label, invoice_label, bottles_per_case, cases_per_pallet, price_per_case_cents, reorder_cases)
       VALUES (?, ?, 'JZ-169', 'Original', '16.9 oz', 'Jaztea 12 / 16.9oz', 12, 125, 1800, 100),
              (?, ?, 'JZ-64', 'Original', '64 oz', 'Jaztea 6 / 64oz', 6, 100, 2400, 500)`,
      [randomUUID(), tenantId, randomUUID(), tenantId],
    );
    await conn.query(
      `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference)
       VALUES (?, 'JZ-169', 'receipt', 400, 'e2e seed'), (?, 'JZ-64', 'receipt', 50, 'e2e seed')`,
      [tenantId, tenantId],
    );
    await conn.query(
      `INSERT INTO subcontractors (tenant_id, name, pallet_capacity, rate_cents, status, service_states, zip_prefixes)
       VALUES (?, 'SoCal E2E Haul', 8, 12000, 'active', 'CA', '906,917')`,
      [tenantId],
    );
  } finally {
    await conn.end();
  }

  const fx: Fixture = { tenantId, slug, stamp, emails, userIds };
  fs.writeFileSync(FIXTURE_FILE, JSON.stringify(fx, null, 2));

  // Sign in each role through the real UI once and save the session.
  const baseURL = config.projects[0].use.baseURL!;
  const browser = await chromium.launch();
  for (const role of ROLES) {
    const page = await browser.newPage({ baseURL });
    await page.goto("/login");
    await page.locator("#email").fill(emails[role]);
    await page.locator('form button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector("#email"));
    if (!(await plantOtp(emails[role]))) throw new Error(`No OTP row for ${role}`);
    await page.keyboard.type(OTP);
    await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
    await page.context().storageState({ path: path.join(STATE_DIR, `${role}.json`) });
    await page.close();
  }
  await browser.close();
}
