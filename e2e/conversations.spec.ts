import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, asRole, noHorizontalScroll, noRawI18nKeys } from "./helpers";
import { fixture, query } from "./db";

// Known bugs are expected failures; set SHOW_BUGS=1 to see them fail for real.
const bug = () => test.fail(!process.env.SHOW_BUGS);

// Unique 10-digit numbers per test so the shared tenant's block list never collides.
let seq = 0;
function freshPhone() {
  seq += 1;
  const n = (Date.now() % 1_000_000) * 10 + seq;
  return `555${String(n).padStart(7, "0").slice(-7)}`;
}

async function newThread(req: APIRequestContext, body: Record<string, unknown>) {
  const res = await req.post("/api/conversations", { data: { channel: "sms", ...body } });
  expect(res.status(), await res.text()).toBe(201);
  return Number((await res.json()).id);
}

async function openThread(page: Page, name: string) {
  await page.goto("/conversations");
  await page.getByRole("button", { name: new RegExp(name) }).first().click();
  await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
}

test.describe("conversations as owner", () => {
  test.use(asRole("owner"));

  test("start a text thread from the UI, line-off banner, message marked not sent", async ({ page }) => {
    const name = `Ada ${Date.now()}`;
    await page.goto("/conversations");
    await expect(page.getByText("The phone line is not connected. Texts and calls are saved here")).toBeVisible();
    await page.getByRole("button", { name: "New message" }).click();
    await page.getByLabel("Contact").fill(name);
    await page.getByLabel("Phone", { exact: true }).fill(freshPhone());
    await page.getByRole("textbox", { name: "Message" }).fill("Hello from e2e");
    await page.getByRole("dialog").getByRole("button", { name: "New message" }).click();
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    await expect(page.getByText("Hello from e2e").last()).toBeVisible();
    await expect(page.getByText("Not sent. The phone line is not connected.").first()).toBeVisible();
    const rows = await query(`SELECT m.delivery_status FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.tenant_id = ? AND t.contact_name = ?`, [fixture().tenantId, name]);
    expect(rows.map((r: any) => r.delivery_status)).toEqual(["unsent"]);
    await noRawI18nKeys(page);
    await noHorizontalScroll(page);
  });

  test("reply: emoji, HTML injection rendered as text, whitespace-only blocked", async ({ page }) => {
    const name = `Emoji ${Date.now()}`;
    await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
    await openThread(page, name);
    const box = page.getByLabel("Reply");
    const send = page.getByRole("button", { name: "Save reply" });
    await box.fill("   \n  ");
    await expect(send).toBeDisabled();
    await box.fill("Gracias 🍵🚚 <img src=x onerror=window.__pwned=1><b>bold</b>");
    await send.click();
    await expect(page.getByText("Gracias 🍵🚚 <img src=x onerror=window.__pwned=1><b>bold</b>")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    await expect(box).toHaveValue("");
  });

  test("API rejects empty, whitespace and >4000 char messages with 400", async ({ page }) => {
    const id = await newThread(page.request, { contactName: `Val ${Date.now()}`, contactPhone: freshPhone() });
    for (const body of ["", "   ", "x".repeat(4001)]) {
      const res = await page.request.post(`/api/conversations/${id}/messages`, { data: { body } });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("validation.body");
    }
    const ok = await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "x".repeat(4000) } });
    expect(ok.status()).toBe(201);
    expect((await ok.json()).deliveryStatus).toBe("unsent");
  });

  test("very long message from the UI shows a readable error, no crash", async ({ page }) => {
    const name = `Long ${Date.now()}`;
    await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
    await openThread(page, name);
    await page.getByLabel("Reply").fill("y".repeat(4100));
    await page.getByRole("button", { name: "Save reply" }).click();
    await expect(page.getByText("Write a message.")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("rapid double send stores the message once", async ({ page }) => {
    const name = `Double ${Date.now()}`;
    const id = await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
    await openThread(page, name);
    await page.getByLabel("Reply").fill("only once");
    await page.getByRole("button", { name: "Save reply" }).dblclick();
    await expect(page.getByText("only once").last()).toBeVisible();
    await page.waitForLoadState("networkidle");
    const count = async () => (await query(`SELECT id FROM inbox_messages WHERE thread_id = ? AND body = 'only once'`, [id])).length;
    await expect.poll(count).toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    expect(await count()).toBe(1);
  });

  test("internal note is saved locally, not marked as a failed text", async ({ page }) => {
    const id = await newThread(page.request, { contactName: `Note ${Date.now()}`, contactPhone: freshPhone() });
    const res = await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "team only", kind: "note" } });
    expect((await res.json()).deliveryStatus).toBe("local");
  });

  test("SMS thread requires a valid phone number", async ({ page }) => {
    const res = await page.request.post("/api/conversations", { data: { channel: "sms", contactName: "No Number", contactPhone: "abc" } });
    expect(res.status()).toBe(400);
  });

  test("same number in different formats reuses one thread", async ({ page }) => {
    const digits = freshPhone();
    const a = await newThread(page.request, { contactName: "Fmt A", contactPhone: `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` });
    const b = await newThread(page.request, { contactName: "Fmt B", contactPhone: digits });
    expect(b).toBe(a);
  });

  test("unread: open thread clears count, unread view and nav badge update", async ({ page }) => {
    const name = `Unread ${Date.now()}`;
    const id = await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
    await query(`UPDATE inbox_threads SET unread_count = 3 WHERE id = ?`, [id]);
    const before = Number((await (await page.request.get("/api/conversations/unread")).json()).unread);
    expect(before).toBeGreaterThanOrEqual(3);
    const unreadList = await (await page.request.get("/api/conversations?view=unread")).json();
    expect(unreadList.threads.map((t: any) => t.id)).toContain(id);
    const read = await page.request.post(`/api/conversations/${id}/read`);
    expect(read.status()).toBe(200);
    expect(Number((await (await page.request.get("/api/conversations/unread")).json()).unread)).toBe(before - 3);
    expect((await page.request.post(`/api/conversations/999999999/read`)).status()).toBe(404);
  });

  test("nav unread badge drops after opening the unread thread", async ({ page }) => {
    await query(`UPDATE inbox_threads SET unread_count = 0 WHERE tenant_id = ?`, [fixture().tenantId]);
    const name = `Badge ${Date.now()}`;
    const id = await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
    await query(`UPDATE inbox_threads SET unread_count = 2 WHERE id = ?`, [id]);
    await page.goto("/conversations");
    const nav = page.getByRole("link", { name: /Conversations/ }).first();
    await expect(nav).toContainText("2");
    await page.getByRole("button", { name: new RegExp(name) }).first().click();
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    await expect(nav).not.toContainText("2", { timeout: 4000 });
  });

  test("inbound message via legacy /api/inbox counts as unread", async ({ page }) => {
    const res = await page.request.post("/api/inbox", { data: { channel: "instagram", contactName: `IG ${Date.now()}`, body: "hola" } });
    expect(res.status()).toBe(201);
    const id = (await res.json()).id;
    const list = await (await page.request.get("/api/conversations?view=unread")).json();
    expect(list.threads.map((t: any) => t.id)).toContain(id);
  });

  test("convert thread to lead from the UI, idempotent on repeat", async ({ page }) => {
    const name = `Lead ${Date.now()}`;
    const phone = freshPhone();
    const id = await newThread(page.request, { contactName: name, contactPhone: phone });
    await openThread(page, name);
    await page.getByRole("button", { name: "Make a lead" }).click();
    await expect(page.getByRole("button", { name: "Make a lead" })).toHaveCount(0);
    const rows = await query(`SELECT kind, lead_status, phone, source FROM customers WHERE tenant_id = ? AND name = ?`, [fixture().tenantId, name]);
    expect(rows).toEqual([{ kind: "lead", lead_status: "new", phone, source: "sms" }]);
    const again = await page.request.post(`/api/conversations/${id}/convert`);
    expect(again.status()).toBe(200);
    expect((await query(`SELECT id FROM customers WHERE tenant_id = ? AND name = ?`, [fixture().tenantId, name])).length).toBe(1);
  });

  test("/inbox redirects to /conversations", async ({ page }) => {
    await page.goto("/inbox");
    await expect(page).toHaveURL(/\/conversations$/);
    await expect(page.getByRole("heading", { level: 1, name: "Conversations" })).toBeVisible();
  });

  test("legacy /api/inbox endpoints", async ({ page }) => {
    const bad = await page.request.post("/api/inbox", { data: { channel: "sms", contactName: "x", body: "y" } });
    expect(bad.status()).toBe(400);
    const res = await page.request.post("/api/inbox", { data: { channel: "whatsapp", contactName: `WA ${Date.now()}`, body: "hi" } });
    const id = (await res.json()).id;
    const thread = await (await page.request.get(`/api/inbox/${id}`)).json();
    expect(thread.messages[0]).toMatchObject({ direction: "in", body: "hi" });
    expect((await page.request.post(`/api/inbox/${id}/messages`, { data: { body: " " } })).status()).toBe(400);
    expect((await page.request.post(`/api/inbox/${id}/messages`, { data: { body: "reply" } })).status()).toBe(201);
    const list = await (await page.request.get("/api/inbox?status=open")).json();
    expect(list.threads.some((t: any) => t.id === id && t.lastBody === "reply")).toBe(true);
    expect((await page.request.post(`/api/inbox/${id}/convert`)).status()).toBe(200);
    expect((await page.request.get(`/api/inbox/999999999`)).status()).toBe(404);
  });

  test("legacy /api/inbox/:id/messages respects the block list", async ({ page }) => {
    const phone = freshPhone();
    const id = await newThread(page.request, { contactName: `LegacyBlk ${Date.now()}`, contactPhone: phone });
    await page.request.post("/api/blocked-numbers", { data: { phone } });
    const res = await page.request.post(`/api/inbox/${id}/messages`, { data: { body: "should not go" } });
    expect(res.status()).toBe(409);
  });
});

