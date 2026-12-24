import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";

export function LoadingFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <p className="sr-only">{t("common.loading")}</p>
      {children}
    </div>
  );
}

function delay(index: number) {
  return { animationDelay: `${index * 80}ms` };
}

export function StatSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-3">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-32 rounded-3xl" style={delay(index)} />
      ))}
    </div>
  );
}

export function CardSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="space-y-3 rounded-3xl border border-border bg-card p-6">
          <Skeleton className="h-3 w-16" style={delay(index)} />
          <Skeleton className="h-8 w-44 max-w-full" style={delay(index + 1)} />
          <div className="grid grid-cols-2 gap-3 pt-2">
            <Skeleton className="h-14" style={delay(index + 2)} />
            <Skeleton className="h-14" style={delay(index + 3)} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div className="mt-6 grid max-w-xl gap-3">
      {Array.from({ length: fields }, (_, index) => (
        <Skeleton key={index} className="h-11 w-full rounded-full" style={delay(index)} />
      ))}
    </div>
  );
}

export function ShopSkeleton() {
  return (
    <LoadingFrame>
      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="grid gap-4">
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 rounded-3xl border border-border bg-card p-5">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-3 w-16" style={delay(index)} />
                <Skeleton className="h-7 w-40 max-w-full" style={delay(index + 1)} />
                <Skeleton className="h-4 w-28" style={delay(index + 2)} />
              </div>
              <Skeleton className="h-11 w-28 shrink-0 rounded-full" style={delay(index + 3)} />
            </div>
          ))}
        </div>
        <div className="space-y-3 rounded-3xl border border-border bg-card p-5">
          <Skeleton className="h-8 w-36" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-11 w-full rounded-full" style={delay(index)} />
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}

export function ThreadSkeleton() {
  return (
    <LoadingFrame>
      <div className="space-y-3">
        <Skeleton className="h-14 w-4/5 rounded-2xl" />
        <Skeleton className="ml-auto h-14 w-2/3 rounded-2xl" style={delay(1)} />
        <Skeleton className="h-14 w-1/2 rounded-2xl" style={delay(2)} />
      </div>
    </LoadingFrame>
  );
}

export function ShellSkeleton() {
  const slots = ["w-28", "w-24", "w-32", "w-20", "w-28", "w-24", "w-16"];
  return (
    <LoadingFrame>
      <div className="min-h-screen min-w-0 bg-background" aria-hidden>
        <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-tea-900 px-4 py-6 min-[900px]:flex">
          <Skeleton className="pallet-bone-tea h-8 w-32 bg-transparent" />
          <Skeleton className="pallet-bone-tea mt-6 h-10 w-full rounded-xl bg-transparent" />
          <div className="mt-6 space-y-2">
            {slots.map((width, index) => (
              <Skeleton key={index} className={`pallet-bone-tea h-9 ${width} rounded-xl bg-transparent`} style={delay(index)} />
            ))}
          </div>
          <div className="mt-auto flex items-center gap-2 border-t border-white/10 pt-4">
            <Skeleton className="pallet-bone-tea h-9 w-9 shrink-0 rounded-full bg-transparent" />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="pallet-bone-tea h-3 w-24 bg-transparent" />
              <Skeleton className="pallet-bone-tea h-3 w-32 bg-transparent" />
            </div>
          </div>
        </aside>
        <header className="flex items-center justify-between bg-tea-900 px-4 py-3 min-[900px]:hidden">
          <Skeleton className="pallet-bone-tea h-7 w-28 bg-transparent" />
          <div className="flex gap-2">
            <Skeleton className="pallet-bone-tea h-9 w-9 rounded-full bg-transparent" />
            <Skeleton className="pallet-bone-tea h-9 w-9 rounded-full bg-transparent" />
          </div>
        </header>
        <main className="min-w-0 pb-24 min-[900px]:pb-10 min-[900px]:pl-64">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 min-[900px]:px-10 min-[900px]:py-10">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-12 w-64 max-w-full" style={delay(1)} />
            <Skeleton className="mt-3 h-4 w-full max-w-xl" style={delay(2)} />
            <StatSkeleton />
            <CardSkeleton />
          </div>
        </main>
        <div className="fixed inset-x-0 bottom-0 grid grid-cols-5 gap-1 border-t border-white/10 bg-tea-900 px-2 py-2 min-[900px]:hidden">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex flex-col items-center gap-1">
              <Skeleton className="pallet-bone-tea h-7 w-10 rounded-full bg-transparent" style={delay(index)} />
              <Skeleton className="pallet-bone-tea h-2 w-8 bg-transparent" />
            </div>
          ))}
        </div>
      </div>
    </LoadingFrame>
  );
}
