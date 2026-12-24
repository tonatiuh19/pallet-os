import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Delete, Phone } from "lucide-react";
import RecordSurface from "@/components/pallet-os/RecordSurface";
import { PhoneSettingsSkeleton } from "@/components/pallet-os/skeletons";
import { fieldClass, primaryButton } from "@/components/pallet-os/forms";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan } from "@/hooks/use-can";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { blockNumber, fetchBlocked, fetchPhone, placeCall, savePhone, unblockNumber } from "@/store/slices/conversationsSlice";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export default function PhoneDesk({ open, onOpenChange, threadId }: { open: boolean; onOpenChange: (open: boolean) => void; threadId?: number | null }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const blockedSeen = useAppSelector((state) => Boolean(state.desk.seen.blocked));
  const { phone, blocked, lineConfigured, voiceConfigured, saving, error } = useAppSelector((state) => state.desk);
  const demo = useAppSelector((state) => Boolean(state.auth.user?.demo));
  const can = useCan();
  const canCall = can("manageConversations");
  const canBlock = can("manageBlockedNumbers");
  const canSettings = can("managePhone");
  const [digits, setDigits] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!open) return;
    void dispatch(fetchPhone());
    void dispatch(fetchBlocked());
  }, [dispatch, open]);

  const call = async () => {
    const phoneNumber = digits.trim();
    if (phoneNumber.replace(/\D/g, "").length < 10) {
      setNotice(t("validation.phone"));
      return;
    }
    const result = await dispatch(placeCall({ phone: phoneNumber, threadId: threadId || undefined }));
    if (!placeCall.fulfilled.match(result)) return;
    const token = (result.payload as { token: string | null }).token;
    if (!token) {
      setNotice(t("conversations.lineNotConnected"));
      return;
    }
    try {
      const voice = await import("@twilio/voice-sdk");
      const device = new voice.Device(token);
      await device.register();
      await device.connect({ params: { To: phoneNumber } });
      setNotice(t("conversations.calling"));
    } catch {
      setNotice(t("conversations.lineNotConnected"));
    }
  };

  return (
    <RecordSurface mode="create" open={open} title={t("conversations.phone")} onOpenChange={onOpenChange}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{demo ? t("demo.line") : lineConfigured && voiceConfigured ? t("conversations.lineOn") : t("conversations.lineOff")}</p>
        {canCall ? (
        <>
        <div className="rounded-2xl border border-border px-3 py-2 text-center font-mono text-lg">{digits || t("conversations.dial")}</div>
        <div className="grid grid-cols-3 gap-2">
          {KEYS.map((key) => (
            <button key={key} type="button" className="pallet-press h-12 rounded-2xl border border-border bg-card text-lg font-semibold hover:bg-tea-50 active:border-amber active:bg-amber/20" onClick={() => setDigits((value) => `${value}${key}`)}>
              {key}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" className="pallet-press grid h-11 w-11 place-items-center rounded-full border border-border hover:bg-tea-50" aria-label={t("conversations.backspace")} onClick={() => setDigits((value) => value.slice(0, -1))}>
            <Delete className="h-4 w-4" />
          </button>
          <button type="button" className={`${primaryButton} flex-1`} onClick={() => void call()}>
            <Phone className="mr-2 h-4 w-4" />
            {t("conversations.call")}
          </button>
        </div>
        </>
        ) : null}
        {notice ? <p className="text-sm text-muted-foreground">{notice}</p> : null}
        {error ? <p className="text-sm text-destructive">{t(error)}</p> : null}
        {canSettings && !phone && !error ? <PhoneSettingsSkeleton /> : null}
        {canSettings && phone ? (
          <form
            className="space-y-3 border-t border-border pt-4"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void dispatch(savePhone({
                softphoneAvailable: data.get("available") === "on",
                forwardingEnabled: data.get("forward") === "on",
                forwardingPhone: String(data.get("forwardingPhone") || ""),
                voicemailEnabled: data.get("voicemail") === "on",
                voicemailGreeting: String(data.get("greeting") || ""),
              }));
            }}
          >
            <label className="flex items-center gap-2 text-sm">
              <input name="available" type="checkbox" defaultChecked={phone.softphoneAvailable} />
              {t("conversations.available")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input name="forward" type="checkbox" defaultChecked={phone.forwardingEnabled} />
              {t("conversations.forward")}
            </label>
            <input className={fieldClass} name="forwardingPhone" defaultValue={phone.forwardingPhone} placeholder={t("shop.phone")} aria-label={t("conversations.forwardPhone")} />
            <label className="flex items-center gap-2 text-sm">
              <input name="voicemail" type="checkbox" defaultChecked={phone.voicemailEnabled} />
              {t("conversations.voicemail")}
            </label>
            <textarea className={`${fieldClass} h-24 py-2`} name="greeting" defaultValue={phone.voicemailGreeting} placeholder={t("conversations.greeting")} aria-label={t("conversations.greeting")} />
            <button className={primaryButton} disabled={saving} type="submit">{t("common.save")}</button>
          </form>
        ) : null}
        <div className="border-t border-border pt-4">
          <h3 className="font-display text-xl">{t("conversations.blockedTitle")}</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {!blockedSeen && blocked.length === 0 && !error ? <li aria-hidden><Skeleton className="h-4 w-40 rounded-full" /></li> : null}
            {blocked.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2">
                <span>{row.phone}</span>
                {canBlock ? <button type="button" className="text-tea-700" onClick={() => void dispatch(unblockNumber(row.id)).then(() => dispatch(fetchBlocked()))}>{t("conversations.unblock")}</button> : null}
              </li>
            ))}
          </ul>
          {canBlock ? (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              void dispatch(blockNumber({ phone: String(data.get("phone") || "") })).then((result) => {
                if (blockNumber.fulfilled.match(result)) form.reset();
                void dispatch(fetchBlocked());
              });
            }}
          >
            <input className={fieldClass} name="phone" placeholder={t("shop.phone")} aria-label={t("conversations.block")} />
            <button className={primaryButton} type="submit">{t("conversations.block")}</button>
          </form>
          ) : null}
        </div>
      </div>
    </RecordSurface>
  );
}
