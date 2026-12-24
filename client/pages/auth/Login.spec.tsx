import { configureStore } from "@reduxjs/toolkit";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { api } from "@/lib/api";
import authReducer from "@/store/slices/authSlice";
import opsReducer from "@/store/slices/opsSlice";
import Login from "./Login";

vi.mock("@/lib/api", () => ({
  api: {
    post: vi.fn().mockResolvedValue({ data: { ok: true } }),
    get: vi.fn().mockRejectedValue(new Error("no session")),
    interceptors: { request: { use: vi.fn() } },
  },
  readApiError: () => ({ error: "errors.server" }),
}));

const member = {
  id: "1",
  email: "ada@example.test",
  firstName: "Ada",
  lastName: "Gomez",
  superAdmin: false,
  role: "owner" as const,
  tenantId: "t",
  tenantName: "Floor",
  tenantSlug: "floor",
};

function renderLogin() {
  const store = configureStore({ reducer: { auth: authReducer, ops: opsReducer } });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/login"]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/dashboard" element={<h1>Desk</h1>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

describe("Login", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    vi.mocked(api.get).mockRejectedValue(new Error("no session"));
  });

  afterEach(() => {
    cleanup();
  });

  it("opens the desk when a session is already stored", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { user: member } });
    renderLogin();
    expect(await screen.findByRole("heading", { name: "Desk" })).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/auth/me");
  });

  it("uses two full-height columns and asks for an email before the code", async () => {
    renderLogin();
    expect(await screen.findByRole("heading", { name: /sign in to pallet os/i })).toBeInTheDocument();
    expect(screen.getByText(/run the team/i)).toBeInTheDocument();
    expect(document.querySelector("video source")?.getAttribute("src")).toBe("/brand/login-team.mp4");
    expect(document.querySelector(".h-\\[100dvh\\]")).toBeTruthy();
    await userEvent.type(screen.getByLabelText(/email/i), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: /email me a code/i }));
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
  });

  it("keeps the code step when a tap lands outside the squares", async () => {
    renderLogin();
    await userEvent.type(await screen.findByLabelText(/email/i), "ada@example.test");
    await userEvent.click(screen.getByRole("button", { name: /email me a code/i }));
    expect(await screen.findByText(/a new code can be sent in 5:00/i)).toBeInTheDocument();
    expect(screen.getByText(/check spam/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /resend code/i })).toBeDisabled();
    await userEvent.click(screen.getByRole("heading", { name: /check your email/i }));
    expect(screen.getByLabelText("Digit 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /different email/i }), { detail: 1 });
    expect(screen.getByLabelText("Digit 1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /different email/i }));
    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
  });

  it("signs in when a six-digit code is pasted", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ok: true, user: { id: "1" } } });
    renderLogin();
    await userEvent.type(await screen.findByLabelText(/email/i), "ada@example.test");
    await userEvent.click(screen.getByRole("button", { name: /email me a code/i }));
    const first = await screen.findByLabelText("Digit 1");
    expect(screen.getAllByRole("textbox")).toHaveLength(6);
    await userEvent.click(first);
    await userEvent.paste("12 3456");
    expect(api.post).toHaveBeenCalledWith("/auth/verify-otp", { email: "ada@example.test", code: "123456" });
  });
});
