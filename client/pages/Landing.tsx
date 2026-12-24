import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { animate, AnimatePresence, motion, MotionConfig, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Boxes,
  Handshake,
  MessagesSquare,
  PackageCheck,
  Play,
  Receipt,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import DemoButton from "@/components/pallet-os/DemoButton";
import LanguageToggle from "@/components/pallet-os/LanguageToggle";
import { buttonVariants } from "@/components/ui/button";
import { PalletStack } from "@/components/pallet-os/PalletStack";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

const PALLET_EXAMPLES = [
  { id: "small", bottlesPerCase: 12, casesPerPallet: 125, nameKey: "landing.exampleSmall", sizeKey: "landing.exampleSmallSize" },
  { id: "large", bottlesPerCase: 6, casesPerPallet: 100, nameKey: "landing.exampleLarge", sizeKey: "landing.exampleLargeSize" },
];

const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
  transition: { duration: 0.6, ease: "easeOut" },
} as const;

const PILLARS: { icon: LucideIcon; titleKey: string; bodyKey: string }[] = [
  { icon: Boxes, titleKey: "landing.pillar1Title", bodyKey: "landing.pillar1Body" },
  { icon: PackageCheck, titleKey: "landing.pillar2Title", bodyKey: "landing.pillar2Body" },
  { icon: Receipt, titleKey: "landing.pillar3Title", bodyKey: "landing.pillar3Body" },
];

const STEPS = [
  { titleKey: "landing.step1Title", bodyKey: "landing.step1Body" },
  { titleKey: "landing.step2Title", bodyKey: "landing.step2Body" },
  { titleKey: "landing.step3Title", bodyKey: "landing.step3Body" },
  { titleKey: "landing.step4Title", bodyKey: "landing.step4Body" },
];

const MODULES: { icon: LucideIcon; titleKey: string; bodyKey: string; to: string }[] = [
  { icon: Boxes, titleKey: "landing.moduleInventoryTitle", bodyKey: "landing.moduleInventoryBody", to: "/inventory" },
  { icon: Sparkles, titleKey: "landing.moduleDashboardTitle", bodyKey: "landing.moduleDashboardBody", to: "/dashboard" },
  { icon: ShoppingBag, titleKey: "landing.moduleOrdersTitle", bodyKey: "landing.moduleOrdersBody", to: "/orders" },
  { icon: Users, titleKey: "landing.moduleCustomersTitle", bodyKey: "landing.moduleCustomersBody", to: "/customers" },
  { icon: Receipt, titleKey: "landing.moduleInvoicesTitle", bodyKey: "landing.moduleInvoicesBody", to: "/invoices" },
  { icon: Truck, titleKey: "landing.moduleShipmentsTitle", bodyKey: "landing.moduleShipmentsBody", to: "/shipments" },
  { icon: Handshake, titleKey: "landing.moduleSubsTitle", bodyKey: "landing.moduleSubsBody", to: "/subcontractors" },
  { icon: MessagesSquare, titleKey: "landing.moduleInboxTitle", bodyKey: "landing.moduleInboxBody", to: "/conversations" },
];

const LOOP = [
  { icon: ShoppingBag, titleKey: "orders.status.awaiting_payment", tone: "bg-amber text-tea-900" },
  { icon: Receipt, titleKey: "orders.status.paid", tone: "bg-tea-500 text-jasmine" },
  { icon: Truck, titleKey: "orders.status.picked_up", tone: "bg-ice text-tea-900" },
  { icon: PackageCheck, titleKey: "orders.status.delivered", tone: "bg-jasmine text-tea-900" },
] as const;

