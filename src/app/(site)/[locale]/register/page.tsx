import { createSessionToken } from '@/lib/sessionToken';
import Link from "next/link";
import { redirect } from "next/navigation";

import { isLocale, type Locale } from "@/lib/locale";
import { registerUser } from "@/lib/authStore";
import { cookies } from "next/headers";
import WhatsAppAuthCard from "@/components/site/WhatsAppAuthCard";
import PasswordInput from "@/components/site/PasswordInput";
import CountryCodeSelect from "@/components/site/CountryCodeSelect";
import { isEnglishPassword } from "@/lib/passwordPolicy";
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from "@/lib/sessionCookie";

export default async function RegisterPage({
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
  const methodRaw = typeof queryParams.method === "string" ? queryParams.method : "";
  const authMethod = methodRaw === "whatsapp" ? "whatsapp" : "password";
  const nextPathRaw = typeof queryParams.next === "string" ? queryParams.next : "";
  const isValidNextPath =
    nextPathRaw.startsWith(`/${locale}/`) &&
    !nextPathRaw.startsWith("//") &&
    !nextPathRaw.includes("://");
  const nextPath = isValidNextPath ? nextPathRaw : "";

  async function handleRegister(formData: FormData) {
    "use server";

    const localeValue = formData.get("locale") as string;
    const fullName = (formData.get("fullName") as string)?.trim();
    const email = formData.get("email") as string;
    const phone = formData.get("phone") as string;
    const dateOfBirth = formData.get("dateOfBirth") as string;
    const preferredLanguage = formData.get("preferredLanguage") as "en" | "ar";
    const password = formData.get("password") as string;
    const confirmPassword = formData.get("confirmPassword") as string;
    const acceptedTerms = formData.get("acceptedTerms") === "on";
    const nextValue = formData.get("nextPath");
    const safeLocale = typeof localeValue === "string" ? localeValue : "en";
    const nextTarget =
      typeof nextValue === "string" &&
      nextValue.startsWith(`/${safeLocale}/`) &&
      !nextValue.startsWith("//") &&
      !nextValue.includes("://")
        ? nextValue
        : "";

    // Keep where the visitor was heading (checkout, a booking) after an error.
    const keepNext = nextTarget ? `&next=${encodeURIComponent(nextTarget)}` : "";

    if (!fullName || !email || !phone || !dateOfBirth || !password) {
      redirect(`/${safeLocale}/register?error=missing_fields${keepNext}`);
    }
    if (password !== confirmPassword) {
      redirect(`/${safeLocale}/register?error=password_mismatch${keepNext}`);
    }
    if (password.length < 8) {
      redirect(`/${safeLocale}/register?error=password_weak${keepNext}`);
    }
    if (!isEnglishPassword(password)) {
      redirect(`/${safeLocale}/register?error=password_english_only${keepNext}`);
    }
    if (!acceptedTerms) {
      redirect(`/${safeLocale}/register?error=terms_required${keepNext}`);
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      redirect(`/${safeLocale}/register?error=invalid_email${keepNext}`);
    }
    const phoneRegex = /^[\d\s+()-]+$/;
    if (!phoneRegex.test(phone)) {
      redirect(`/${safeLocale}/register?error=invalid_phone${keepNext}`);
    }

    let user;
    try {
      user = await registerUser({
        email: email.trim(),
        password,
        fullName,
        phoneNumber: phone.trim(),
        dateOfBirth,
        preferredLanguage: preferredLanguage === "ar" ? "ARABIC" : "ENGLISH",
      });
    } catch {
      redirect(`/${safeLocale}/register?error=server_error${keepNext}`);
    }

    if (!user) {
      redirect(`/${safeLocale}/register?error=email_exists${keepNext}`);
    }

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, createSessionToken(user.id), getSessionCookieOptions());

    if (nextTarget) {
      redirect(nextTarget);
    }

    redirect(`/${safeLocale}/account`);
  }

  const isAr = locale === "ar";

  const t = {
    title:       isAr ? "إنشاء حساب" : "Create account",
    subtitle:    isAr ? "اكتب بياناتك مرة واحدة فقط." : "You only need to do this once.",
    fullName:    isAr ? "الاسم الكامل" : "Full name",
    email:       isAr ? "البريد الإلكتروني" : "Email address",
    phone:       isAr ? "رقم الهاتف" : "Phone number",
    dob:         isAr ? "تاريخ الميلاد" : "Date of birth",
    password:    isAr ? "كلمة المرور" : "Password",
    confirm:     isAr ? "اكتب كلمة المرور مرة أخرى" : "Type the password again",
    passHint:    isAr ? "كلمة المرور: 8 حروف أو أرقام إنجليزية على الأقل." : "Password: at least 8 English letters or numbers.",
    terms:       isAr ? "أوافق على" : "I agree to the",
    termsLink:   isAr ? "الشروط والأحكام" : "Terms & Conditions",
    register:    isAr ? "إنشاء الحساب" : "Create account",
    tabPassword: isAr ? "بكلمة المرور" : "With password",
    tabWhatsApp: isAr ? "برمز واتساب" : "With WhatsApp code",
    haveAccount: isAr ? "لديك حساب؟" : "Already have an account?",
    login:       isAr ? "تسجيل الدخول" : "Sign in",
  };

  const errors: Record<string, string> = {
    missing_fields:       isAr ? "يرجى ملء جميع الحقول المطلوبة" : "Please fill in all required fields",
    password_mismatch:    isAr ? "كلمات المرور غير متطابقة" : "Passwords do not match",
    password_weak:        isAr ? "كلمة المرور يجب أن تكون 8 أحرف على الأقل" : "Password must be at least 8 characters",
    password_english_only: isAr ? "كلمة المرور يجب أن تكون بالإنجليزية فقط" : "Password must use English characters only",
    invalid_email:        isAr ? "البريد الإلكتروني غير صحيح" : "Invalid email address",
    invalid_phone:        isAr ? "رقم الهاتف غير صحيح" : "Invalid phone number",
    email_exists:         isAr ? "هذا البريد أو الرقم مسجل من قبل. سجّل الدخول." : "This email or phone already has an account. Please sign in.",
    terms_required:       isAr ? "يجب الموافقة على الشروط والأحكام" : "You must accept the Terms & Conditions",
    server_error:         isAr ? "حدث خطأ، يرجى المحاولة مرة أخرى" : "An error occurred, please try again",
  };

  const dir = isAr ? "rtl" : "ltr";
  const fieldCls = "min-h-13 w-full border border-[color:var(--input-border)] bg-[color:var(--surface)] px-3 py-3 text-lg text-[color:var(--text)]";
  const labelCls = "mb-2 block text-base font-semibold text-[color:var(--text)]";

  const passwordTabHref = nextPath
    ? `/${locale}/register?method=password&next=${encodeURIComponent(nextPath)}`
    : `/${locale}/register?method=password`;
  const whatsappTabHref = nextPath
    ? `/${locale}/register?method=whatsapp&next=${encodeURIComponent(nextPath)}`
    : `/${locale}/register?method=whatsapp`;

  return (
    <div className="home-sharp bg-[color:var(--background)] px-4 py-8" dir={dir}>
      <div className="mx-auto w-full max-w-md">

        {/* Logo/brand area */}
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

        {/* Error */}
        {authMethod === "password" && error && error in errors && (
          <div role="alert" className="mb-4 border border-red-200 bg-red-50 px-4 py-3 text-base font-medium text-red-800 dark:border-red-800/40 dark:bg-red-950/30 dark:text-red-300">
            {errors[error]}
          </div>
        )}

        {authMethod === "password" ? (
          <form action={handleRegister} className="space-y-4 bg-white border border-[color:var(--border)] p-4 sm:p-6 dark:bg-zinc-900">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="nextPath" value={nextPath} />

            {/* Full Name */}
            <div>
              <label htmlFor="fullName" className={labelCls}>{t.fullName}</label>
              <input id="fullName"
                type="text"
                name="fullName"
                required
                autoComplete="name"
                placeholder={isAr ? "الاسم الكامل" : "Your full name"}
                className={fieldCls}
              />
            </div>

            {/* Email */}
            <div>
              <label htmlFor="email" className={labelCls}>{t.email}</label>
              <input id="email"
                type="email"
                name="email"
                required
                lang="en"
                dir="ltr"
                autoComplete="email"
                placeholder="name@example.com"
                className={fieldCls}
              />
            </div>

            {/* Phone */}
            <div>
              <label className={labelCls}>{t.phone}</label>
              <CountryCodeSelect
                locale={locale}
                name="phone"
                required
                inputClassName={fieldCls}
              />
            </div>

            {/* DOB */}
            <div>
              <label htmlFor="dateOfBirth" className={labelCls}>{t.dob}</label>
              <input id="dateOfBirth"
                type="date"
                name="dateOfBirth"
                required
                max={new Date().toISOString().split("T")[0]}
                className={fieldCls}
              />
            </div>

            <input type="hidden" name="preferredLanguage" value={locale} />

            {/* Password */}
            <div>
              <label className="block"><span className={labelCls}>{t.password}</span>
              <PasswordInput
                locale={locale}
                name="password"
                required
                minLength={8}
                autoComplete="new-password"
                restrictEnglish
                inputClassName={fieldCls}
              />
              </label>
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block"><span className={labelCls}>{t.confirm}</span>
              <PasswordInput
                locale={locale}
                name="confirmPassword"
                required
                minLength={8}
                autoComplete="new-password"
                restrictEnglish
                inputClassName={fieldCls}
              />
              </label>
            </div>
            <p className="text-base text-[color:var(--text-muted)]">{t.passHint}</p>

            {/* Terms */}
            <label className="flex items-start gap-3 text-base text-[color:var(--text)]">
              <input
                type="checkbox"
                name="acceptedTerms"
                required
                className="mt-0.5 shrink-0"
              />
              <span>
                {t.terms}{" "}
                <Link href={`/${locale}/terms`} target="_blank" className="font-semibold text-[color:var(--text)] underline underline-offset-2">
                  {t.termsLink}
                </Link>
              </span>
            </label>

            <button
              type="submit"
              className="min-h-14 w-full bg-[color:var(--primary)] px-4 py-3 text-lg font-bold text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)]"
            >
              {t.register}
            </button>
          </form>
        ) : (
          <div className="border border-[color:var(--border)] bg-[color:var(--surface)]">
            <WhatsAppAuthCard locale={locale} purpose="register" nextPath={nextPath} />
          </div>
        )}

        <p className="mt-6 text-center text-lg text-[color:var(--text-muted)]">
          {t.haveAccount}{" "}
          <Link href={nextPath ? `/${locale}/login?next=${encodeURIComponent(nextPath)}` : `/${locale}/login`} className="font-bold text-[color:var(--primary)] underline">
            {t.login}
          </Link>
        </p>
      </div>
    </div>
  );
}
