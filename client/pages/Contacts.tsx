import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import FieldError from "@/components/pallet-os/FieldError";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { convertContact, createConversation, deleteContact, fetchContacts, saveContact, type AddressContact } from "@/store/slices/conversationsSlice";

const empty = { firstName: "", lastName: "", email: "", phone: "", addressLine1: "", city: "", state: "", postalCode: "", preferredLanguage: "en", notes: "" };

export default function Contacts() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { contacts, contactsPage, seen, error, detail, saving } = useAppSelector((state) => state.desk);
  const list = useListControls("name", "asc");
  const can = useCan();
  const canWrite = can("manageContacts");
  const canMessage = can("manageConversations");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<AddressContact | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const refresh = () => void dispatch(fetchContacts({ q: list.query.q, page: list.query.page, sort: list.query.sort, dir: list.query.dir }));

  useEffect(() => {
    void dispatch(fetchContacts({ q: list.query.q, page: list.query.page, sort: list.query.sort, dir: list.query.dir }));
  }, [dispatch, list.query]);

  const form = useFormik({
    enableReinitialize: true,
    initialValues: selected
      ? { firstName: selected.firstName, lastName: selected.lastName, email: selected.email || "", phone: selected.phone || "", addressLine1: selected.addressLine1 || "", city: selected.city || "", state: selected.state || "", postalCode: selected.postalCode || "", preferredLanguage: selected.preferredLanguage, notes: selected.notes || "" }
      : empty,
    validationSchema: Yup.object({
      firstName: Yup.string().required("validation.required"),
      lastName: Yup.string().required("validation.required"),
      state: Yup.string().test("state", "validation.state", (value) => !value || value.trim().length === 2),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(saveContact({ ...values, id: selected?.id }));
      if (saveContact.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        setSelected(null);
        void dispatch(fetchContacts({ q: list.query.q, page: list.query.page, sort: list.query.sort, dir: list.query.dir }));
      }
    },
  });

  const editor = (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit}>
      <input className={fieldClass} placeholder={t("settings.first")} aria-label={t("settings.first")} {...form.getFieldProps("firstName")} />
      <input className={fieldClass} placeholder={t("settings.last")} aria-label={t("settings.last")} {...form.getFieldProps("lastName")} />
      <input className={fieldClass} placeholder={t("common.email")} aria-label={t("common.email")} {...form.getFieldProps("email")} />
      <input className={fieldClass} placeholder={t("shop.phone")} aria-label={t("shop.phone")} {...form.getFieldProps("phone")} />
      <input className={`${fieldClass} sm:col-span-2`} placeholder={t("shop.address")} aria-label={t("shop.address")} {...form.getFieldProps("addressLine1")} />
      <input className={fieldClass} placeholder={t("shop.city")} aria-label={t("shop.city")} {...form.getFieldProps("city")} />
      <input className={fieldClass} placeholder={t("shop.state")} aria-label={t("shop.state")} maxLength={2} {...form.getFieldProps("state")} />
      <input className={fieldClass} placeholder={t("shop.postal")} aria-label={t("shop.postal")} {...form.getFieldProps("postalCode")} />
      <select className={fieldClass} aria-label={t("profile.language")} {...form.getFieldProps("preferredLanguage")}>
        <option value="en">{t("conversations.lang.en")}</option>
        <option value="es">{t("conversations.lang.es")}</option>
      </select>
      <textarea className={`${fieldClass} h-24 py-2 sm:col-span-2`} placeholder={t("customers.notes")} aria-label={t("customers.notes")} {...form.getFieldProps("notes")} />
      <FieldError form={form} name="firstName" />
      <FieldError form={form} name="lastName" />
      <FieldError form={form} name="state" className="sm:col-span-2" />
      <div className="sm:col-span-2"><ErrorNote error={error} detail={detail} /></div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        {canWrite ? <button className={primaryButton} disabled={saving} type="submit">{selected ? t("common.save") : t("contacts.add")}</button> : null}
        {canWrite && selected && !selected.convertedCustomerId ? (
          <button className={amberButton} type="button" disabled={saving} onClick={() => void dispatch(convertContact(selected.id)).then((result) => { if (convertContact.fulfilled.match(result)) { setSelected(null); refresh(); } })}>{t("contacts.convert")}</button>
        ) : null}
        {canMessage && selected ? (
          <button className={primaryButton} type="button" onClick={() => void dispatch(createConversation({ channel: "sms", contactId: selected.id, contactName: `${selected.firstName} ${selected.lastName}`, contactPhone: selected.phone || "" })).then((result) => { if (createConversation.fulfilled.match(result)) navigate("/conversations"); })}>{t("contacts.message")}</button>
        ) : null}
        {canWrite && selected ? (
          <button className={primaryButton} type="button" disabled={saving} onClick={() => setConfirmDelete(true)}>{t("contacts.delete")}</button>
        ) : null}
      </div>
    </form>
  );

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("contacts.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("contacts.lede")}</p>
        </div>
        {canWrite ? <button className={amberButton} type="button" onClick={() => { setSelected(null); setCreating(true); }}>{t("contacts.add")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("contacts.add")} onOpenChange={(open) => { setCreating(open); if (!open) form.resetForm(); }}>{editor}</RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={t("contacts.edit")} onOpenChange={(open) => { if (!open) { setSelected(null); form.resetForm(); } }}>{editor}</RecordSurface>
      <AlertDialog open={confirmDelete && Boolean(selected)} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("contacts.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("contacts.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("contacts.deleteCancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!selected) return;
                void dispatch(deleteContact(selected.id)).then((result) => {
                  if (deleteContact.fulfilled.match(result)) {
                    setSelected(null);
                    refresh();
                  }
                });
              }}
            >
              {t("contacts.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <DataGrid
        data={contacts}
        rowKey={(row) => row.id}
        isLoading={!seen.contacts && contacts.length === 0}
        q={list.q}
        onQ={list.setQ}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={contactsPage}
        onPageChange={list.setPage}
        onRowClick={(row) => { setCreating(false); setSelected(row); }}
        columns={[
          { key: "name", label: t("shop.name"), sortable: true, render: (row) => `${row.firstName} ${row.lastName}` },
          { key: "email", label: t("common.email"), render: (row) => row.email || "" },
          { key: "phone", label: t("shop.phone"), render: (row) => row.phone || "" },
          { key: "language", label: t("profile.language"), render: (row) => t(`conversations.lang.${row.preferredLanguage}`) },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <h2 className="font-display text-xl">{row.firstName} {row.lastName}</h2>
            <p className="text-sm text-muted-foreground">{[row.email, row.phone].filter(Boolean).join(" · ")}</p>
          </article>
        )}
      />
    </section>
  );
}
