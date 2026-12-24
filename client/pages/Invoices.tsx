import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import StatusPill from "@/components/pallet-os/StatusPill";
import { useListControls } from "@/components/pallet-os/useListControls";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { formatUsd } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchInvoices, type InvoiceRecord } from "@/store/slices/opsSlice";

export default function Invoices() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { invoices, invoicesPage, seen } = useAppSelector((state) => state.ops);
  const list = useListControls("number", "desc");
  const [selected, setSelected] = useState<InvoiceRecord | null>(null);
  useEffect(() => {
    void dispatch(fetchInvoices(list.query));
  }, [dispatch, list.query]);
  useLiveRefresh(() => void dispatch(fetchInvoices(list.query)));
  return (
    <section className="min-w-0">
      <h1 className="font-display text-4xl text-tea-900">{t("invoices.title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("invoices.lede")}</p>
      <RecordSurface mode="edit" open={Boolean(selected)} title={selected ? `#${selected.number}` : t("invoices.view")} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        {selected ? (
          <div className="space-y-2 text-sm">
            <p className="text-base font-semibold text-tea-900">{selected.billCompany || selected.billName}</p>
            <p>{t(`invoices.status.${selected.status}`)} · {selected.issueOn}</p>
            <p>{t("common.total")} {formatUsd(selected.totalCents)}</p>
            <p>{t("invoices.amountDue")} {formatUsd(selected.totalCents - selected.paidCents)}</p>
            <a className="font-semibold text-tea-700" href={`/api/invoices/${selected.id}/pdf`} target="_blank" rel="noreferrer">{t("invoices.pdf")}</a>
          </div>
        ) : null}
      </RecordSurface>
      <DataGrid
        data={invoices}
        rowKey={(row) => row.id}
        isLoading={!seen.invoices && invoices.length === 0}
        q={list.q}
        onQ={list.setQ}
        status={list.status}
        onStatus={list.setStatus}
        statuses={["paid", "outstanding", "void"].map((value) => ({ value, label: t(`invoices.status.${value}`) }))}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={invoicesPage}
        onPageChange={list.setPage}
        onRowClick={(row) => setSelected(row)}
        columns={[
          { key: "number", label: "#", sortable: true, render: (row) => row.number },
          { key: "name", label: t("shop.name"), sortable: true, render: (row) => row.billCompany || row.billName || "" },
          { key: "status", label: t("grid.status"), sortable: true, render: (row) => <StatusPill key={row.status} status={row.status} label={t(`invoices.status.${row.status}`)} /> },
          { key: "issued", label: t("invoices.issued"), sortable: true, render: (row) => row.issueOn },
          { key: "total", label: t("common.total"), sortable: true, render: (row) => formatUsd(row.totalCents) },
          { key: "due", label: t("invoices.amountDue"), render: (row) => formatUsd(row.totalCents - row.paidCents) },
          { key: "pdf", label: t("invoices.pdf"), render: (row) => <a className="font-semibold text-tea-700" href={`/api/invoices/${row.id}/pdf`} target="_blank" rel="noreferrer">{t("invoices.pdf")}</a> },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl">#{row.number}</h2>
              <StatusPill key={row.status} status={row.status} label={t(`invoices.status.${row.status}`)} />
            </div>
            <p className="mt-1 text-sm">{row.billCompany || row.billName}</p>
            <p className="text-sm text-muted-foreground">{row.issueOn} · {formatUsd(row.totalCents)}</p>
            <a className="mt-3 inline-block text-sm font-semibold text-tea-700" href={`/api/invoices/${row.id}/pdf`} target="_blank" rel="noreferrer">{t("invoices.pdf")}</a>
          </article>
        )}
      />
    </section>
  );
}
