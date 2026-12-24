import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import PhoneDesk from "@/components/pallet-os/PhoneDesk";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { fillTemplate } from "@/lib/templateVars";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchCustomers } from "@/store/slices/opsSlice";
import {
  blockNumber,
  convertConversation,
  createConversation,
  fetchConversation,
  fetchConversations,
  fetchTemplates,
  patchConversation,
  sendConversation,
  type DeskThread,
} from "@/store/slices/conversationsSlice";

const VIEWS = ["open", "unread", "mine", "unassigned", "closed"] as const;

function initials(name: string) {
  return name.split(" ").slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
}

export default function Conversations() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((state) => state.auth.user?.id || "");
  const { customers, leads } = useAppSelector((state) => state.ops);
  const { threads, seen, error, detail, saving, messages, thread, templates, lineConfigured } = useAppSelector((state) => state.desk);
  const list = useListControls("updated");
  const can = useCan();
  const canWrite = can("manageConversations");
  const canBlock = can("manageBlockedNumbers");
  const [view, setView] = useState<(typeof VIEWS)[number]>("open");
  const [active, setActive] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [note, setNote] = useState(false);
  const [draft, setDraft] = useState("");
  const [templateId, setTemplateId] = useState("");

  useEffect(() => {
    void dispatch(fetchConversations({ q: list.query.q, page: list.query.page, view }));
  }, [dispatch, list.query, view]);

  useEffect(() => {
    void dispatch(fetchTemplates({ active: "1" }));
    void dispatch(fetchCustomers({ kind: "account", limit: 100, sort: "name", dir: "asc" }));
    void dispatch(fetchCustomers({ kind: "lead", limit: 100, sort: "name", dir: "asc" }));
  }, [dispatch]);

  const openThread = (row: DeskThread) => {
    setActive(row.id);
    void dispatch(fetchConversation(row.id));
  };

  const refresh = () => void dispatch(fetchConversations({ q: list.query.q, page: list.query.page, view }));

  const form = useFormik({
    initialValues: { channel: "sms", contactName: "", contactPhone: "", customerId: "", body: "" },
    validationSchema: Yup.object({ contactName: Yup.string().required("validation.required") }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(createConversation(values));
      if (createConversation.fulfilled.match(result)) {
        const id = Number((result.payload as { id: number }).id);
        helpers.resetForm();
        setCreating(false);
        setActive(id);
        void dispatch(fetchConversation(id));
        refresh();
      }
    },
  });

  const send = async () => {
    if (!active || !draft.trim()) return;
    const result = await dispatch(sendConversation({ id: active, body: draft.trim(), kind: note ? "note" : "message", templateId: templateId || undefined }));
    if (sendConversation.fulfilled.match(result)) {
      setDraft("");
      setTemplateId("");
      void dispatch(fetchConversation(active));
      refresh();
    }
  };

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find((row) => row.id === id);
    if (!template || !thread) return;
    const spanish = i18n.language.startsWith("es") && template.bodyEs;
    const [firstName, ...rest] = thread.contactName.split(" ");
    setDraft(fillTemplate(spanish ? template.bodyEs || "" : template.bodyEn, {
      firstName,
      lastName: rest.join(" "),
      name: thread.contactName,
      company: thread.customerName,
      phone: thread.contactPhone,
    }));
  };

  const people = [...customers, ...leads];

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("conversations.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("conversations.lede")}</p>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <button className={primaryButton} type="button" onClick={() => setPhoneOpen(true)}>{t("conversations.phone")}</button>
            <button className={amberButton} type="button" onClick={() => setCreating(true)}>{t("conversations.new")}</button>
          </div>
        ) : null}
      </div>
      {!lineConfigured ? <p className="mt-4 rounded-2xl border border-amber/40 bg-amber/10 px-4 py-3 text-sm">{t("conversations.lineOff")}</p> : null}
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("conversations.new")} onOpenChange={setCreating}>
        <form className="grid gap-3" onSubmit={form.handleSubmit}>
          <select className={fieldClass} aria-label={t("inbox.channel")} {...form.getFieldProps("channel")}>
            {["sms", "whatsapp", "instagram", "facebook", "website"].map((value) => <option key={value} value={value}>{t(`conversations.channel.${value}`)}</option>)}
          </select>
          <input className={fieldClass} placeholder={t("inbox.contact")} aria-label={t("inbox.contact")} {...form.getFieldProps("contactName")} />
          <input className={fieldClass} placeholder={t("shop.phone")} aria-label={t("shop.phone")} {...form.getFieldProps("contactPhone")} />
          <select className={fieldClass} aria-label={t("conversations.link")} {...form.getFieldProps("customerId")}>
            <option value="">{t("conversations.link")}</option>
            {people.map((row) => <option key={row.id} value={row.id}>{row.company || row.name}</option>)}
          </select>
          <textarea className={`${fieldClass} h-24 py-2`} placeholder={t("inbox.message")} aria-label={t("inbox.message")} {...form.getFieldProps("body")} />
          <button className={primaryButton} disabled={saving} type="submit">{t("conversations.new")}</button>
        </form>
      </RecordSurface>
      {canWrite ? <PhoneDesk open={phoneOpen} onOpenChange={setPhoneOpen} threadId={active} /> : null}
      <div className="mt-4 grid min-h-[32rem] min-w-0 gap-4 min-[900px]:grid-cols-[20rem_minmax(0,1fr)]">
        <div className={active ? "hidden min-w-0 min-[900px]:block" : "min-w-0"}>
          <input className={fieldClass} value={list.q} onChange={(event) => list.setQ(event.target.value)} placeholder={t("grid.search")} aria-label={t("grid.search")} />
          <div className="mt-3 flex flex-wrap gap-2">
            {VIEWS.map((value) => (
              <button key={value} type="button" className={value === view ? amberButton : primaryButton} onClick={() => { setView(value); list.setPage(1); }}>
                {t(`conversations.view.${value}`)}
              </button>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {!seen.conversations && threads.length === 0 ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : null}
            {seen.conversations && threads.length === 0 ? <p className="text-sm text-muted-foreground">{t("conversations.empty")}</p> : null}
            {threads.map((row) => (
              <button key={row.id} type="button" className="flex w-full min-w-0 items-start gap-3 rounded-3xl border border-border bg-card p-3 text-left" onClick={() => openThread(row)}>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-tea-900 text-xs font-semibold text-jasmine">{initials(row.contactName)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{row.contactName}</span>
                    {row.unreadCount > 0 ? <span className="rounded-full bg-amber px-2 py-0.5 text-xs font-semibold text-tea-900">{row.unreadCount}</span> : null}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{t(`conversations.channel.${row.channel}`)} · {row.lastBody}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className={!active ? "hidden min-w-0 rounded-3xl border border-dashed border-border p-6 text-sm text-muted-foreground min-[900px]:block" : "min-w-0"}>
          {!active ? <p>{t("conversations.pick")}</p> : null}
          {active && thread ? (
            <div className="flex min-h-[32rem] min-w-0 flex-col rounded-3xl border border-border bg-card">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
                <div className="min-w-0">
                  <button type="button" className="mb-1 text-sm text-tea-700 min-[900px]:hidden" onClick={() => setActive(null)}>{t("conversations.back")}</button>
                  <h2 className="truncate font-display text-2xl">{thread.contactName}</h2>
                  <p className="text-sm text-muted-foreground">{t(`conversations.channel.${thread.channel}`)} {thread.contactPhone}</p>
                </div>
                {canWrite ? (
                <div className="flex flex-wrap gap-2">
                  {thread.assignedUserId !== userId ? (
                    <button className={primaryButton} type="button" onClick={() => void dispatch(patchConversation({ id: thread.id, assignedUserId: userId })).then(() => { void dispatch(fetchConversation(thread.id)); refresh(); })}>{t("conversations.assign")}</button>
                  ) : null}
                  {thread.status === "open" ? (
                    <button className={primaryButton} type="button" onClick={() => void dispatch(patchConversation({ id: thread.id, status: "closed" })).then(() => { setActive(null); refresh(); })}>{t("conversations.close")}</button>
                  ) : (
                    <button className={primaryButton} type="button" onClick={() => void dispatch(patchConversation({ id: thread.id, status: "open" })).then(() => { void dispatch(fetchConversation(thread.id)); refresh(); })}>{t("conversations.reopen")}</button>
                  )}
                  {!thread.customerId ? (
                    <button className={amberButton} type="button" onClick={() => void dispatch(convertConversation(thread.id)).then(() => dispatch(fetchConversation(thread.id)))}>{t("inbox.lead")}</button>
                  ) : null}
                  {canBlock && thread.contactPhone ? (
                    <button className={primaryButton} type="button" onClick={() => void dispatch(blockNumber({ phone: thread.contactPhone || "" }))}>{t("conversations.block")}</button>
                  ) : null}
                </div>
                ) : null}
              </div>
              <label className="block px-4 pt-3 text-sm">
                {t("conversations.link")}
                <select
                  className={`${fieldClass} mt-1`}
                  disabled={!canWrite}
                  value={thread.customerId || ""}
                  onChange={(event) => void dispatch(patchConversation({ id: thread.id, customerId: event.target.value || null })).then(() => dispatch(fetchConversation(thread.id)))}
                >
                  <option value="">{t("conversations.unlink")}</option>
                  {people.map((row) => <option key={row.id} value={row.id}>{row.company || row.name}</option>)}
                </select>
              </label>
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
                {messages.map((message) => (
                  <div key={message.id} className={message.direction === "out" ? "ml-auto max-w-[85%]" : "max-w-[85%]"}>
                    <div className={message.kind === "note" ? "rounded-2xl bg-amber/20 px-3 py-2 text-sm" : message.kind === "call" ? "rounded-2xl bg-muted px-3 py-2 text-sm" : message.direction === "out" ? "rounded-2xl bg-tea-900 px-3 py-2 text-sm text-jasmine" : "rounded-2xl border border-border px-3 py-2 text-sm"}>
                      {message.kind === "note" ? <p className="text-xs font-semibold">{t("conversations.note")}</p> : null}
                      {message.kind === "call" ? <p className="text-xs font-semibold">{t("conversations.call")}</p> : null}
                      <p>{message.body}</p>
                      {message.mediaUrl ? <a className="mt-1 block text-xs underline" href={message.mediaUrl} target="_blank" rel="noreferrer">{message.mediaName || t("conversations.photo")}</a> : null}
                    </div>
                    {message.direction === "out" ? <p className="mt-1 text-right text-xs text-muted-foreground">{t(`conversations.delivery.${message.deliveryStatus}`)}</p> : null}
                  </div>
                ))}
              </div>
              {canWrite ? (
              <div className="space-y-2 border-t border-border p-4">
                <div className="flex flex-wrap gap-2">
                  <select className={`${fieldClass} sm:max-w-xs`} aria-label={t("templates.title")} value={templateId} onChange={(event) => applyTemplate(event.target.value)}>
                    <option value="">{t("conversations.useTemplate")}</option>
                    {templates.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={note} onChange={(event) => setNote(event.target.checked)} />
                    {t("conversations.note")}
                  </label>
                </div>
                <textarea className={`${fieldClass} h-24 py-2`} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={note ? t("conversations.notePlaceholder") : t("conversations.replyPlaceholder")} aria-label={t("inbox.reply")} />
                <button className={amberButton} type="button" disabled={saving || !draft.trim()} onClick={() => void send()}>{note ? t("conversations.saveNote") : t("inbox.send")}</button>
              </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
