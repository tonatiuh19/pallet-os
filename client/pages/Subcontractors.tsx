import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import FieldError from "@/components/pallet-os/FieldError";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import StatusPill from "@/components/pallet-os/StatusPill";
import { useListControls } from "@/components/pallet-os/useListControls";
import { formatUsd } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearOpsError, fetchSubs, saveSub, type SubRecord } from "@/store/slices/opsSlice";
import { useCan } from "@/hooks/use-can";

const empty = { name: "", email: "", phone: "", notes: "", palletCapacity: 4, rateCents: 15000, serviceStates: "CA", zipPrefixes: "906", status: "active" };

export default function Subcontractors() {
  const { t } = useTranslation();
  const can = useCan();
  const dispatch = useAppDispatch();
  const { subcontractors, subcontractorsPage, seen, error, detail, saving } = useAppSelector((state) => state.ops);
  const list = useListControls("name", "asc");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<SubRecord | null>(null);
  useEffect(() => {
    void dispatch(fetchSubs(list.query));
  }, [dispatch, list.query]);
  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected
      ? { name: selected.name, email: selected.email || "", phone: selected.phone || "", notes: selected.notes || "", palletCapacity: selected.palletCapacity, rateCents: selected.rateCents, serviceStates: selected.serviceStates.join(", "), zipPrefixes: selected.zipPrefixes.join(", "), status: selected.status }
      : empty,
    validationSchema: Yup.object({ name: Yup.string().required("validation.required") }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(saveSub({ ...values, id: selected?.id }));
      if (saveSub.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        void dispatch(fetchSubs(list.query));
      }
    },
  });
  const editor = (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("shop.name")} aria-label={t("shop.name")} {...form.getFieldProps("name")} />
      <input className={fieldClass} placeholder={t("common.email")} aria-label={t("common.email")} {...form.getFieldProps("email")} />
      <input className={fieldClass} placeholder={t("shop.phone")} aria-label={t("shop.phone")} {...form.getFieldProps("phone")} />
      <select className={fieldClass} aria-label={t("grid.status")} {...form.getFieldProps("status")}>
        {["active", "paused", "onboarding"].map((value) => <option key={value} value={value}>{t(`subs.status.${value}`)}</option>)}
      </select>
      <input className={fieldClass} placeholder={t("subs.states")} aria-label={t("subs.states")} {...form.getFieldProps("serviceStates")} />
      <input className={fieldClass} placeholder={t("subs.zips")} aria-label={t("subs.zips")} {...form.getFieldProps("zipPrefixes")} />
      <input className={fieldClass} type="number" placeholder={t("subs.capacity")} aria-label={t("subs.capacity")} {...form.getFieldProps("palletCapacity")} />
      <input className={fieldClass} type="number" placeholder={t("subs.rate")} aria-label={t("subs.rate")} {...form.getFieldProps("rateCents")} />
      <textarea className={`${fieldClass} h-24 py-2 sm:col-span-2`} placeholder={t("subs.notes")} aria-label={t("subs.notes")} {...form.getFieldProps("notes")} />
      <FieldError form={form} name="name" className="sm:col-span-2" />
      <div className="sm:col-span-2"><ErrorNote error={error} detail={detail} /></div>
      {can("manageSubcontractors") ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("subs.add")}</button> : null}
    </form>
  );
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("subs.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("subs.lede")}</p>
        </div>
        {can("manageSubcontractors") ? <button className={amberButton} type="button" onClick={() => { dispatch(clearOpsError()); setSelected(null); setCreating(true); }}>{t("subs.add")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("subs.add")} onOpenChange={(open) => { setCreating(open); if (!open) form.resetForm(); }}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("subs.edit")} onOpenChange={(open) => { if (!open) { setSelected(null); form.resetForm(); } }}>{editor}</RecordSurface>
      <DataGrid
        data={subcontractors}
        rowKey={(row) => row.id}
        isLoading={!seen.subs && subcontractors.length === 0}
        q={list.q}
        onQ={list.setQ}
        status={list.status}
        onStatus={list.setStatus}
        statuses={["active", "paused", "onboarding"].map((value) => ({ value, label: t(`subs.status.${value}`) }))}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={subcontractorsPage}
        onPageChange={list.setPage}
        onRowClick={(row) => { dispatch(clearOpsError()); setCreating(false); setSelected(row); }}
        columns={[
          { key: "name", label: t("shop.name"), sortable: true, render: (row) => row.name },
          { key: "status", label: t("grid.status"), sortable: true, render: (row) => <StatusPill key={row.status} status={row.status} label={t(`subs.status.${row.status}`)} /> },
          { key: "coverage", label: t("subs.states"), render: (row) => row.serviceStates.join(", ") },
          { key: "capacity", label: t("subs.capacity"), sortable: true, render: (row) => row.palletCapacity },
          { key: "rate", label: t("subs.rate"), sortable: true, render: (row) => formatUsd(row.rateCents) },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl">{row.name}</h2>
              <StatusPill key={row.status} status={row.status} label={t(`subs.status.${row.status}`)} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{row.serviceStates.join(", ")} · {row.palletCapacity} · {formatUsd(row.rateCents)}</p>
          </article>
        )}
      />
    </section>
  );
}
