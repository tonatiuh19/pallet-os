import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Activity, CircleDollarSign, LogOut, MessageCircle, PackageCheck, Pause, Play, ShoppingBag, Sparkles, Store, Truck, Warehouse, type LucideIcon,
} from "lucide-react";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMe } from "@/store/slices/authSlice";
import { demoPulse, toggleDemo, type DemoEvent } from "@/store/slices/demoSlice";

const FIRST_MS = 3500;
const EVERY_MS = 16_000;

const LOOK: Record<DemoEvent["kind"], { icon: LucideIcon; to: string; tone: string }> = {
  order: { icon: ShoppingBag, to: "/orders", tone: "bg-amber/25 text-amber-deep" },
  paid: { icon: CircleDollarSign, to: "/invoices", tone: "bg-tea-100 text-tea-700" },
  picked_up: { icon: Truck, to: "/orders", tone: "bg-ice/40 text-tea-900" },
  delivered: { icon: PackageCheck, to: "/orders", tone: "bg-tea-900 text-jasmine" },
  message: { icon: MessageCircle, to: "/conversations", tone: "bg-ice/40 text-tea-900" },
  shipment: { icon: Warehouse, to: "/inventory", tone: "bg-tea-100 text-tea-700" },
  lead: { icon: Sparkles, to: "/leads", tone: "bg-amber/25 text-amber-deep" },
};

function useEventText() {
  const { t } = useTranslation();
  return (event: DemoEvent) => t(`demo.event.${event.kind}`, { name: event.name, count: event.pallets ?? 0 });
}

/** Plays the demo while the tab is visible: one simulated event, then a rest. */
function useDemoLoop(active: boolean, expiresAt: string | undefined) {
  const dispatch = useAppDispatch();
  const paused = useAppSelector((state) => state.demo.paused || state.demo.finished);

  useEffect(() => {
    if (!active || paused) return;
    let timer = 0;
    let live = true;
    const plan = (ms: number) => {
      timer = window.setTimeout(async () => {
        if (!document.hidden) await dispatch(demoPulse());
        if (live) plan(EVERY_MS);
      }, ms);
    };
    plan(FIRST_MS);
    // Coming back from the shop tab: show what happened there right away.
    const onVisible = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      plan(900);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.clearTimeout(timer);
    };
  }, [active, dispatch, paused]);

  // The server refuses an expired desk; asking once more sends the visitor back to sign-in.
  useEffect(() => {
    if (!expiresAt) return;
    const left = new Date(expiresAt).getTime() - Date.now();
    const id = window.setTimeout(() => void dispatch(fetchMe()), Math.min(Math.max(left, 0) + 1500, 2_000_000_000));
    return () => window.clearTimeout(id);
  }, [dispatch, expiresAt]);
}

export default function DemoBar({ onLeave }: { onLeave: () => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const text = useEventText();
  const user = useAppSelector((state) => state.auth.user);
  const { events, paused, tick } = useAppSelector((state) => state.demo);
  const [open, setOpen] = useState(false);
  const [seenTick, setSeenTick] = useState(0);
  useDemoLoop(Boolean(user?.demo), user?.demo?.expiresAt);

  useEffect(() => {
    if (open) setSeenTick(tick);
  }, [open, tick]);

  if (!user?.demo) return null;
  const latest = events[0];
  const fresh = Math.max(0, tick - seenTick);
  const hours = Math.max(1, Math.round((new Date(user.demo.expiresAt).getTime() - Date.now()) / 3_600_000));
  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };

  return (
    <>
      <motion.button
        type="button"
        initial={{ y: -14, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 28, delay: 0.2 }}
        onClick={() => setOpen(true)}
        aria-label={t("demo.open")}
        className="pallet-press sticky top-[4.25rem] z-10 mb-5 flex h-12 w-full min-w-0 items-center gap-3 overflow-hidden rounded-full border border-amber/50 bg-card/90 pl-4 pr-1.5 text-left text-sm shadow-lg shadow-tea-900/10 backdrop-blur-md min-[900px]:top-4"
      >
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden>
          {paused ? null : <span className="absolute inset-0 animate-ping-soft rounded-full bg-tea-500 motion-reduce:hidden" />}
          <span className={cn("relative h-2 w-2 rounded-full", paused ? "bg-muted-foreground/50" : "bg-tea-500")} />
        </span>
        <span className="shrink-0 font-semibold text-tea-900">{t(paused ? "demo.paused" : "demo.badge")}</span>
        <span className="relative h-5 min-w-0 flex-1 overflow-hidden text-muted-foreground" aria-live="polite">
          <AnimatePresence initial={false}>
            <motion.span
              key={latest?.id ?? "intro"}
              className="absolute inset-0 truncate leading-5"
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -20, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            >
              {latest ? text(latest) : t("demo.waiting")}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-tea-900 text-amber">
          <Activity className="h-4 w-4" aria-hidden />
          {fresh > 0 ? <span key={fresh} className="pallet-pop absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-amber px-1 text-[10px] font-bold text-tea-900">{Math.min(fresh, 9)}</span> : null}
        </span>
      </motion.button>

      <RecordSurface mode="edit" open={open} title={t("demo.title")} onOpenChange={setOpen}>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("demo.body", { count: hours })}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <a
            href={`/shop/${user.tenantSlug}`}
            target="_blank"
            rel="noreferrer"
            className="pallet-press col-span-2 flex items-center gap-3 rounded-2xl bg-tea-900 p-4 text-jasmine hover:bg-tea-700"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber text-tea-900"><Store className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0">
              <span className="block font-semibold">{t("demo.shop")}</span>
              <span className="block text-xs text-jasmine/70">{t("demo.shopHint")}</span>
            </span>
          </a>
          <button type="button" className="pallet-press flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold text-tea-900 hover:bg-tea-50" onClick={() => dispatch(toggleDemo())}>
            {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
            {t(paused ? "demo.resume" : "demo.pause")}
          </button>
          <button type="button" className="pallet-press flex h-11 items-center justify-center gap-2 rounded-full border border-border text-sm font-semibold text-tea-900 hover:bg-tea-50" onClick={onLeave}>
            <LogOut className="h-4 w-4" aria-hidden />
            {t("demo.leave")}
          </button>
        </div>
        <h3 className="mt-6 font-display text-xl text-tea-900">{t("demo.activity")}</h3>
        {events.length ? (
          <ol className="mt-2">
            <AnimatePresence initial={false}>
              {events.map((event) => {
                const look = LOOK[event.kind];
                return (
                  <motion.li
                    key={event.id}
                    layout="position"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    className="overflow-hidden"
                  >
                    <button type="button" onClick={() => go(look.to)} className="pallet-press flex w-full min-w-0 items-center gap-3 rounded-2xl px-1 py-2.5 text-left hover:bg-tea-50">
                      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", look.tone)}><look.icon className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground">{text(event)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {[new Date(event.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), event.ref, event.invoiceNumber && event.kind === "paid" ? `#${event.invoiceNumber}` : null].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {event.amountCents ? <span className="shrink-0 text-sm font-semibold tabular-nums text-tea-900">{formatUsd(event.amountCents)}</span> : null}
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{t("demo.waiting")}</p>
        )}
      </RecordSurface>
    </>
  );
}
