import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { PalletStack } from "@/components/pallet-os/PalletStack";
import { useAppSelector } from "@/store/hooks";

const LINES = ["demo.launch1", "demo.launch2", "demo.launch3", "demo.launch4"];

/** Covers the few seconds it takes to fill a private demo desk: a pallet builds, one step per line. */
export default function DemoLaunch() {
  const { t } = useTranslation();
  const starting = useAppSelector((state) => Boolean(state.auth.startingDemo));
  const [line, setLine] = useState(0);

  useEffect(() => {
    if (!starting) return;
    setLine(0);
    const id = window.setInterval(() => setLine((current) => Math.min(current + 1, LINES.length - 1)), 1300);
    return () => window.clearInterval(id);
  }, [starting]);

  return (
    <AnimatePresence>
      {starting ? (
        <motion.div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center overflow-hidden bg-tea-900 px-6 text-center text-jasmine"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.45, delay: 0.15 } }}
          transition={{ duration: 0.25 }}
        >
          <motion.div
            aria-hidden
            className="absolute h-[28rem] w-[28rem] rounded-full bg-amber/20 blur-3xl"
            animate={{ scale: [1, 1.15, 1], opacity: [0.5, 0.9, 0.5] }}
            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="relative flex h-52 w-44 items-end justify-center"
            animate={{ y: [0, -6, 0] }}
            transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          >
            <PalletStack pallets={(line + 1) * 2} casesPerPallet={100} label={t("demo.launchTitle")} className="w-40" />
          </motion.div>
          <h2 className="relative mt-8 font-display text-3xl sm:text-4xl">{t("demo.launchTitle")}</h2>
          <div className="relative mt-3 h-6 overflow-hidden text-sm text-jasmine/75">
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={line}
                initial={{ y: 16, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -16, opacity: 0 }}
                transition={{ duration: 0.25 }}
              >
                {t(LINES[line])}
              </motion.p>
            </AnimatePresence>
          </div>
          <div className="relative mt-6 h-1 w-48 overflow-hidden rounded-full bg-white/10" aria-hidden>
            <motion.div
              className="h-full origin-left rounded-full bg-amber"
              initial={{ scaleX: 0.05 }}
              animate={{ scaleX: 0.94 }}
              transition={{ duration: 6, ease: [0.16, 0.8, 0.3, 1] }}
            />
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
