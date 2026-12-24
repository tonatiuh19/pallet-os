import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import RecordSurface from "./RecordSurface";

function match(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

describe("RecordSurface", () => {
  beforeEach(() => match(false));
  afterEach(() => cleanup());

  it("centers a create dialog", () => {
    render(<RecordSurface mode="create" open title="Add account" onOpenChange={() => undefined}><p>Form</p></RecordSurface>);
    expect(screen.getByRole("dialog", { name: "Add account" })).toHaveClass("-translate-x-1/2");
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("pins an edit panel to the right", () => {
    render(<RecordSurface mode="edit" open title="Edit account" onOpenChange={() => undefined}><p>Form</p></RecordSurface>);
    expect(screen.getByRole("dialog", { name: "Edit account" })).toHaveClass("right-0");
  });

  it("uses a bottom sheet on a phone", () => {
    match(true);
    render(<RecordSurface mode="create" open title="Add account" onOpenChange={() => undefined}><p>Form</p></RecordSurface>);
    expect(screen.getByRole("dialog", { name: "Add account" }).className).toContain("bottom-[calc(4.5rem+env(safe-area-inset-bottom))]");
  });
});