import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { useFormik } from "formik";
import * as Yup from "yup";
import AnimatedNumber from "@/components/pallet-os/AnimatedNumber";
import LanguageToggle from "@/components/pallet-os/LanguageToggle";
import { ShopSkeleton } from "@/components/pallet-os/skeletons";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { cn } from "@/lib/utils";
import { formatUsd } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { checkout, fetchCatalog } from "@/store/slices/opsSlice";

export default function Shop() {
  const { t } = useTranslation();
  const { slug = "jaztea" } = useParams();
  const dispatch = useAppDispatch();
  const { catalog, error, detail, saving, seen } = useAppSelector((state) => state.ops);
  const loading = !catalog && !seen.catalog;
  const [qty, setQty] = useState<Record<string, number>>({});
  const [held, setHeld] = useState<string | null>(null);
  // One key per order attempt: retries of the same attempt dedupe, a new order after success gets a fresh key.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    void dispatch(fetchCatalog(slug));
  }, [dispatch, slug]);

  const lines = useMemo(
    () =>
      (catalog?.products || [])
        .filter((product) => (qty[product.sku] || 0) > 0)
        .map((product) => ({ sku: product.sku, pallets: qty[product.sku] })),
    [catalog, qty],
  );

  const subtotalCents = useMemo(
    () =>
      (catalog?.products || []).reduce((sum, product) => sum + (qty[product.sku] || 0) * (product.palletPriceCents || 0), 0),
    [catalog, qty],
  );
  const palletCount = lines.reduce((sum, line) => sum + line.pallets, 0);
  const paymentMethods = (["zelle", "check", "card", "ach"] as const).filter((method) =>
    (catalog?.paymentMethods || ["zelle", "check"]).includes(method),
  );

  const form = useFormik({
    initialValues: {
      name: "",
      company: "",
      email: "",
      phone: "",
      line1: "",
      city: "",
      state: "CA",
      postal: "",
      deliveryPreference: "delivery",
      paymentMethod: "zelle",
    },
    validationSchema: Yup.object({
      name: Yup.string().required("validation.required"),
      email: Yup.string().email("validation.email").required("validation.required"),
      line1: Yup.string().required("validation.required"),
      city: Yup.string().required("validation.required"),
      state: Yup.string().length(2, "validation.state").required("validation.required"),
      postal: Yup.string().matches(/^\d{5}(-\d{4})?$/, "validation.postal").required("validation.required"),
      phone: Yup.string().test("phone", "validation.phone", (value) => !value || value.replace(/\D/g, "").length >= 10),
    }),
    onSubmit: async (values) => {
      const result = await dispatch(
        checkout({
          slug,
          payload: {
            idempotencyKey,
            contact: { name: values.name, company: values.company, email: values.email, phone: values.phone },
            ship: { name: values.name, line1: values.line1, city: values.city, state: values.state, postal: values.postal },
            deliveryPreference: values.deliveryPreference,
            paymentMethod: values.paymentMethod,
            lines,
          },
        }),
      );
      if (checkout.fulfilled.match(result)) {
        setHeld((result.payload as { publicRef: string }).publicRef);
        setIdempotencyKey(crypto.randomUUID());
        void dispatch(fetchCatalog(slug));
      }
    },
  });

  return (
    <div className="min-h-screen min-w-0 bg-background">
      <header className="flex items-center justify-between gap-3 bg-tea-900 px-4 py-4 text-jasmine sm:px-8">
        <Link to="/" className="font-display text-2xl">{t("common.appName")}</Link>
        <div className="flex items-center gap-3 text-sm">
          <LanguageToggle className="text-jasmine" />
          <Link to="/login">{t("landing.open")}</Link>
        </div>
      </header>
      <main className="mx-auto min-w-0 max-w-6xl px-4 py-8 sm:px-8">
        {loading ? <ShopSkeleton /> : (
        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="pallet-cascade min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-tea-700">
            {catalog?.tenantName ? t("shop.eyebrow", { name: catalog.tenantName }) : t("shop.title")}
          </p>
          <h1 className="mt-2 font-display text-4xl text-tea-900 sm:text-5xl">{t("shop.title")}</h1>
          <p className="mt-3 max-w-xl text-muted-foreground">{t("shop.lede")}</p>
          <div className="mt-8 grid gap-4">
            {(catalog?.products || []).map((product, index) => {
              const count = qty[product.sku] || 0;
              return (
                <article key={product.sku} className={cn("pallet-rise min-w-0 rounded-3xl border bg-card p-5 transition-[border-color,box-shadow] duration-300", count ? "border-amber shadow-lg shadow-amber/15" : "border-border")} style={{ animationDelay: `${index * 60}ms` }}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-tea-700">{product.sku}</p>
                      <h2 className="font-display text-2xl text-tea-900">{product.sizeLabel}</h2>
                      <p className="text-sm text-muted-foreground">
                        {product.orderable
                          ? t("shop.available", { count: product.sellablePallets })
                          : product.pricePerCaseCents == null
                            ? t("shop.priceNeeded")
                            : t("shop.out")}
                      </p>
                      {product.palletPriceCents != null ? (
                        <p className="mt-2 font-semibold">{t("shop.perPallet", { price: formatUsd(product.palletPriceCents) })}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" className="pallet-press h-11 w-11 rounded-full border border-border hover:bg-tea-50" onClick={() => setQty((q) => ({ ...q, [product.sku]: Math.max(0, count - 1) }))} aria-label="-">-</button>
                      <span key={count} className="pallet-pop w-8 text-center font-display text-2xl tabular-nums">{count}</span>
                      <button
                        type="button"
                        className="pallet-press h-11 w-11 rounded-full bg-tea-900 text-jasmine disabled:opacity-40"
                        disabled={!product.orderable || count >= product.sellablePallets}
                        onClick={() => setQty((q) => ({ ...q, [product.sku]: count + 1 }))}
                        aria-label="+"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        <form className="pallet-rise min-w-0 space-y-3 self-start rounded-3xl border border-border bg-card p-5" onSubmit={form.handleSubmit}>
          <h2 className="font-display text-2xl text-tea-900">{t("shop.checkout")}</h2>
          {held ? <p className="pallet-pop flex items-start gap-3 rounded-2xl bg-tea-50 p-4 text-sm text-tea-900">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-tea-900 text-amber"><Check className="h-4 w-4" aria-hidden /></span>
              <span>{t("shop.held", { ref: held })}</span>
            </p> : null}
          <ErrorNote error={error} detail={detail} />
          {(
            [
              ["name", "shop.name"],
              ["company", "shop.company"],
              ["email", "common.email"],
              ["phone", "shop.phone"],
              ["line1", "shop.address"],
              ["city", "shop.city"],
              ["state", "shop.state"],
              ["postal", "shop.postal"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block text-sm">
              <span className="mb-1 block text-muted-foreground">{t(label)}</span>
              <input className={fieldClass} {...form.getFieldProps(key)} />
              {form.touched[key] && form.errors[key] ? (
                <span className="mt-1 block text-xs text-destructive">{t(String(form.errors[key]))}</span>
              ) : null}
            </label>
          ))}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button type="button" className={form.values.deliveryPreference === "pickup" ? amberButton : primaryButton} onClick={() => form.setFieldValue("deliveryPreference", "pickup")}>{t("shop.pickup")}</button>
            <button type="button" className={form.values.deliveryPreference === "delivery" ? amberButton : primaryButton} onClick={() => form.setFieldValue("deliveryPreference", "delivery")}>{t("shop.delivery")}</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {paymentMethods.map((method) => (
              <button key={method} type="button" className={form.values.paymentMethod === method ? amberButton : primaryButton} onClick={() => form.setFieldValue("paymentMethod", method)}>
                {t(`shop.${method}`)}
              </button>
            ))}
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="text-sm text-muted-foreground">
              {t("shop.subtotal")} · {t("shop.subtotalHint", { pallets: palletCount })}
            </span>
            <span className="font-display text-2xl tabular-nums text-tea-900"><AnimatedNumber value={subtotalCents} format={formatUsd} /></span>
          </div>
          <button className={primaryButton} type="submit" disabled={saving || lines.length === 0}>
            {t("shop.place")}
          </button>
        </form>
        </div>
        )}
      </main>
    </div>
  );
}
