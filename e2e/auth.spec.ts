import { request as pwRequest, type APIRequestContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { test, expect, asRole } from "./helpers";
import { fixture, plantOtp, query, randomUUID, OTP, ROLES, type Role } from "./db";

const PORT = Number(process.env.E2E_PORT || 8080);
const BASE = `http://localhost:${PORT}`;
const fx = fixture();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// Second tenant owned by this spec, cleaned up in afterAll.
const xStamp = `${Date.now().toString(36)}${PORT}ax`;
const xSlug = `po-e2e-${xStamp}`;
const xTenantId = randomUUID();
const xOwnerId = randomUUID();
const xOwnerEmail = `${xSlug}-owner@example.test`;
const xDisabledId = randomUUID();
const xDisabledEmail = `${xSlug}-disabled@example.test`;
const unknownEmail = `${xSlug}-nobody@example.test`;

/** request-otp refuses a resend while the last unconsumed code is under 60s old; age it so each step starts clean. */
async function ageOtps(email: string) {
  await query(`UPDATE otp_codes SET created_at = created_at - INTERVAL 2 MINUTE WHERE email = ? AND consumed_at IS NULL`, [email]);
}

async function apiLogin(email: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  await ageOtps(email);
  expect((await ctx.post("/api/auth/request-otp", { data: { email } })).status()).toBe(200);
  expect(await plantOtp(email)).toBe(1);
  const res = await ctx.post("/api/auth/verify-otp", { data: { email, code: OTP } });
  expect(res.status(), await res.text()).toBe(200);
  return ctx;
}

async function roleCtx(role: Role) {
  return pwRequest.newContext({ baseURL: BASE, storageState: asRole(role).storageState });
}

async function uiRequestCode(page: Page, email: string) {
  await ageOtps(email);
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator('form button[type="submit"]').click();
  await expect(page.locator("#email")).toHaveCount(0);
}

async function latestOtp(email: string) {
  const rows = await query<any[]>(`SELECT * FROM otp_codes WHERE email = ? ORDER BY id DESC LIMIT 1`, [email]);
  return rows[0];
}

test.beforeAll(async () => {
  await query(
    `INSERT INTO tenants (id, slug, name, legal_name, email, phone, address_line1, city, state, postal_code, zelle_tag, warehouse_name, warehouse_email, ops_contact_name, ops_notify_email, next_invoice_number)
     VALUES (?, ?, 'Other Tea', 'Other Tea Inc', ?, '5625550199', '2 Dock', 'Whittier', 'CA', '90603', 'other', 'Yard', ?, 'Ops', ?, 9000)`,
    [xTenantId, xSlug, `${xSlug}-t@example.test`, `${xSlug}-w@example.test`, `${xSlug}-o@example.test`],
  );
  await query(`INSERT INTO users (id, email, first_name, last_name, status) VALUES (?, ?, 'Xo', 'E2E', 'active'), (?, ?, 'Xd', 'E2E', 'active')`, [
    xOwnerId, xOwnerEmail, xDisabledId, xDisabledEmail,
  ]);
  await query(`INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES (?, ?, 'owner', 'active'), (?, ?, 'sales', 'disabled')`, [
    xTenantId, xOwnerId, xTenantId, xDisabledId,
  ]);
});

test.afterAll(async () => {
  await query(`DELETE FROM tenant_memberships WHERE tenant_id = ?`, [xTenantId]);
  await query(`DELETE FROM tenants WHERE id = ?`, [xTenantId]);
  await query(`DELETE FROM otp_codes WHERE email LIKE ?`, [`${xSlug}-%@example.test`]);
  await query(`DELETE FROM users WHERE email LIKE ?`, [`${xSlug}-%@example.test`]);
});

/* ------------------------------------------------------------------ login */

test.beforeEach(async () => {
  for (const email of [...Object.values(fx.emails), xOwnerEmail]) await ageOtps(email);
});

test.describe("login", () => {
  test("happy path lands on dashboard and /auth/me reports the role", async ({ page }) => {
    await uiRequestCode(page, fx.emails.sales);
    await plantOtp(fx.emails.sales);
    await page.keyboard.type(OTP);
    await page.waitForURL(/\/dashboard/);
    const me = await (await page.request.get("/api/auth/me")).json();
    expect(me.user).toMatchObject({ email: fx.emails.sales, role: "sales", tenantId: fx.tenantId });
    const cookie = (await page.context().cookies()).find((c) => c.name === "pallet_session");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");
  });

  test("invalid email is rejected client- and server-side", async ({ page }) => {
    await page.goto("/login");
    await page.locator("#email").fill("not-an-email");
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator("#email")).toBeVisible();
    const res = await page.request.post("/api/auth/request-otp", { data: { email: "not-an-email" } });
    expect(res.status()).toBe(400);
  });

  test("unknown and disabled emails get the same response as a real one (no enumeration)", async ({ request }) => {
    const bodies = [];
    for (const email of [fx.emails.warehouse, unknownEmail, xDisabledEmail]) {
      const res = await request.post("/api/auth/request-otp", { data: { email } });
      bodies.push({ status: res.status(), body: await res.json() });
    }
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    // ...and no code is ever stored for them, so verify fails generically.
    for (const email of [unknownEmail, xDisabledEmail]) {
      expect(await latestOtp(email)).toBeUndefined();
      const v = await request.post("/api/auth/verify-otp", { data: { email, code: OTP } });
      expect(v.status()).toBe(400);
      expect((await v.json()).error).toBe("auth.invalidCode");
    }
  });

  test("unknown email still advances the UI to the code step", async ({ page }) => {
    await uiRequestCode(page, unknownEmail);
    await expect(page.getByText(unknownEmail)).toBeVisible();
  });

  test("wrong code shows an error and keeps the user on /login", async ({ page }) => {
    await uiRequestCode(page, fx.emails.warehouse);
    await plantOtp(fx.emails.warehouse);
    await page.keyboard.type("111111");
    await expect(page.getByText("That code is not valid.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("5 wrong tries lock the code; the correct code then fails", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    await plantOtp(email);
    const errors: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await request.post("/api/auth/verify-otp", { data: { email, code: "000000" } });
      expect(r.status()).toBe(400);
      errors.push((await r.json()).error);
    }
    expect(errors.slice(0, 4).every((e) => e === "auth.invalidCode")).toBe(true);
    expect(errors[4]).toBe("auth.tooManyAttempts");
    const ok = await request.post("/api/auth/verify-otp", { data: { email, code: OTP } });
    expect(ok.status()).toBe(400);
    expect((await latestOtp(email)).consumed_at).not.toBeNull();
  });

  test("lockout message shows in the UI on the 5th wrong try", async ({ page }) => {
    await uiRequestCode(page, fx.emails.warehouse);
    await plantOtp(fx.emails.warehouse);
    for (let i = 0; i < 5; i++) {
      await page.keyboard.type("999999");
      await expect(page.locator("form button[type=submit]")).toBeEnabled();
      await page.locator("form input").first().focus();
    }
    await expect(page.getByText("Too many tries. Request a new code.")).toBeVisible();
  });

  test("expired code is rejected", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    await plantOtp(email);
    await query(`UPDATE otp_codes SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE id = ?`, [(await latestOtp(email)).id]);
    const r = await request.post("/api/auth/verify-otp", { data: { email, code: OTP } });
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toBe("auth.invalidCode");
  });

  test("a code cannot be reused", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    await plantOtp(email);
    expect((await request.post("/api/auth/verify-otp", { data: { email, code: OTP } })).status()).toBe(200);
    const again = await request.post("/api/auth/verify-otp", { data: { email, code: OTP } });
    expect(again.status()).toBe(400);
  });

  test("requesting a new code invalidates the previous one", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    await plantOtp(email, "135790");
    await ageOtps(email);
    await request.post("/api/auth/request-otp", { data: { email } });
    const r = await request.post("/api/auth/verify-otp", { data: { email, code: "135790" } });
    expect(r.status()).toBe(400);
  });

  test("resend button is disabled with a countdown", async ({ page }) => {
    await uiRequestCode(page, fx.emails.warehouse);
    await expect(page.locator('button[data-action="resend"]')).toBeDisabled();
    await expect(page.getByText(/A new code can be sent in 4:5\d|5:00/)).toBeVisible();
  });

  test("server enforces the resend wait", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    const before = (await latestOtp(email)).id;
    await request.post("/api/auth/request-otp", { data: { email } });
    expect((await latestOtp(email)).id, "no new code within the wait window").toBe(before);
  });

  test("malformed code is rejected without touching attempts", async ({ request }) => {
    const email = fx.emails.warehouse;
    await request.post("/api/auth/request-otp", { data: { email } });
    for (const code of ["12345", "abcdef", "1234567", ""]) {
      expect((await request.post("/api/auth/verify-otp", { data: { email, code } })).status()).toBe(400);
    }
    expect(Number((await latestOtp(email)).attempts)).toBe(0);
  });
});

