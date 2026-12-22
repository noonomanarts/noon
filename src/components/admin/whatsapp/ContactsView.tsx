'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FiCheckCircle, FiMessageSquare, FiRefreshCw, FiSearch, FiSlash, FiUser, FiUserCheck, FiXCircle } from 'react-icons/fi';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import type { WaContact, WaContactDetails } from '@/lib/whatsapp/adminTypes';
import { errorMessage, useWaData, useWaHub } from '@/components/admin/whatsapp/hub';
import {
  Avatar,
  Button,
  Card,
  CopyButton,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  Pill,
  SessionGate,
  SkeletonRows,
  Toggle,
  cx,
  inputClass,
  parsePhones,
} from '@/components/admin/whatsapp/ui';

const PAGE = 60;
const MAX_CHECK = 50;

type CheckResult = { phone: string; numberExists: boolean | null; chatId: string | null; error?: string };

function chatHref(locale: string, chatId: string): string {
  return `/${locale}/admin/whatsapp/chats?chat=${encodeURIComponent(chatId)}`;
}

const linkButton =
  'inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-2.5 text-xs font-semibold text-[color:var(--text)] transition hover:bg-[color:var(--muted)]';

// -----------------------------------------------------------------------------
// Contact details
// -----------------------------------------------------------------------------

