import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { ShellSkeleton } from "@/components/pallet-os/skeletons";
import { fetchMe } from "@/store/slices/authSlice";

export default function RequireAuth() {
  const { i18n } = useTranslation();
  const { pathname } = useLocation();
  const dispatch = useAppDispatch();
  const { user, status } = useAppSelector((state) => state.auth);

  useEffect(() => {
    if (status === "unknown") void dispatch(fetchMe());
  }, [dispatch, status]);

  useEffect(() => {
    const language = user?.preferredLanguage;
    if (language !== "en" && language !== "es") return;
    if (i18n.language?.startsWith(language)) return;
    void i18n.changeLanguage(language);
  }, [i18n, user?.preferredLanguage]);

  if (status === "unknown" || status === "loading") {
    return <ShellSkeleton path={pathname} />;
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}