/* ---------------------------------------------------------------- session */

test.describe("session", () => {
  test("deep link while signed out redirects to /login", async ({ page }) => {
    for (const p of ["/dashboard", "/settings", "/orders", "/conversations"]) {
      await page.goto(p);
      await page.waitForURL(/\/login/);
    }
  });

  test("signed-out API calls are 401", async ({ request }) => {
    for (const p of ["/api/auth/me", "/api/orders", "/api/settings", "/api/customers"]) {
      expect((await request.get(p)).status(), p).toBe(401);
    }
  });

  test.describe("signed in", () => {
    test.use(asRole("admin"));
    test("/login while signed in goes to /dashboard", async ({ page }) => {
      await page.goto("/login");
      await page.waitForURL(/\/dashboard/);
    });
  });

  test("logout clears the session server-side and protected routes redirect", async ({ page, context }) => {
    await uiRequestCode(page, fx.emails.sales);
    await plantOtp(fx.emails.sales);
    await page.keyboard.type(OTP);
    await page.waitForURL(/\/dashboard/);
    const token = (await context.cookies()).find((c) => c.name === "pallet_session")!.value;
    await page.getByRole("button", { name: "Sign out" }).first().click();
    await page.waitForURL(/\/login/);
    expect((await context.cookies()).find((c) => c.name === "pallet_session")?.value || "").toBe("");
    const [row] = await query<any[]>(`SELECT is_active FROM user_sessions WHERE token_hash = ?`, [sha(decodeURIComponent(token))]);
    expect(Number(row.is_active)).toBe(0);
    await page.goto("/orders");
    await page.waitForURL(/\/login/);
    // replaying the old token is refused
    const replay = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { cookie: `pallet_session=${token}` } });
    expect((await replay.get("/api/auth/me")).status()).toBe(401);
    await replay.dispose();
  });

  test("tampered, forged and garbage cookies are 401", async () => {
    const forgedJwt =
      Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url") + "." +
      Buffer.from(JSON.stringify({ sub: fx.userIds.owner, tenantId: fx.tenantId })).toString("base64url") + ".AAAA";
    const noneJwt =
      Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url") + "." +
      Buffer.from(JSON.stringify({ sub: fx.userIds.owner, tenantId: fx.tenantId })).toString("base64url") + ".";
    for (const tok of ["deadbeef", "a".repeat(64), forgedJwt, noneJwt]) {
      const ctx = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { cookie: `pallet_session=${tok}` } });
      const r = await ctx.get("/api/auth/me");
      expect(r.status(), tok).toBe(401);
      expect((await ctx.get("/api/orders")).status()).toBe(401);
      await ctx.dispose();
    }
    const bearer = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { authorization: `Bearer ${forgedJwt}` } });
    expect((await bearer.get("/api/orders")).status()).toBe(401);
    await bearer.dispose();
  });

  test("cookie with malformed percent-encoding is 401, not 500", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { cookie: "pallet_session=%zz" } });
    const r = await ctx.get("/api/auth/me");
    await ctx.dispose();
    expect(r.status()).toBe(401);
  });

  test("tampered cookie in the browser redirects to /login", async ({ page, context }) => {
    await context.addCookies([{ name: "pallet_session", value: "f".repeat(64), url: BASE }]);
    await page.goto("/dashboard");
    await page.waitForURL(/\/login/);
  });

  test("expired session is refused and the UI redirects", async ({ page, context }) => {
    const ctx = await apiLogin(fx.emails.sales);
    const token = (await ctx.storageState()).cookies.find((c) => c.name === "pallet_session")!.value;
    await ctx.dispose();
    await query(`UPDATE user_sessions SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE token_hash = ?`, [sha(decodeURIComponent(token))]);
    await context.addCookies([{ name: "pallet_session", value: token, url: BASE }]);
    expect((await page.request.get("/api/orders")).status()).toBe(401);
    await page.goto("/dashboard");
    await page.waitForURL(/\/login/);
  });

  test("disabled user mid-session loses access", async ({ page, context }) => {
    const ctx = await apiLogin(fx.emails.warehouse);
    await context.addCookies((await ctx.storageState()).cookies);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);
    try {
      await query(`UPDATE users SET status = 'disabled' WHERE id = ?`, [fx.userIds.warehouse]);
      expect((await ctx.get("/api/orders")).status()).toBe(401);
      await page.goto("/orders");
      await page.waitForURL(/\/login/);
    } finally {
      await query(`UPDATE users SET status = 'active' WHERE id = ?`, [fx.userIds.warehouse]);
      await ctx.dispose();
    }
  });

  test("suspended membership mid-session loses access", async ({ page, context }) => {
    const ctx = await apiLogin(fx.emails.warehouse);
    await context.addCookies((await ctx.storageState()).cookies);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/dashboard/);
    try {
      await query(`UPDATE tenant_memberships SET status = 'disabled' WHERE user_id = ? AND tenant_id = ?`, [fx.userIds.warehouse, fx.tenantId]);
      expect((await ctx.get("/api/orders")).status()).toBe(403);
      expect((await ctx.post("/api/inventory/receive", { data: {} })).status()).toBe(403);
      await page.goto("/orders");
      await page.waitForURL(/\/login/);
      // and a fresh login is refused (no code is even issued)
      const fresh = await pwRequest.newContext({ baseURL: BASE });
      await fresh.post("/api/auth/request-otp", { data: { email: fx.emails.warehouse } });
      await plantOtp(fx.emails.warehouse);
      expect((await fresh.post("/api/auth/verify-otp", { data: { email: fx.emails.warehouse, code: OTP } })).status()).toBe(400);
      await fresh.dispose();
    } finally {
      await query(`UPDATE tenant_memberships SET status = 'active' WHERE user_id = ? AND tenant_id = ?`, [fx.userIds.warehouse, fx.tenantId]);
      await ctx.dispose();
    }
  });
});

