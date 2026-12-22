'use client';

import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { FiAlertTriangle, FiCheck, FiCopy, FiLoader, FiMoreVertical, FiUsers, FiX } from 'react-icons/fi';
import { NOON_TIME_ZONE } from '@/lib/dateTime';
import type { Locale } from '@/lib/locale';
import { useWaHub } from '@/components/admin/whatsapp/hub';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

// -----------------------------------------------------------------------------
// Formatting (always Muscat time, Latin digits)
// -----------------------------------------------------------------------------

const localeTag = (locale: Locale) => (locale === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB');

function dayKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: NOON_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function formatClock(unixSeconds: number, locale: Locale): string {
  if (!unixSeconds) return '';
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: NOON_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(unixSeconds * 1000)
  );
}

/** "Today" / "Yesterday" / "12 Mar 2026" — used for separators between message days. */
export function formatDayLabel(unixSeconds: number, locale: Locale): string {
  if (!unixSeconds) return '';
  const date = new Date(unixSeconds * 1000);
  const key = dayKey(date);
  if (key === dayKey(new Date())) return locale === 'ar' ? 'اليوم' : 'Today';
  if (key === dayKey(new Date(Date.now() - 86_400_000))) return locale === 'ar' ? 'أمس' : 'Yesterday';
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: NOON_TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

/** Clock for today, otherwise a short date — used in chat lists. */
export function formatListTime(unixSeconds: number, locale: Locale): string {
  if (!unixSeconds) return '';
  const date = new Date(unixSeconds * 1000);
  if (dayKey(date) === dayKey(new Date())) return formatClock(unixSeconds, locale);
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: NOON_TIME_ZONE, day: 'numeric', month: 'short' }).format(date);
}

export function formatDateTime(value: string | number, locale: Locale): string {
  const date = new Date(typeof value === 'number' ? value * 1000 : value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: NOON_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function sameDay(a: number, b: number): boolean {
  return dayKey(new Date(a * 1000)) === dayKey(new Date(b * 1000));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type PickedFile = { data: string; mimetype: string; filename: string; size: number };

export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;

export function readFileAsBase64(file: File): Promise<PickedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve({
        data: comma >= 0 ? result.slice(comma + 1) : result,
        mimetype: file.type || 'application/octet-stream',
        filename: file.name,
        size: file.size,
      });
    };
    reader.readAsDataURL(file);
  });
}

/** Splits free text into phone numbers (commas, spaces, semicolons or new lines). */
export function parsePhones(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((item) => item.replace(/[^\d+]/g, ''))
        .filter((item) => item.replace(/\D/g, '').length >= 8)
    )
  );
}

// -----------------------------------------------------------------------------
// Controls
// -----------------------------------------------------------------------------

export const inputClass =
  'w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2 text-sm text-[color:var(--text)] placeholder:text-[color:var(--text-subtle)] outline-none transition focus:border-[color:var(--primary)] focus:ring-2 focus:ring-[color:var(--primary)]/20 disabled:cursor-not-allowed disabled:opacity-60';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-[color:var(--primary)] text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary-hover)]',
  secondary:
    'border border-[color:var(--border)] bg-[color:var(--surface)] text-[color:var(--text)] hover:bg-[color:var(--muted)]',
  ghost: 'text-[color:var(--text-muted)] hover:bg-[color:var(--muted)] hover:text-[color:var(--text)]',
  danger: 'bg-rose-600 text-white hover:bg-rose-500',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', loading = false, icon, children, className, disabled, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold outline-none transition',
        'focus-visible:ring-2 focus-visible:ring-[color:var(--primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[color:var(--surface)]',
        'disabled:cursor-not-allowed disabled:opacity-55',
        size === 'sm' ? 'min-h-8 px-2.5 text-xs' : 'min-h-10 px-4 text-sm',
        buttonVariants[variant],
        className
      )}
      {...rest}
    >
      {loading ? <FiLoader className="size-4 animate-spin" aria-hidden="true" /> : icon ? <span className="inline-flex shrink-0" aria-hidden="true">{icon}</span> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  children,
  className,
  tone = 'default',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'default' | 'danger' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-xl outline-none transition',
        'focus-visible:ring-2 focus-visible:ring-[color:var(--primary)] disabled:cursor-not-allowed disabled:opacity-50',
        tone === 'danger'
          ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40'
          : 'text-[color:var(--text-muted)] hover:bg-[color:var(--muted)] hover:text-[color:var(--text)]',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)]', className)}>
      {children}
    </section>
  );
}

