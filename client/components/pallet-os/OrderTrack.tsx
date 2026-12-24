import { Fragment } from "react";
import { Check, Clock, CreditCard, PackageCheck, Truck } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = [Clock, CreditCard, Truck, PackageCheck];
const REACHED: Record<string, number> = { awaiting_payment: 0, paid: 1, assigned: 1, picked_up: 2, delivered: 3 };

/** Held, paid, picked up, delivered. Decorative: the status is always written next to it. */
export default function OrderTrack({ status }: { status: string }) {
  const reached = REACHED[status];
  if (reached == null) return null;
  return (
    <div className="flex items-center py-1" aria-hidden>
      {STEPS.map((Icon, index) => {
        const done = index < reached || reached === 3;
        const here = index === reached;
        return (
          <Fragment key={index}>
            {index ? (
              <span className="h-1 min-w-3 flex-1 overflow-hidden rounded-full bg-tea-100">
                <span
                  className="block h-full origin-left rounded-full bg-tea-500 transition-transform duration-700 ease-out"
                  style={{ transform: `scaleX(${index <= reached ? 1 : 0})`, transitionDelay: `${index * 90}ms` }}
                />
              </span>
            ) : null}
            <span
              className={cn(
                "relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors duration-500",
                done ? "bg-tea-900 text-jasmine" : here ? "bg-amber text-tea-900" : "bg-tea-50 text-tea-900/35",
              )}
            >
              {here && !done ? <span className="absolute inset-0 animate-ping-soft rounded-full bg-amber/60 motion-reduce:hidden" /> : null}
              {done ? <Check className="pallet-pop relative h-4 w-4" /> : <Icon className="relative h-4 w-4" />}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