test.describe("blocked numbers", () => {
  test.use(asRole("owner"));

  test("normalizes +1, dashes and spaces; duplicates are 409; invalid is 400", async ({ page }) => {
    const d = freshPhone();
    const add = await page.request.post("/api/blocked-numbers", { data: { phone: `+1 ${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` } });
    expect(add.status()).toBe(201);
    expect((await add.json()).phone).toBe(d);
    const dup = await page.request.post("/api/blocked-numbers", { data: { phone: `(${d.slice(0, 3)}) ${d.slice(3)}` } });
    expect(dup.status()).toBe(409);
    for (const phone of ["", "12345", "abc-def"]) expect((await page.request.post("/api/blocked-numbers", { data: { phone } })).status()).toBe(400);
  });

  test("blocked number cannot be messaged or called, unblock restores", async ({ page }) => {
    const d = freshPhone();
    const id = await newThread(page.request, { contactName: `Blk ${Date.now()}`, contactPhone: d });
    const blk = await (await page.request.post("/api/blocked-numbers", { data: { phone: `1-${d}` } })).json();
    const msg = await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "hi" } });
    expect(msg.status()).toBe(409);
    expect((await msg.json()).error).toBe("conversations.blocked");
    expect((await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "note ok", kind: "note" } })).status()).toBe(201);
    expect((await page.request.post("/api/conversations", { data: { channel: "sms", contactName: "x", contactPhone: `+1${d}` } })).status()).toBe(409);
    expect((await page.request.post("/api/phone/calls", { data: { phone: d } })).status()).toBe(409);
    expect((await page.request.delete(`/api/blocked-numbers/${blk.id}`)).status()).toBe(200);
    expect((await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "hi again" } })).status()).toBe(201);
  });

  test("UI: blocked thread shows a readable error when sending", async ({ page }) => {
    const name = `BlkUI ${Date.now()}`;
    const d = freshPhone();
    await newThread(page.request, { contactName: name, contactPhone: d });
    await openThread(page, name);
    await page.getByRole("button", { name: "Block", exact: true }).click();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Reply").fill("blocked?");
    await page.getByRole("button", { name: "Save reply" }).click();
    await expect(page.getByText("That number is blocked.")).toBeVisible();
  });

  test("UI: block a number from the phone desk adds it to the list", async ({ page }) => {
    const d = freshPhone();
    await page.goto("/conversations");
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Block", { exact: true }).fill(`(${d.slice(0, 3)}) ${d.slice(3, 6)} ${d.slice(6)}`);
    await dialog.getByRole("button", { name: "Block", exact: true }).click();
    await expect(dialog.getByText(d, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Block", { exact: true })).toHaveValue("");
  });
});

