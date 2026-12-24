import { useTranslation } from "react-i18next";

/** Translated Formik field error. Pass the Formik instance and a field name; renders only once the field is touched. */
export default function FieldError({
  form,
  name,
  className = "",
}: {
  form: { touched: Record<string, unknown>; errors: Record<string, unknown> };
  name: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const error = form.touched[name] ? form.errors[name] : undefined;
  if (typeof error !== "string" || !error) return null;
  return <p className={`text-xs text-destructive ${className}`}>{t(error)}</p>;
}
