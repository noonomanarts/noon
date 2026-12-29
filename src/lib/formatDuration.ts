export function formatDurationClock(minutes: number | null | undefined): string {
  const safeMinutes = typeof minutes === 'number' && Number.isFinite(minutes)
    ? Math.max(0, Math.round(minutes))
    : 0;
  const hours = Math.floor(safeMinutes / 60);
  const remainderMinutes = safeMinutes % 60;
  return `${hours}:${String(remainderMinutes).padStart(2, '0')}`;
}

/** "3 hours", "ساعتان و 30 دقيقة": for public pages, where "2:30" reads like a time of day. */
export function formatDurationWords(minutes: number | null | undefined, locale: 'ar' | 'en'): string {
  const total = typeof minutes === 'number' && Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (locale === 'en') {
    const parts = [
      hours > 0 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : '',
      rest > 0 || hours === 0 ? `${rest} minutes` : '',
    ];
    return parts.filter(Boolean).join(' ');
  }
  const hourText = hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتان' : hours <= 10 ? `${hours} ساعات` : `${hours} ساعة`;
  const parts = [hours > 0 ? hourText : '', rest > 0 || hours === 0 ? `${rest} دقيقة` : ''];
  return parts.filter(Boolean).join(' و ');
}

export function splitDurationMinutes(totalMinutes: number | null | undefined): {
  hours: string;
  minutes: string;
} {
  const safeMinutes = typeof totalMinutes === 'number' && Number.isFinite(totalMinutes)
    ? Math.max(0, Math.round(totalMinutes))
    : 0;
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  return {
    hours: String(hours),
    minutes: String(minutes),
  };
}

export function composeDurationMinutes(hoursValue: string, minutesValue: string): number {
  const parsedHours = Number.parseInt(hoursValue || '0', 10);
  const parsedMinutes = Number.parseInt(minutesValue || '0', 10);

  const safeHours = Number.isInteger(parsedHours) && parsedHours >= 0 ? parsedHours : 0;
  const safeMinutes = Number.isInteger(parsedMinutes)
    ? Math.min(59, Math.max(0, parsedMinutes))
    : 0;

  return safeHours * 60 + safeMinutes;
}