/* ------------------------------------------------------------ role matrix */

type R = "owner" | "admin" | "warehouse" | "sales";
const ALL: R[] = ["owner", "admin", "warehouse", "sales"];
const OA: R[] = ["owner", "admin"];
const OAW: R[] = ["owner", "admin", "warehouse"];
const OAS: R[] = ["owner", "admin", "sales"];
const NOID = "999999999";
const NOUUID = "00000000-0000-0000-0000-000000000000";

// Mutating endpoints, as the server declares them (api/index.ts assertRole calls). Bodies are empty/invalid,
// so allowed roles get 400/404 and nothing is written.
const MUTATIONS: [string, string, R[]][] = [
  ["POST", "/api/inventory/receive", OAW],
  ["POST", "/api/inventory/count", OAW],
  ["POST", "/api/products", OA],
  ["PATCH", "/api/products/NOPE-SKU", OA],
  ["POST", "/api/orders", ALL],
  ["POST", `/api/orders/${NOID}/pay`, ALL],
  ["POST", `/api/orders/${NOID}/cancel`, ALL],
  ["POST", `/api/orders/${NOID}/fulfillment`, OAW],
  ["POST", "/api/customers", OAS],
  ["PATCH", `/api/customers/${NOUUID}`, OAS],
  ["POST", "/api/purchases", OA],
  ["PATCH", `/api/purchases/${NOID}`, OA],
  ["POST", "/api/subcontractors", OAW],
  ["PATCH", `/api/subcontractors/${NOID}`, OAW],
  ["POST", "/api/contacts", OAS],
  ["PATCH", `/api/contacts/${NOUUID}`, OAS],
  ["DELETE", `/api/contacts/${NOUUID}`, OAS],
  ["POST", `/api/contacts/${NOUUID}/convert`, OAS],
  ["POST", "/api/templates", OAS],
  ["PATCH", `/api/templates/${NOUUID}`, OAS],
  ["DELETE", `/api/templates/${NOUUID}`, OAS],
  ["POST", "/api/blocked-numbers", OAS],
  ["DELETE", `/api/blocked-numbers/${NOID}`, OAS],
  ["PATCH", "/api/phone", OA],
  ["POST", "/api/conversations", OAS],
  ["PATCH", `/api/conversations/${NOID}`, OAS],
  ["POST", `/api/conversations/${NOID}/messages`, OAS],
  ["POST", `/api/conversations/${NOID}/convert`, OAS],
  ["POST", "/api/phone/calls", OAS],
  ["POST", "/api/inbox", OAS],
  ["POST", `/api/inbox/${NOID}/messages`, OAS],
  ["POST", `/api/inbox/${NOID}/convert`, OAS],
  ["PATCH", "/api/settings", OA],
  ["POST", "/api/team", OA],
];

