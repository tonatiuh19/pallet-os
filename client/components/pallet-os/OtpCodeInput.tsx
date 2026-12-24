import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

const LENGTH = 6;

function digitsOnly(raw: string) {
  return raw.replace(/\D/g, "");
}

export default function OtpCodeInput({
  value,
  onChange,
  onComplete,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const focusAt = useRef<number | null>(0);
  const boxes = Array.from({ length: LENGTH }, (_, index) => value[index] ?? "");

  useEffect(() => {
    const index = focusAt.current;
    if (index == null) return;
    focusAt.current = null;
    const active = document.activeElement;
    const inside = refs.current.some((node) => node === active);
    if (!inside && active && active !== document.body) return;
    refs.current[index]?.focus();
  }, [value]);

  function commit(next: string[], caret: number) {
    const code = next.join("");
    focusAt.current = Math.min(caret, LENGTH - 1);
    onChange(code);
    if (code.length === LENGTH) onComplete(code);
  }

  function write(index: number, raw: string) {
    const digits = digitsOnly(raw).slice(0, LENGTH);
    if (!digits) {
      const next = boxes.slice();
      next[index] = "";
      focusAt.current = index;
      onChange(next.join(""));
      return;
    }
    if (digits.length >= LENGTH) {
      commit(digits.slice(0, LENGTH).split(""), LENGTH - 1);
      return;
    }
    const next = boxes.slice();
    const chunk = digits.slice(0, LENGTH - index);
    chunk.split("").forEach((digit, offset) => {
      next[index + offset] = digit;
    });
    commit(next, index + chunk.length);
  }

  return (
    <div role="group" aria-label={t("common.code")} className="grid grid-cols-6 gap-1.5 sm:gap-2">
      {boxes.map((digit, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node;
          }}
          value={digit}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          autoFocus={index === 0}
          maxLength={index === 0 ? LENGTH : 1}
          aria-label={t("login.digit", { n: index + 1 })}
          className={cn(
            "h-12 w-full min-w-0 rounded-xl border bg-card text-center font-display text-xl text-tea-900 shadow-sm outline-none transition focus:border-tea-900 focus:ring-2 focus:ring-amber sm:h-14 sm:rounded-2xl sm:text-2xl",
            digit ? "border-tea-900 bg-tea-50" : "border-border",
          )}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            if (!digitsOnly(event.target.value) && document.activeElement !== event.target) return;
            write(index, event.target.value);
          }}
          onPaste={(event) => {
            event.preventDefault();
            const pasted = digitsOnly(event.clipboardData.getData("text"));
            if (!pasted) return;
            if (pasted.length >= LENGTH) {
              commit(pasted.slice(0, LENGTH).split(""), LENGTH - 1);
              return;
            }
            write(index, pasted);
          }}
          onKeyDown={(event) => {
            if (event.key === "Backspace") {
              event.preventDefault();
              const next = boxes.slice();
              if (digit) {
                next[index] = "";
                focusAt.current = index;
                onChange(next.join(""));
                return;
              }
              if (index === 0) return;
              next[index - 1] = "";
              focusAt.current = index - 1;
              onChange(next.join(""));
              return;
            }
            if (event.key === "ArrowLeft" && index > 0) {
              event.preventDefault();
              refs.current[index - 1]?.focus();
            }
            if (event.key === "ArrowRight" && index < LENGTH - 1) {
              event.preventDefault();
              refs.current[index + 1]?.focus();
            }
          }}
        />
      ))}
    </div>
  );
}
