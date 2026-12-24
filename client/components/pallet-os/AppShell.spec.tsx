import { configureStore } from "@reduxjs/toolkit";
import { fireEvent, render } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import authReducer from "@/store/slices/authSlice";
import deskReducer from "@/store/slices/conversationsSlice";
import opsReducer from "@/store/slices/opsSlice";
import AppShell from "./AppShell";

vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: { unread: 0 } }),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
  readApiError: () => ({ error: "errors.server" }),
}));

describe("AppShell", () => {
  it("keeps a mobile drawer trigger and a desktop rail that starts at 900px", () => {
    const store = configureStore({
      reducer: { auth: authReducer, ops: opsReducer, desk: deskReducer },
      preloadedState: {
        auth: {
          user: {
            id: "1",
            email: "alex@example.test",
            firstName: "Alex",
            lastName: "Gomez",
            superAdmin: true,
            role: "owner" as const,
            tenantId: "t",
            tenantName: "Jaztea",
            tenantSlug: "jaztea",
          },
          status: "ready" as const,
          requesting: false,
          verifying: false,
          error: null,
        },
      },
    });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/dashboard" element={<p>Home</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByRole("button", { name: /open navigation/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /alex gomez/i })).toHaveAttribute("href", "/profile");
    expect(screen.queryByRole("button", { name: /dark/i })).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.querySelector("aside")?.lastElementChild?.className).toContain("flex-col");
    expect(screen.getAllByText("Floor").length).toBeGreaterThan(0);
    expect(document.querySelector("aside")?.className).toContain("min-[900px]:flex");
    expect(document.querySelector("nav.fixed")?.className).toContain("min-[900px]:hidden");
    expect(document.querySelector("main")?.className).toContain("min-w-0");
    expect(screen.getByText("Home")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /open navigation/i }));
    const sheet = screen.getByRole("dialog", { name: "Menu" });
    expect(sheet.className).toContain("inset-x-0");
    expect(sheet.className).toContain("rounded-t-[22px]");
    expect(sheet.querySelector("nav")?.className).toContain("min-[360px]:grid-cols-2");
    expect(screen.getAllByRole("button", { name: /close navigation/i }).length).toBeGreaterThan(0);
  });
});