const PAGES = ["/dashboard", "/inventory", "/orders", "/customers", "/leads", "/invoices", "/shipments", "/subcontractors", "/conversations", "/contacts", "/templates", "/settings", "/profile"];

test.describe("role-based access", () => {
  for (const role of ROLES) {
    test(`API mutation matrix for ${role}`, async () => {
      const ctx = await roleCtx(role);
      const wrong: string[] = [];
      for (const [method, url, allowed] of MUTATIONS) {
        const r = await ctx.fetch(url, { method, data: {} });
        const forbidden = r.status() === 403;
        if (r.status() >= 500) wrong.push(`${method} ${url} -> ${r.status()}`);
        if (allowed.includes(role) === forbidden) wrong.push(`${method} ${url} -> ${r.status()} (allowed=${allowed.includes(role)})`);
      }
      await ctx.dispose();
      expect(wrong).toEqual([]);
    });

    test.describe(`${role} pages`, () => {
      test.use(asRole(role));
      test(`${role} can open every page without errors`, async ({ page }) => {
        for (const p of PAGES) {
          await page.goto(p);
          await expect(page.locator("main h1").first(), p).toBeVisible();
          await expect(page, p).toHaveURL(new RegExp(p));
          await expect(page.getByText("You do not have access to that."), p).toHaveCount(0);
        }
      });
    });
  }

  for (const role of ["warehouse", "sales"] as const) {
    test.describe(`${role} settings UI`, () => {
      test.use(asRole(role));
      test(`${role} is not offered settings/team edits the API forbids`, async ({ page }) => {
        await page.goto("/settings");
        await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Add teammate" })).toHaveCount(0);
        await expect(page.locator("main form button[type=submit]", { hasText: "Save" })).toHaveCount(0);
      });
    });
  }

  const fakePaidOrder = {
    id: 999001, publicRef: "PO-E2E-ROLE", status: "paid", deliveryPreference: "pickup", paymentMethod: "zelle", paymentStatus: "paid",
    totalCents: 10000, dueOn: null, customerName: "Role Check", customerCompany: null, customerEmail: null, invoiceNumber: null,
    subcontractorName: null, shipLine1: null, shipCity: null, shipState: null, shipPostal: null, lines: [{ sku: "E2E", pallets: 1 }],
  };
  async function openFakePaidOrder(page: Page) {
    await page.route(/\/api\/orders(\?|$)/, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { orders: [fakePaidOrder], page: { page: 1, limit: 25, total: 1, totalPages: 1 }, open: 1 } })
        : route.continue(),
    );
    await page.goto("/orders");
    await page.getByRole("cell", { name: "PO-E2E-ROLE" }).click();
  }

  test.describe("warehouse role UI", () => {
    test.use(asRole("warehouse"));
    test("warehouse sees no message, customer or template write controls", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      for (const [path, label] of [
        ["/customers", "Add account"],
        ["/leads", "Add lead"],
        ["/contacts", "Add contact"],
        ["/templates", "New template"],
      ] as const) {
        await page.goto(path);
        await expect(page.locator("main h1").first(), path).toBeVisible();
        await expect(page.getByRole("button", { name: label }), path).toHaveCount(0);
      }
      await page.goto("/conversations");
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "New message" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Phone", exact: true })).toHaveCount(0);
      // Fulfillment stays available to warehouse.
      await openFakePaidOrder(page);
      await expect(page.getByRole("button", { name: "Picked up" })).toBeVisible();
    });
  });

  test.describe("sales role UI", () => {
    test.use(asRole("sales"));
    test("sales sees no fulfillment, product or phone-settings controls", async ({ page, isMobile }) => {
      test.skip(isMobile, "desktop only");
      await page.goto("/inventory");
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "New SKU" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Receive a shipment" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Physical count" })).toHaveCount(0);
      await openFakePaidOrder(page);
      await expect(page.getByRole("dialog").getByText("Role Check")).toBeVisible();
      await expect(page.getByRole("button", { name: "Picked up" })).toHaveCount(0);
      await page.goto("/conversations");
      await page.getByRole("button", { name: "Phone", exact: true }).click();
      await expect(page.getByRole("button", { name: "Call", exact: true })).toBeVisible();
      await expect(page.getByLabel("Forwarding phone")).toHaveCount(0);
    });
  });

  test("admin cannot grant the owner role", async () => {
    const ctx = await roleCtx("admin");
    const email = `po-e2e-${fx.stamp}-esc@example.test`;
    const r = await ctx.post("/api/team", { data: { email, firstName: "Esc", lastName: "E2E", role: "owner" } });
    await ctx.dispose();
    expect(r.status()).toBe(403);
  });

  test("admin cannot demote the owner", async () => {
    const ctx = await roleCtx("admin");
    try {
      const r = await ctx.post("/api/team", { data: { email: fx.emails.owner, role: "sales" } });
      expect(r.status()).toBe(403);
    } finally {
      await query(`UPDATE tenant_memberships SET role = 'owner' WHERE user_id = ? AND tenant_id = ?`, [fx.userIds.owner, fx.tenantId]);
      await ctx.dispose();
    }
  });
});

