import { configureStore } from "@reduxjs/toolkit";
import { render } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import authReducer, { type SessionUser } from "@/store/slices/authSlice";
import Profile from "./Profile";

vi.mock("@/lib/api", () => ({
  api: {
    patch: vi.fn(),
    delete: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
  readApiError: () => ({ error: "errors.server" }),
}));

const base: SessionUser = {
  id: "1",
  email: "ada@example.test",
  firstName: "Ada",
  lastName: "Floor",
  preferredLanguage: "en",
  superAdmin: false,
  role: "owner",
  tenantId: "t",
  tenantName: "Floor",
  tenantSlug: "floor",
};

function renderProfile(avatarUrl?: string) {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: {
      auth: {
        user: { ...base, avatarUrl: avatarUrl || null },
        status: "ready" as const,
        requesting: false,
        verifying: false,
        error: null,
      },
    },
  });
  return render(
    <Provider store={store}>
      <Profile />
    </Provider>,
  );
}

describe("Profile", () => {
  it("offers remove only when a photo is saved", async () => {
    const { unmount } = renderProfile();
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
    unmount();
    vi.mocked(api.delete).mockResolvedValue({ data: { user: { ...base, avatarUrl: null } } });
    renderProfile("https://example.test/avatar.jpg");
    await userEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(api.delete).toHaveBeenCalledWith("/me/avatar");
  });
});
