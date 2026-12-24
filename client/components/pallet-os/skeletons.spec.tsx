import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ShellSkeleton } from "./skeletons";

describe("ShellSkeleton", () => {
  it("mirrors the signed-in chrome while the session loads", () => {
    render(<ShellSkeleton />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(document.querySelector("aside")?.className).toContain("min-[900px]:flex");
    expect(document.querySelector("main")?.className).toContain("min-w-0");
    expect(document.querySelector(".grid-cols-5")?.className).toContain("min-[900px]:hidden");
  });
});
