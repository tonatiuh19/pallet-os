import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CardSkeleton, LoadingFrame, StatSkeleton } from "@/components/pallet-os/skeletons";
import { formatCount } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchInventory, fetchOrders } from "@/store/slices/opsSlice";

export default function Index() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { products, nextInvoiceNumber, ordersOpen, seen } = useAppSelector((state) => state.ops);
  const loading = !seen.inventory && products.length === 0 && nextInvoiceNumber == null;

  useEffect(() => {
    void dispatch(fetchInventory());
    void dispatch(fetchOrders(undefined));
  }, [dispatch]);

  return (
    <section className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-tea-700">{t("dashboard.eyebrow")}</p>
      <h1 className="mt-2 font-display text-4xl text-tea-900 sm:text-5xl">{t("dashboard.title")}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{t("dashboard.lede")}</p>
      {loading ? (
        <LoadingFrame>
          <StatSkeleton />
          <CardSkeleton />
        </LoadingFrame>
      ) : (
      <>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <article className="rounded-3xl bg-tea-900 p-6 text-jasmine">
          <p className="text-xs uppercase tracking-wider text-jasmine/60">{t("dashboard.nextInvoice")}</p>
          <p className="mt-2 font-display text-5xl">{nextInvoiceNumber ?? ""}</p>
        </article>
        <article className="rounded-3xl border border-border bg-card p-6">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{t("dashboard.openOrders")}</p>
          <p className="mt-2 font-display text-5xl text-tea-900">{ordersOpen}</p>
        </article>
        <article className="rounded-3xl border border-border bg-card p-6">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{t("dashboard.reorder")}</p>
          <p className="mt-2 font-display text-5xl text-amber-deep">{products.filter((product) => product.belowReorder).length}</p>
        </article>
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {products.map((product) => (
          <article key={product.sku} className="min-w-0 rounded-3xl border border-border bg-card p-6">
            <p className="font-mono text-xs text-tea-700">{product.sku}</p>
            <h2 className="mt-1 font-display text-2xl text-tea-900">{product.sizeLabel}</h2>
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-muted-foreground">{t("inventory.sellable")}</dt>
                <dd className="font-display text-3xl">{formatCount(product.sellablePallets)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("inventory.loose")}</dt>
                <dd className="font-display text-3xl">{formatCount(product.looseCases)}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
      <Link to="/orders" className="mt-6 inline-flex text-sm font-semibold text-tea-700">{t("nav.orders")}</Link>
      </>
      )}
    </section>
  );
}