/** One order travelling through its four steps, on a loop. It holds still for reduced motion and off screen. */
function OrderLoop() {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!visible || reduced) return;
    const id = window.setInterval(() => setStep((current) => (current + 1) % LOOP.length), 1900);
    return () => window.clearInterval(id);
  }, [reduced, visible]);
  const current = LOOP[step];
  return (
    <div ref={ref} className="mt-8" aria-hidden>
      <div className="relative h-10">
        <span className="absolute inset-x-5 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/10">
          <motion.span className="block h-full origin-left rounded-full bg-amber" animate={{ scaleX: step / (LOOP.length - 1) }} transition={{ type: "spring", stiffness: 120, damping: 22 }} />
        </span>
        <div className="relative flex justify-between">
          {LOOP.map((item, index) => (
            <motion.span
              key={item.titleKey}
              className={cn("grid h-10 w-10 place-items-center rounded-full transition-colors duration-500", index <= step ? item.tone : "bg-tea-700 text-jasmine/50")}
              animate={{ scale: index === step ? 1.18 : 1 }}
              transition={{ type: "spring", stiffness: 380, damping: 16 }}
            >
              <item.icon className="h-4 w-4" />
            </motion.span>
          ))}
        </div>
      </div>
      <div className="relative mt-5 h-6 overflow-hidden text-sm">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.p
            key={current.titleKey}
            className="flex items-center justify-between"
            initial={{ y: 22, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -22, opacity: 0 }}
            transition={{ type: "spring", stiffness: 340, damping: 30 }}
          >
            <span className="font-mono text-jasmine/60">PO-1042</span>
            <span className="font-semibold text-amber">{t(current.titleKey)}</span>
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Thin amber line under the header that follows the scroll. */
function ScrollLine() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 160, damping: 30, restDelta: 0.001 });
  return <motion.span aria-hidden style={{ scaleX }} className="fixed inset-x-0 top-0 z-40 h-0.5 origin-left bg-amber" />;
}

/** On a phone the demo stays one thumb away once the hero has scrolled off. */
function MobileDemoDock() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const end = document.documentElement.scrollHeight - window.innerHeight - 260;
      setShown(window.scrollY > window.innerHeight * 0.9 && window.scrollY < end);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <AnimatePresence>
      {shown ? (
        <motion.div
          className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 sm:hidden"
          initial={{ y: 90, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 90, opacity: 0 }}
          transition={{ type: "spring", stiffness: 340, damping: 30 }}
        >
          <DemoButton className="pallet-press flex h-14 w-full items-center justify-center gap-2 rounded-full bg-tea-900 text-base font-semibold text-jasmine shadow-2xl shadow-tea-900/40">
            <Play className="h-4 w-4 fill-amber text-amber" aria-hidden />
            {t("demo.try")}
          </DemoButton>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function CountUp({ to }: { to: number }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const inView = useInView(ref, { once: true });
  const value = useMotionValue(0);
  const rounded = useTransform(value, (v) => Math.round(v).toString());
  useEffect(() => {
    if (!inView) return;
    const controls = animate(value, to, { duration: 1.2, ease: EASE_OUT_EXPO });
    return () => controls.stop();
  }, [inView, to, value]);
  return <motion.p ref={ref} className="font-display text-4xl tabular-nums">{rounded}</motion.p>;
}

function Header() {
  const { t } = useTranslation();
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const onScroll = () => setCompact(window.scrollY > window.innerHeight * 0.8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-30 transition-all duration-300",
        compact ? "bg-tea-900/85 text-jasmine shadow-xl shadow-tea-900/20 backdrop-blur-md" : "bg-tea-900 text-jasmine",
      )}
    >
      <div
        className={cn(
          "mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 transition-all duration-300 sm:px-8",
          compact ? "py-2.5" : "py-4",
        )}
      >
        <Link to="/" className="font-display text-jasmine transition-all duration-300" aria-label={t("landing.home")}>
          <span className={cn("block leading-none tracking-tight transition-all duration-300", compact ? "text-xl" : "text-2xl")}>
            {t("common.appName")}
          </span>
        </Link>
        <nav aria-label={t("landing.navLabel")} className="hidden items-center gap-7 text-sm text-jasmine/80 md:flex">
          <a href="#principles" className="hover:text-amber">{t("landing.principles")}</a>
          <a href="#flow" className="hover:text-amber">{t("landing.flow")}</a>
          <a href="#products" className="hover:text-amber">{t("landing.products")}</a>
          <a href="#modules" className="hover:text-amber">{t("landing.modules")}</a>
        </nav>
        <div className="flex items-center gap-2">
          <LanguageToggle className="text-jasmine hover:bg-white/10" />
          <Link
            to="/login"
            className={cn(
              buttonVariants(),
              "h-10 rounded-full bg-amber px-5 text-tea-900 hover:bg-amber/90",
              compact && "h-9 px-4 text-xs",
            )}
          >
            {t("landing.open")}
          </Link>
        </div>
      </div>
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-amber to-transparent transition-opacity duration-300",
          compact ? "opacity-100" : "opacity-0",
        )}
      />
    </header>
  );
}