function ContactDetails({ contact, onClose, onChanged }: { contact: WaContact; onClose: () => void; onChanged: () => void }) {
  const { tr, call, session, locale } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const details = useWaData(`contact:${session}:${contact.id}`, () => call<WaContactDetails>('contacts.details', { contactId: contact.id }));
  const [busy, setBusy] = useState<'block' | 'save' | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [blockedOverride, setBlockedOverride] = useState<boolean | null>(null);

  const shown = details.data ?? { ...contact, about: null };
  const blocked = blockedOverride ?? shown.isBlocked;

  const toggleBlock = async () => {
    if (!blocked) {
      const ok = await confirm({
        title: tr(`Block ${shown.name}?`, `حظر ${shown.name}؟`),
        message: tr('They can no longer message or call this WhatsApp account.', 'لن يتمكن من مراسلة حساب واتساب هذا أو الاتصال به.'),
        confirmLabel: tr('Block', 'حظر'),
        cancelLabel: tr('Cancel', 'إلغاء'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy('block');
    try {
      await call(blocked ? 'contacts.unblock' : 'contacts.block', { contactId: contact.id });
      setBlockedOverride(!blocked);
      toast({ tone: 'success', message: blocked ? tr('Contact unblocked.', 'تم إلغاء الحظر.') : tr('Contact blocked.', 'تم حظر جهة الاتصال.') });
      onChanged();
    } catch (error) {
      toast({ tone: 'error', message: errorMessage(error), durationMs: 7000 });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      await call('contacts.save', { contactId: contact.id, firstName: firstName.trim(), lastName: lastName.trim() });
      toast({ tone: 'success', message: tr('Saved to the phone address book.', 'تم الحفظ في دفتر عناوين الهاتف.') });
      setFirstName('');
      setLastName('');
      details.reload();
      onChanged();
    } catch (error) {
      toast({ tone: 'error', message: errorMessage(error), durationMs: 7000 });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} title={tr('Contact', 'جهة اتصال')}>
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar name={shown.name} src={shown.picture} size={72} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold text-[color:var(--text)]">{shown.name}</p>
            <p className="text-sm text-[color:var(--text-muted)]" dir="ltr">+{shown.number}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {shown.isMyContact ? <Pill tone="green">{tr('Saved', 'محفوظ')}</Pill> : <Pill>{tr('Not saved', 'غير محفوظ')}</Pill>}
              {shown.isBusiness ? <Pill tone="blue">{tr('Business', 'حساب تجاري')}</Pill> : null}
              {blocked ? <Pill tone="red">{tr('Blocked', 'محظور')}</Pill> : null}
            </div>
          </div>
        </div>

        {details.loading ? (
          <p className="text-sm text-[color:var(--text-muted)]">{tr('Loading details…', 'جارٍ تحميل التفاصيل…')}</p>
        ) : shown.about ? (
          <div className="rounded-xl bg-[color:var(--muted)] px-4 py-3">
            <p className="text-xs font-medium text-[color:var(--text-subtle)]">{tr('About', 'النبذة')}</p>
            <p className="mt-1 text-sm text-[color:var(--text)]" dir="auto">{shown.about}</p>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Link href={chatHref(locale, contact.id)} className={cx(linkButton, 'min-h-10 px-4 text-sm')}>
            <FiMessageSquare className="size-4" aria-hidden="true" />
            {tr('Open chat', 'فتح المحادثة')}
          </Link>
          <CopyButton value={`+${shown.number}`} label={tr('Copy number', 'نسخ الرقم')} copiedLabel={tr('Copied', 'تم النسخ')} />
          <Button variant={blocked ? 'secondary' : 'ghost'} icon={<FiSlash className="size-4" />} loading={busy === 'block'} onClick={() => void toggleBlock()}>
            {blocked ? tr('Unblock', 'إلغاء الحظر') : tr('Block', 'حظر')}
          </Button>
        </div>

        {!shown.isMyContact ? (
          <div className="space-y-3 rounded-xl border border-[color:var(--border)] p-4">
            <p className="text-sm font-semibold text-[color:var(--text)]">{tr('Save to the address book', 'حفظ في دفتر العناوين')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr('First name', 'الاسم الأول')}>
                <input value={firstName} onChange={(event) => setFirstName(event.target.value)} className={inputClass} />
              </Field>
              <Field label={tr('Last name', 'اسم العائلة')}>
                <input value={lastName} onChange={(event) => setLastName(event.target.value)} className={inputClass} />
              </Field>
            </div>
            <Button variant="primary" loading={busy === 'save'} disabled={!firstName.trim()} onClick={() => void save()}>
              {tr('Save contact', 'حفظ جهة الاتصال')}
            </Button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Number checker
// -----------------------------------------------------------------------------

function CheckNumbersModal({ onClose }: { onClose: () => void }) {
  const { tr, call, locale } = useWaHub();
  const [raw, setRaw] = useState('');
  const [results, setResults] = useState<CheckResult[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const phones = useMemo(() => parsePhones(raw), [raw]);
  const running = progress !== null && progress.done < progress.total;

  const run = async () => {
    const batch = phones.slice(0, MAX_CHECK);
    setResults([]);
    setProgress({ done: 0, total: batch.length });
    for (let index = 0; index < batch.length; index += 1) {
      const phone = batch[index];
      let result: CheckResult;
      try {
        result = await call<CheckResult>('contacts.check', { phone });
      } catch (error) {
        result = { phone, numberExists: null, chatId: null, error: errorMessage(error) };
      }
      setResults((current) => [...current, result]);
      setProgress({ done: index + 1, total: batch.length });
    }
  };

  const found = results.filter((item) => item.numberExists).length;

  return (
    <Modal
      open
      onClose={onClose}
      title={tr('Check numbers on WhatsApp', 'التحقق من الأرقام في واتساب')}
      description={tr(`Paste up to ${MAX_CHECK} numbers to see which ones have a WhatsApp account.`, `الصق حتى ${MAX_CHECK} رقماً لمعرفة أيها لديه حساب واتساب.`)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Close', 'إغلاق')}</Button>
          <Button variant="primary" loading={running} disabled={phones.length === 0} onClick={() => void run()}>
            {running && progress ? `${progress.done} / ${progress.total}` : tr(`Check ${Math.min(phones.length, MAX_CHECK)} numbers`, `تحقق من ${Math.min(phones.length, MAX_CHECK)} رقم`)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label={tr('Phone numbers', 'أرقام الهواتف')}
          hint={
            phones.length > MAX_CHECK
              ? tr(`Only the first ${MAX_CHECK} of ${phones.length} numbers are checked.`, `يتم التحقق من أول ${MAX_CHECK} من ${phones.length} رقم فقط.`)
              : tr('One per line, or separated by commas. 8-digit numbers are treated as Omani.', 'رقم في كل سطر أو مفصولة بفواصل. الأرقام من 8 خانات تُعامل كعُمانية.')
          }
        >
          <textarea value={raw} onChange={(event) => setRaw(event.target.value)} rows={5} dir="ltr" placeholder={'96890000000\n96891111111'} className={cx(inputClass, 'font-mono')} />
        </Field>

        {results.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-[color:var(--text)]">
              {tr(`${found} of ${results.length} on WhatsApp`, `${found} من ${results.length} في واتساب`)}
            </p>
            <ul className="max-h-64 divide-y divide-[color:var(--border)] overflow-y-auto rounded-xl border border-[color:var(--border)]">
              {results.map((item) => (
                <li key={item.phone} className="flex items-center gap-3 px-3 py-2 text-sm">
                  {item.numberExists ? (
                    <FiCheckCircle className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <FiXCircle className={cx('size-4 shrink-0', item.numberExists === null ? 'text-amber-500' : 'text-rose-500')} aria-hidden="true" />
                  )}
                  <span className="font-mono text-[color:var(--text)]" dir="ltr">+{item.phone.replace(/^\+/, '')}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-[color:var(--text-muted)]">
                    {item.numberExists ? tr('On WhatsApp', 'في واتساب') : item.numberExists === null ? item.error ?? tr('Could not check', 'تعذر التحقق') : tr('Not on WhatsApp', 'ليس في واتساب')}
                  </span>
                  {item.numberExists && item.chatId ? (
                    <Link href={chatHref(locale, item.chatId)} className={linkButton}>
                      {tr('Chat', 'محادثة')}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Page
// -----------------------------------------------------------------------------

function Contacts() {
  const { tr, call, session, locale } = useWaHub();
  const contacts = useWaData(`contacts:${session}`, () => call<WaContact[]>('contacts.list'));
  const [search, setSearch] = useState('');
  const [savedOnly, setSavedOnly] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const [openContact, setOpenContact] = useState<WaContact | null>(null);
  const [checking, setChecking] = useState(false);

  const all = contacts.data;
  const savedCount = useMemo(() => (all ?? []).filter((contact) => contact.isMyContact).length, [all]);
  // When the engine reports no "saved" flag at all, the filter would hide everything.
  const effectiveSavedOnly = savedOnly && savedCount > 0;

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const digits = term.replace(/\D/g, '');
    return (all ?? []).filter((contact) => {
      if (effectiveSavedOnly && !contact.isMyContact) return false;
      if (!term) return true;
      return contact.name.toLowerCase().includes(term) || (digits.length > 0 && contact.number.includes(digits));
    });
  }, [all, search, effectiveSavedOnly]);

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-52 flex-1">
          <FiSearch className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[color:var(--text-subtle)]" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setLimit(PAGE);
            }}
            placeholder={tr('Search by name or number', 'ابحث بالاسم أو الرقم')}
            aria-label={tr('Search contacts', 'ابحث في جهات الاتصال')}
            className={cx(inputClass, 'ps-9')}
          />
        </div>
        <div className="min-w-56">
          <Toggle checked={effectiveSavedOnly} disabled={savedCount === 0} onChange={setSavedOnly} label={tr('Saved contacts only', 'المحفوظة فقط')} />
        </div>
        <Button icon={<FiUserCheck className="size-4" />} onClick={() => setChecking(true)}>
          {tr('Check numbers', 'التحقق من أرقام')}
        </Button>
        <Button icon={<FiRefreshCw className={cx('size-4', (contacts.loading || contacts.refreshing) && 'animate-spin')} />} onClick={contacts.reload}>
          {tr('Refresh', 'تحديث')}
        </Button>
      </Card>

      {contacts.error && !all ? (
        <ErrorNote message={contacts.error} onRetry={contacts.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
      ) : all === null ? (
        <Card>
          <SkeletonRows count={8} />
        </Card>
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FiUser />}
            title={all.length === 0 ? tr('No contacts found', 'لا توجد جهات اتصال') : tr('Nothing matches', 'لا توجد نتائج')}
            description={
              all.length === 0
                ? tr('The session has not synced its address book yet. On the NOWEB engine, enable the store under Sessions → Configuration.', 'لم تُزامن الجلسة دفتر العناوين بعد. في محرك NOWEB فعّل المخزن من الجلسات ← الإعدادات.')
                : undefined
            }
          />
        </Card>
      ) : (
        <>
          <p className="text-sm text-[color:var(--text-muted)]">
            {tr(`${visible.length} contacts`, `${visible.length} جهة اتصال`)}
            {effectiveSavedOnly ? ` · ${tr(`${all.length} known to WhatsApp in total`, `${all.length} معروفة لواتساب إجمالاً`)}` : ''}
          </p>
          <ul className="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
            {visible.slice(0, limit).map((contact) => (
              <li key={contact.id}>
                <Card className="flex items-center gap-3 p-3">
                  <button type="button" onClick={() => setOpenContact(contact)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]">
                    <Avatar name={contact.name} src={contact.picture} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-[color:var(--text)]">{contact.name}</span>
                        {contact.isBusiness ? <Pill tone="blue">{tr('Business', 'تجاري')}</Pill> : null}
                        {contact.isBlocked ? <Pill tone="red">{tr('Blocked', 'محظور')}</Pill> : null}
                      </span>
                      <span className="block truncate text-xs text-[color:var(--text-muted)]" dir="ltr">+{contact.number}</span>
                    </span>
                  </button>
                  <Link href={chatHref(locale, contact.id)} className={linkButton} aria-label={tr(`Message ${contact.name}`, `مراسلة ${contact.name}`)}>
                    <FiMessageSquare className="size-3.5" aria-hidden="true" />
                    {tr('Message', 'مراسلة')}
                  </Link>
                </Card>
              </li>
            ))}
          </ul>
          {visible.length > limit ? (
            <div className="flex justify-center">
              <Button onClick={() => setLimit((value) => value + PAGE * 2)}>{tr(`Show more (${visible.length - limit} left)`, `عرض المزيد (${visible.length - limit} متبقية)`)}</Button>
            </div>
          ) : null}
        </>
      )}

      {openContact ? <ContactDetails contact={openContact} onClose={() => setOpenContact(null)} onChanged={contacts.reload} /> : null}
      {checking ? <CheckNumbersModal onClose={() => setChecking(false)} /> : null}
    </div>
  );
}

export default function ContactsView() {
  return (
    <SessionGate>
      <Contacts />
    </SessionGate>
  );
}