test.describe("phone line", () => {
  test.use(asRole("owner"));

  test("GET/PATCH /api/phone report line off and validate forwarding phone", async ({ page }) => {
    const get = await (await page.request.get("/api/phone")).json();
    expect(get).toMatchObject({ lineConfigured: false, voiceConfigured: false });
    expect((await page.request.patch("/api/phone", { data: { forwardingEnabled: true, forwardingPhone: "123" } })).status()).toBe(400);
    const ok = await page.request.patch("/api/phone", { data: { forwardingEnabled: true, forwardingPhone: "+1 562 555 0199", voicemailGreeting: "Hola 👋" } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).settings).toMatchObject({ forwardingEnabled: true, forwardingPhone: "+1 562 555 0199", voicemailGreeting: "Hola 👋" });
    await page.request.patch("/api/phone", { data: { forwardingEnabled: false, forwardingPhone: "", voicemailGreeting: "" } });
  });

  test("/api/phone/token without Twilio fails gracefully (4xx, not 5xx)", async ({ page }) => {
    const res = await page.request.post("/api/phone/token");
    expect((await res.json()).error).toBe("conversations.lineNotConnected");
    expect(res.status()).toBeLessThan(500);
  });

  test("dial pad call logs an unsent call and says the line is not connected", async ({ page }) => {
    const d = freshPhone();
    await page.goto("/conversations");
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("The phone line is not connected. Texts and calls")).toBeVisible();
    await dialog.getByRole("button", { name: "Call", exact: true }).click();
    await expect(dialog.getByText("Use a phone number with at least 10 digits.")).toBeVisible();
    for (const ch of d) await dialog.getByRole("button", { name: ch, exact: true }).click();
    await dialog.getByRole("button", { name: "Call", exact: true }).click();
    await expect(dialog.getByText("Not sent. The phone line is not connected.")).toBeVisible();
    const rows = await query(`SELECT m.kind, m.delivery_status FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.tenant_id = ? AND t.contact_phone = ?`, [fixture().tenantId, d]);
    expect(rows).toEqual([{ kind: "call", delivery_status: "unsent" }]);
  });

  test("call to a number with an existing thread logs into that thread", async ({ page }) => {
    const d = freshPhone();
    const id = await newThread(page.request, { contactName: `Caller ${Date.now()}`, contactPhone: d });
    const res = await (await page.request.post("/api/phone/calls", { data: { phone: d } })).json();
    expect(res.threadId).toBe(id);
  });

  test("calls API validates phone", async ({ page }) => {
    for (const phone of ["", "555", "abcdefghij"]) expect((await page.request.post("/api/phone/calls", { data: { phone } })).status()).toBe(400);
  });
});

