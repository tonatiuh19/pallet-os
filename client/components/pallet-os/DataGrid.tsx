import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
          <div className="grid gap-3 min-[900px]:hidden">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="space-y-2 rounded-3xl border border-border bg-card p-5">
                <Skeleton className="h-6 w-1/2" style={{ animationDelay: `${index * 80}ms` }} />
                <Skeleton className="h-4 w-2/3" style={{ animationDelay: `${index * 80 + 40}ms` }} />
              </div>
            ))}
          </div>
          <div className="hidden min-w-0 max-w-full min-[900px]:block">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex gap-4 border-b border-border py-3">
                {columns.slice(0, 5).map((column) => (
                  <Skeleton key={column.key} className="h-4 min-w-0 flex-1" style={{ animationDelay: `${index * 70}ms` }} />
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("grid.empty")}</p>
      ) : (
        <>
          {mobileCard ? (
            <div className="grid gap-3 min-[900px]:hidden">
              {data.map((item) => (
                <div
                  key={rowKey(item)}
                  className={onRowClick ? "cursor-pointer" : undefined}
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
                        <button type="button" className="inline-flex items-center gap-1" onClick={() => onSort(column.key)}>
                          {column.label}
                          {sortBy === column.key ? (sortDir === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
                        </button>
                      ) : column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((item) => (
                  <TableRow
                    key={rowKey(item)}
                    className={onRowClick ? "cursor-pointer" : undefined}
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
