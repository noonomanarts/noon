'use client';

import { useEffect, useMemo, useState } from 'react';
import { HiClock } from 'react-icons/hi2';
import type { Locale } from '@/lib/locale';

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

type Props = {
  locale: Locale;
  closesAt: string; // ISO date string
  /** Only render once we're within this many ms of close. Default: 24h. */
  visibleWithinMs?: number;
};

function arabicCount(value: number, one: string, two: string, few: string, many: string): string {
  if (value === 1) return one;
  if (value === 2) return two;
  const lastTwo = value % 100;
  return `${value} ${lastTwo >= 3 && lastTwo <= 10 ? few : many}`;
}

/** "8 days", "5 hours", "20 minutes": words are easier to read than a ticking clock. */
function formatRemaining(remainingMs: number, locale: Locale): string {
  const isArabic = locale === 'ar';
  const days = Math.floor(remainingMs / MS_PER_DAY);
  if (days >= 1) {
    return isArabic ? arabicCount(days, 'يوم واحد', 'يومان', 'أيام', 'يوماً') : `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  const hours = Math.floor(remainingMs / MS_PER_HOUR);
  if (hours >= 1) {
    return isArabic ? arabicCount(hours, 'ساعة واحدة', 'ساعتان', 'ساعات', 'ساعة') : `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  const minutes = Math.max(1, Math.ceil(remainingMs / MS_PER_MINUTE));
  return isArabic ? arabicCount(minutes, 'دقيقة واحدة', 'دقيقتان', 'دقائق', 'دقيقة') : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

export default function RegistrationCountdown({
  locale,
  closesAt,
  visibleWithinMs = MS_PER_DAY,
}: Props) {
  const targetMs = useMemo(() => new Date(closesAt).getTime(), [closesAt]);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (Number.isNaN(targetMs)) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30 * MS_PER_SECOND);
    return () => window.clearInterval(timer);
  }, [targetMs]);

  if (Number.isNaN(targetMs)) return null;

  const remaining = targetMs - now;
  const isArabic = locale === 'ar';

  if (remaining > visibleWithinMs) return null;

  if (remaining <= 0) {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
        <HiClock className="h-4 w-4" />
        {isArabic ? 'تم إغلاق التسجيل' : 'Registration closed'}
      </div>
    );
  }

  return (
    <p
      suppressHydrationWarning
      className={`flex items-center gap-1.5 text-sm font-semibold ${
        remaining <= MS_PER_DAY ? 'text-rose-700 dark:text-rose-300' : 'text-[color:var(--text-muted)]'
      }`}
    >
      <HiClock className="size-4 shrink-0" aria-hidden="true" />
      {isArabic ? `باقي للحجز: ${formatRemaining(remaining, locale)}` : `${formatRemaining(remaining, locale)} left to book`}
    </p>
  );
}