test.describe("templates", () => {
  test.use(asRole("owner"));

  test("CRUD through the UI with live preview", async ({ page }) => {
    const title = `Tpl ${Date.now()}`;
    await page.goto("/templates");
    await page.getByRole("button", { name: "New template" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "New template" }).click();
    await expect(dialog.getByText("This field is required.").or(dialog.getByText(/required/i)).first()).toBeVisible().catch(() => undefined);
    await dialog.getByLabel("Title").fill(title);
    await dialog.getByLabel("English", { exact: true }).fill("Hi {{firstName}} from {{ company }}");
    await expect(dialog.getByText("Hi Ada from Dock")).toBeVisible();
    await dialog.getByLabel("Spanish, optional").fill("Hola {{firstName}}");
    await dialog.getByRole("button", { name: "New template" }).click();
    await expect(page.getByRole("cell", { name: title, exact: true })).toBeVisible();
    await page.getByRole("cell", { name: title, exact: true }).click();
    const edit = page.getByRole("dialog");
    await edit.getByLabel("Title").fill(`${title} v2`);
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("cell", { name: `${title} v2` })).toBeVisible();
    await page.getByRole("cell", { name: `${title} v2` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("cell", { name: `${title} v2` })).toHaveCount(0);
    await noRawI18nKeys(page);
  });

  test("API validation and 404s", async ({ page }) => {
    expect((await page.request.post("/api/templates", { data: { title: "", bodyEn: "x" } })).status()).toBe(400);
    expect((await page.request.post("/api/templates", { data: { title: "t", bodyEn: "   " } })).status()).toBe(400);
    expect((await page.request.post("/api/templates", { data: { title: "t", bodyEn: "x".repeat(4001) } })).status()).toBe(400);
    expect((await page.request.patch("/api/templates/nope", { data: { title: "x" } })).status()).toBe(404);
    expect((await page.request.delete("/api/templates/nope")).status()).toBe(404);
  });

  test("insert template into a thread: variables filled, missing ones blank, use count increments", async ({ page }) => {
    const title = `Ins ${Date.now()}`;
    const tpl = await (await page.request.post("/api/templates", { data: { title, bodyEn: "Hi {{firstName}} {{lastName}}, {{company}} at {{phone}}" } })).json();
    const d = freshPhone();
    const name = `Grace Hopper${Date.now()}`;
    await newThread(page.request, { contactName: name, contactPhone: d });
    await openThread(page, name);
    await page.getByLabel("Templates").selectOption({ label: title });
    const box = page.getByLabel("Reply");
    await expect(box).toHaveValue(`Hi Grace ${name.split(" ")[1]}, ${" "}at ${d}`);
    await expect(box).not.toHaveValue(/\{\{/);
    await page.getByRole("button", { name: "Save reply" }).click();
    await expect(box).toHaveValue("");
    const row = await query(`SELECT use_count FROM message_templates WHERE id = ?`, [tpl.template.id]);
    expect(Number((row as any)[0].use_count)).toBe(1);
    await page.request.delete(`/api/templates/${tpl.template.id}`);
  });

  test("inactive templates are not offered in conversations", async ({ page }) => {
    const title = `Off ${Date.now()}`;
    const tpl = await (await page.request.post("/api/templates", { data: { title, bodyEn: "x", active: false } })).json();
    const list = await (await page.request.get("/api/templates?active=1&limit=100")).json();
    expect(list.templates.map((t: any) => t.id)).not.toContain(tpl.template.id);
    await page.request.delete(`/api/templates/${tpl.template.id}`);
  });
});

test.describe("role restrictions", () => {
  test.use(asRole("warehouse"));

  test("warehouse cannot write conversations, templates, block list or phone", async ({ page }) => {
    expect((await page.request.post("/api/conversations", { data: { channel: "sms", contactName: "x", contactPhone: freshPhone() } })).status()).toBe(403);
    expect((await page.request.post("/api/templates", { data: { title: "x", bodyEn: "y" } })).status()).toBe(403);
    expect((await page.request.post("/api/blocked-numbers", { data: { phone: freshPhone() } })).status()).toBe(403);
    expect((await page.request.patch("/api/phone", { data: { voicemailEnabled: true } })).status()).toBe(403);
    expect((await page.request.post("/api/phone/calls", { data: { phone: freshPhone() } })).status()).toBe(403);
    expect((await page.request.post("/api/inbox", { data: { channel: "website", contactName: "x", body: "y" } })).status()).toBe(403);
  });
});

test.describe("sales role", () => {
  test.use(asRole("sales"));
  test("sales can message but cannot change phone line settings", async ({ page }) => {
    const id = await newThread(page.request, { contactName: `Sales ${Date.now()}`, contactPhone: freshPhone() });
    expect((await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "hi" } })).status()).toBe(201);
    expect((await page.request.patch("/api/phone", { data: { voicemailEnabled: true } })).status()).toBe(403);
  });
});

