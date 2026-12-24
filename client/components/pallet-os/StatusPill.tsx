import { cn } from "@/lib/utils";

const TONES = {
  waiting: { pill: "bg-amber/20 text-amber-deep", dot: "bg-amber" },
  moving: { pill: "bg-ice/35 text-tea-900", dot: "bg-ice-deep" },
  good: { pill: "bg-tea-100 text-tea-900", dot: "bg-tea-500" },
  done: { pill: "bg-tea-900 text-jasmine", dot: "bg-amber" },
  quiet: { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/50" },
} as const;

const STATUS_TONE: Record<string, keyof typeof TONES> = {
  awaiting_payment: "waiting", unpaid: "waiting", pending: "waiting", outstanding: "waiting", partial: "waiting", new: "waiting", onboarding: "waiting",
  assigned: "moving", picked_up: "moving", qualified: "moving",
  paid: "good", active: "good", converted: "good",
  delivered: "done",
  cancelled: "quiet", void: "quiet", lost: "quiet", paused: "quiet",
};

/** Keyed by status, so a live change pops instead of swapping silently. */
export default function StatusPill({ status, label, className }: { status: string; label: string; className?: string }) {
  const tone = TONES[STATUS_TONE[status] || "quiet"];
  const live = status === "awaiting_payment" || status === "picked_up";
  return (
    <span key={status} className={cn("pallet-pop inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold", tone.pill, className)}>
      <span className="relative flex h-1.5 w-1.5" aria-hidden>
        {live ? <span className={cn("absolute inset-0 animate-ping-soft rounded-full motion-reduce:hidden", tone.dot)} /> : null}
        <span className={cn("relative h-1.5 w-1.5 rounded-full", tone.dot)} />
      </span>
      {label}
    </span>
  );
}
