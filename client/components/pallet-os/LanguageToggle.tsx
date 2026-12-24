import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateLanguage } from "@/store/slices/authSlice";

export default function LanguageToggle({ className }: { className?: string }) {
  const { i18n, t } = useTranslation();
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const spanish = i18n.language?.startsWith("es");
  return (
    <button
      type="button"
      className={cn("whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold tracking-wide", className)}
      onClick={() => {
        const next = spanish ? "en" : "es";
        const previous = spanish ? "es" : "en";
        void i18n.changeLanguage(next);
        if (!user) return;
        void dispatch(updateLanguage(next)).then((result) => {
          if (updateLanguage.rejected.match(result)) void i18n.changeLanguage(previous);
        });
      }}
    >
      {spanish ? t("common.switchToEnglish") : t("common.switchToSpanish")}
    </button>
  );
}
