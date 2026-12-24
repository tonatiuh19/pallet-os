import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, createTestTenant, type TestTenant } from "./testFixtures";

describe("records and the desk", () => {
  let tenant: TestTenant;
  let ownerCookie = "";

  beforeAll(async () => {
    tenant = await createTestTenant("records");
    ({ ownerCookie } = tenant);
  });

  afterAll(async () => {
    await tenant?.dispose();
  });

  it("saves a new sku, an address, a carrier, and a purchase edit", async () => {
    const anon = await request(app).post("/api/products").send({ sku: "NOPE" });
    expect(anon.status).toBe(401);
    const sku = `T${Date.now().toString(36).slice(-8)}`.toUpperCase();
    const body = {
      sku,
      name: "Dock Tea",
      sizeLabel: "24 oz",
      invoiceLabel: "Dock Tea 24",
      bottlesPerCase: 12,
      casesPerPallet: 48,
      pricePerCaseCents: 900,
      reorderCases: 4,
    };
    const created = await request(app).post("/api/products").set("Cookie", ownerCookie).send(body);
    expect(created.status).toBe(201);
    expect(created.body.products.some((row: { sku: string }) => row.sku === sku)).toBe(true);
    expect((await request(app).post("/api/products").set("Cookie", ownerCookie).send(body)).status).toBe(409);
    expect((await request(app).post("/api/products").set("Cookie", ownerCookie).send({ ...body, sku: "bad sku" })).status).toBe(400);

    const customer = await request(app).post("/api/customers").set("Cookie", ownerCookie).send({ name: "Street Buyer", kind: "account" });
    const patched = await request(app)
      .patch(`/api/customers/${customer.body.customer.id}`)
      .set("Cookie", ownerCookie)
      .send({ addressLine1: "9 Dock St", city: "Pico", state: "ca", postalCode: "90660", notes: "Gate" });
    expect(patched.status).toBe(200);
    expect(patched.body.customer).toMatchObject({ addressLine1: "9 Dock St", state: "CA", notes: "Gate" });

    const sub = await request(app).post("/api/subcontractors").set("Cookie", ownerCookie).send({
      name: "Night Crew",
      palletCapacity: 2,
      rateCents: 800,
      serviceStates: "CA",
      zipPrefixes: "906",
    });
    const subPatch = await request(app).patch(`/api/subcontractors/${sub.body.subcontractor.id}`).set("Cookie", ownerCookie).send({
      email: "night@example.test",
      phone: "5551112222",
      notes: "After dark",
    });
    expect(subPatch.body.subcontractor).toMatchObject({ email: "night@example.test", phone: "5551112222", notes: "After dark" });

    const series = `P${Date.now()}`;
    expect((await request(app).post("/api/purchases").set("Cookie", ownerCookie).send({
      series,
      vendor: "Mill",
      invoicedCents: 2500,
      paidCents: 0,
      status: "outstanding",
    })).status).toBe(201);
    const listed = await request(app).get(`/api/purchases?q=${series}`).set("Cookie", ownerCookie);
    const row = listed.body.purchases.find((item: { series: string }) => item.series === series);
    expect((await request(app).patch(`/api/purchases/${row.id}`).set("Cookie", ownerCookie).send({ paidCents: 2500, status: "paid" })).status).toBe(200);
    const after = await request(app).get(`/api/purchases?q=${series}`).set("Cookie", ownerCookie);
    expect(after.body.purchases.find((item: { series: string }) => item.series === series).status).toBe("paid");
  });

  it("keeps a contact, a template, and an unsent text on the desk", async () => {
    expect((await request(app).get("/api/conversations").send()).status).toBe(401);
    const contact = await request(app).post("/api/contacts").set("Cookie", ownerCookie).send({
      firstName: "Nia",
      lastName: "Dock",
      phone: "5551112222",
      preferredLanguage: "es",
    });
    expect(contact.status).toBe(201);
    const missing = await request(app).post("/api/contacts").set("Cookie", ownerCookie).send({ firstName: "No", lastName: "Phone" });
    expect(missing.status).toBe(400);
    const lead = await request(app).post(`/api/contacts/${contact.body.contact.id}/convert`).set("Cookie", ownerCookie);
    expect(lead.body.customer.kind).toBe("lead");
    expect(lead.body.customer.name).toBe("Nia Dock");

    const template = await request(app).post("/api/templates").set("Cookie", ownerCookie).send({
      title: "Hello dock",
      category: "welcome",
      bodyEn: "Hi {{firstName}}",
      bodyEs: "Hola {{firstName}}",
    });
    expect(template.status).toBe(201);
    const listed = await request(app).get("/api/templates?status=welcome&q=Hello").set("Cookie", ownerCookie);
    expect(listed.body.templates.map((row: { title: string }) => row.title)).toContain("Hello dock");

    const thread = await request(app).post("/api/conversations").set("Cookie", ownerCookie).send({
      channel: "sms",
      contactName: "Nia Dock",
      contactPhone: "5551112222",
      customerId: lead.body.customer.id,
      body: "Need 2 pallets",
    });
    expect(thread.status).toBe(201);
    const note = await request(app).post(`/api/conversations/${thread.body.id}/messages`).set("Cookie", ownerCookie).send({
      body: "Internal only",
      kind: "note",
      templateId: template.body.template.id,
    });
    expect(note.body.deliveryStatus).toBe("local");
    const opened = await request(app).get(`/api/conversations/${thread.body.id}`).set("Cookie", ownerCookie);
    expect(opened.body.messages.map((row: { kind: string }) => row.kind)).toEqual(["message", "note"]);
    expect(opened.body.messages[0].deliveryStatus).toBe("unsent");
    expect(opened.body.thread.unreadCount).toBe(0);

    const blocked = await request(app).post("/api/blocked-numbers").set("Cookie", ownerCookie).send({ phone: "(555) 111-2222" });
    expect(blocked.status).toBe(201);
    const refused = await request(app).post(`/api/conversations/${thread.body.id}/messages`).set("Cookie", ownerCookie).send({ body: "Again" });
    expect(refused.status).toBe(409);
    const call = await request(app).post("/api/phone/calls").set("Cookie", ownerCookie).send({ phone: "5550001111" });
    expect(call.body.deliveryStatus).toBe("unsent");
    expect(call.body.token).toBeNull();
    const closed = await request(app).patch(`/api/conversations/${thread.body.id}`).set("Cookie", ownerCookie).send({ status: "closed" });
    expect(closed.status).toBe(200);
    const closedList = await request(app).get("/api/conversations?view=closed&q=Nia").set("Cookie", ownerCookie);
    expect(closedList.body.threads.map((row: { contactName: string }) => row.contactName)).toContain("Nia Dock");
  });
});
