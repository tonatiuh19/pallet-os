import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * One skeleton per page and per surface. Each keeps the size and position of the content it stands in for,
 * so nothing jumps when the data lands. The parts are plain shapes; wrap a page in LoadingFrame once.
 */

export function LoadingFrame({ children, label }: { children: ReactNode; label?: string }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="min-w-0">
      <p className="sr-only">{label || t("common.loading")}</p>
      {children}
    </div>
  );
}

function delay(index: number) {
  return { animationDelay: `${index * 70}ms` };
}

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

const shell = "rounded-3xl border border-border bg-card";

export function HeadingSkeleton({ action = false, eyebrow = false }: { action?: boolean; eyebrow?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 flex-1">
        {eyebrow ? <Skeleton className="mb-3 h-3 w-20 rounded-full" /> : null}
        <Skeleton className="h-10 w-56 max-w-full" style={delay(1)} />
        <Skeleton className="mt-3 h-4 w-full max-w-md rounded-full" style={delay(2)} />
      </div>
      {action ? <Skeleton className="h-11 w-36 rounded-full" style={delay(3)} /> : null}
    </div>
  );
}

export function StatSkeleton({ count = 3, className = "mt-8", pairs = false }: { count?: number; className?: string; pairs?: boolean }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-3", pairs && "grid-cols-2 gap-3 sm:gap-4", className)}>
      {times(count).map((index) => (
        <div key={index} className={cn("rounded-3xl p-6", index === 0 ? "bg-tea-900" : "border border-border bg-card", pairs && index === 0 && "col-span-2 sm:col-span-1")}>
          <Skeleton className={cn("h-3 w-24 max-w-full rounded-full", index === 0 && "pallet-bone-tea")} style={delay(index)} />
          <Skeleton className={cn("mt-4 h-11 w-28", index === 0 && "pallet-bone-tea", "max-w-full")} style={delay(index + 1)} />
        </div>
      ))}
    </div>
  );
}

