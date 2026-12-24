import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import StatusPill from "@/components/pallet-os/StatusPill";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { fillTemplate } from "@/lib/templateVars";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteTemplate, fetchTemplates, saveTemplate, type MessageTemplate } from "@/store/slices/conversationsSlice";

const CATEGORIES = ["general", "welcome", "follow_up", "reminder", "status_update", "documents", "scheduling"];
const empty = { title: "", category: "general", bodyEn: "", bodyEs: "", active: true };

export default function Templates() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { templates, templatesPage, seen, error, detail, saving } = useAppSelector((state) => state.desk);
  const list = useListControls("title", "asc");
  const can = useCan();
  const canWrite = can("manageTemplates");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<MessageTemplate | null>(null);

  useEffect(() => {
    void dispatch(fetchTemplates({ q: list.query.q, page: list.query.page, status: list.query.status, sort: list.query.sort, dir: list.query.dir }));
  }, [dispatch, list.query]);

  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected
      ? { title: selected.title, category: selected.category, bodyEn: selected.bodyEn, bodyEs: selected.bodyEs || "", active: selected.active }
      : empty,
    validationSchema: Yup.object({
      title: Yup.string().required("validation.required"),
      bodyEn: Yup.string().required("validation.required"),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(saveTemplate({ ...values, id: selected?.id }));
      if (saveTemplate.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        void dispatch(fetchTemplates({ q: list.query.q, page: list.query.page, status: list.query.status, sort: list.query.sort, dir: list.query.dir }));
      }
    },
  });

  const preview = fillTemplate(form.values.bodyEn, { firstName: "Ada", lastName: "Gomez", name: "Ada Gomez", company: "Dock", phone: "5551112222" });
  const editor = (
    <form className="grid gap-3" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("templates.name")} aria-label={t("templates.name")} {...form.getFieldProps("title")} />
      <select className={fieldClass} aria-label={t("templates.category")} {...form.getFieldProps("category")}>
        {CATEGORIES.map((value) => <option key={value} value={value}>{t(`templates.cat.${value}`)}</option>)}
      </select>
      <textarea className={`${fieldClass} h-28 py-2`} placeholder={t("templates.bodyEn")} aria-label={t("templates.bodyEn")} {...form.getFieldProps("bodyEn")} />
      <textarea className={`${fieldClass} h-28 py-2`} placeholder={t("templates.bodyEs")} aria-label={t("templates.bodyEs")} {...form.getFieldProps("bodyEs")} />
      <p className="text-xs text-muted-foreground">{t("templates.vars")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.values.active} onChange={(event) => form.setFieldValue("active", event.target.checked)} />
        {t("templates.active")}
      </label>
      <div className="rounded-2xl bg-tea-50 px-3 py-2 text-sm">
        <p className="text-xs text-muted-foreground">{t("templates.preview")}</p>
        <p>{preview}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("templates.add")}</button> : null}
        {canWrite && selected ? <button className={amberButton} type="button" onClick={() => void dispatch(deleteTemplate(selected.id)).then(() => { setSelected(null); void dispatch(fetchTemplates({ q: list.query.q, page: list.query.page, status: list.query.status })); })}>{t("templates.delete")}</button> : null}
      </div>
    </form>
  );

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("templates.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("templates.lede")}</p>
        </div>
        {canWrite ? <button className={amberButton} type="button" onClick={() => { setSelected(null); setCreating(true); }}>{t("templates.add")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("templates.add")} onOpenChange={setCreating}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("templates.edit")} onOpenChange={(open) => { if (!open) setSelected(null); }}>{editor}</RecordSurface>
      <DataGrid
        data={templates}
        rowKey={(row) => row.id}
        isLoading={!seen.templates && templates.length === 0}
        q={list.q}
        onQ={list.setQ}
        status={list.status}
        onStatus={list.setStatus}
        statuses={CATEGORIES.map((value) => ({ value, label: t(`templates.cat.${value}`) }))}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={templatesPage}
        onPageChange={list.setPage}
        onRowClick={(row) => { setCreating(false); setSelected(row); }}
        columns={[
          { key: "title", label: t("templates.name"), sortable: true, render: (row) => row.title },
          { key: "category", label: t("templates.category"), sortable: true, render: (row) => t(`templates.cat.${row.category}`) },
          { key: "used", label: t("templates.used"), sortable: true, render: (row) => row.useCount },
          { key: "active", label: t("templates.active"), render: (row) => <StatusPill key={String(row.active)} status={row.active ? "active" : "paused"} label={t(row.active ? "templates.yes" : "templates.no")} /> },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <h2 className="font-display text-xl">{row.title}</h2>
            <p className="text-sm text-muted-foreground">{t(`templates.cat.${row.category}`)} · {t("templates.used")} {row.useCount}</p>
          </article>
        )}
      />
    </section>
  );
}
