import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PalletStack } from "@/components/pallet-os/PalletStack";

const NotFound = () => {
  const { t } = useTranslation();
  return (
    <div className="pallet-cascade flex min-h-[60vh] flex-col items-center justify-center text-center">
      <PalletStack pallets={0} casesPerPallet={1} label="" className="w-28" />
      <p className="font-display text-7xl text-tea-700">404</p>
      <h1 className="mt-4 font-display text-3xl text-tea-900">{t("notFound.title")}</h1>
      <p className="mt-3 text-muted-foreground">{t("notFound.body")}</p>
      <Link
        to="/dashboard"
        className="mt-8 inline-flex h-11 items-center rounded-full bg-tea-700 px-6 text-sm font-semibold text-jasmine pallet-press hover:bg-tea-900"
      >
        {t("notFound.back")}
      </Link>
    </div>
  );
};

export default NotFound;
