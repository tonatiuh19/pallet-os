import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import FieldError from "@/components/pallet-os/FieldError";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import StatusPill from "@/components/pallet-os/StatusPill";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearOpsError, convertLead, fetchCustomers, saveCustomer, type CustomerRecord } from "@/store/slices/opsSlice";

const empty = { name: "", company: "", email: "", phone: "", source: "website", leadStatus: "new", notes: "" };

export default function Leads() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { leads, leadsPage, seen, error, detail, saving } = useAppSelector((state) => state.ops);
  const list = useListControls("updated");
  const can = useCan();
  const canWrite = can("manageCustomers");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<CustomerRecord | null>(null);
  useEffect(() => {
    void dispatch(fetchCustomers({ kind: "lead", ...list.query }));
  }, [dispatch, list.query]);
  const refresh = () => void dispatch(fetchCustomers({ kind: "lead", ...list.query }));
  useLiveRefresh(refresh);
  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected
      ? { name: selected.name, company: selected.company || "", email: selected.email || "", phone: selected.phone || "", source: selected.source || "", leadStatus: selected.leadStatus || "new", notes: selected.notes || "" }
      : empty,
    validationSchema: Yup.object({ name: Yup.string().required("validation.required") }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(saveCustomer({ ...values, kind: "lead", id: selected?.id }));
      if (saveCustomer.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        refresh();
      }
    },
  });
  const editor = (
    <form className="grid gap-3" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("shop.name")} aria-label={t("shop.name")} {...form.getFieldProps("name")} />
      <input className={fieldClass} placeholder={t("shop.company")} aria-label={t("shop.company")} {...form.getFieldProps("company")} />
      <input className={fieldClass} placeholder={t("common.email")} aria-label={t("common.email")} {...form.getFieldProps("email")} />
      <input className={fieldClass} placeholder={t("shop.phone")} aria-label={t("shop.phone")} {...form.getFieldProps("phone")} />
      <input className={fieldClass} placeholder={t("leads.source")} aria-label={t("leads.source")} {...form.getFieldProps("source")} />
      {selected ? (
        <select className={fieldClass} aria-label={t("grid.status")} {...form.getFieldProps("leadStatus")}>
          {["new", "qualified", "converted", "lost"].map((value) => <option key={value} value={value}>{t(`leads.status.${value}`)}</option>)}
        </select>
      ) : null}
      <FieldError form={form} name="name" />
      <textarea className={`${fieldClass} h-24 py-2`} placeholder={t("customers.notes")} aria-label={t("customers.notes")} {...form.getFieldProps("notes")} />
      <ErrorNote error={error} detail={detail} />
      <div className="flex flex-wrap gap-2">
        {canWrite ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("leads.add")}</button> : null}
        {canWrite && selected && selected.leadStatus !== "converted" ? (
          <button className={amberButton} type="button" disabled={saving} onClick={() => void dispatch(convertLead(selected.id)).then(() => { setSelected(null); refresh(); })}>{t("leads.convert")}</button>
        ) : null}
      </div>
    </form>
  );
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("leads.title")}</h1>
          <p className="mt-2 text-muted-foreground">{t("leads.lede")}</p>
        </div>
        {canWrite ? <button className={amberButton} type="button" onClick={() => { dispatch(clearOpsError()); setSelected(null); setCreating(true); }}>{t("leads.add")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating && !selected} title={t("leads.add")} onOpenChange={(open) => { setCreating(open); if (!open) form.resetForm(); }}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("leads.edit")} onOpenChange={(open) => { if (!open) { setSelected(null); form.resetForm(); } }}>{editor}</RecordSurface>
      <DataGrid
        data={leads}
        rowKey={(row) => row.id}
        isLoading={!seen.leads && leads.length === 0}
        q={list.q}
        onQ={list.setQ}
        status={list.status}
        onStatus={list.setStatus}
        statuses={["new", "qualified", "converted", "lost"].map((value) => ({ value, label: t(`leads.status.${value}`) }))}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={leadsPage}
        onPageChange={list.setPage}
        onRowClick={(row) => { dispatch(clearOpsError()); setCreating(false); setSelected(row); }}
        columns={[
          { key: "name", label: t("shop.name"), sortable: true, render: (row) => row.name },
          { key: "company", label: t("shop.company"), sortable: true, render: (row) => row.company || "" },
          { key: "status", label: t("grid.status"), render: (row) => (row.leadStatus ? <StatusPill key={row.leadStatus} status={row.leadStatus} label={t(`leads.status.${row.leadStatus}`)} /> : "") },
          { key: "source", label: t("leads.source"), render: (row) => row.source || "" },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 font-display text-xl">{row.name}</h2>
              {row.leadStatus ? <StatusPill key={row.leadStatus} status={row.leadStatus} label={t(`leads.status.${row.leadStatus}`)} /> : null}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{[row.company, row.source].filter(Boolean).join(" · ")}</p>
          </article>
        )}
      />
    </section>
  );
}
