'use client';

import type { ReactNode } from 'react';
import { FiAlertCircle, FiCheck, FiChevronDown, FiLock, FiMinus, FiPlus } from 'react-icons/fi';
import type { Locale } from '@/lib/locale';

/** Shared pieces of the cart, checkout, booking and payment screens. */

export const payCardClass =
  'border border-[color:var(--border)] bg-[color:var(--surface)] p-4 text-start sm:p-6';

export const primaryButtonClass =
  'inline-flex min-h-14 w-full items-center justify-center gap-2 bg-[color:var(--primary)] px-5 py-3 text-center text-lg font-bold leading-snug text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--primary)] disabled:cursor-not-allowed disabled:opacity-60';

export const secondaryButtonClass =
  'inline-flex min-h-12 w-full items-center justify-center gap-2 border border-[color:var(--input-border)] bg-[color:var(--surface)] px-5 py-2.5 text-center text-base font-semibold text-[color:var(--text)] transition hover:bg-[color:var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--primary)]';

export function PayPage({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className={`mx-auto w-full px-4 py-6 sm:py-10 ${narrow ? 'max-w-xl' : 'max-w-5xl'}`}>{children}</div>
  );
}

/** "Cart → Your details → Pay": tells people where they are and what is left. */
export function PaySteps({ steps, current, locale }: { steps: string[]; current: number; locale: Locale }) {
  return (
    <ol
      className="mb-6 flex items-start sm:mb-8"
      aria-label={locale === 'ar' ? 'خطوات الطلب' : 'Order steps'}
    >
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label} aria-current={active ? 'step' : undefined} className="relative flex flex-1 flex-col items-center gap-2 text-center">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={`absolute end-1/2 top-5 h-0.5 w-full ${done || active ? 'bg-[color:var(--primary)]' : 'bg-[color:var(--border)]'}`}
              />
            ) : null}
            <span
              className={`relative z-10 inline-flex size-10 items-center justify-center text-base font-bold tabular-nums ${
                done || active
                  ? 'bg-[color:var(--primary)] text-[color:var(--primary-foreground)]'
                  : 'bg-[color:var(--muted)] text-[color:var(--text-muted)]'
              }`}
            >
              {done ? <FiCheck className="size-5" aria-hidden="true" /> : index + 1}
            </span>
            <span className={`text-sm sm:text-base ${active ? 'font-bold text-[color:var(--text)]' : 'text-[color:var(--text-muted)]'}`}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function PayAlert({ tone, title, children }: { tone: 'error' | 'warning' | 'success'; title?: string; children: ReactNode }) {
  const toneClass = {
    error: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200',
    warning: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-100',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-100',
  }[tone];
  const Icon = tone === 'success' ? FiCheck : FiAlertCircle;

  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 border p-4 text-base leading-7 ${toneClass}`}>
      <Icon className="mt-1 size-5 shrink-0" aria-hidden="true" />
      <div className="flex-1">
        {title ? <p className="font-bold">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}

/** Optional extras (promo code, notes) stay folded so the main path is short. */
export function OptionalSection({ label, children, defaultOpen = false }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen || undefined} className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-base font-semibold text-[color:var(--text)] [&::-webkit-details-marker]:hidden">
        {label}
        <FiChevronDown className="size-5 shrink-0 text-[color:var(--text-muted)] transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="pb-2 pt-1">{children}</div>
    </details>
  );
}

export function QuantityStepper({
  value,
  min,
  max,
  disabled = false,
  onChange,
  decreaseLabel,
  increaseLabel,
}: {
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  decreaseLabel: string;
  increaseLabel: string;
}) {
  const buttonClass =
    'inline-flex size-12 items-center justify-center text-[color:var(--text)] transition hover:bg-[color:var(--muted)] disabled:cursor-not-allowed disabled:opacity-30';
  return (
    <div className="inline-flex shrink-0 items-center border border-[color:var(--input-border)] bg-[color:var(--surface)]">
      <button type="button" className={buttonClass} aria-label={decreaseLabel} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        <FiMinus className="size-5" aria-hidden="true" />
      </button>
      <span className="w-10 text-center text-lg font-bold tabular-nums text-[color:var(--text)]" aria-live="polite">{value}</span>
      <button type="button" className={buttonClass} aria-label={increaseLabel} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        <FiPlus className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export type PayMethod = 'ONLINE' | 'WALLET';

/** Card or wallet. Show it only when the wallet really covers the amount. */
export function PayMethodChoice({
  locale,
  value,
  balance,
  onChange,
}: {
  locale: Locale;
  value: PayMethod;
  balance: string;
  onChange: (value: PayMethod) => void;
}) {
  const isArabic = locale === 'ar';
  const options: Array<{ value: PayMethod; label: string; note?: string }> = [
    { value: 'ONLINE', label: isArabic ? 'بطاقة بنكية' : 'Bank card' },
    { value: 'WALLET', label: isArabic ? 'محفظتي' : 'My wallet', note: `${isArabic ? 'الرصيد' : 'Balance'}: ${balance}` },
  ];
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-bold text-[color:var(--text)]">
        {isArabic ? 'كيف تريد أن تدفع؟' : 'How do you want to pay?'}
      </legend>
      <div className="grid grid-cols-2 gap-3">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`flex min-h-20 flex-col items-center justify-center gap-1 border px-2 py-3 text-center text-base font-semibold text-[color:var(--text)] ${
              value === option.value
                ? 'border-[color:var(--primary)] bg-[color:var(--primary)]/10 shadow-[inset_0_0_0_1px_var(--primary)]'
                : 'border-[color:var(--input-border)] hover:bg-[color:var(--muted)]'
            }`}
          >
            {option.label}
            {option.note ? <span className="text-sm font-normal text-[color:var(--text-muted)]">{option.note}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function SecurePaymentNote({ locale }: { locale: Locale }) {
  return (
    <p className="mt-3 flex items-center justify-center gap-2 text-center text-sm text-[color:var(--text-muted)]">
      <FiLock className="size-4 shrink-0" aria-hidden="true" />
      {locale === 'ar' ? 'دفع آمن. لا نحفظ بيانات بطاقتك.' : 'Secure payment. We do not keep your card details.'}
    </p>
  );
}

/** Phones: the amount and the one main button are always in reach. */
export function MobilePayBar({ label, amount, children }: { label: string; amount: string; children: ReactNode }) {
  return (
    <div
      data-mobile-action-bar
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[color:var(--border)] bg-[color:var(--surface)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 lg:hidden"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-4">
        <div className="shrink-0 leading-tight">
          <p className="text-sm text-[color:var(--text-muted)]">{label}</p>
          <p className="mt-0.5 whitespace-nowrap text-xl font-bold text-[color:var(--text)]">{amount}</p>
        </div>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}