/* ------------------------------------------------------ tenant isolation */

test.describe("cross-tenant isolation", () => {
  const ids = { customer: randomUUID(), contact: randomUUID(), template: randomUUID(), thread: 0, sub: 0 };

  test.beforeAll(async () => {
    await query(`INSERT INTO customers (id, tenant_id, kind, name) VALUES (?, ?, 'account', 'Iso Victim')`, [ids.customer, fx.tenantId]);
    await query(`INSERT INTO contacts (id, tenant_id, first_name, last_name, email) VALUES (?, ?, 'Iso', 'Victim', ?)`, [
      ids.contact, fx.tenantId, `po-e2e-${fx.stamp}-iso@example.test`,
    ]);
    await query(`INSERT INTO message_templates (id, tenant_id, title, category, body_en, active) VALUES (?, ?, 'Iso tpl', 'general', 'secret', 1)`, [
      ids.template, fx.tenantId,
    ]);
    const t = await query<any>(`INSERT INTO inbox_threads (tenant_id, channel, contact_name, status) VALUES (?, 'website', 'Iso Thread', 'open')`, [fx.tenantId]);
    ids.thread = Number(t.insertId);
    const [s] = await query<any[]>(`SELECT id FROM subcontractors WHERE tenant_id = ? LIMIT 1`, [fx.tenantId]);
    ids.sub = Number(s.id);
  });

  test("other tenant's owner cannot read or mutate fixture records", async () => {
    test.slow(); // many sequential round trips; remote TiDB can exceed the default 60s
    const ctx = await apiLogin(xOwnerEmail);
    const me = await (await ctx.get("/api/auth/me")).json();
    expect(me.user.tenantId).toBe(xTenantId);

    const reads = [
      `/api/conversations/${ids.thread}`,
      `/api/inbox/${ids.thread}`,
    ];
    for (const u of reads) expect((await ctx.get(u)).status(), u).toBe(404);

    const lists = await Promise.all(["/api/customers", "/api/contacts", "/api/templates", "/api/subcontractors", "/api/conversations", "/api/settings"].map(async (u) => JSON.stringify(await (await ctx.get(u)).json())));
    for (const body of lists) {
      expect(body).not.toContain(ids.customer);
      expect(body).not.toContain(ids.contact);
      expect(body).not.toContain(ids.template);
      expect(body).not.toContain(fx.emails.owner);
      expect(body).not.toContain("SoCal E2E Haul");
    }

    const muts: [string, string, object][] = [
      ["PATCH", `/api/customers/${ids.customer}`, { name: "pwned", kind: "account" }],
      ["PATCH", `/api/contacts/${ids.contact}`, { firstName: "pwned", lastName: "x", email: "p@example.test" }],
      ["DELETE", `/api/contacts/${ids.contact}`, {}],
      ["POST", `/api/contacts/${ids.contact}/convert`, {}],
      ["PATCH", `/api/templates/${ids.template}`, { title: "pwned", bodyEn: "x" }],
      ["DELETE", `/api/templates/${ids.template}`, {}],
      ["PATCH", `/api/subcontractors/${ids.sub}`, { name: "pwned", palletCapacity: 1, rateCents: 1 }],
      ["PATCH", `/api/conversations/${ids.thread}`, { status: "closed" }],
      ["POST", `/api/conversations/${ids.thread}/messages`, { body: "pwned" }],
      ["POST", `/api/conversations/${ids.thread}/read`, {}],
      ["POST", `/api/conversations/${ids.thread}/convert`, {}],
      ["POST", `/api/inbox/${ids.thread}/messages`, { body: "pwned" }],
      ["POST", `/api/phone/calls`, { phone: "5625550111", threadId: ids.thread }],
      ["POST", `/api/conversations`, { channel: "website", customerId: ids.customer }],
      ["POST", `/api/conversations`, { channel: "website", contactId: ids.contact }],
    ];
    const leaks: string[] = [];
    for (const [method, url, data] of muts) {
      const r = await ctx.fetch(url, { method, data });
      if (![400, 403, 404].includes(r.status())) leaks.push(`${method} ${url} -> ${r.status()}`);
    }
    expect(leaks).toEqual([]);

    const [c] = await query<any[]>(`SELECT name FROM customers WHERE id = ?`, [ids.customer]);
    expect(c.name).toBe("Iso Victim");
    const [k] = await query<any[]>(`SELECT first_name, deleted_at FROM contacts WHERE id = ?`, [ids.contact]);
    expect(k).toMatchObject({ first_name: "Iso", deleted_at: null });
    const [tp] = await query<any[]>(`SELECT title FROM message_templates WHERE id = ?`, [ids.template]);
    expect(tp.title).toBe("Iso tpl");
    const [th] = await query<any[]>(`SELECT status FROM inbox_threads WHERE id = ?`, [ids.thread]);
    expect(th.status).toBe("open");
    const [msgs] = await query<any[]>(`SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ?`, [ids.thread]);
    expect(Number(msgs.n)).toBe(0);
    await ctx.dispose();
  });

  test("other tenant cannot pull a fixture invoice PDF or touch its orders", async () => {
    const ctx = await apiLogin(xOwnerEmail);
    const [inv] = await query<any[]>(`SELECT id FROM invoices WHERE tenant_id = ? LIMIT 1`, [fx.tenantId]);
    const [ord] = await query<any[]>(`SELECT id FROM orders WHERE tenant_id = ? LIMIT 1`, [fx.tenantId]);
    if (inv) expect((await ctx.get(`/api/invoices/${inv.id}/pdf`)).status()).toBe(404);
    if (ord) {
      for (const p of ["pay", "cancel", "fulfillment"]) expect((await ctx.post(`/api/orders/${ord.id}/${p}`, { data: { status: "picked_up" } })).status()).toBe(404);
    }
    await ctx.dispose();
  });

  test("another tenant's admin cannot pull a user into their tenant", async () => {
    const ctx = await apiLogin(xOwnerEmail);
    try {
      const r = await ctx.post("/api/team", { data: { email: fx.emails.sales, role: "owner" } });
      expect(r.status(), "should not silently attach a foreign user").not.toBe(201);
      const victim = await apiLogin(fx.emails.sales);
      const me = await (await victim.get("/api/auth/me")).json();
      await victim.dispose();
      expect(me.user.tenantId).toBe(fx.tenantId);
    } finally {
      await query(`DELETE FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`, [xTenantId, fx.userIds.sales]);
      await ctx.dispose();
    }
  });
});
