import { useEffect } from "react";
import { ArrowRight, ShoppingBag, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AnimatedNumber from "@/components/pallet-os/AnimatedNumber";
import StatusPill from "@/components/pallet-os/StatusPill";
import { DashboardSkeleton, LoadingFrame, OrderRowsSkeleton } from "@/components/pallet-os/skeletons";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { formatCount, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchInventory, fetchOrders } from "@/store/slices/opsSlice";

const RECENT = 6;

export default function Index() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { products, nextInvoiceNumber, orders, ordersOpen, seen } = useAppSelector((state) => state.ops);
  const loading = !seen.inventory && products.length === 0 && nextInvoiceNumber == null;
  const load = () => {
    void dispatch(fetchInventory());
    void dispatch(fetchOrders(undefined));
  };

  useEffect(load, [dispatch]);
  useLiveRefresh(load);

  const fullest = Math.max(1, ...products.map((product) => product.sellablePallets));

  return (
    <section className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-tea-700">{t("dashboard.eyebrow")}</p>
      <h1 className="mt-2 font-display text-4xl text-tea-900 sm:text-5xl">{t("dashboard.title")}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{t("dashboard.lede")}</p>
      {loading ? (
        <LoadingFrame>
          <DashboardSkeleton />
        </LoadingFrame>
      ) : (
        <div className="pallet-cascade">
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            <article className="pallet-card relative col-span-2 overflow-hidden rounded-3xl bg-tea-900 p-6 text-jasmine sm:col-span-1">
              <span className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-amber/25 blur-2xl" aria-hidden />
              <p className="relative text-xs uppercase tracking-wider text-jasmine/60">{t("dashboard.nextInvoice")}</p>
              <p className="relative mt-2 font-display text-5xl">
                {nextInvoiceNumber == null ? "" : <AnimatedNumber value={nextInvoiceNumber} from={Math.max(0, nextInvoiceNumber - 24)} format={String} />}
              </p>
            </article>
            <article className="pallet-card rounded-3xl border border-border bg-card p-5 sm:p-6">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">{t("dashboard.openOrders")}</p>
              <p className="mt-2 font-display text-5xl text-tea-900"><AnimatedNumber value={ordersOpen} /></p>
            </article>
            <article className="pallet-card rounded-3xl border border-border bg-card p-5 sm:p-6">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">{t("dashboard.reorder")}</p>
              <p className="mt-2 font-display text-5xl text-amber-deep"><AnimatedNumber value={products.filter((product) => product.belowReorder).length} /></p>
            </article>
          </div>
          <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <article className="min-w-0 rounded-3xl border border-border bg-card p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-2xl text-tea-900">{t("dashboard.recent")}</h2>
                <Link to="/orders" className="group inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-tea-700">
                  {t("dashboard.seeOrders")}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
              </div>
              {!seen.orders && orders.length === 0 ? (
                <div className="mt-3"><LoadingFrame><OrderRowsSkeleton /></LoadingFrame></div>
              ) : orders.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("dashboard.noOrders")}</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {orders.slice(0, RECENT).map((order, index) => {
                    const Icon = order.deliveryPreference === "delivery" ? Truck : ShoppingBag;
                    return (
                      <li key={order.id} className="pallet-rise flex min-w-0 items-center gap-3 py-3" style={{ animationDelay: `${index * 50}ms` }}>
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-tea-50 text-tea-700"><Icon className="h-4 w-4" aria-hidden /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{order.customerCompany || order.customerName || order.publicRef}</span>
                          <span className="block truncate text-xs tabular-nums text-muted-foreground">{formatUsd(order.totalCents)} · {order.publicRef}</span>
                        </span>
                        <StatusPill key={order.status} status={order.status} label={t(`orders.status.${order.status}`)} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </article>
            <article className="min-w-0 rounded-3xl border border-border bg-card p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-2xl text-tea-900">{t("dashboard.floor")}</h2>
                <Link to="/inventory" className="group inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-tea-700">
                  {t("dashboard.seeFloor")}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
              </div>
              <ul className="mt-4 space-y-4">
                {products.map((product, index) => (
                  <li key={product.sku} className="min-w-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-foreground">{product.sizeLabel}</span>
                        <span className="block truncate font-mono text-[11px] text-tea-700">{product.sku} · {t("inventory.loose")} {formatCount(product.looseCases)}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-display text-2xl leading-none text-tea-900"><AnimatedNumber value={product.sellablePallets} /></span>
                        <span className="block text-[11px] text-muted-foreground">{t("inventory.sellable")}</span>
                      </span>
                    </div>
                    <span className="mt-2 block h-2 overflow-hidden rounded-full bg-tea-50" aria-hidden>
                      <span
                        className={cn("pallet-grow block h-full origin-left rounded-full transition-transform duration-1000 ease-out", product.belowReorder ? "bg-amber" : "bg-tea-500")}
                        style={{ transform: `scaleX(${Math.max(0.02, product.sellablePallets / fullest)})`, animationDelay: `${150 + index * 70}ms` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      )}
    </section>
  );
}
