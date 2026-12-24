import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, PackageOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { GridRowsSkeleton } from "@/components/pallet-os/skeletons";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fieldClass } from "@/components/pallet-os/forms";
import { cn } from "@/lib/utils";
import type { PageInfo } from "@/store/slices/opsSlice";

export type DataGridColumn<T> = {
  key: string;
  label: string;
  sortable?: boolean;
  className?: string;
  render?: (item: T) => ReactNode;
};

type Props<T> = {
  data: T[];
  columns: DataGridColumn<T>[];
  rowKey: (item: T) => string | number;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  onSort?: (key: string) => void;
  page?: PageInfo | null;
  onPageChange?: (page: number) => void;
  isLoading?: boolean;
  onRowClick?: (item: T) => void;
  mobileCard?: (item: T) => ReactNode;
  q: string;
  onQ: (value: string) => void;
  status?: string;
  onStatus?: (value: string) => void;
  statuses?: { value: string; label: string }[];
};

const NONE: ReadonlySet<string> = new Set();

/** Keys that appeared while the view stayed the same: a live arrival, not a new page or search. */
function useFreshKeys(keys: string[], view: string) {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(NONE);
  const known = useRef<ReadonlySet<string>>(NONE);
  const joined = keys.join("|");
  useEffect(() => {
    known.current = NONE;
  }, [view]);
  useEffect(() => {
    const now = joined ? joined.split("|") : [];
    const added = known.current.size ? now.filter((key) => !known.current.has(key)) : [];
    known.current = new Set(now);
    setFresh(added.length && added.length <= 3 ? new Set(added) : NONE);
    if (!added.length) return;
    const id = window.setTimeout(() => setFresh(NONE), 2600);
    return () => window.clearTimeout(id);
  }, [joined]);
  return fresh;
}

function step(index: number) {
  return { "--i": Math.min(index, 10) } as CSSProperties;
}

export function DataGrid<T>({
  data,
  columns,
  rowKey,
  sortBy = "",
  sortDir = "desc",
  onSort,
  page,
  onPageChange,
  isLoading = false,
  onRowClick,
  mobileCard,
  q,
  onQ,
  status = "",
  onStatus,
  statuses = [],
}: Props<T>) {
  const { t } = useTranslation();
  const from = page && page.total ? (page.page - 1) * page.limit + 1 : 0;
  const to = page ? Math.min(page.page * page.limit, page.total) : data.length;

  const fresh = useFreshKeys(data.map((item) => String(rowKey(item))), [q, status, sortBy, sortDir, page?.page].join("|"));

  return (
    <div className="mt-6 min-w-0">
      <div className="mb-3 flex min-w-0 flex-col gap-2 sm:flex-row">
        <input
          className={fieldClass}
          value={q}
          placeholder={t("grid.search")}
          aria-label={t("grid.search")}
          onChange={(event) => onQ(event.target.value)}
        />
        {statuses.length && onStatus ? (
          <select className={`${fieldClass} sm:max-w-[220px]`} aria-label={t("grid.status")} value={status} onChange={(event) => onStatus(event.target.value)}>
            <option value="">{t("grid.anyStatus")}</option>
            {statuses.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </select>
        ) : null}
      </div>
      {isLoading ? (
        <div role="status" aria-busy="true" aria-live="polite">
          <p className="sr-only">{t("common.loading")}</p>
          <GridRowsSkeleton columns={columns.length} />
        </div>
      ) : data.length === 0 ? (
        <div className="pallet-rise flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border px-6 py-12 text-center">
          <span className="pallet-pop grid h-12 w-12 place-items-center rounded-2xl bg-tea-50 text-tea-700"><PackageOpen className="h-5 w-5" aria-hidden /></span>
          <p className="text-sm text-muted-foreground">{t("grid.empty")}</p>
        </div>
      ) : (
        <>
          {mobileCard ? (
            <div className="grid gap-3 min-[900px]:hidden">
              {data.map((item, index) => (
                <div
                  key={rowKey(item)}
                  style={step(index)}
                  className={cn("min-w-0 rounded-3xl", fresh.has(String(rowKey(item))) ? "pallet-fresh" : "pallet-rise", onRowClick && "pallet-tap cursor-pointer")}
                  onClick={onRowClick ? (event) => { if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea, label")) return; onRowClick(item); } : undefined}
                >
                  {mobileCard(item)}
                </div>
              ))}
            </div>
          ) : null}
          <div className={cn("max-w-full min-w-0 overflow-x-auto", mobileCard && "hidden min-[900px]:block")}>
            <Table className="min-w-[48rem] whitespace-nowrap">
              <TableHeader>
                <TableRow>
                  {columns.map((column) => (
                    <TableHead key={column.key} className={column.className}>
                      {column.sortable && onSort ? (
                        <button type="button" className="inline-flex items-center gap-1 transition-colors hover:text-tea-900" onClick={() => onSort(column.key)}>
                          {column.label}
                          {sortBy === column.key ? (sortDir === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
                        </button>
                      ) : column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((item, index) => (
                  <TableRow
                    key={rowKey(item)}
                    style={step(index)}
                    className={cn(fresh.has(String(rowKey(item))) ? "pallet-fresh" : "pallet-rise", onRowClick && "cursor-pointer")}
                    onClick={onRowClick ? (event) => { if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea, label")) return; onRowClick(item); } : undefined}
                  >
                    {columns.map((column) => (
                      <TableCell key={column.key} className={column.className}>
                        {column.render ? column.render(item) : String((item as Record<string, unknown>)[column.key] ?? "")}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      {page && page.totalPages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>{t("grid.showing", { from, to, total: page.total })}</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" aria-label={t("grid.previous")} disabled={page.page <= 1} onClick={() => onPageChange?.(page.page - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span>{t("grid.page", { page: page.page, pages: page.totalPages })}</span>
            <Button type="button" variant="outline" size="sm" aria-label={t("grid.next")} disabled={page.page >= page.totalPages} onClick={() => onPageChange?.(page.page + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
