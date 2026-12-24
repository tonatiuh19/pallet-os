import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import FieldError from "@/components/pallet-os/FieldError";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearOpsError, fetchCustomers, saveCustomer, type CustomerRecord } from "@/store/slices/opsSlice";

const empty = { name: "", company: "", email: "", phone: "", addressLine1: "", city: "", state: "", postalCode: "", notes: "" };

function fieldsOf(record: CustomerRecord | null) {
  return {
    name: record?.name || "",
    company: record?.company || "",
    email: record?.email || "",
    phone: record?.phone || "",
    addressLine1: record?.addressLine1 || "",
    city: record?.city || "",
    state: record?.state || "",
    postalCode: record?.postalCode || "",
    notes: record?.notes || "",
  };
}

export default function Customers() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { customers, customersPage, seen, error, detail, saving } = useAppSelector((state) => state.ops);
  const list = useListControls("updated");
  const can = useCan();
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<CustomerRecord | null>(null);
  useEffect(() => {
    void dispatch(fetchCustomers({ kind: "account", ...list.query }));
  }, [dispatch, list.query]);
  useLiveRefresh(() => void dispatch(fetchCustomers({ kind: "account", ...list.query })));

  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected ? fieldsOf(selected) : empty,
    validationSchema: Yup.object({
      name: Yup.string().required("validation.required"),
      state: Yup.string().test("state", "validation.state", (value) => !value || value.trim().length === 2),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(saveCustomer({ ...values, kind: "account", id: selected?.id }));
      if (saveCustomer.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        void dispatch(fetchCustomers({ kind: "account", ...list.query }));
      }
    },
  });

  const editor = (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("shop.name")} aria-label={t("shop.name")} {...form.getFieldProps("name")} />
      <input className={fieldClass} placeholder={t("shop.company")} aria-label={t("shop.company")} {...form.getFieldProps("company")} />
      <input className={fieldClass} placeholder={t("common.email")} aria-label={t("common.email")} {...form.getFieldProps("email")} />
      <input className={fieldClass} placeholder={t("shop.phone")} aria-label={t("shop.phone")} {...form.getFieldProps("phone")} />
      <input className={`${fieldClass} sm:col-span-2`} placeholder={t("shop.address")} aria-label={t("shop.address")} {...form.getFieldProps("addressLine1")} />
      <input className={fieldClass} placeholder={t("shop.city")} aria-label={t("shop.city")} {...form.getFieldProps("city")} />
      <input className={fieldClass} placeholder={t("shop.state")} aria-label={t("shop.state")} maxLength={2} {...form.getFieldProps("state")} />
      <input className={fieldClass} placeholder={t("shop.postal")} aria-label={t("shop.postal")} {...form.getFieldProps("postalCode")} />
      <textarea className={`${fieldClass} h-24 py-2 sm:col-span-2`} placeholder={t("customers.notes")} aria-label={t("customers.notes")} {...form.getFieldProps("notes")} />
      <FieldError form={form} name="name" className="sm:col-span-2" />
      <FieldError form={form} name="state" className="sm:col-span-2" />
      <div className="sm:col-span-2"><ErrorNote error={error} detail={detail} /></div>
      {can("manageCustomers") ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("customers.add")}</button> : null}
    </form>
  );

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("customers.title")}</h1>
          <p className="mt-2 text-muted-foreground">{t("customers.lede")}</p>
        </div>
        {can("manageCustomers") ? <button className={amberButton} type="button" onClick={() => { dispatch(clearOpsError()); setSelected(null); setCreating(true); }}>{t("customers.add")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("customers.add")} onOpenChange={(open) => { setCreating(open); if (!open) form.resetForm(); }}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("customers.edit")} onOpenChange={(open) => { if (!open) { setSelected(null); form.resetForm(); } }}>{editor}</RecordSurface>
      <DataGrid
        data={customers}
        rowKey={(row) => row.id}
        isLoading={!seen.customers && customers.length === 0}
        q={list.q}
        onQ={list.setQ}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={customersPage}
        onPageChange={list.setPage}
        onRowClick={(row) => { dispatch(clearOpsError()); setCreating(false); setSelected(row); }}
        columns={[
          { key: "name", label: t("shop.name"), sortable: true, render: (row) => row.company || row.name },
          { key: "email", label: t("common.email"), sortable: true, render: (row) => row.email || "" },
          { key: "phone", label: t("profile.phone"), render: (row) => row.phone || "" },
          { key: "city", label: t("shop.city"), render: (row) => [row.city, row.state, row.postalCode].filter(Boolean).join(", ") },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <h2 className="font-display text-xl">{row.company || row.name}</h2>
            <p className="text-sm text-muted-foreground">{row.email} {row.phone}</p>
          </article>
        )}
      />
    </section>
  );
}
