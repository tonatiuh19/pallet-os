import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { startDemo } from "@/store/slices/authSlice";

/** Opens a private demo desk. `quiet` leaves the error to the page (the sign-in form already shows it). */
export default function DemoButton({ className, children, quiet = false }: { className?: string; children: ReactNode; quiet?: boolean }) {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const starting = useAppSelector((state) => Boolean(state.auth.startingDemo));
  return (
    <button
      type="button"
      className={className}
      disabled={starting}
      onClick={() => {
        void dispatch(startDemo(i18n.language?.startsWith("es") ? "es" : "en")).then((result) => {
          if (startDemo.fulfilled.match(result)) navigate("/dashboard");
          else if (!quiet) toast.error(t((result.payload as { error?: string } | undefined)?.error || "errors.server"));
        });
      }}
    >
      {children}
    </button>
  );
}
