import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import AnimatedNumber from "@/components/pallet-os/AnimatedNumber";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { CardSkeleton, LoadingFrame } from "@/components/pallet-os/skeletons";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { formatCount, formatUsd } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { countStock, createProduct, fetchInventory, receiveStock, updateProduct, type StockProduct } from "@/store/slices/opsSlice";
import { cn } from "@/lib/utils";
import { useCan } from "@/hooks/use-can";

function dollars(cents: number) {
  return (cents / 100).toFixed(2);
}

function toCents(value: string | number) {
  return value === "" ? null : Math.round(Number(value) * 100);
}

export default function Inventory() {
  const { t } = useTranslation();
  const can = useCan();
  const dispatch = useAppDispatch();
  const { products, error, detail, saving, seen } = useAppSelector((state) => state.ops);
  const loading = !seen.inventory && products.length === 0;
  const [mode, setMode] = useState<"sku" | "receive" | "count" | null>(null);
  const [selected, setSelected] = useState<StockProduct | null>(null);

  useEffect(() => {
    void dispatch(fetchInventory());
  }, [dispatch]);
  useLiveRefresh(() => void dispatch(fetchInventory()));

  const skuForm = useFormik({
    initialValues: { sku: "", name: "", sizeLabel: "", invoiceLabel: "", bottlesPerCase: 1, casesPerPallet: 1, price: "", reorderCases: 0, websiteListed: true },
    validationSchema: Yup.object({
      sku: Yup.string().matches(/^[A-Za-z0-9][A-Za-z0-9-]{0,31}$/, "validation.sku").required("validation.required"),
      name: Yup.string().required("validation.required"),
      sizeLabel: Yup.string().required("validation.required"),
      invoiceLabel: Yup.string().required("validation.required"),
    }),
    onSubmit: async (values, helpers) => {
      const { price: casePrice, ...rest } = values;
      // The form takes dollars; the API stores cents.
      const result = await dispatch(createProduct({ ...rest, pricePerCaseCents: toCents(casePrice) }));
      if (createProduct.fulfilled.match(result)) {
        helpers.resetForm();
        setMode(null);
      }
    },
  });

  const receive = useFormik({
    initialValues: { series: "", sku: "", cases: "" },
    validationSchema: Yup.object({
      series: Yup.string().required("validation.required"),
      cases: Yup.number().typeError("validation.cases").integer("validation.cases").min(1, "validation.cases").required("validation.required"),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(receiveStock({ series: values.series, lines: [{ sku: values.sku, cases: Number(values.cases) }] }));
      if (receiveStock.fulfilled.match(result)) {
        helpers.resetForm();
        setMode(null);
      }
    },
  });

  const count = useFormik({
    initialValues: { sku: "", countedCases: "" },
    validationSchema: Yup.object({
      countedCases: Yup.number().typeError("validation.counted").integer("validation.counted").min(0, "validation.counted").required("validation.required"),
    }),
    onSubmit: async (values) => {
      const result = await dispatch(countStock({ sku: values.sku, countedCases: Number(values.countedCases) }));
      if (countStock.fulfilled.match(result)) setMode(null);
    },
  });

  const price = useFormik({
    enableReinitialize: true,
    initialValues: {
      price: selected?.pricePerCaseCents == null ? "" : dollars(selected.pricePerCaseCents),
      reorderCases: selected?.reorderCases ?? 0,
      websiteListed: selected?.websiteListed ?? true,
    },
    onSubmit: async (values) => {
      if (!selected) return;
      const result = await dispatch(updateProduct({
        sku: selected.sku,
        pricePerCaseCents: toCents(values.price),
        reorderCases: Number(values.reorderCases),
        websiteListed: values.websiteListed,
      }));
      if (updateProduct.fulfilled.match(result)) setSelected(null);
    },
  });

  useEffect(() => {
    const first = products[0]?.sku;
    if (!first) return;
    if (!products.some((product) => product.sku === receive.values.sku)) void receive.setFieldValue("sku", first);
    if (!products.some((product) => product.sku === count.values.sku)) void count.setFieldValue("sku", first);
  }, [products, receive.values.sku, count.values.sku, receive, count]);

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-4xl text-tea-900">{t("inventory.title")}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">{t("inventory.lede")}</p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          {can("manageProducts") ? <button className={`${amberButton} col-span-2`} type="button" onClick={() => setMode("sku")}>{t("inventory.newSku")}</button> : null}
          {can("moveStock") ? <button className={primaryButton} type="button" onClick={() => setMode("receive")}>{t("inventory.receive")}</button> : null}
          {can("moveStock") ? <button className={primaryButton} type="button" onClick={() => setMode("count")}>{t("inventory.count")}</button> : null}
        </div>
      </div>
      <ErrorNote error={error} detail={detail} />
      <RecordSurface mode="create" open={mode === "sku"} title={t("inventory.newSku")} onOpenChange={(open) => { if (!open) setMode(null); }}>
        <form className="grid gap-3" onSubmit={skuForm.handleSubmit}>
          <input className={fieldClass} placeholder={t("inventory.sku")} aria-label={t("inventory.sku")} {...skuForm.getFieldProps("sku")} />
          <input className={fieldClass} placeholder={t("inventory.name")} aria-label={t("inventory.name")} {...skuForm.getFieldProps("name")} />
          <input className={fieldClass} placeholder={t("inventory.size")} aria-label={t("inventory.size")} {...skuForm.getFieldProps("sizeLabel")} />
          <input className={fieldClass} placeholder={t("inventory.invoiceLabel")} aria-label={t("inventory.invoiceLabel")} {...skuForm.getFieldProps("invoiceLabel")} />
          <input className={fieldClass} type="number" min={1} placeholder={t("inventory.bottles")} aria-label={t("inventory.bottles")} {...skuForm.getFieldProps("bottlesPerCase")} />
          <input className={fieldClass} type="number" min={1} placeholder={t("inventory.perPallet")} aria-label={t("inventory.perPallet")} {...skuForm.getFieldProps("casesPerPallet")} />
          <input className={fieldClass} type="number" min={0.01} step={0.01} inputMode="decimal" placeholder={t("common.price")} aria-label={t("common.price")} {...skuForm.getFieldProps("price")} />
          <input className={fieldClass} type="number" min={0} placeholder={t("inventory.reorderAt")} aria-label={t("inventory.reorderAt")} {...skuForm.getFieldProps("reorderCases")} />
          {(["sku", "name", "sizeLabel", "invoiceLabel"] as const).map((key) =>
            skuForm.touched[key] && skuForm.errors[key] ? <p key={key} className="text-xs text-destructive">{t(String(skuForm.errors[key]))}</p> : null,
          )}
          <button className={primaryButton} disabled={saving} type="submit">{t("inventory.newSku")}</button>
        </form>
      </RecordSurface>
      <RecordSurface mode="create" open={mode === "receive"} title={t("inventory.receive")} onOpenChange={(open) => { if (!open) setMode(null); }}>
        <form className="space-y-3" onSubmit={receive.handleSubmit}>
          <input className={fieldClass} placeholder={t("inventory.series")} aria-label={t("inventory.series")} {...receive.getFieldProps("series")} />
          <select className={fieldClass} aria-label={t("inventory.sku")} {...receive.getFieldProps("sku")}>
            {products.map((product) => <option key={product.sku} value={product.sku}>{product.sku}</option>)}
          </select>
          <input className={fieldClass} type="number" placeholder={t("common.cases")} aria-label={t("common.cases")} {...receive.getFieldProps("cases")} />
          {(["series", "cases"] as const).map((key) =>
            receive.touched[key] && receive.errors[key] ? <p key={key} className="text-xs text-destructive">{t(String(receive.errors[key]))}</p> : null,
          )}
          <button className={primaryButton} disabled={saving} type="submit">{t("inventory.receive")}</button>
        </form>
      </RecordSurface>
      <RecordSurface mode="create" open={mode === "count"} title={t("inventory.count")} onOpenChange={(open) => { if (!open) setMode(null); }}>
        <form className="space-y-3" onSubmit={count.handleSubmit}>
          <select className={fieldClass} aria-label={t("inventory.sku")} {...count.getFieldProps("sku")}>
            {products.map((product) => <option key={product.sku} value={product.sku}>{product.sku}</option>)}
          </select>
          <input className={fieldClass} type="number" placeholder={t("inventory.counted")} aria-label={t("inventory.counted")} {...count.getFieldProps("countedCases")} />
          {count.touched.countedCases && count.errors.countedCases ? <p className="text-xs text-destructive">{t(String(count.errors.countedCases))}</p> : null}
          <button className={primaryButton} disabled={saving} type="submit">{t("inventory.count")}</button>
        </form>
      </RecordSurface>
      <RecordSurface mode="edit" open={Boolean(selected)} title={selected?.sku || t("inventory.editSku")} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <form className="space-y-3" onSubmit={price.handleSubmit}>
          <input className={fieldClass} type="number" min={0.01} step={0.01} inputMode="decimal" placeholder={t("common.price")} aria-label={t("common.price")} {...price.getFieldProps("price")} />
          <input className={fieldClass} type="number" min={0} placeholder={t("inventory.reorderAt")} aria-label={t("inventory.reorderAt")} {...price.getFieldProps("reorderCases")} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={price.values.websiteListed} onChange={(event) => price.setFieldValue("websiteListed", event.target.checked)} />
            {t("inventory.listed")}
          </label>
          {can("manageProducts") ? <button className={primaryButton} disabled={saving} type="submit">{t("inventory.savePrice")}</button> : null}
        </form>
      </RecordSurface>
      {loading ? (
        <LoadingFrame>
          <CardSkeleton count={4} figures={4} />
        </LoadingFrame>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {products.map((product, index) => (
            <button key={product.sku} type="button" className="pallet-rise pallet-card min-w-0 rounded-3xl border border-border bg-card p-6 text-left" style={{ animationDelay: `${index * 60}ms` }} onClick={() => setSelected(product)}>
              <p className="font-mono text-xs text-tea-700">{product.sku}</p>
              <h2 className="font-display text-2xl">{product.sizeLabel}</h2>
              <dl className="mt-4 grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-xs text-muted-foreground">{t("inventory.onHand")}</dt>
                  <dd className="text-xl font-semibold tabular-nums"><AnimatedNumber value={product.casesOnHand} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("inventory.sellable")}</dt>
                  <dd className="font-display text-3xl"><AnimatedNumber value={product.sellablePallets} /></dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("inventory.loose")}</dt>
                  <dd>{formatCount(product.looseCases)}</dd>
                  <p className="text-xs text-muted-foreground">{t("inventory.looseHint")}</p>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("common.price")}</dt>
                  <dd>{product.pricePerCaseCents == null ? t("shop.priceNeeded") : formatUsd(product.pricePerCaseCents)}</dd>
                </div>
              </dl>
              {/* How far the loose cases are from the next full pallet. */}
              <span className="mt-5 block h-2 overflow-hidden rounded-full bg-tea-50" aria-hidden>
                <span
                  className={cn("pallet-grow block h-full origin-left rounded-full transition-transform duration-1000 ease-out", product.belowReorder ? "bg-amber" : "bg-tea-500")}
                  style={{ transform: `scaleX(${product.casesPerPallet ? product.looseCases / product.casesPerPallet : 0})`, animationDelay: `${200 + index * 70}ms` }}
                />
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
