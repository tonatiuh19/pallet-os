import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { Check } from "lucide-react";
import Avatar from "@/components/pallet-os/Avatar";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { LoadingFrame, SettingsSkeleton } from "@/components/pallet-os/skeletons";
import { amberButton, fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { addTeammate, fetchSettings, saveSettings } from "@/store/slices/opsSlice";
import { useCan } from "@/hooks/use-can";

export default function Settings() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { settings, error, detail, saving, seen } = useAppSelector((state) => state.ops);
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const can = useCan();
  const canEdit = can("manageSettings");
  const canTeam = can("manageTeam");
  const roleOptions = ["owner", "admin", "warehouse", "sales"].filter((value) => value !== "owner" || can("manageOwners"));
  useEffect(() => {
    void dispatch(fetchSettings());
  }, [dispatch]);
  const form = useFormik({
    enableReinitialize: true,
    initialValues: {
      warehouseEmail: settings?.tenant.warehouseEmail || "",
      opsNotifyEmail: settings?.tenant.opsNotifyEmail || "",
      opsContactName: settings?.tenant.opsContactName || "",
      zelleTag: settings?.tenant.zelleTag || "",
    },
    validationSchema: Yup.object({
      warehouseEmail: Yup.string().email("validation.email").required("validation.required"),
      opsNotifyEmail: Yup.string().email("validation.email").required("validation.required"),
    }),
    onSubmit: async (values) => {
      setSaved(false);
      const result = await dispatch(saveSettings(values));
      if (saveSettings.fulfilled.match(result)) setSaved(true);
    },
  });
  const team = useFormik({
    initialValues: { firstName: "", lastName: "", email: "", role: "warehouse" },
    validationSchema: Yup.object({
      firstName: Yup.string().required("validation.required"),
      lastName: Yup.string().required("validation.required"),
      email: Yup.string().email("validation.email").required("validation.required"),
    }),
    onSubmit: async (values, helpers) => {
      const result = await dispatch(addTeammate(values));
      if (addTeammate.fulfilled.match(result)) {
        helpers.resetForm();
        setAdding(false);
        void dispatch(fetchSettings());
      }
    },
  });
  return (
    <section className="min-w-0">
      <h1 className="font-display text-4xl text-tea-900">{t("settings.title")}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{t("settings.lede")}</p>
      <ErrorNote error={error} detail={detail} />
      {!settings && !seen.settings ? (
        <LoadingFrame>
          <SettingsSkeleton />
        </LoadingFrame>
      ) : (
      <div className="pallet-cascade">
      <form className="mt-6 grid max-w-xl gap-3" onSubmit={form.handleSubmit}>
        {(["warehouseEmail", "opsNotifyEmail", "opsContactName", "zelleTag"] as const).map((name) => (
          <label key={name} className="text-sm">
            {t({ warehouseEmail: "settings.warehouseEmail", opsNotifyEmail: "settings.opsEmail", opsContactName: "settings.opsName", zelleTag: "settings.zelle" }[name])}
            <input
              className={fieldClass}
              readOnly={!canEdit}
              aria-invalid={Boolean(form.touched[name] && form.errors[name])}
              {...form.getFieldProps(name)}
              onChange={(event) => { setSaved(false); form.handleChange(event); }}
            />
            {form.touched[name] && form.errors[name] ? <span className="mt-1 block text-xs text-destructive">{t(String(form.errors[name]))}</span> : null}
          </label>
        ))}
        {canEdit ? <button className={primaryButton} disabled={saving} type="submit">{t("common.save")}</button> : null}
        {saved ? <p role="status" className="pallet-pop flex items-center gap-2 text-sm font-semibold text-tea-700"><Check className="h-4 w-4" aria-hidden />{t("settings.saved")}</p> : null}
      </form>
      <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-2xl">{t("settings.team")}</h2>
        {canTeam ? <button className={amberButton} type="button" onClick={() => setAdding(true)}>{t("settings.add")}</button> : null}
      </div>
      <ul className="mt-3 grid gap-2 text-sm">
        {settings?.team.map((member, index) => (
          <li key={member.id} className="pallet-rise flex min-w-0 items-center gap-3 rounded-3xl border border-border bg-card p-3" style={{ animationDelay: `${index * 50}ms` }}>
            <Avatar initials={`${member.firstName[0] || ""}${member.lastName[0] || ""}`.toUpperCase()} className="h-10 w-10 bg-tea-900 text-xs text-jasmine" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{member.firstName} {member.lastName}</span>
              <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
            </span>
            <span className="shrink-0 rounded-full bg-tea-50 px-2.5 py-1 text-xs font-semibold text-tea-700">{t(`role.${member.role}`)}</span>
          </li>
        ))}
      </ul>
      <RecordSurface mode="create" open={adding} title={t("settings.add")} onOpenChange={setAdding}>
        <form className="grid gap-3" onSubmit={team.handleSubmit}>
          <input className={fieldClass} placeholder={t("settings.first")} aria-label={t("settings.first")} {...team.getFieldProps("firstName")} />
          <input className={fieldClass} placeholder={t("settings.last")} aria-label={t("settings.last")} {...team.getFieldProps("lastName")} />
          <input className={fieldClass} placeholder={t("common.email")} aria-label={t("common.email")} {...team.getFieldProps("email")} />
          <select className={fieldClass} aria-label={t("settings.role")} {...team.getFieldProps("role")}>
            {roleOptions.map((value) => <option key={value} value={value}>{t(`role.${value}`)}</option>)}
          </select>
          {(["firstName", "lastName", "email"] as const).map((name) =>
            team.touched[name] && team.errors[name] ? (
              <span key={name} className="text-xs text-destructive">
                {t({ firstName: "settings.first", lastName: "settings.last", email: "common.email" }[name])}: {t(String(team.errors[name]))}
              </span>
            ) : null,
          )}
          <button className={primaryButton} disabled={saving} type="submit">{t("settings.add")}</button>
        </form>
      </RecordSurface>
      </div>
      )}
    </section>
  );
}
