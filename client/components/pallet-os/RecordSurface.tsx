import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const DISMISS_PX = 110;
const DISMISS_SPEED = 0.6;

function useNarrow() {
  const [narrow, setNarrow] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 899px)").matches : false));
  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(max-width: 899px)");
    const apply = () => setNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return narrow;
}

export default function RecordSurface({
  mode,
  open,
  title,
  onOpenChange,
  children,
}: {
  mode: "create" | "edit";
  open: boolean;
  title: string;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const narrow = useNarrow();
  const sheet = narrow || mode === "edit";
  const kind = !sheet ? "dialog" : narrow ? "sheet" : "panel";
  const contentRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);

  // Pages clear the selected record as they close. Keep the last content so the exit is not an empty box.
  const kept = useRef({ title, children });
  if (open) kept.current = { title, children };

  const setDrag = (dy: number, settle = false) => {
    const node = contentRef.current;
    if (!node) return;
    node.style.setProperty("--drag", `${dy}px`);
    node.style.transition = settle ? "transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    node.style.transform = dy ? `translateY(${dy}px)` : "";
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (kind !== "sheet" || (event.target instanceof Element && event.target.closest("button"))) return;
    drag.current = { y: event.clientY, at: event.timeStamp, dy: 0 };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const raw = event.clientY - drag.current.y;
    drag.current.dy = raw > 0 ? raw : raw / 6;
    setDrag(drag.current.dy);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const move = drag.current;
    drag.current = null;
    if (!move) return;
    const speed = move.dy / Math.max(1, event.timeStamp - move.at);
    if (event.type !== "pointercancel" && (move.dy > DISMISS_PX || (move.dy > 24 && speed > DISMISS_SPEED))) onOpenChange(false);
    else setDrag(0, true);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="pallet-overlay fixed inset-0 z-50 bg-tea-900/55 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          ref={contentRef}
          aria-describedby={undefined}
          data-surface={kind}
          className={cn(
            "pallet-surface fixed z-50 flex flex-col overflow-hidden border border-border bg-card p-0 shadow-2xl shadow-tea-900/25 outline-none",
            sheet
              ? narrow
                ? "inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-h-[min(78dvh,40rem)] w-full rounded-t-[22px]"
                : "inset-y-0 right-0 h-full w-full max-w-md border-y-0 border-r-0"
              : "left-1/2 top-1/2 max-h-[min(90dvh,42rem)] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-3xl",
          )}
        >
          <div
            className={cn("relative flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4", kind === "sheet" && "touch-none select-none pt-6")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {kind === "sheet" ? <span className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-tea-900/15" aria-hidden /> : null}
            <DialogPrimitive.Title className="min-w-0 font-display text-2xl text-tea-900">{kept.current.title}</DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label={t("common.close")} className="pallet-press grid h-9 w-9 shrink-0 place-items-center rounded-full text-tea-900 hover:bg-tea-50">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="pallet-cascade min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{kept.current.children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
