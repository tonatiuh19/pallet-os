import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";
import { rootReducer } from "@/store";
import { fetchCustomers, fetchSubs } from "@/store/slices/opsSlice";
import { fetchConversation } from "@/store/slices/conversationsSlice";

const page = { page: 1, limit: 25, total: 1, totalPages: 1 };
const subs = (name: string) => ({ subcontractors: [{ id: 1, name }], page }) as never;
const make = () => configureStore({ reducer: rootReducer });

describe("out-of-order responses", () => {
  it("an older list response does not replace a newer one", () => {
    const store = make();
    store.dispatch(fetchSubs.pending("old", { status: "paused" }));
    store.dispatch(fetchSubs.pending("new", {}));
    store.dispatch(fetchSubs.fulfilled(subs("Newest"), "new", {}));
    store.dispatch(fetchSubs.fulfilled(subs("Stale"), "old", { status: "paused" }));
    expect(store.getState().ops.subcontractors[0].name).toBe("Newest");
  });

  it("an older failure does not show an error over a newer success", () => {
    const store = make();
    store.dispatch(fetchSubs.pending("old", {}));
    store.dispatch(fetchSubs.pending("new", {}));
    store.dispatch(fetchSubs.fulfilled(subs("Newest"), "new", {}));
    store.dispatch(fetchSubs.rejected(new Error("late"), "old", {}, { error: "errors.server" } as never, undefined as never));
    expect(store.getState().ops.error).toBeNull();
  });

  it("customers and leads load side by side", () => {
    const store = make();
    store.dispatch(fetchCustomers.pending("a", { kind: "account" }));
    store.dispatch(fetchCustomers.pending("b", { kind: "lead" }));
    store.dispatch(fetchCustomers.fulfilled({ kind: "account", customers: [{ id: "c1" }], page } as never, "a", { kind: "account" }));
    store.dispatch(fetchCustomers.fulfilled({ kind: "lead", customers: [{ id: "l1" }], page } as never, "b", { kind: "lead" }));
    expect(store.getState().ops.customers).toHaveLength(1);
    expect(store.getState().ops.leads).toHaveLength(1);
  });

  it("the thread opened last stays open", () => {
    const store = make();
    const thread = (id: number) => ({ thread: { id, unreadCount: 0 }, messages: [] }) as never;
    store.dispatch(fetchConversation.pending("one", 1));
    store.dispatch(fetchConversation.pending("two", 2));
    store.dispatch(fetchConversation.fulfilled(thread(2), "two", 2));
    store.dispatch(fetchConversation.fulfilled(thread(1), "one", 1));
    expect(store.getState().desk.thread?.id).toBe(2);
  });

  it("a read started before the session changed is dropped", () => {
    const store = make();
    store.dispatch(fetchSubs.pending("old", {}));
    store.dispatch({ type: "auth/logout/fulfilled" });
    store.dispatch(fetchSubs.fulfilled(subs("Other company"), "old", {}));
    expect(store.getState().ops.subcontractors).toHaveLength(0);
  });
});
