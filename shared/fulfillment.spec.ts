import { describe, it, expect } from "vitest";
import {
  advanceAssignment,
  createSeedState,
  FulfillmentError,
  handleOrderPaid,
  loosCases,
  OrderPaidEvent,
  palletsOnHand,
  productBySku,
  receiveShipment,
  sellablePallets,
  stockCases,
} from "./fulfillment";

const now = new Date("2026-10-01T15:00:00Z");

const harborOrder = (overrides: Partial<OrderPaidEvent> = {}): OrderPaidEvent => ({
  eventId: "evt_1",
  orderId: "ord_1",
  customerId: "cus_harbor",
  method: "ach",
  lines: [{ sku: "JZ-169", pallets: 2, unitPricePerPalletCents: 95000 }],
  ...overrides,
});

describe("pallet math", () => {
  it("derives sellable pallets by flooring cases over cases per pallet", () => {
    expect(sellablePallets(1260, 125)).toBe(10);
    expect(sellablePallets(124, 125)).toBe(0);
    expect(sellablePallets(540, 100)).toBe(5);
  });

  it("reports loose cases that are never sellable", () => {
    expect(loosCases(1260, 125)).toBe(10);
    expect(loosCases(540, 100)).toBe(40);
  });

  it("matches the spec's bottles per pallet", () => {
    const jz169 = productBySku("JZ-169");
    const jz64 = productBySku("JZ-64");
    expect(jz169.bottlesPerCase * jz169.casesPerPallet).toBe(1500);
    expect(jz64.bottlesPerCase * jz64.casesPerPallet).toBe(600);
  });
});

describe("inventory ledger", () => {
  it("computes stock as the sum of the ledger", () => {
    const state = createSeedState(now);
    expect(stockCases(state.ledger, "JZ-169")).toBe(1260);
    expect(palletsOnHand(state, "JZ-169")).toBe(10);
  });

  it("is append-only: receipts add entries and never rewrite history", () => {
    const state = createSeedState(now);
    const before = state.ledger.length;
    const next = receiveShipment(
      state,
      { id: "MAG-0500", magnumSeries: "Magnum-0500", sku: "JZ-169", cases: 125 },
      now,
    );
    expect(next.ledger.length).toBe(before + 1);
    expect(next.ledger.slice(0, before)).toEqual(state.ledger);
    expect(stockCases(next.ledger, "JZ-169")).toBe(1385);
  });
});

describe("handleOrderPaid", () => {
  it("deducts whole pallets, invoices, notifies, and assigns a subcontractor", () => {
    const state = createSeedState(now);
    const next = handleOrderPaid(state, harborOrder(), now);

    expect(stockCases(next.ledger, "JZ-169")).toBe(1260 - 250);
    expect(next.invoices).toHaveLength(1);
    expect(next.invoices[0].number).toBe(1001);
    expect(next.invoices[0].amountCents).toBe(190000);
    expect(next.payments[0].method).toBe("ach");
    expect(next.notifications.map((n) => n.template)).toEqual([
      "order_confirmed",
      "pick_order",
    ]);
    expect(next.assignments).toHaveLength(1);
    expect(next.assignments[0].subcontractorId).toBe("sub_socal");
    expect(next.orders[0].status).toBe("assigned");
  });

  it("is idempotent for a retried event", () => {
    const once = handleOrderPaid(createSeedState(now), harborOrder(), now);
    const twice = handleOrderPaid(once, harborOrder(), now);
    expect(twice).toBe(once);
    expect(twice.invoices).toHaveLength(1);
    expect(stockCases(twice.ledger, "JZ-169")).toBe(1010);
  });

  it("never double-invoices the same order under a new event id", () => {
    const once = handleOrderPaid(createSeedState(now), harborOrder(), now);
    const twice = handleOrderPaid(once, harborOrder({ eventId: "evt_2" }), now);
    expect(twice).toBe(once);
  });

  it("rejects an order that would dip into loose cases and changes nothing", () => {
    const state = createSeedState(now);
    const tooMany = harborOrder({
      lines: [{ sku: "JZ-64", pallets: 6, unitPricePerPalletCents: 60000 }],
    });
    expect(() => handleOrderPaid(state, tooMany, now)).toThrow(FulfillmentError);
    expect(stockCases(state.ledger, "JZ-64")).toBe(540);
  });

  it("rejects partial-pallet quantities", () => {
    const state = createSeedState(now);
    const bad = harborOrder({
      lines: [{ sku: "JZ-169", pallets: 1.5, unitPricePerPalletCents: 95000 }],
    });
    expect(() => handleOrderPaid(state, bad, now)).toThrow(FulfillmentError);
  });

  it("leaves the order unassigned and flags dispatch when no subcontractor fits", () => {
    const state = createSeedState(now);
    const next = handleOrderPaid(
      state,
      harborOrder({
        lines: [{ sku: "JZ-169", pallets: 5, unitPricePerPalletCents: 95000 }],
      }),
      now,
    );
    expect(next.assignments).toHaveLength(0);
    expect(next.orders[0].status).toBe("paid");
    expect(next.notifications[1].template).toBe("dispatch_needed");
  });
});

describe("advanceAssignment", () => {
  it("moves Assigned -> Picked Up -> Delivered and stops at Delivered", () => {
    let state = handleOrderPaid(createSeedState(now), harborOrder(), now);
    const id = state.assignments[0].id;
    state = advanceAssignment(state, id, now);
    expect(state.assignments[0].status).toBe("picked_up");
    expect(state.orders[0].status).toBe("picked_up");
    state = advanceAssignment(state, id, now);
    expect(state.orders[0].status).toBe("delivered");
    expect(advanceAssignment(state, id, now)).toBe(state);
  });
});
