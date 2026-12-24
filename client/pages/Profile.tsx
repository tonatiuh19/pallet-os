import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { Camera, Loader2 } from "lucide-react";
import Avatar from "@/components/pallet-os/Avatar";
import AvatarCropModal from "@/components/pallet-os/AvatarCropModal";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import { fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { blobToDataUrl } from "@/lib/cropImage";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { removeAvatar, updateProfile, uploadAvatar } from "@/store/slices/authSlice";

export default function Profile() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const user = useAppSelector((state) => state.auth.user);
  const fileRef = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (cropSrc) URL.revokeObjectURL(cropSrc); }, [cropSrc]);

  const form = useFormik({
    enableReinitialize: true,
    initialValues: {
      firstName: user?.firstName || "",
      lastName: user?.lastName || "",
      phone: user?.phone || "",
      preferredLanguage: user?.preferredLanguage === "es" ? "es" : "en",
    },
    validationSchema: Yup.object({
      firstName: Yup.string().trim().required("validation.required"),
      lastName: Yup.string().trim().required("validation.required"),
      phone: Yup.string().trim().test("phone", "validation.phone", (value) => !value || value.replace(/\D/g, "").length >= 10),
      preferredLanguage: Yup.string().oneOf(["en", "es"]).required("validation.required"),
    }),
    onSubmit: async (values) => {
      setSaved(false);
      setError(null);
      const result = await dispatch(updateProfile({
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        phone: values.phone.trim(),
        preferredLanguage: values.preferredLanguage as "en" | "es",
      }));
      if (updateProfile.fulfilled.match(result)) {
        const next = result.payload.preferredLanguage;
        if ((i18n.language?.startsWith("es") ? "es" : "en") !== next) void i18n.changeLanguage(next);
        setSaved(true);
      } else setError(String(result.payload && typeof result.payload === "object" && "error" in result.payload ? result.payload.error : "errors.server"));
    },
  });

  if (!user) return null;
  const initials = `${user.firstName?.[0] || ""}${user.lastName?.[0] || ""}`.toUpperCase();

  return (
    <section className="min-w-0 max-w-2xl">
      <h1 className="font-display text-4xl text-tea-900">{t("profile.title")}</h1>
      <p className="mt-2 text-muted-foreground">{t("profile.lede")}</p>
      {cropSrc ? null : <ErrorNote error={error} />}
      {saved ? <p className="pallet-pop mt-3 text-sm font-semibold text-tea-700">{t("profile.saved")}</p> : null}
      <div className="mt-6 flex flex-wrap items-center gap-4 rounded-3xl border border-border bg-card p-5">
        <span className="relative">
          <Avatar src={user.avatarUrl} initials={initials} className="h-20 w-20 bg-tea-900 text-xl text-jasmine" />
          {avatarBusy ? <span className="pallet-bone pallet-bone-tea !absolute inset-0 rounded-full" aria-hidden /> : null}
        </span>
        <div className="min-w-0">
          <p className="font-display text-2xl">{user.firstName} {user.lastName}</p>
          <p className="text-sm text-muted-foreground">{user.email}</p>
          <p className="text-sm">{t(`role.${user.role}`)} · {user.tenantName}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className="inline-flex items-center gap-2 text-sm font-semibold text-tea-700" onClick={() => fileRef.current?.click()} disabled={avatarBusy}>
              {avatarBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {t("profile.changePhoto")}
            </button>
            {user.avatarUrl ? (
              <button
                type="button"
                className="text-sm font-semibold text-tea-700"
                disabled={avatarBusy}
                onClick={() => {
                  setAvatarBusy(true);
                  setError(null);
                  void dispatch(removeAvatar()).then((result) => {
                    setAvatarBusy(false);
                    if (removeAvatar.rejected.match(result)) setError("errors.server");
                  });
                }}
              >
                {t("profile.removePhoto")}
              </button>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (cropSrc) URL.revokeObjectURL(cropSrc);
              setCropSrc(URL.createObjectURL(file));
            }}
          />
        </div>
      </div>
      <form className="mt-6 grid gap-3 rounded-3xl border border-border bg-card p-5 sm:grid-cols-2" onSubmit={form.handleSubmit}>
        <label className="block text-sm sm:col-span-2">
          {t("common.email")}
          <input className={`${fieldClass} mt-1`} value={user.email} disabled />
          <span className="mt-1 block text-xs text-muted-foreground">{t("profile.emailHint")}</span>
        </label>
        <label className="block text-sm">
          {t("profile.firstName")}
          <input className={`${fieldClass} mt-1`} {...form.getFieldProps("firstName")} />
        </label>
        <label className="block text-sm">
          {t("profile.lastName")}
          <input className={`${fieldClass} mt-1`} {...form.getFieldProps("lastName")} />
        </label>
        <label className="block text-sm">
          {t("profile.phone")}
          <input className={`${fieldClass} mt-1`} {...form.getFieldProps("phone")} />
          {form.touched.phone && form.errors.phone ? <span className="mt-1 block text-xs text-destructive">{t(form.errors.phone)}</span> : null}
        </label>
        <label className="block text-sm">
          {t("profile.language")}
          <select className={`${fieldClass} mt-1`} {...form.getFieldProps("preferredLanguage")}>
            <option value="en">{t("profile.english")}</option>
            <option value="es">{t("profile.spanish")}</option>
          </select>
        </label>
        <button className={primaryButton} type="submit">{t("common.save")}</button>
      </form>
      <AvatarCropModal
        open={Boolean(cropSrc)}
        imageSrc={cropSrc}
        busy={avatarBusy}
        error={error}
        onClose={() => setCropSrc(null)}
        onSave={async (blob) => {
          setAvatarBusy(true);
          setError(null);
          const image = await blobToDataUrl(blob);
          const result = await dispatch(uploadAvatar(image));
          setAvatarBusy(false);
          if (uploadAvatar.fulfilled.match(result)) setCropSrc(null);
          else setError(String((result.payload as { error?: string } | undefined)?.error || "errors.storageFailed"));
        }}
      />
    </section>
  );
}
