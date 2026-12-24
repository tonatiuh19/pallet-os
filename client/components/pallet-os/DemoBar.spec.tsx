import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { rootReducer } from "@/store";
import DemoBar from "./DemoBar";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  readApiError: () => ({ error: "errors.server" }),
}));

const user = {
  id: "1", email: "maya@demo.example", firstName: "Maya", lastName: "Torres", superAdmin: false, role: "owner" as const,
  tenantId: "t", tenantName: "Demo", tenantSlug: "demo-1", demo: { expiresAt: new Date(Date.now() + 5 * 3_600_000).toISOString() },
};

function open() {
  const store = configureStore({ reducer: rootReducer });
  store.dispatch({ type: "auth/demo/fulfilled", payload: user });
  render(<Provider store={store}><MemoryRouter><DemoBar onLeave={() => undefined} /></MemoryRouter></Provider>);
  return store;
}

describe("DemoBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(api.post).mockResolvedValue({ data: { event: { id: "0", kind: "order", name: "Mercado", ref: "PO1", pallets: 2, amountCents: 5000, invoiceNumber: null, at: new Date().toISOString() } } });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("plays events by itself, lists them, links to the demo shop, and stops when paused", async () => {
    const store = open();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(api.post).toHaveBeenCalledWith("/demo/pulse");
    expect(store.getState().demo.tick).toBe(1);
    expect(screen.getAllByText("Mercado ordered 2 pallets").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Open the demo activity" }));
    expect(screen.getByRole("link", { name: /Place an order as a customer/ })).toHaveAttribute("href", "/shop/demo-1");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("drops one company's rows when the session changes", () => {
    const store = open();
    store.dispatch({ type: "ops/orders/fulfilled", payload: { orders: [{ id: 1 }], page: {}, open: 1 } });
    expect(store.getState().ops.orders).toHaveLength(1);
    store.dispatch({ type: "auth/logout/fulfilled" });
    expect(store.getState().ops.orders).toHaveLength(0);
    expect(store.getState().demo.tick).toBe(0);
  });
});