export type PillTone = 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray';

const pillTones: Record<PillTone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900/60',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900/60',
  red: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/60',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900/60',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900/60',
  gray: 'bg-[color:var(--muted)] text-[color:var(--text-muted)] ring-[color:var(--border)]',
};

const dotTones: Record<PillTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-rose-500',
  blue: 'bg-sky-500',
  violet: 'bg-violet-500',
  gray: 'bg-zinc-400',
};

export function Pill({ tone = 'gray', dot = false, pulse = false, children }: { tone?: PillTone; dot?: boolean; pulse?: boolean; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset', pillTones[tone])}>
      {dot ? <span className={cx('size-1.5 rounded-full', dotTones[tone], pulse && 'animate-pulse')} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

const avatarPalette = [
  'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
  'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200',
  'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200',
  'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
];

function initialsOf(name: string): string {
  const cleaned = name.replace(/^\+/, '').trim();
  if (!cleaned) return '?';
  if (/^\d/.test(cleaned)) return cleaned.slice(-2);
  const words = cleaned.split(/\s+/);
  return (words.length > 1 ? `${words[0][0]}${words[1][0]}` : cleaned.slice(0, 2)).toUpperCase();
}

export function Avatar({ name, src, size = 40, group = false }: { name: string; src?: string | null; size?: number; group?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  const tone = avatarPalette[Array.from(name).reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarPalette.length];
  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold', !showImage && tone)}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) }}
      aria-hidden="true"
    >
      {showImage ? (
        /* eslint-disable-next-line @next/next/no-img-element -- WhatsApp CDN avatars: short-lived signed URLs */
        <img
          src={src ?? ''}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailedSrc(src ?? null)}
        />
      ) : group ? (
        <FiUsers style={{ width: size * 0.45, height: size * 0.45 }} />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <FiLoader className={cx('animate-spin text-[color:var(--text-muted)]', className ?? 'size-5')} aria-hidden="true" />;
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-sm text-[color:var(--text-muted)]" role="status">
      <Spinner className="size-6" />
      <span>{label}</span>
    </div>
  );
}

export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-1 p-2" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex animate-pulse items-center gap-3 rounded-xl p-2.5">
          <div className="size-10 shrink-0 rounded-full bg-[color:var(--muted)]" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/5 rounded-full bg-[color:var(--muted)]" />
            <div className="h-2.5 w-3/5 rounded-full bg-[color:var(--muted)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      {icon ? (
        <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-[color:var(--muted)] text-[color:var(--text-muted)] [&>svg]:size-6" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <div className="space-y-1">
        <p className="text-sm font-semibold text-[color:var(--text)]">{title}</p>
        {description ? <p className="mx-auto max-w-md text-sm leading-6 text-[color:var(--text-muted)]">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function ErrorNote({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
    >
      <FiAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      {onRetry ? (
        <Button size="sm" onClick={onRetry}>
          {retryLabel ?? 'Retry'}
        </Button>
      ) : null}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block space-y-1.5 text-sm', className)}>
      <span className="font-medium text-[color:var(--text)]">{label}</span>
      {children}
      {hint ? <span className="block text-xs leading-5 text-[color:var(--text-subtle)]">{hint}</span> : null}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-[color:var(--text)]">
          {label}
        </label>
        {description ? <p className="mt-0.5 text-xs leading-5 text-[color:var(--text-subtle)]">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full outline-none transition-colors',
          'focus-visible:ring-2 focus-visible:ring-[color:var(--primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--surface)]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-[color:var(--primary)]' : 'bg-zinc-300 dark:bg-zinc-600'
        )}
      >
        <span
          className={cx(
            'inline-block size-5 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-[22px] rtl:-translate-x-[22px]' : 'translate-x-0.5 rtl:-translate-x-0.5'
          )}
        />
      </button>
    </div>
  );
}

export function CopyButton({ value, label, copiedLabel }: { value: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  return (
    <Button
      size="sm"
      icon={copied ? <FiCheck className="size-3.5" /> : <FiCopy className="size-3.5" />}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? copiedLabel : label}
    </Button>
  );
}

// -----------------------------------------------------------------------------
// Overlays
// -----------------------------------------------------------------------------

const modalSizes = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl' } as const;

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: keyof typeof modalSizes;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { dir, tr } = useWaHub();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Callers pass a fresh closure each render; reading it through an effect
  // event keeps the focus handling below from re-running (and stealing focus).
  const requestClose = useEffectEvent(onClose);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!panelRef.current?.contains(document.activeElement)) panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [open]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          dir={dir}
          className="fixed inset-0 z-[200] flex items-end justify-center bg-black/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={cx(
              'flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[color:var(--border)] bg-[color:var(--surface)] text-[color:var(--text)] shadow-2xl outline-none sm:rounded-3xl',
              modalSizes[size]
            )}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            <header className="flex items-start justify-between gap-4 border-b border-[color:var(--border)] px-5 py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold text-[color:var(--text)]">
                  {title}
                </h2>
                {description ? <p className="mt-1 text-sm leading-6 text-[color:var(--text-muted)]">{description}</p> : null}
              </div>
              <IconButton label={tr('Close', 'إغلاق')} onClick={onClose} className="-me-2 -mt-1">
                <FiX className="size-5" />
              </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer ? (
              <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[color:var(--border)] px-5 py-3.5">{footer}</footer>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}

export type MenuItem = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
};

/** Small actions menu behind a "more" button. */
export function ActionMenu({
  label,
  items,
  align = 'end',
  side = 'bottom',
  icon,
  header,
  buttonClassName,
}: {
  label: string;
  items: MenuItem[];
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  icon?: ReactNode;
  /** Extra content above the items (e.g. quick reactions); call `close` when done. */
  header?: (close: () => void) => ReactNode;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (items.length === 0 && !header) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <IconButton label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={buttonClassName}>
        {icon ?? <FiMoreVertical className="size-[18px]" />}
      </IconButton>
      {open ? (
        <div
          role="menu"
          className={cx(
            'absolute z-40 min-w-52 overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] p-1 shadow-xl',
            side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
            align === 'end' ? 'end-0' : 'start-0'
          )}
        >
          {header ? header(() => setOpen(false)) : null}
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={cx(
                'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-sm outline-none transition',
                'focus-visible:bg-[color:var(--muted)] disabled:cursor-not-allowed disabled:opacity-50',
                item.tone === 'danger'
                  ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40'
                  : 'text-[color:var(--text)] hover:bg-[color:var(--muted)]'
              )}
            >
              {item.icon ? <span className="inline-flex shrink-0 [&>svg]:size-4" aria-hidden="true">{item.icon}</span> : null}
              <span className="min-w-0 flex-1">{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Shown by session-bound pages when the selected session cannot be used yet. */
export function SessionGate({ children }: { children: ReactNode }) {
  const { activeSession, sessionsLoaded, sessionsError, tr, locale } = useWaHub();
  if (!sessionsLoaded) return <LoadingBlock label={tr('Connecting to WhatsApp…', 'جارٍ الاتصال بواتساب…')} />;
  if (activeSession?.status === 'WORKING') return <>{children}</>;
  return (
    <Card>
      <EmptyState
        icon={<FiAlertTriangle />}
        title={
          activeSession
            ? tr(`Session "${activeSession.name}" is not connected`, `الجلسة "${activeSession.name}" غير متصلة`)
            : tr('No WhatsApp session yet', 'لا توجد جلسة واتساب بعد')
        }
        description={
          sessionsError ??
          tr(
            'Connect a WhatsApp account from the Sessions tab, then come back here.',
            'اربط حساب واتساب من تبويب الجلسات ثم عد إلى هنا.'
          )
        }
        action={
          <Link
            href={`/${locale}/admin/whatsapp`}
            className="inline-flex min-h-10 items-center rounded-xl bg-[color:var(--primary)] px-4 text-sm font-semibold text-[color:var(--primary-foreground)] hover:bg-[color:var(--primary-hover)]"
          >
            {tr('Open Sessions', 'فتح الجلسات')}
          </Link>
        }
      />
    </Card>
  );
}
