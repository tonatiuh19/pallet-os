import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useListControls } from "./useListControls";

describe("useListControls", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the current page when search text has not changed", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useListControls("name"));
    act(() => {
      result.current.setPage(2);
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.page).toBe(2);
    expect(result.current.query.page).toBe(2);
  });

  it("returns to the first page after the search text changes", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useListControls("name"));
    act(() => {
      result.current.setPage(3);
      result.current.setQ("dock");
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.query.q).toBe("dock");
    expect(result.current.page).toBe(1);
  });
});