function Hero() {
  const { t } = useTranslation();
  return (
    <section className="relative overflow-hidden bg-white text-tea-900">

      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-16 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pb-32 lg:pt-24">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }}>
          <h1 className="font-display text-6xl leading-[0.98] text-tea-900 sm:text-7xl lg:text-8xl">
            <span className="block overflow-hidden pb-1">
              <motion.span
                className="block"
                initial={{ y: "110%" }}
                animate={{ y: 0 }}
                transition={{ duration: 0.9, ease: EASE_OUT_EXPO }}
              >
                {t("landing.heroTitle")}
              </motion.span>
            </span>
            <span className="block overflow-hidden pb-1">
              <motion.span
                className="block italic text-tea-700"
                initial={{ y: "110%" }}
                animate={{ y: 0 }}
                transition={{ duration: 0.9, delay: 0.12, ease: EASE_OUT_EXPO }}
              >
                {t("landing.heroItalic")}
              </motion.span>
            </span>
          </h1>
          <p className="mt-8 max-w-xl text-lg leading-relaxed text-muted-foreground">
            {t("landing.heroBody")}
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <DemoButton className={cn(buttonVariants(), "pallet-press group h-12 w-full gap-2 rounded-full bg-amber px-7 text-base text-tea-900 shadow-lg shadow-amber/25 hover:bg-amber/90 sm:w-auto")}>
              <Play className="h-4 w-4 fill-current" aria-hidden />
              {t("demo.try")}
            </DemoButton>
            <Link
              to="/login"
              className={cn(buttonVariants({ variant: "outline" }), "pallet-press h-12 gap-2 rounded-full border-tea-700/30 px-7 text-base text-tea-900 hover:bg-tea-50 hover:text-tea-900")}
            >
              {t("landing.open")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              to="/shop"
              className={cn(buttonVariants({ variant: "outline" }), "h-12 rounded-full border-tea-700/30 px-7 text-base text-tea-900 hover:bg-tea-50 hover:text-tea-900")}
            >
              {t("landing.shop")}
            </Link>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">{t("demo.none")}</p>
          <dl className="mt-14 grid max-w-lg grid-cols-3 gap-6 border-t border-tea-700/15 pt-8">
            <div>
              <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.statLedger")}</dt>
              <dd className="mt-1 font-display text-3xl tabular-nums text-tea-900">1</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.statSteps")}</dt>
              <dd className="mt-1 font-display text-3xl tabular-nums text-tea-900">4</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.statPartial")}</dt>
              <dd className="mt-1 font-display text-3xl tabular-nums text-amber-deep">0</dd>
            </div>
          </dl>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: "easeOut" }}
          className="mx-auto w-full max-w-lg rounded-3xl bg-tea-900 p-8 text-jasmine shadow-2xl shadow-tea-900/20"
        >
          <p className="text-xs uppercase tracking-[0.2em] text-jasmine/60">{t("landing.floorEyebrow")}</p>
          <div className="mt-6 grid grid-cols-3 gap-4">
            {[
              { label: t("landing.floorPallets"), value: "3" },
              { label: t("landing.floorLoose"), value: "40" },
              { label: t("landing.floorMotion"), value: "2" },
            ].map((kpi) => (
              <div key={kpi.label}>
                <CountUp to={Number(kpi.value)} />
                <p className="mt-1 text-xs text-jasmine/60">{kpi.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-8">
            <div className="flex justify-between text-xs text-jasmine/70">
              <span className="font-mono">{t("landing.floorNext")}</span>
              <span className="tabular-nums">{t("landing.floorCases")}</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: "32%" }}
                transition={{ delay: 0.5, duration: 1, ease: "easeOut" }}
                className="h-2 rounded-full bg-amber"
              />
            </div>
          </div>
          <OrderLoop />
          <p className="mt-6 border-t border-white/10 pt-6 font-mono text-sm text-jasmine/80">
            {t("landing.floorEvent")}
          </p>
        </motion.div>
      </div>
    </section>
  );
}

function Principles() {
  const { t } = useTranslation();
  return (
    <section id="principles" className="scroll-mt-24 bg-background px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <motion.div {...reveal} className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-tea-700">{t("landing.principlesEyebrow")}</p>
          <h2 className="mt-4 font-display text-5xl leading-tight text-tea-900">{t("landing.principlesTitle")}</h2>
        </motion.div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {PILLARS.map((pillar, index) => (
            <motion.article
              key={pillar.titleKey}
              {...reveal}
              transition={{ ...reveal.transition, delay: index * 0.1 }}
              className="group rounded-3xl border border-border bg-card p-8 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-tea-900/10"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-tea-700 text-jasmine transition-colors group-hover:bg-amber group-hover:text-tea-900">
                <pillar.icon className="h-5 w-5" aria-hidden />
              </div>
              <h3 className="mt-6 font-display text-2xl text-tea-900">{t(pillar.titleKey)}</h3>
              <p className="mt-3 leading-relaxed text-muted-foreground">{t(pillar.bodyKey)}</p>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Flow() {
  const { t } = useTranslation();
  return (
    <section id="flow" className="scroll-mt-24 bg-tea-50/70 px-5 py-24 text-tea-900 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <motion.div {...reveal} className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-tea-700">{t("landing.flowEyebrow")}</p>
            <h2 className="mt-4 font-display text-5xl leading-tight">{t("landing.flowTitle")}</h2>
          </div>
          <p className="max-w-md text-muted-foreground lg:justify-self-end">{t("landing.flowBody")}</p>
        </motion.div>

        <ol className="relative mt-16 grid gap-6 md:grid-cols-4">
          <motion.div
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 1.4, ease: EASE_OUT_EXPO }}
            className="absolute left-0 right-0 top-6 hidden h-px origin-left bg-gradient-to-r from-amber/0 via-amber/60 to-amber/0 md:block"
            aria-hidden
          />
          {STEPS.map((step, index) => (
            <motion.li
              key={step.titleKey}
              {...reveal}
              transition={{ ...reveal.transition, delay: index * 0.12 }}
              className="relative"
            >
              <motion.span
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{ type: "spring", stiffness: 260, damping: 16, delay: 0.2 + index * 0.15 }}
                className="relative flex h-12 w-12 items-center justify-center rounded-full bg-amber font-display text-lg font-semibold text-tea-900 shadow-lg shadow-amber/30"
              >
                {index + 1}
              </motion.span>
              <h3 className="mt-6 font-display text-2xl">{t(step.titleKey)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(step.bodyKey)}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Products() {
  const { t } = useTranslation();
  return (
    <section id="products" className="scroll-mt-24 bg-background px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <motion.div {...reveal} className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-tea-700">{t("landing.productsEyebrow")}</p>
          <h2 className="mt-4 font-display text-5xl leading-tight text-tea-900">{t("landing.productsTitle")}</h2>
          <p className="mt-4 text-muted-foreground">{t("landing.productsBody")}</p>
        </motion.div>

        <div className="mt-14 grid gap-6 lg:grid-cols-2">
          {PALLET_EXAMPLES.map((example, index) => {
            const bottlesPerPallet = example.bottlesPerCase * example.casesPerPallet;
            const name = t(example.nameKey);
            return (
              <motion.article
                key={example.id}
                {...reveal}
                transition={{ ...reveal.transition, delay: index * 0.12 }}
                className="group grid overflow-hidden rounded-[2rem] border border-border bg-card transition-shadow duration-500 hover:shadow-2xl hover:shadow-tea-900/10 sm:grid-cols-[1fr_auto]"
              >
                <div className="p-8">
                  <h3 className="font-display text-3xl text-tea-900">{name}</h3>
                  <p className="text-sm text-muted-foreground">{t(example.sizeKey)}</p>
                  <dl className="mt-8 grid grid-cols-3 gap-4">
                    <div>
                      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.bottlesPerCase")}</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-tea-900">{example.bottlesPerCase}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.casesPerPallet")}</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-tea-900">{formatCount(example.casesPerPallet)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{t("landing.bottlesPerPallet")}</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-tea-900">{formatCount(bottlesPerPallet)}</dd>
                    </div>
                  </dl>
                </div>
                <div className="flex items-center justify-center gap-4 bg-tea-50 px-8 py-10 sm:w-64">
                  <div className="transition-transform duration-500 ease-out group-hover:-translate-y-2 group-hover:scale-105">
                    <PalletStack
                      pallets={2}
                      casesPerPallet={example.casesPerPallet}
                      label={t("landing.palletStack", { sku: name })}
                      className="w-40"
                    />
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Modules() {
  const { t } = useTranslation();
  return (
    <section id="modules" className="scroll-mt-24 bg-tea-50/60 px-5 py-24 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <motion.div {...reveal} className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-tea-700">{t("landing.modulesEyebrow")}</p>
            <h2 className="mt-4 font-display text-5xl leading-tight text-tea-900">{t("landing.modulesTitle")}</h2>
          </div>
        </motion.div>

        <div className="mt-14 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {MODULES.map((module, index) => {
            const card = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-tea-900 text-jasmine">
                    <module.icon className="h-4 w-4" aria-hidden />
                  </div>
                </div>
                <h3 className="mt-5 font-display text-xl text-tea-900">{t(module.titleKey)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(module.bodyKey)}</p>
              </>
            );
            const className = "group flex flex-col rounded-2xl border border-border bg-card p-6 transition-all duration-300";
            return (
              <motion.div key={module.titleKey} {...reveal} transition={{ ...reveal.transition, delay: (index % 4) * 0.08 }}>
                <Link
                  to={module.to}
                  className={cn(className, "hover:-translate-y-1 hover:border-tea-500/60 hover:shadow-lg hover:shadow-tea-900/10")}
                >
                  {card}
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ClosingCta() {
  const { t } = useTranslation();
  return (
    <section className="bg-background px-5 pb-24 sm:px-8">
      <motion.div
        {...reveal}
        className="relative mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-tea-700 via-tea-900 to-tea-900 px-8 py-16 text-center text-jasmine sm:px-16 sm:py-24"
      >
        <div className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-amber/30 blur-3xl" />
        <div className="relative">
          <Store className="mx-auto h-10 w-10 text-amber" aria-hidden />
          <h2 className="mx-auto mt-6 max-w-2xl font-display text-5xl leading-tight">{t("landing.ctaTitle")}</h2>
          <p className="mx-auto mt-5 max-w-xl text-jasmine/75">{t("landing.ctaBody")}</p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <DemoButton className={cn(buttonVariants(), "pallet-press h-12 gap-2 rounded-full bg-jasmine px-7 text-base text-tea-900 hover:bg-white")}>
              <Play className="h-4 w-4 fill-current" aria-hidden />
              {t("demo.try")}
            </DemoButton>
            <Link
              to="/login"
              className={cn(buttonVariants(), "h-12 gap-2 rounded-full bg-amber px-7 text-base text-tea-900 hover:bg-amber/90")}
            >
              {t("landing.open")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link
              to="/shop"
              className={cn(buttonVariants({ variant: "outline" }), "h-12 rounded-full border-jasmine/30 bg-transparent px-7 text-base text-jasmine hover:bg-white/10 hover:text-jasmine")}
            >
              {t("landing.shop")}
            </Link>
          </div>
        </div>
      </motion.div>
    </section>
  );
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-tea-700">{title}</h2>
      <ul className="mt-5 space-y-3 text-sm text-muted-foreground">{children}</ul>
    </div>
  );
}

function Footer() {
  const { t } = useTranslation();
  return (
    <footer className="border-t border-border bg-background px-5 pb-10 pt-16 sm:px-8">
      <div className="mx-auto grid max-w-7xl gap-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <span className="block font-display text-2xl leading-none tracking-tight text-tea-900">{t("common.appName")}</span>
          <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">{t("landing.footerBody")}</p>
        </div>

        <FooterColumn title={t("landing.explore")}>
          <li><a href="#principles" className="hover:text-tea-900">{t("landing.principles")}</a></li>
          <li><a href="#flow" className="hover:text-tea-900">{t("landing.flowEyebrow")}</a></li>
          <li><a href="#products" className="hover:text-tea-900">{t("landing.products")}</a></li>
          <li><a href="#modules" className="hover:text-tea-900">{t("landing.modules")}</a></li>
        </FooterColumn>

        <FooterColumn title={t("landing.location")}>
          <li>{t("landing.locationCity")}</li>
        </FooterColumn>
      </div>

      <div className="mx-auto mt-14 flex max-w-7xl flex-col gap-3 border-t border-border pt-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>{t("landing.rights", { year: new Date().getFullYear() })}</p>
        <p>{t("landing.locationCity")}</p>
      </div>
    </footer>
  );
}

export default function Landing() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-background text-foreground">
        <ScrollLine />
        <Header />
        <main>
          <Hero />
          <Principles />
          <Flow />
          <Products />
          <Modules />
          <ClosingCta />
        </main>
        <Footer />
        <MobileDemoDock />
      </div>
    </MotionConfig>
  );
}
