import { useEffect, useRef } from "react";
import { useAppSelector } from "@/store/hooks";

/** Runs `load` again after each live event. Data is already on screen, so no skeleton shows. */
export function useLiveRefresh(load: () => void) {
  const tick = useAppSelector((state) => state.demo?.tick ?? 0);
  const latest = useRef(load);
  latest.current = load;
  const seen = useRef(tick);
  useEffect(() => {
    if (tick === seen.current) return;
    seen.current = tick;
    latest.current();
  }, [tick]);
}