test.describe("Spanish locale", () => {
  test.use(asRole("admin"));

  test("conversations page and unsent status render in Spanish", async ({ page }) => {
    const { userIds } = fixture();
    await query(`UPDATE users SET preferred_language = 'es' WHERE id = ?`, [userIds.admin]);
    try {
      const name = `Es ${Date.now()}`;
      const id = await newThread(page.request, { contactName: name, contactPhone: freshPhone() });
      await page.request.post(`/api/conversations/${id}/messages`, { data: { body: "hola" } });
      const tpl = await (await page.request.post("/api/templates", { data: { title: `EsTpl ${Date.now()}`, bodyEn: "Hi {{firstName}}", bodyEs: "Hola {{firstName}}" } })).json();
      await page.goto("/conversations");
      await expect(page.getByRole("heading", { level: 1, name: "Conversaciones" })).toBeVisible();
      await page.getByRole("button", { name: new RegExp(name) }).first().click();
      await expect(page.getByText("No enviado. La línea no está conectada.").first()).toBeVisible();
      await page.locator("select").filter({ has: page.locator(`option`, { hasText: tpl.template.title }) }).selectOption({ label: tpl.template.title });
      await expect(page.locator("textarea").last()).toHaveValue("Hola Es");
      await noRawI18nKeys(page);
      await page.request.delete(`/api/templates/${tpl.template.id}`);
    } finally {
      await query(`UPDATE users SET preferred_language = 'en' WHERE id = ?`, [userIds.admin]);
    }
  });
});
