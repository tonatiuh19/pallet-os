import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

export default function ComingSoon({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center rounded-3xl border border-dashed border-tea-700/30 bg-tea-50/60 px-6 py-16 text-center">
      <Sparkles className="h-10 w-10 text-amber-deep" aria-hidden />
      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.22em] text-tea-700">{t("comingSoon.planned")}</p>
      <h1 className="mt-2 font-display text-5xl text-tea-900">{title}</h1>
      <p className="mt-4 max-w-md text-muted-foreground">
        {t("comingSoon.body")}
      </p>
    </div>
  );
}