/** Product cards: SKU, size, four figures and the stock bar. */
export function CardSkeleton({ count = 2, figures = 2 }: { count?: number; figures?: number }) {
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      {times(count).map((index) => (
        <div key={index} className={cn(shell, "p-6")}>
          <Skeleton className="h-3 w-16 rounded-full" style={delay(index)} />
          <Skeleton className="mt-3 h-7 w-52 max-w-full" style={delay(index + 1)} />
          <div className="mt-5 grid grid-cols-2 gap-4">
            {times(figures).map((figure) => (
              <div key={figure}>
                <Skeleton className="h-3 w-20 rounded-full" style={delay(index + figure + 1)} />
                <Skeleton className="mt-2 h-8 w-14" style={delay(index + figure + 2)} />
              </div>
            ))}
          </div>
          <Skeleton className="mt-5 h-2 w-full rounded-full" style={delay(index + 4)} />
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 4, labels = true, columns = 1, action = true }: { fields?: number; labels?: boolean; columns?: 1 | 2; action?: boolean }) {
  return (
    <div className={cn("grid gap-3", columns === 2 && "sm:grid-cols-2")}>
      {times(fields).map((index) => (
        <div key={index}>
          {labels ? <Skeleton className="mb-2 h-3 w-28 rounded-full" style={delay(index)} /> : null}
          <Skeleton className="h-11 w-full rounded-xl" style={delay(index + 1)} />
        </div>
      ))}
      {action ? <Skeleton className="mt-1 h-11 w-28 rounded-full" style={delay(fields + 1)} /> : null}
    </div>
  );
}

/** Rows for a table from 900px up, record cards below it. */
export function GridRowsSkeleton({ columns = 5, rows = 7, cards = 5 }: { columns?: number; rows?: number; cards?: number }) {
  const widths = ["w-24", "w-40", "w-20", "w-24", "w-16", "w-28"];
  const count = Math.min(6, Math.max(1, columns));
  return (
    <>
      <div className="grid gap-3 min-[900px]:hidden">
        {times(cards).map((index) => (
          <div key={index} className={cn(shell, "p-5")}>
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-6 w-2/5" style={delay(index)} />
              <Skeleton className="h-6 w-20 rounded-full" style={delay(index + 1)} />
            </div>
            <Skeleton className="mt-3 h-4 w-3/5 rounded-full" style={delay(index + 1)} />
            <Skeleton className="mt-2 h-3 w-4/5 rounded-full" style={delay(index + 2)} />
          </div>
        ))}
      </div>
      <div className="hidden min-w-0 max-w-full overflow-hidden min-[900px]:block">
        <div className="flex gap-4 border-b border-border px-4 py-4">
          {times(count).map((column) => (
            <div key={column} className="min-w-0 flex-1">
              <Skeleton className="h-3 w-16 rounded-full" style={delay(column)} />
            </div>
          ))}
        </div>
        {times(rows).map((index) => (
          <div key={index} className="flex items-center gap-4 border-b border-border px-4 py-4">
            {times(count).map((column) => (
              <div key={column} className="min-w-0 flex-1">
                <Skeleton
                  className={cn("max-w-full rounded-full", column === 2 ? "h-6 w-24" : `h-4 ${widths[(column + index) % widths.length]}`)}
                  style={delay(index + column * 0.5)}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export function GridSkeleton({ columns = 5, filter = true }: { columns?: number; filter?: boolean }) {
  return (
    <div className="mt-6 min-w-0">
      <div className="mb-3 flex min-w-0 flex-col gap-2 sm:flex-row">
        <Skeleton className="h-11 w-full rounded-xl" />
        {filter ? <Skeleton className="h-11 w-full rounded-xl sm:max-w-[220px]" style={delay(1)} /> : null}
      </div>
      <GridRowsSkeleton columns={columns} />
    </div>
  );
}

export function OrderRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border">
      {times(rows).map((index) => (
        <div key={index} className="flex items-center gap-3 py-3">
          <Skeleton className="h-10 w-10 shrink-0 rounded-2xl" style={delay(index)} />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-2/3 rounded-full" style={delay(index + 1)} />
            <Skeleton className="mt-2 h-3 w-1/3 rounded-full" style={delay(index + 2)} />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" style={delay(index + 2)} />
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <StatSkeleton pairs />
      <div className="mt-6 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <div className={cn(shell, "p-5 sm:p-6")}>
          <Skeleton className="h-6 w-40" />
          <div className="mt-3"><OrderRowsSkeleton /></div>
        </div>
        <div className={cn(shell, "p-5 sm:p-6")}>
          <Skeleton className="h-6 w-32" />
          <div className="mt-5 space-y-5">
            {times(5).map((index) => (
              <div key={index}>
                <div className="flex justify-between gap-3">
                  <Skeleton className="h-4 w-1/2 rounded-full" style={delay(index)} />
                  <Skeleton className="h-4 w-10 rounded-full" style={delay(index + 1)} />
                </div>
                <Skeleton className="mt-2 h-2 w-full rounded-full" style={delay(index + 1)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

export function ThreadListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {times(rows).map((index) => (
        <div key={index} className={cn(shell, "flex items-start gap-3 p-3")}>
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" style={delay(index)} />
          <div className="min-w-0 flex-1 py-0.5">
            <Skeleton className="h-4 w-1/2 rounded-full" style={delay(index + 1)} />
            <Skeleton className="mt-2 h-3 w-5/6 rounded-full" style={delay(index + 2)} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ThreadSkeleton() {
  const bubbles = ["h-12 w-3/5", "ml-auto h-14 w-2/3", "h-10 w-2/5", "ml-auto h-12 w-1/2"];
  return (
    <div className={cn(shell, "flex min-h-[32rem] min-w-0 flex-col")}>
      <div className="border-b border-border p-4">
        <Skeleton className="h-7 w-44 max-w-full" />
        <Skeleton className="mt-2 h-3 w-32 rounded-full" style={delay(1)} />
      </div>
      <div className="flex-1 space-y-3 p-4">
        {bubbles.map((shape, index) => (
          <Skeleton key={shape} className={cn("rounded-2xl", shape)} style={delay(index + 1)} />
        ))}
      </div>
      <div className="space-y-2 border-t border-border p-4">
        <Skeleton className="h-24 w-full rounded-xl" style={delay(5)} />
        <Skeleton className="h-11 w-24 rounded-full" style={delay(6)} />
      </div>
    </div>
  );
}

export function ConversationsSkeleton() {
  return (
    <div className="mt-4 grid min-w-0 gap-4 min-[900px]:grid-cols-[20rem_minmax(0,1fr)]">
      <div className="min-w-0">
        <Skeleton className="h-11 w-full rounded-xl" />
        <div className="my-3 flex gap-2 overflow-hidden">
          {times(4).map((index) => <Skeleton key={index} className="h-9 w-20 shrink-0 rounded-full" style={delay(index)} />)}
        </div>
        <ThreadListSkeleton />
      </div>
      <div className="hidden min-[900px]:block"><ThreadSkeleton /></div>
    </div>
  );
}

export function PhoneSettingsSkeleton() {
  return (
    <div className="space-y-3 border-t border-border pt-4">
      {times(3).map((index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-5 w-5 rounded-md" style={delay(index)} />
          <Skeleton className="h-4 w-48 rounded-full" style={delay(index + 1)} />
        </div>
      ))}
      <Skeleton className="h-24 w-full rounded-xl" style={delay(4)} />
    </div>
  );
}

export function TeamSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="mt-3 grid gap-2">
      {times(rows).map((index) => (
        <div key={index} className={cn(shell, "flex items-center gap-3 p-3")}>
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" style={delay(index)} />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-36 max-w-full rounded-full" style={delay(index + 1)} />
            <Skeleton className="mt-2 h-3 w-48 max-w-full rounded-full" style={delay(index + 2)} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <>
      <div className="mt-6 max-w-xl"><FormSkeleton fields={4} /></div>
      <Skeleton className="mt-10 h-8 w-40" />
      <TeamSkeleton />
    </>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="max-w-2xl">
      <div className={cn(shell, "mt-6 flex items-center gap-4 p-5")}>
        <Skeleton className="h-20 w-20 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-7 w-44 max-w-full" style={delay(1)} />
          <Skeleton className="mt-2 h-4 w-52 max-w-full rounded-full" style={delay(2)} />
          <Skeleton className="mt-3 h-4 w-28 rounded-full" style={delay(3)} />
        </div>
      </div>
      <div className={cn(shell, "mt-6 p-5")}><FormSkeleton fields={5} columns={2} /></div>
    </div>
  );
}

export function ShopSkeleton() {
  return (
    <LoadingFrame>
      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="min-w-0">
          <Skeleton className="h-3 w-32 rounded-full" />
          <Skeleton className="mt-3 h-12 w-72 max-w-full" style={delay(1)} />
          <Skeleton className="mt-4 h-4 w-full max-w-md rounded-full" style={delay(2)} />
          <div className="mt-8 grid gap-4">
            {times(3).map((index) => (
              <div key={index} className={cn(shell, "flex items-center justify-between gap-4 p-5")}>
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-3 w-16 rounded-full" style={delay(index)} />
                  <Skeleton className="h-7 w-44 max-w-full" style={delay(index + 1)} />
                  <Skeleton className="h-4 w-28 rounded-full" style={delay(index + 2)} />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Skeleton className="h-11 w-11 rounded-full" style={delay(index + 2)} />
                  <Skeleton className="h-6 w-6" style={delay(index + 3)} />
                  <Skeleton className="h-11 w-11 rounded-full" style={delay(index + 3)} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className={cn(shell, "p-5")}>
          <Skeleton className="mb-4 h-8 w-36" />
          <FormSkeleton fields={6} />
        </div>
      </div>
    </LoadingFrame>
  );
}

export function LoginSkeleton({ label }: { label?: string }) {
  return (
    <LoadingFrame label={label}>
      <Skeleton className="h-9 w-64 max-w-full" />
      <Skeleton className="mt-3 h-4 w-56 max-w-full rounded-full" style={delay(1)} />
      <Skeleton className="mt-9 h-3 w-14 rounded-full" style={delay(2)} />
      <Skeleton className="mt-3 h-12 w-full rounded-xl" style={delay(3)} />
      <Skeleton className="mt-4 h-12 w-full rounded-full" style={delay(4)} />
      <Skeleton className="mt-8 h-24 w-full rounded-3xl" style={delay(5)} />
    </LoadingFrame>
  );
}

/** The page behind a path, title included. Used while the session is still being checked. */
export function PageSkeleton({ path }: { path: string }) {
  if (path.startsWith("/inventory")) return <><HeadingSkeleton action /><CardSkeleton count={4} figures={4} /></>;
  if (path.startsWith("/conversations")) return <><HeadingSkeleton action /><ConversationsSkeleton /></>;
  if (path.startsWith("/settings")) return <><HeadingSkeleton /><SettingsSkeleton /></>;
  if (path.startsWith("/profile")) return <><HeadingSkeleton /><ProfileSkeleton /></>;
  if (path.startsWith("/shipments")) return <><HeadingSkeleton /><StatSkeleton className="mt-6" /><GridSkeleton columns={4} filter={false} /></>;
  if (/^\/(orders|customers|leads|invoices|subcontractors|contacts|templates)/.test(path)) return <><HeadingSkeleton action={!path.startsWith("/invoices")} /><GridSkeleton /></>;
  return <><HeadingSkeleton eyebrow /><DashboardSkeleton /></>;
}

export function ShellSkeleton({ path }: { path?: string }) {
  const slots = ["w-28", "w-24", "w-32", "w-20", "w-28", "w-24", "w-16"];
  const where = path ?? (typeof window === "undefined" ? "/dashboard" : window.location.pathname);
  return (
    <LoadingFrame>
      <div className="min-h-screen min-w-0 bg-background" aria-hidden>
        <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-tea-900 px-4 py-6 min-[900px]:flex">
          <Skeleton className="pallet-bone-tea h-8 w-32" />
          <Skeleton className="pallet-bone-tea mt-6 h-10 w-full rounded-xl" />
          <div className="mt-6 space-y-2">
            {slots.map((width, index) => (
              <div key={index} className="flex h-10 items-center gap-2 px-3">
                <Skeleton className="pallet-bone-tea h-4 w-4 rounded-md" style={delay(index)} />
                <Skeleton className={`pallet-bone-tea h-4 ${width} rounded-full`} style={delay(index + 1)} />
              </div>
            ))}
          </div>
          <div className="mt-auto flex items-center gap-2 border-t border-white/10 pt-4">
            <Skeleton className="pallet-bone-tea h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="pallet-bone-tea h-3 w-24 rounded-full" />
              <Skeleton className="pallet-bone-tea h-3 w-32 rounded-full" />
            </div>
          </div>
        </aside>
        <header className="flex items-center justify-between bg-tea-900 px-4 py-3 min-[900px]:hidden">
          <Skeleton className="pallet-bone-tea h-7 w-28" />
          <div className="flex gap-2">
            <Skeleton className="pallet-bone-tea h-9 w-9 rounded-full" />
            <Skeleton className="pallet-bone-tea h-9 w-9 rounded-full" />
          </div>
        </header>
        <main className="min-w-0 pb-24 min-[900px]:pb-10 min-[900px]:pl-64">
          <div className="mx-auto w-full min-w-0 max-w-7xl px-4 py-6 sm:px-6 min-[900px]:px-10 min-[900px]:py-10">
            <PageSkeleton path={where} />
          </div>
        </main>
        <div className="fixed inset-x-0 bottom-0 grid grid-cols-5 gap-1 border-t border-white/10 bg-tea-900 px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 min-[900px]:hidden">
          {times(5).map((index) => (
            <div key={index} className="flex flex-col items-center gap-1">
              <Skeleton className="pallet-bone-tea h-7 w-10 rounded-full" style={delay(index)} />
              <Skeleton className="pallet-bone-tea h-2 w-8 rounded-full" style={delay(index + 1)} />
            </div>
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}
