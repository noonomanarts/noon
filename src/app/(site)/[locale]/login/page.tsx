import { createSessionToken } from '@/lib/sessionToken';
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { isLocale, type Locale } from "@/lib/locale";
import { ensureDefaultAdmin, verifyLogin } from "@/lib/authStore";
import { sendUserWhatsAppTemplate } from "@/lib/whatsapp/transactionNotifications";
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from "@/lib/sessionCookie";
import { getCurrentUser } from "@/lib/session";
import WhatsAppAuthCard from "@/components/site/WhatsAppAuthCard";
import PasswordInput from "@/components/site/PasswordInput";

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : "en";
  const queryParams = (await searchParams) ?? {};
  const error = typeof queryParams.error === "string" ? queryParams.error : "";
  const logoutSuccess = queryParams.logout === 'success';
  const nextPathRaw = typeof queryParams.next === "string" ? queryParams.next : "";
  const methodRaw = typeof queryParams.method === "string" ? queryParams.method : "";
  const authMethod = methodRaw === "whatsapp" ? "whatsapp" : "password";
  const isValidNextPath =
    nextPathRaw.startsWith(`/${locale}/`) &&
    !nextPathRaw.startsWith("//") &&
    !nextPathRaw.includes("://");
  const nextPath = isValidNextPath ? nextPathRaw : "";

  // Already signed in: showing the sign-in form again is confusing. Continue to
  // where the visitor was heading, or to their account.
  if (!logoutSuccess) {
    const currentUser = await getCurrentUser();
    if (currentUser) {
      redirect(nextPath || `/${locale}/account`);
    }
  }

  await ensureDefaultAdmin();

  async function handleLogin(formData: FormData) {
    "use server";
    const localeValue = formData.get("locale");
    const identifier = formData.get("identifier");
    const password = formData.get("password");
    const nextValue = formData.get("nextPath");
    // Keep the return path on a failed attempt so the visitor still lands
    // where they were heading (checkout, a booking page) after retrying.
    const failureSuffix =
      typeof nextValue === "string" && nextValue.startsWith("/") && !nextValue.startsWith("//") && !nextValue.includes("://")
        ? `&method=password&next=${encodeURIComponent(nextValue)}`
        : "";

    if (
      typeof identifier !== "string" ||
      typeof password !== "string"
    ) {
      redirect(`/${localeValue ?? "en"}/login?error=invalid${failureSuffix}`);
    }

    const user = await verifyLogin(identifier.trim(), password);
    if (!user) {
      redirect(`/${localeValue ?? "en"}/login?error=invalid${failureSuffix}`);
    }

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, createSessionToken(user.id), getSessionCookieOptions());

    // Login must not depend on the WhatsApp gateway being reachable.
    void sendUserWhatsAppTemplate({
      userId: user.id,
      key: "login_success",
    });

    const localeString = typeof localeValue === "string" ? localeValue : "en";
    const nextTarget =
      typeof nextValue === "string" &&
      nextValue.startsWith(`/${localeString}/`) &&
      !nextValue.startsWith("//") &&
      !nextValue.includes("://")
        ? nextValue
        : "";

    if (user.role === "ADMIN") {
      redirect(`/${localeString}/admin`);
    }

    if (nextTarget) {
      redirect(nextTarget);
    }

    redirect(`/${localeString}/account`);
  }

  const t = {
    title: locale === "ar" ? "تسجيل الدخول" : "Sign in",
    subtitle: locale === "ar" 
      ? "ادخل إلى حسابك لتحجز وتشتري."
      : "Sign in to book and buy.",
    identifier: locale === "ar" ? "رقم الهاتف أو البريد الإلكتروني" : "Phone number or email",
    password: locale === "ar" ? "كلمة المرور" : "Password",
    signIn: locale === "ar" ? "تسجيل الدخول" : "Sign in",
    noAccount: locale === "ar" ? "ليس لديك حساب؟" : "Don't have an account?",
    createAccount: locale === "ar" ? "إنشاء حساب جديد" : "Create an account",
    tabPassword: locale === "ar" ? "بكلمة المرور" : "With password",
    tabWhatsApp: locale === "ar" ? "برمز واتساب" : "With WhatsApp code",
    errorMessage: locale === "ar" ? "رقم الهاتف أو البريد أو كلمة المرور غير صحيحة. حاول مرة أخرى." : "The phone, email or password is not correct. Please try again.",
    logoutSuccess: locale === 'ar' ? 'خرجت من حسابك.' : 'You are signed out.',
  };

  const passwordTabHref = nextPath
    ? `/${locale}/login?method=password&next=${encodeURIComponent(nextPath)}`
    : `/${locale}/login?method=password`;
  const whatsappTabHref = nextPath
    ? `/${locale}/login?method=whatsapp&next=${encodeURIComponent(nextPath)}`
    : `/${locale}/login?method=whatsapp`;

  const isAr = locale === "ar";
  const fieldCls = "min-h-13 w-full border border-[color:var(--input-border)] bg-[color:var(--surface)] px-3 py-3 text-lg text-[color:var(--text)]";
  const labelCls = "mb-2 block text-base font-semibold text-[color:var(--text)]";

  return (
    <div className="home-sharp bg-[color:var(--background)] px-4 py-8" dir={isAr ? "rtl" : "ltr"}>
      <div className="mx-auto w-full max-w-sm">

        <div className="mb-8 text-center">
          <h1 className="text-3xl font-bold text-[color:var(--text)]">{t.title}</h1>
          <p className="mt-2 text-base text-[color:var(--text-muted)]">{t.subtitle}</p>
        </div>

        {/* Tab switcher */}
        <div className="mb-5 flex border border-zinc-200 dark:border-zinc-700">
          <Link
            href={passwordTabHref}
            className={`flex-1 flex min-h-13 items-center justify-center px-2 py-2 text-center text-base font-bold transition ${
              authMethod === "password"
                ? "bg-[color:var(--primary)] text-[color:var(--primary-foreground)]"
                : "bg-[color:var(--surface)] text-[color:var(--text)] hover:bg-[color:var(--muted)]"
            }`}
          >
            {t.tabPassword}
          </Link>
          <Link
            href={whatsappTabHref}
            className={`flex-1 border-s border-zinc-200 flex min-h-13 items-center justify-center px-2 py-2 text-center text-base font-bold transition dark:border-zinc-700 ${
              authMethod === "whatsapp"
                ? "bg-[color:var(--primary)] text-[color:var(--primary-foreground)]"
                : "bg-[color:var(--surface)] text-[color:var(--text)] hover:bg-[color:var(--muted)]"
            }`}
          >
            {t.tabWhatsApp}
          </Link>
        </div>

        {error && (
          <div role="alert" className="mb-4 border border-red-200 bg-red-50 px-4 py-3 text-base font-medium text-red-800 dark:border-red-800/40 dark:bg-red-950/30 dark:text-red-300">
            {t.errorMessage}
          </div>
        )}
        {logoutSuccess && (
          <div className="mb-4 border border-emerald-200 bg-emerald-50 px-4 py-3 text-base font-medium text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-950/30 dark:text-emerald-300">
            {t.logoutSuccess}
          </div>
        )}

        {authMethod === "password" ? (
          <form action={handleLogin} className="space-y-4 bg-white border border-[color:var(--border)] p-4 sm:p-6 dark:bg-zinc-900">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="nextPath" value={nextPath} />

            <div>
              <label htmlFor="identifier" className={labelCls}>{t.identifier}</label>
              <input id="identifier"
                type="text"
                name="identifier"
                required
                autoComplete="username"
                lang="en"
                dir="ltr"
                className={fieldCls}
              />
            </div>

            <div>
              <label className="block"><span className={labelCls}>{t.password}</span>
              <PasswordInput
                locale={locale}
                name="password"
                required
                autoComplete="current-password"
                inputClassName={fieldCls}
              />
              </label>
            </div>

            <button
              type="submit"
              className="min-h-14 w-full bg-[color:var(--primary)] px-4 py-3 text-lg font-bold text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)]"
            >
              {t.signIn}
            </button>
          </form>
        ) : (
          <div className="border border-[color:var(--border)] bg-[color:var(--surface)]">
            <WhatsAppAuthCard locale={locale} purpose="login" nextPath={nextPath} />
          </div>
        )}

        <p className="mt-6 text-center text-lg text-[color:var(--text-muted)]">
          {t.noAccount}{" "}
          <Link
            href={nextPath ? `/${locale}/register?next=${encodeURIComponent(nextPath)}` : `/${locale}/register`}
            className="font-bold text-[color:var(--primary)] underline"
          >
            {t.createAccount}
          </Link>
        </p>
      </div>
    </div>
  );
}
