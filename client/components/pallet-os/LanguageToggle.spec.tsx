import { configureStore } from "@reduxjs/toolkit";
import { cleanup, render } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { api } from "@/lib/api";
import authReducer, { type SessionUser } from "@/store/slices/authSlice";
import LanguageToggle from "./LanguageToggle";

vi.mock("@/lib/api", () => ({
  api: {
    patch: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
  readApiError: () => ({ error: "errors.server" }),
}));

const user: SessionUser = {
  id: "1",
  email: "ada@example.test",
  firstName: "Ada",
  lastName: "Floor",
  phone: "2135550199",
  preferredLanguage: "en",
  superAdmin: false,
  role: "owner",
  tenantId: "t",
  tenantName: "Floor",
  tenantSlug: "floor",
};

function renderToggle(signedIn: boolean) {
  const store = configureStore({
    reducer: { auth: authReducer },
    preloadedState: signedIn
      ? { auth: { user, status: "ready" as const, requesting: false, verifying: false, error: null } }
      : undefined,
  });
  return render(
    <Provider store={store}>
      <LanguageToggle />
    </Provider>,
  );
}

describe("LanguageToggle", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(async () => {
    vi.mocked(api.patch).mockReset();
    await i18n.changeLanguage("en");
  });

  it("keeps a signed-out switch on this browser", async () => {
    renderToggle(false);
    await userEvent.click(screen.getByRole("button", { name: "ES" }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(i18n.language.startsWith("es")).toBe(true);
  });

  it("saves only the language when someone is signed in", async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { user: { ...user, preferredLanguage: "es" } } });
    renderToggle(true);
    await userEvent.click(screen.getByRole("button", { name: "ES" }));
    expect(api.patch).toHaveBeenCalledWith("/me", { preferredLanguage: "es" });
  });
});
