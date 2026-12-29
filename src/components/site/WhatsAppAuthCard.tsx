'use client';

import Link from 'next/link';
import { useCallback, useMemo, useRef, useState } from 'react';
import PasswordInput from '@/components/site/PasswordInput';
import CountryCodeSelect from '@/components/site/CountryCodeSelect';
import type { Gender } from '@/lib/db/types';
import { getFriendlyError } from '@/lib/friendlyErrors';
import { isEnglishPassword } from '@/lib/passwordPolicy';

type Locale = 'en' | 'ar';

type RegisterForm = {
  fullName: string;
  email: string;
  dateOfBirth: string;
  gender: Gender | '';
  preferredLanguage: 'en' | 'ar';
  password: string;
  confirmPassword: string;
  acceptedTerms: boolean;
};

type Purpose = 'login' | 'register';

const fld = "min-h-13 w-full border border-[color:var(--input-border)] bg-[color:var(--surface)] px-3 py-3 text-lg text-[color:var(--text)]";
const lbl = "mb-2 block text-base font-semibold text-[color:var(--text)]";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className={lbl}>{label}</p>
      {children}
    </div>
  );
}

export default function WhatsAppAuthCard({
  locale,
  purpose,
  nextPath = '',
}: {
  locale: Locale;
  purpose: Purpose;
  nextPath?: string;
}) {
  const isArabic = locale === 'ar';
  const phoneRef = useRef('');
  const [verificationId, setVerificationId] = useState('');
  const [code, setCode] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [registerForm, setRegisterForm] = useState<RegisterForm>({
    fullName: '',
    email: '',
    dateOfBirth: '',
    gender: '',
    preferredLanguage: locale,
    password: '',
    confirmPassword: '',
    acceptedTerms: false,
  });

  // Update phoneRef when CountryCodeSelect changes
  const handlePhoneChange = useCallback((fullPhone: string) => {
    phoneRef.current = fullPhone;
  }, []);

  const t = useMemo(
    () => ({
      title:
        purpose === 'login'
          ? isArabic
            ? 'تسجيل الدخول عبر واتساب'
            : 'Login with WhatsApp'
          : isArabic
            ? 'إنشاء حساب عبر واتساب'
            : 'Register with WhatsApp',
      subtitle:
        purpose === 'login'
          ? isArabic
            ? 'أدخل رقم الهاتف وسنرسل لك رمز تحقق عبر واتساب.'
            : 'Enter your phone and we will send a verification code via WhatsApp.'
          : isArabic
            ? 'أكمل بياناتك ثم استلم رمز التحقق على واتساب لإتمام إنشاء الحساب.'
            : 'Complete your details and receive a WhatsApp verification code to finish registration.',
      phone: isArabic ? 'رقم الهاتف' : 'Phone Number',
      code: isArabic ? 'الرمز الذي وصلك على واتساب' : 'The code you got on WhatsApp',
      requestCode: isArabic ? 'أرسل لي الرمز' : 'Send me the code',
      resendCode: isArabic ? 'لم يصلني الرمز، أرسله مرة أخرى' : 'I did not get it, send again',
      verifyAndContinue: isArabic ? 'متابعة' : 'Continue',
      sending: isArabic ? 'جارٍ الإرسال...' : 'Sending...',
      verifying: isArabic ? 'جارٍ التحقق...' : 'Verifying...',
      codeSent: isArabic
        ? 'تم إرسال الكود عبر واتساب. أدخل الرمز خلال 10 دقائق.'
        : 'Code sent via WhatsApp. Enter it within 10 minutes.',
      fullName: isArabic ? 'الاسم الكامل' : 'Full name',
      email: isArabic ? 'البريد الإلكتروني' : 'Email address',
      dateOfBirth: isArabic ? 'تاريخ الميلاد' : 'Date of Birth',
      gender: isArabic ? 'الجنس' : 'Gender',
      password: isArabic ? 'كلمة المرور' : 'Password',
      confirmPassword: isArabic ? 'تأكيد كلمة المرور' : 'Confirm Password',
      male: isArabic ? 'ذكر' : 'Male',
      female: isArabic ? 'أنثى' : 'Female',
      needPhone: isArabic ? 'يرجى إدخال رقم الهاتف.' : 'Please enter a phone number.',
      needCode: isArabic ? 'يرجى إدخال رمز التحقق.' : 'Please enter verification code.',
      needCodeFirst: isArabic ? 'اطلب رمز التحقق أولاً.' : 'Please request a verification code first.',
      passMismatch: isArabic ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.',
      passWeak: isArabic ? 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.' : 'Password must be at least 8 characters.',
      passEnglishOnly: isArabic
        ? 'كلمة المرور يجب أن تحتوي على أحرف إنجليزية فقط (A-Z, a-z, 0-9 والرموز الإنجليزية).'
        : 'Password must contain English characters only (A-Z, a-z, 0-9, and English symbols).',
      passRuleHint: isArabic
        ? 'استخدم لوحة مفاتيح إنجليزية فقط. لن يتم قبول أحرف عربية في كلمة المرور.'
        : 'Use English keyboard only. Arabic characters are not accepted in password.',
      genderRequired: isArabic ? 'يرجى تحديد الجنس.' : 'Please select a gender.',
      missingRegisterFields: isArabic ? 'يرجى إكمال بيانات التسجيل المطلوبة.' : 'Please complete required registration fields.',
      invalidEmail: isArabic ? 'البريد الإلكتروني غير صحيح.' : 'Invalid email address.',
      termsRequired: isArabic ? 'يجب الموافقة على الشروط والأحكام لإكمال التسجيل.' : 'You must accept the Terms & Conditions to register.',
      acceptTermsPrefix: isArabic ? 'لقد قرأت' : 'I have read and accept the',
      acceptTermsLink: isArabic ? 'الشروط والأحكام' : 'Terms & Conditions',
      acceptTermsSuffix: isArabic ? 'وأوافق عليها.' : '',
    }),
    [isArabic, purpose]
  );

  const requestCode = async () => {
    setError(null);
    setInfo(null);

    // Phone format from CountryCodeSelect: "+968 12345678"
    const phone = phoneRef.current.trim();
    // Check if there are digits after the dial code
    const hasNumber = phone.replace(/^\+\d+\s*/, '').trim().length > 0;
    if (!hasNumber) {
      setError(t.needPhone);
      return;
    }

    if (purpose === 'register') {
      const { fullName, email, dateOfBirth, gender, password, confirmPassword, acceptedTerms } = registerForm;
      if (!fullName.trim() || !email.trim() || !dateOfBirth || !password) {
        setError(t.missingRegisterFields);
        return;
      }
      if (!gender) {
        setError(t.genderRequired);
        return;
      }
      if (password.length < 8) {
        setError(t.passWeak);
        return;
      }
      if (!isEnglishPassword(password)) {
        setError(t.passEnglishOnly);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.passMismatch);
        return;
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        setError(t.invalidEmail);
        return;
      }
      if (!acceptedTerms) {
        setError(t.termsRequired);
        return;
      }
    }

    setRequesting(true);

    // Remove spaces from phone for API
    const fullPhoneNumber = phoneRef.current.replace(/\s+/g, '');

    try {
      const response = await fetch('/api/auth/whatsapp/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose,
          phoneNumber: fullPhoneNumber,
          locale,
          email: purpose === 'register' ? registerForm.email.trim() : undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        verificationId?: string;
        error?: string;
        details?: string;
      };

      if (!response.ok || !payload.verificationId) {
        throw new Error(
          [payload.error, payload.details].filter(Boolean).join(' ') || 'Failed to send verification code.'
        );
      }

      setVerificationId(payload.verificationId);
      setInfo(t.codeSent);
    } catch (requestError) {
      setError(getFriendlyError(requestError, locale));
    } finally {
      setRequesting(false);
    }
  };

  const verifyCode = async () => {
    setError(null);
    setInfo(null);

    if (!verificationId) {
      setError(t.needCodeFirst);
      return;
    }
    if (!code.trim()) {
      setError(t.needCode);
      return;
    }

    setVerifying(true);

    // Remove spaces from phone for API
    const fullPhoneNumber = phoneRef.current.replace(/\s+/g, '');

    try {
      const response = await fetch('/api/auth/whatsapp/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose,
          verificationId,
          code: code.trim(),
          phoneNumber: fullPhoneNumber,
          locale,
          registerData:
            purpose === 'register'
              ? {
                  fullName: registerForm.fullName,
                  email: registerForm.email,
                  dateOfBirth: registerForm.dateOfBirth,
                  gender: registerForm.gender,
                  preferredLanguage: registerForm.preferredLanguage,
                  password: registerForm.password,
                  acceptedTerms: registerForm.acceptedTerms,
                }
              : undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        redirectTo?: string;
        error?: string;
      };

      if (!response.ok || !payload.success || !payload.redirectTo) {
        throw new Error(payload.error || 'Verification failed.');
      }

      const destination =
        nextPath && payload.redirectTo === '/account'
          ? nextPath
          : `/${locale}${payload.redirectTo}`;

      window.location.href = destination;
    } catch (requestError) {
      setError(getFriendlyError(requestError, locale));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <section className="p-4 sm:p-6">
      <h3 className="text-xl font-bold text-[color:var(--text)]">{t.title}</h3>
      <p className="mt-1 text-base leading-7 text-[color:var(--text-muted)]">{t.subtitle}</p>

      {error ? (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-base font-medium text-rose-800 dark:border-rose-900/40 dark:bg-rose-900/20 dark:text-rose-300">
          {error}
        </div>
      ) : null}

      {info ? (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-base font-medium text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-900/20 dark:text-emerald-300">
          {info}
        </div>
      ) : null}

      <div className="mt-4 space-y-5">
        {purpose === 'register' ? (
          <>
            {/* Full name */}
            <Field label={t.fullName}>
              <input
                value={registerForm.fullName}
                onChange={(e) => setRegisterForm((p) => ({ ...p, fullName: e.target.value }))}
                placeholder={t.fullName}
                autoComplete="name"
                className={fld}
              />
            </Field>

            {/* Email */}
            <Field label={t.email}>
              <input
                type="email"
                value={registerForm.email}
                onChange={(e) => setRegisterForm((p) => ({ ...p, email: e.target.value }))}
                placeholder={t.email}
                lang="en"
                dir="ltr"
                className={fld}
              />
            </Field>

            {/* Date of Birth */}
            <Field label={t.dateOfBirth}>
              <input
                type="date"
                value={registerForm.dateOfBirth}
                onChange={(e) => setRegisterForm((p) => ({ ...p, dateOfBirth: e.target.value }))}
                max={new Date().toISOString().split('T')[0]}
                className={fld}
              />
            </Field>

            {/* Gender */}
            <Field label={t.gender}>
              <select
                value={registerForm.gender}
                onChange={(e) => setRegisterForm((p) => ({ ...p, gender: e.target.value as Gender | '' }))}
                className={fld}
              >
                <option value="">{t.gender}</option>
                <option value="MALE">{t.male}</option>
                <option value="FEMALE">{t.female}</option>
              </select>
            </Field>

            {/* Password */}
            <Field label={t.password}>
              <PasswordInput
                locale={locale}
                value={registerForm.password}
                onValueChange={(v) => setRegisterForm((p) => ({ ...p, password: v }))}
                placeholder={t.password}
                autoComplete="new-password"
                restrictEnglish
                inputClassName={fld}
              />
            </Field>

            {/* Confirm Password */}
            <Field label={t.confirmPassword}>
              <PasswordInput
                locale={locale}
                value={registerForm.confirmPassword}
                onValueChange={(v) => setRegisterForm((p) => ({ ...p, confirmPassword: v }))}
                placeholder={t.confirmPassword}
                autoComplete="new-password"
                restrictEnglish
                inputClassName={fld}
              />
            </Field>

            <p className="text-base text-[color:var(--text-muted)]">{t.passRuleHint}</p>

            {/* Terms */}
            <label className="flex items-start gap-3 text-base text-[color:var(--text)]">
              <input
                type="checkbox"
                checked={registerForm.acceptedTerms}
                onChange={(e) => setRegisterForm((p) => ({ ...p, acceptedTerms: e.target.checked }))}
                className="mt-0.5 shrink-0"
              />
              <span>
                {t.acceptTermsPrefix}{' '}
                <Link href={`/${locale}/terms`} className="font-semibold underline underline-offset-2">
                  {t.acceptTermsLink}
                </Link>
                {t.acceptTermsSuffix ? ` ${t.acceptTermsSuffix}` : ''}
              </span>
            </label>
          </>
        ) : null}

        {/* Phone */}
        <Field label={t.phone}>
          <CountryCodeSelect
            locale={locale}
            onChange={handlePhoneChange}
            inputClassName={fld}
          />
        </Field>

        {/* The code box only appears once there is a code to type. */}
        {verificationId ? (
          <>
        <Field label={t.code}>
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            lang="en"
            dir="ltr"
            inputMode="numeric"
            autoComplete="one-time-code"
            className={`${fld} text-center text-2xl tracking-[0.3em]`}
          />
        </Field>

        <button
          type="button"
          onClick={() => void verifyCode()}
          disabled={verifying}
          className="min-h-14 w-full bg-[color:var(--primary)] px-4 py-3 text-lg font-bold text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {verifying ? t.verifying : t.verifyAndContinue}
        </button>
          </>
        ) : null}

        <button
          type="button"
          onClick={() => void requestCode()}
          disabled={requesting}
          className={verificationId ? 'min-h-13 w-full border border-[color:var(--border)] px-4 py-3 text-base font-semibold text-[color:var(--text)] disabled:opacity-60' : 'min-h-14 w-full bg-[color:var(--primary)] px-4 py-3 text-lg font-bold text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-60'}
        >
          {requesting ? t.sending : verificationId ? t.resendCode : t.requestCode}
        </button>
      </div>
    </section>
  );
}
