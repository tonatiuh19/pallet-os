import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { DataGrid } from "@/components/pallet-os/DataGrid";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import OrderTrack from "@/components/pallet-os/OrderTrack";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import StatusPill from "@/components/pallet-os/StatusPill";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useListControls } from "@/components/pallet-os/useListControls";
import { formatUsd } from "@/lib/format";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { advanceOrder, cancelOrder, createOrder, fetchCustomers, fetchInventory, fetchOrders, payOrder, type OrderRecord } from "@/store/slices/opsSlice";

export default function Orders() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { orders, ordersPage, seen, products, customers, error, detail, saving } = useAppSelector((state) => state.ops);
  const list = useListControls("created");
  const can = useCan();
  const canOrder = can("manageOrders");
  const canFulfill = can("fulfillOrders");
  const [creating, setCreating] = useState(false);
  const [picked, setSelected] = useState<OrderRecord | null>(null);
  // Follow the live row, so the open panel never offers a step the order already took.
  const selected = picked ? orders.find((order) => order.id === picked.id) ?? picked : null;

  useEffect(() => {
    void dispatch(fetchOrders(list.query));
  }, [dispatch, list.query]);

  useEffect(() => {
    void dispatch(fetchInventory());
    void dispatch(fetchCustomers({ kind: "account", limit: 100, sort: "name", dir: "asc" }));
  }, [dispatch]);

  const refresh = () => {
    void dispatch(fetchInventory());
    void dispatch(fetchOrders(list.query));
  };

  useLiveRefresh(refresh);

  const form = useFormik({
    initialValues: { customerId: "", sku: "", pallets: 1, deliveryPreference: "pickup", paymentMethod: "zelle", markPaid: true, state: "", postal: "", line1: "", city: "" },
    validationSchema: Yup.object({
      pallets: Yup.number().typeError("validation.pallets").integer("validation.pallets").min(1, "validation.pallets").required("validation.required"),
      state: Yup.string().when("deliveryPreference", {
        is: "delivery",
        then: (schema) => schema.length(2, "validation.state").required("validation.required"),
        otherwise: (schema) => schema.test("state", "validation.state", (value) => !value || value.trim().length === 2),
      }),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(
        createOrder({
          customerId: values.customerId || undefined,
          markPaid: values.markPaid,
          deliveryPreference: values.deliveryPreference,
          paymentMethod: values.paymentMethod,
          ship: { line1: values.line1, city: values.city, state: values.state, postal: values.postal },
          lines: [{ sku: values.sku, pallets: Number(values.pallets) }],
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      if (createOrder.fulfilled.match(result)) {
        helpers.resetForm();
        setCreating(false);
        refresh();
      }
    },
  });

  useEffect(() => {
    const first = products[0]?.sku;
    if (first && !products.some((product) => product.sku === form.values.sku)) {
      void form.setFieldValue("sku", first);
    }
  }, [products, form.values.sku, form]);

  // Refresh only on success: a refresh clears state.error, which would hide a rejected pay/cancel.
  // Close the surface either way so the page-level error alert is visible.
  const act = (work: Promise<{ meta: { requestStatus: string } }>) => {
    void work.then((result) => {
      setSelected(null);
      if (result.meta.requestStatus === "fulfilled") refresh();
    });
  };

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("orders.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("orders.lede")}</p>
        </div>
        {canOrder ? <button className={amberButton} type="button" onClick={() => setCreating(true)}>{t("orders.create")}</button> : null}
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={creating} title={t("orders.create")} onOpenChange={setCreating}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit}>
          <select className={fieldClass} aria-label={t("orders.customer")} {...form.getFieldProps("customerId")}>
            <option value="">{t("orders.customer")}</option>
            {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.company || customer.name}</option>)}
          </select>
          <select className={fieldClass} aria-label={t("inventory.sku")} {...form.getFieldProps("sku")}>
            {products.map((product) => <option key={product.sku} value={product.sku}>{product.sku}</option>)}
          </select>
          <input className={fieldClass} type="number" min={1} aria-label={t("common.pallets")} {...form.getFieldProps("pallets")} />
          <select className={fieldClass} aria-label={t("orders.payment")} {...form.getFieldProps("paymentMethod")}>
            <option value="zelle">{t("shop.zelle")}</option>
            <option value="check">{t("shop.check")}</option>
            <option value="card">{t("shop.card")}</option>
            <option value="ach">{t("shop.ach")}</option>
          </select>
          <select className={fieldClass} aria-label={t("shop.delivery")} {...form.getFieldProps("deliveryPreference")}>
            <option value="pickup">{t("shop.pickup")}</option>
            <option value="delivery">{t("shop.delivery")}</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.values.markPaid} onChange={(event) => form.setFieldValue("markPaid", event.target.checked)} />
            {t("orders.markPaid")}
          </label>
          <input className={fieldClass} placeholder={t("shop.state")} aria-label={t("shop.state")} {...form.getFieldProps("state")} />
          <input className={fieldClass} placeholder={t("shop.postal")} aria-label={t("shop.postal")} {...form.getFieldProps("postal")} />
          <input className={fieldClass} placeholder={t("shop.address")} aria-label={t("shop.address")} {...form.getFieldProps("line1")} />
          <input className={fieldClass} placeholder={t("shop.city")} aria-label={t("shop.city")} {...form.getFieldProps("city")} />
          {form.touched.pallets && form.errors.pallets ? <p className="text-xs text-destructive sm:col-span-2">{t(String(form.errors.pallets))}</p> : null}
          {form.touched.state && form.errors.state ? <p className="text-xs text-destructive sm:col-span-2">{t(String(form.errors.state))}</p> : null}
          <button className={primaryButton} type="submit" disabled={saving}>{t("orders.create")}</button>
        </form>
      </RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={selected?.publicRef || t("orders.detail")} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        {selected ? (
          <div className="space-y-3 text-sm">
            <OrderTrack status={selected.status} />
            <p className="text-base font-semibold text-tea-900">{selected.customerCompany || selected.customerName}</p>
            <p>{t(`orders.status.${selected.status}`)} · {t(`orders.paymentStatus.${selected.paymentStatus}`)} · {formatUsd(selected.totalCents)}</p>
            <p>{selected.lines.map((line) => `${line.sku} × ${line.pallets}`).join(", ")}</p>
            <p className="text-muted-foreground">{[selected.shipLine1, selected.shipCity, selected.shipState, selected.shipPostal].filter(Boolean).join(", ")}</p>
            <p className="text-muted-foreground">{t("orders.locked")}</p>
            <div className="flex flex-wrap gap-2">
              {canOrder && selected.status === "awaiting_payment" ? (
                <>
                  <button className={amberButton} type="button" onClick={() => act(dispatch(payOrder({ id: selected.id, paymentMethod: selected.paymentMethod || "zelle" })))}>{t("orders.pay")}</button>
                  <button className={primaryButton} type="button" onClick={() => act(dispatch(cancelOrder(selected.id)))}>{t("orders.cancel")}</button>
                </>
              ) : null}
              {canFulfill && (selected.status === "paid" || selected.status === "assigned") ? (
                <button className={amberButton} type="button" onClick={() => act(dispatch(advanceOrder({ id: selected.id, status: "picked_up" })))}>{t("orders.pickupDone")}</button>
              ) : null}
              {canFulfill && selected.status === "picked_up" ? (
                <button className={amberButton} type="button" onClick={() => act(dispatch(advanceOrder({ id: selected.id, status: "delivered" })))}>{t("orders.delivered")}</button>
              ) : null}
            </div>
          </div>
        ) : null}
      </RecordSurface>
      <DataGrid
        data={orders}
        rowKey={(row) => row.id}
        isLoading={!seen.orders && orders.length === 0}
        q={list.q}
        onQ={list.setQ}
        status={list.status}
        onStatus={list.setStatus}
        statuses={["awaiting_payment", "paid", "assigned", "picked_up", "delivered", "cancelled"].map((value) => ({ value, label: t(`orders.status.${value}`) }))}
        sortBy={list.sortBy}
        sortDir={list.sortDir}
        onSort={list.onSort}
        page={ordersPage}
        onPageChange={list.setPage}
        onRowClick={(row) => setSelected(row)}
        columns={[
          { key: "ref", label: t("orders.ref"), sortable: true, render: (row) => row.publicRef },
          { key: "name", label: t("orders.customer"), render: (row) => row.customerCompany || row.customerName || "" },
          { key: "status", label: t("grid.status"), sortable: true, render: (row) => <StatusPill key={row.status} status={row.status} label={t(`orders.status.${row.status}`)} /> },
          { key: "payment", label: t("orders.payment"), sortable: true, render: (row) => <StatusPill key={row.paymentStatus} status={row.paymentStatus} label={t(`orders.paymentStatus.${row.paymentStatus}`)} /> },
          { key: "total", label: t("common.total"), sortable: true, render: (row) => formatUsd(row.totalCents) },
          { key: "lines", label: t("common.pallets"), render: (row) => row.lines.map((line) => `${line.sku} × ${line.pallets}`).join(", ") },
        ]}
        mobileCard={(row) => (
          <article className="rounded-3xl border border-border bg-card p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl">{row.publicRef}</h2>
              <StatusPill key={row.status} status={row.status} label={t(`orders.status.${row.status}`)} />
            </div>
            <p className="mt-1 text-sm">{row.customerCompany || row.customerName}</p>
            <p className="text-sm text-muted-foreground">{formatUsd(row.totalCents)} · {row.lines.map((line) => `${line.sku} × ${line.pallets}`).join(", ")}</p>
          </article>
        )}
      />
    </section>
  );
}
