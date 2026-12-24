import { useEffect, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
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
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-tea-900/55" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border border-border bg-card p-0 shadow-xl outline-none",
            sheet
              ? narrow
                ? "inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-h-[min(78dvh,40rem)] w-full rounded-t-[22px]"
                : "inset-y-0 right-0 h-full w-full max-w-md border-y-0 border-r-0"
              : "left-1/2 top-1/2 max-h-[min(90dvh,42rem)] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-3xl",
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
            <DialogPrimitive.Title className="font-display text-2xl text-tea-900">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label={t("common.close")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-tea-900 hover:bg-tea-50">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
