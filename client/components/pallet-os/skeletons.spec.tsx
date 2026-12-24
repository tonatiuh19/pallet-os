import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageSkeleton, ShellSkeleton } from "./skeletons";
import { NAV_ITEMS } from "./AppShell";

describe("ShellSkeleton", () => {
  it("mirrors the signed-in chrome while the session loads", () => {
    render(<ShellSkeleton />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(document.querySelector("aside")?.className).toContain("min-[900px]:flex");
    expect(document.querySelector("main")?.className).toContain("min-w-0");
    expect(document.querySelector(".grid-cols-5")?.className).toContain("min-[900px]:hidden");
  });

  it("draws bones for every page in the menu", () => {
    for (const path of [...NAV_ITEMS.map((item) => item.to), "/profile"]) {
      const { container, unmount } = render(<PageSkeleton path={path} />);
      expect(container.querySelectorAll(".pallet-bone").length, path).toBeGreaterThan(8);
      unmount();
    }
  });
});
