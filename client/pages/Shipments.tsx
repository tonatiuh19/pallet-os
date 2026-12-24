import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import AnimatedNumber from "@/components/pallet-os/AnimatedNumber";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import FieldError from "@/components/pallet-os/FieldError";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import StatusPill from "@/components/pallet-os/StatusPill";
import { LoadingFrame, StatSkeleton } from "@/components/pallet-os/skeletons";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { formatUsd } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearOpsError, fetchPurchases, fetchShipments, savePurchase, type PurchaseRecord, type ShipmentRecord } from "@/store/slices/opsSlice";
import { useCan } from "@/hooks/use-can";

function dollars(cents: number) {
  return (cents / 100).toFixed(2);
}

export default function Shipments() {
  const { t } = useTranslation();
  const can = useCan();
  const dispatch = useAppDispatch();
  const { shipments, shipmentsPage, purchases, purchasesPage, purchaseSummary, seen, error, detail, saving } = useAppSelector((state) => state.ops);
  const receipts = useListControls("received");
  const buys = useListControls("series", "desc", "po");
  const [creating, setCreating] = useState(false);
  const [receipt, setReceipt] = useState<ShipmentRecord | null>(null);
  const [selected, setSelected] = useState<PurchaseRecord | null>(null);
  useEffect(() => {
    void dispatch(fetchShipments(receipts.query));
  }, [dispatch, receipts.query]);
  useEffect(() => {
    void dispatch(fetchPurchases(buys.query));
  }, [dispatch, buys.query]);
  useLiveRefresh(() => void dispatch(fetchShipments(receipts.query)));
  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected
      ? { series: selected.series, vendor: selected.vendor, buyer: selected.buyer || "", invoiced: dollars(selected.invoicedCents), paid: dollars(selected.paidCents), status: selected.status, notes: selected.notes || "" }
      : { series: "", vendor: "", buyer: "", invoiced: "", paid: "0", status: "outstanding", notes: "" },
    validationSchema: Yup.object({
      series: Yup.string().required("validation.required"),
      vendor: Yup.string().required("validation.required"),
      invoiced: Yup.number().typeError("validation.money").min(0, "validation.money").required("validation.required"),
      paid: Yup.number().typeError("validation.money").min(0, "validation.money"),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(savePurchase({
        id: selected?.id,
        series: values.series,
        vendor: values.vendor,
        buyer: values.buyer,
        invoicedCents: Math.round(Number(values.invoiced) * 100),
        paidCents: Math.round(Number(values.paid || 0) * 100),
        status: values.status,
        notes: values.notes,
      }));
      if (savePurchase.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        void dispatch(fetchPurchases(buys.query));
      }
    },
  });
  const editor = (
    <form className="grid gap-3" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("inventory.series")} aria-label={t("inventory.series")} {...form.getFieldProps("series")} />
      <input className={fieldClass} placeholder={t("shipments.vendor")} aria-label={t("shipments.vendor")} {...form.getFieldProps("vendor")} />
      <input className={fieldClass} placeholder={t("shipments.buyer")} aria-label={t("shipments.buyer")} {...form.getFieldProps("buyer")} />
      <input className={fieldClass} type="number" step="0.01" min={0} placeholder={t("shipments.invoiced")} aria-label={t("shipments.invoiced")} {...form.getFieldProps("invoiced")} />
      <input className={fieldClass} type="number" step="0.01" min={0} placeholder={t("shipments.paid")} aria-label={t("shipments.paid")} {...form.getFieldProps("paid")} />
      <select className={fieldClass} aria-label={t("grid.status")} {...form.getFieldProps("status")}>
        {["outstanding", "partial", "paid"].map((value) => <option key={value} value={value}>{t(`shipments.status.${value}`)}</option>)}
      </select>
      <textarea className={`${fieldClass} h-24 py-2`} placeholder={t("customers.notes")} aria-label={t("customers.notes")} {...form.getFieldProps("notes")} />
      {(["series", "vendor", "invoiced", "paid"] as const).map((name) => <FieldError key={name} form={form} name={name} />)}
      <ErrorNote error={error} detail={detail} />
      {can("managePurchases") ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("shipments.add")}</button> : null}
    </form>
  );
  return (
    <section className="min-w-0">
      <h1 className="font-display text-4xl text-tea-900">{t("shipments.title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("shipments.lede")}</p>
      <ErrorNote error={error} detail={detail} />
      {purchaseSummary ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <article className="rounded-3xl bg-tea-900 p-5 text-jasmine"><p className="text-xs">{t("shipments.invoiced")}</p><p className="font-display text-3xl"><AnimatedNumber value={purchaseSummary.invoicedCents} format={formatUsd} /></p></article>
          <article className="rounded-3xl border border-border bg-card p-5"><p className="text-xs text-muted-foreground">{t("shipments.paid")}</p><p className="font-display text-3xl"><AnimatedNumber value={purchaseSummary.paidCents} format={formatUsd} /></p></article>
          <article className="rounded-3xl border border-border bg-card p-5"><p className="text-xs text-muted-foreground">{t("shipments.outstanding")}</p><p className="font-display text-3xl text-amber-deep"><AnimatedNumber value={purchaseSummary.outstandingCents} format={formatUsd} /></p></article>
        </div>
      ) : !seen.purchases ? (
        <LoadingFrame>
          <StatSkeleton className="mt-6" />
        </LoadingFrame>
      ) : null}
      <h2 className="mt-8 font-display text-2xl">{t("shipments.received")}</h2>
      <RecordSurface mode="edit" open={Boolean(receipt)} title={receipt ? `#${receipt.series}` : t("shipments.receipt")} onOpenChange={(open) => { if (!open) setReceipt(null); }}>
        {receipt ? (
          <div className="space-y-2 text-sm">
            <p>{receipt.vendor}</p>
            <p className="text-muted-foreground">{receipt.receivedOn}</p>
            <p>{receipt.lines.map((line) => `${line.sku} ${line.cases}`).join(" · ")}</p>
          </div>
        ) : null}
      </RecordSurface>
      <DataGrid
        data={shipments}
        rowKey={(row) => row.id}
        isLoading={!seen.shipments && shipments.length === 0}
        q={receipts.q}
        onQ={receipts.setQ}
        sortBy={receipts.sortBy}
        sortDir={receipts.sortDir}
        onSort={receipts.onSort}
        page={shipmentsPage}
        onPageChange={receipts.setPage}
        onRowClick={(row) => setReceipt(row)}
        columns={[
          { key: "series", label: "#", sortable: true, render: (row) => row.series },
          { key: "vendor", label: t("shipments.vendor"), sortable: true, render: (row) => row.vendor },
          { key: "received", label: t("invoices.issued"), sortable: true, render: (row) => row.receivedOn || "" },
          { key: "lines", label: t("common.cases"), render: (row) => row.lines.map((line) => `${line.sku} ${line.cases}`).join(" · ") },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <h2 className="font-display text-xl">#{row.series} · {row.vendor}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{row.receivedOn}</p>
            <p className="text-sm">{row.lines.map((line) => `${line.sku} ${line.cases}`).join(" · ")}</p>
          </article>
        )}
      />
      <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-2xl">{t("shipments.purchases")}</h2>
        {can("managePurchases") ? <button className={amberButton} type="button" onClick={() => { dispatch(clearOpsError()); setSelected(null); setCreating(true); }}>{t("shipments.add")}</button> : null}
      </div>
      <RecordSurface mode="create" open={creating} title={t("shipments.add")} onOpenChange={(open) => { setCreating(open); if (!open) form.resetForm(); }}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("shipments.edit")} onOpenChange={(open) => { if (!open) { setSelected(null); form.resetForm(); } }}>{editor}</RecordSurface>
      <DataGrid
        data={purchases}
        rowKey={(row) => row.id}
        isLoading={!seen.purchases && purchases.length === 0}
        q={buys.q}
        onQ={buys.setQ}
        status={buys.status}
        onStatus={buys.setStatus}
        statuses={["outstanding", "partial", "paid"].map((value) => ({ value, label: t(`shipments.status.${value}`) }))}
        sortBy={buys.sortBy}
        sortDir={buys.sortDir}
        onSort={buys.onSort}
        page={purchasesPage}
        onPageChange={buys.setPage}
        onRowClick={(row) => { dispatch(clearOpsError()); setCreating(false); setSelected(row); }}
        columns={[
          { key: "series", label: "#", sortable: true, render: (row) => row.series },
          { key: "vendor", label: t("shipments.vendor"), sortable: true, render: (row) => row.vendor },
          { key: "invoiced", label: t("shipments.invoiced"), sortable: true, render: (row) => formatUsd(row.invoicedCents) },
          { key: "paid", label: t("shipments.paid"), sortable: true, render: (row) => formatUsd(row.paidCents) },
          { key: "status", label: t("grid.status"), render: (row) => <StatusPill key={row.status} status={row.status} label={t(`shipments.status.${row.status}`)} /> },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl">#{row.series}</h2>
              <StatusPill key={row.status} status={row.status} label={t(`shipments.status.${row.status}`)} />
            </div>
            <p className="mt-1 text-sm">{row.vendor}</p>
            <p className="text-sm text-muted-foreground">{formatUsd(row.paidCents)} / {formatUsd(row.invoicedCents)}</p>
          </article>
        )}
      />
    </section>
  );
}
