import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useFormik } from "formik";
import * as Yup from "yup";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import LanguageToggle from "@/components/pallet-os/LanguageToggle";
import ErrorNote from "@/components/pallet-os/ErrorNote";
import OtpCodeInput from "@/components/pallet-os/OtpCodeInput";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearAuthError, fetchMe, requestOtp, verifyOtp } from "@/store/slices/authSlice";

const fieldClass =
  "h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none ring-ring focus:ring-2";
const RESEND_SEC = 5 * 60;

function waitClock(total: number) {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function Login() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { requesting, verifying, error, user } = useAppSelector((state) => state.auth);
  const [step, setStep] = useState<"email" | "code">("email");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [codeAttempt, setCodeAttempt] = useState(0);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const verifyLock = useRef(false);
  const pressedButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let live = true;
    void dispatch(fetchMe()).finally(() => {
      if (live) setSessionChecked(true);
    });
    return () => {
      live = false;
    };
  }, [dispatch]);

  useEffect(() => {
    if (sessionChecked && user) navigate("/dashboard", { replace: true });
  }, [navigate, sessionChecked, user]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = window.setTimeout(() => setResendIn((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(id);
  }, [resendIn]);

  const emailForm = useFormik({
    initialValues: { email: "" },
    validationSchema: Yup.object({ email: Yup.string().email("validation.email").required("validation.required") }),
    onSubmit: async (values) => {
      const result = await dispatch(requestOtp(values.email.trim()));
      if (requestOtp.fulfilled.match(result)) {
        setSentTo(values.email.trim());
        setResendIn(RESEND_SEC);
        setStep("code");
      }
    },
  });

  async function submitCode(next: string) {
    if (verifyLock.current) return;
    if (!/^\d{6}$/.test(next)) {
      setCodeError("validation.otp");
      return;
    }
    verifyLock.current = true;
    setCodeError(null);
    dispatch(clearAuthError());
    const result = await dispatch(verifyOtp({ email: sentTo, code: next }));
    verifyLock.current = false;
    if (verifyOtp.fulfilled.match(result)) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setCode("");
    setCodeAttempt((attempt) => attempt + 1);
  }

  return (
    <div className="flex h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-background">
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto lg:max-w-[480px]">
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-4 sm:px-8">
          <Link to="/" className="whitespace-nowrap font-display text-xl text-tea-900 sm:text-2xl">
            {t("common.appName")}
          </Link>
          <div className="flex items-center gap-2">
            <LanguageToggle className="whitespace-nowrap text-tea-700 hover:bg-tea-50" />
            <Link to="/" className="inline-flex items-center gap-1 whitespace-nowrap text-sm text-muted-foreground">
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {t("login.back")}
            </Link>
          </div>
        </header>
        <div className="flex flex-1 flex-col justify-center px-5 py-8 sm:px-8">
          <div className="mx-auto w-full max-w-sm">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-tea-900 text-amber shadow-lg shadow-tea-900/20">
              <ShieldCheck className="h-7 w-7" aria-hidden />
            </div>
            {sessionChecked ? (
              <>
            <h1 className="font-display text-3xl text-tea-900">{step === "email" ? t("login.title") : t("login.codeTitle")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {step === "email" ? t("login.subtitle") : t("login.codeSent", { email: sentTo })}
            </p>
            {step === "email" ? (
              <form className="mt-8 space-y-4" onSubmit={emailForm.handleSubmit}>
                <label className="block text-sm font-medium" htmlFor="email">
                  {t("common.email")}
                </label>
                <input id="email" type="email" autoComplete="email" autoFocus className={fieldClass} {...emailForm.getFieldProps("email")} />
                {emailForm.touched.email && emailForm.errors.email ? (
                  <p className="text-xs text-destructive">{t(emailForm.errors.email)}</p>
                ) : null}
                <ErrorNote error={error} />
                <button
                  type="submit"
                  disabled={requesting}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-tea-900 text-sm font-semibold text-jasmine"
                >
                  {requesting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {requesting ? t("common.sending") : t("common.continue")}
                </button>
              </form>
            ) : (
              <form
                className="mt-8 space-y-4"
                onPointerDown={(event) => {
                  const target = event.target;
                  const button = target instanceof Element ? target.closest("button") : null;
                  pressedButton.current = button instanceof HTMLButtonElement ? button : null;
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitCode(code);
                }}
              >
                <p className="text-sm font-medium">{t("common.code")}</p>
                <OtpCodeInput
                  key={codeAttempt}
                  value={code}
                  disabled={verifying}
                  onChange={(next) => {
                    setCode(next);
                    setCodeError(null);
                  }}
                  onComplete={(next) => void submitCode(next)}
                />
                <p className="text-xs text-muted-foreground">{t("login.codeHint")}</p>
                <p className="rounded-full bg-tea-50 px-3 py-1 text-center text-xs leading-5 text-tea-800">
                  {resendIn > 0 ? `${t("login.resendWait", { time: waitClock(resendIn) })} ` : null}
                  {t("login.checkSpam")}
                </p>
                {codeError ? <p className="text-xs text-destructive">{t(codeError)}</p> : null}
                <ErrorNote error={error} />
                <button
                  type="submit"
                  disabled={verifying}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-amber text-sm font-semibold text-tea-900"
                >
                  {verifying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  {verifying ? t("common.verifying") : t("common.signIn")}
                </button>
                <button
                  type="button"
                  data-action="resend"
                  className="h-11 w-full text-sm text-tea-700 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={resendIn > 0 || requesting || verifying}
                  onClick={(event) => {
                    const fromKey = event.detail === 0;
                    if (!fromKey && pressedButton.current?.dataset.action !== "resend") return;
                    if (resendIn > 0) return;
                    dispatch(clearAuthError());
                    void dispatch(requestOtp(sentTo)).then((result) => {
                      if (requestOtp.fulfilled.match(result)) setResendIn(RESEND_SEC);
                    });
                  }}
                >
                  {t("common.resend")}
                </button>
                <button
                  type="button"
                  data-action="email"
                  className="h-11 w-full text-sm text-muted-foreground"
                  onClick={(event) => {
                    const fromKey = event.detail === 0;
                    if (!fromKey && pressedButton.current?.dataset.action !== "email") return;
                    dispatch(clearAuthError());
                    setStep("email");
                  }}
                >
                  {t("common.differentEmail")}
                </button>
              </form>
            )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground" role="status">
                {t("login.checkingSession")}
              </p>
            )}
          </div>
        </div>
        <p className="px-5 pb-6 text-center text-xs text-muted-foreground sm:px-8">{t("login.footer")}</p>
      </section>
      <aside className="relative hidden min-h-0 flex-1 overflow-hidden bg-tea-900 text-jasmine lg:flex">
        <video
          className="absolute inset-0 h-full w-full object-cover motion-reduce:hidden"
          autoPlay
          muted
          loop
          playsInline
          poster="/brand/login-team.jpg"
          aria-hidden
        >
          <source src="/brand/login-team.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-gradient-to-t from-tea-900 via-tea-900/50 to-tea-900/15" />
        <div className="relative z-10 flex h-full flex-col p-10 xl:p-14">
          <p className="text-xs uppercase tracking-[0.22em] text-amber">{t("common.appName")}</p>
          <div className="mt-auto max-w-xl pb-8">
            <h2 className="font-display text-5xl leading-[1.05] xl:text-6xl">{t("login.panelTitle")}</h2>
            <p className="mt-5 max-w-md text-lg text-jasmine/85">{t("login.panelBody")}</p>
          </div>
          <p className="text-[11px] text-jasmine/70">
            {t("login.encrypted")} · {t("login.staff")}
          </p>
        </div>
      </aside>
    </div>
  );
}
