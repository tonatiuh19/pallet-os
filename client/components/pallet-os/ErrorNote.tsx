import { useTranslation } from "react-i18next";

export default function ErrorNote({
  error,
  detail,
}: {
  error: string | null;
  detail?: Record<string, unknown> | null;
}) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p role="alert" className="pallet-shake rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
      {t(error, detail || undefined)}
    </p>
  );
}
