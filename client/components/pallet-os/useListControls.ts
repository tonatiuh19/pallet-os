import { useEffect, useMemo, useRef, useState } from "react";
import type { ListQuery } from "@/store/slices/opsSlice";

function readParams(prefix: string) {
  const params = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const get = (name: string) => params.get(`${prefix}${name}`);
  const page = Number(get("page"));
  const dir = get("dir");
  return {
    q: get("q") || "",
    page: Number.isInteger(page) && page > 0 ? page : 1,
    sort: get("sort") || "",
    dir: dir === "asc" || dir === "desc" ? (dir as "asc" | "desc") : null,
    status: get("status") || "",
  };
}

/**
 * Grid search/sort/page/status state, mirrored to the URL (`?q=&page=&sort=&dir=&status=`) so reloads and
 * shared links keep the view. Pass `urlPrefix` when one page has two grids (e.g. "po" gives `?poq=`).
 */
export function useListControls(sort: string, dir: "asc" | "desc" = "desc", urlPrefix = "") {
  const [initial] = useState(() => readParams(urlPrefix));
  const [q, setQ] = useState(initial.q);
  const [debounced, setDebounced] = useState(initial.q.trim());
  const [page, setPage] = useState(initial.page);
  const [sortBy, setSortBy] = useState(initial.sort || sort);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initial.dir || dir);
  const [status, setStatusValue] = useState(initial.status);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const put = (name: string, value: string, fallback: string) => {
      if (value && value !== fallback) params.set(`${urlPrefix}${name}`, value);
      else params.delete(`${urlPrefix}${name}`);
    };
    put("q", debounced, "");
    put("page", String(page), "1");
    put("sort", sortBy, sort);
    put("dir", sortDir, dir);
    put("status", status, "");
    const search = params.toString();
    const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [debounced, page, sortBy, sortDir, status, sort, dir, urlPrefix]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(q.trim()), 250);
    return () => window.clearTimeout(id);
  }, [q]);

  const skipPageReset = useRef(true);
  useEffect(() => {
    if (skipPageReset.current) {
      skipPageReset.current = false;
      return;
    }
    setPage(1);
  }, [debounced]);

  const query = useMemo<ListQuery>(
    () => ({ q: debounced, page, limit: 25, sort: sortBy, dir: sortDir, status: status || undefined }),
    [debounced, page, sortBy, sortDir, status],
  );

  return {
    q,
    setQ,
    page,
    setPage,
    sortBy,
    sortDir,
    status,
    setStatus: (value: string) => {
      setStatusValue(value);
      setPage(1);
    },
    onSort: (key: string) => {
      setPage(1);
      if (key === sortBy) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
      else {
        setSortBy(key);
        setSortDir("asc");
      }
    },
    query,
  };
}
