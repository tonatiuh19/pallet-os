import { configureStore } from "@reduxjs/toolkit";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import authReducer, { fetchMe, type SessionUser } from "./authSlice";

vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
  readApiError: (error: { response?: { data?: { error?: string } } }) => ({
    error: error.response?.data?.error || "errors.server",
  }),
}));

const member: SessionUser = {
  id: "1",
  email: "ada@example.test",
  firstName: "Ada",
  lastName: "Gomez",
  superAdmin: false,
  role: "owner",
  tenantId: "t",
  tenantName: "Floor",
  tenantSlug: "floor",
};

describe("session restore", () => {
  it("keeps the member when the check fails for a reason other than a signed-out session", async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ data: { user: member } });
    const store = configureStore({ reducer: { auth: authReducer } });
    await store.dispatch(fetchMe());
    vi.mocked(api.get).mockRejectedValueOnce({ response: { status: 500, data: { error: "errors.server" } } });
    await store.dispatch(fetchMe());
    expect(store.getState().auth.user?.email).toBe("ada@example.test");
    vi.mocked(api.get).mockRejectedValueOnce({ response: { status: 401, data: { error: "auth.required" } } });
    await store.dispatch(fetchMe());
    expect(store.getState().auth.user).toBeNull();
  });
});
