import { useEffect, useState } from "react";
import { useSettingsStore } from "@/store/settingsStore";

export function AnimatedNumber({ value, format }: { value: number; format?: (n: number) => string }) {
  const reduce = useSettingsStore((s) => s.settings.reduceMotion);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (reduce) { setShown(value); return; }
    const from = shown;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 280);
      const eased = 1 - (1 - t) ** 3;
      setShown(from + (value - from) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduce]);
  return <span>{format ? format(shown) : Math.round(shown).toString()}</span>;
}
