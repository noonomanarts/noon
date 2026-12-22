'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiAlertCircle,
  FiArchive,
  FiArrowLeft,
  FiBarChart2,
  FiCheck,
  FiClock,
  FiCopy,
  FiCornerUpLeft,
  FiCornerUpRight,
  FiDownload,
  FiEdit2,
  FiFile,
  FiInbox,
  FiMapPin,
  FiMessageSquare,
  FiPaperclip,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiStar,
  FiTrash2,
  FiUser,
  FiX,
} from 'react-icons/fi';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import { chatIdToNumber, isGroupId, type WaChat, type WaMessage, type WaOutgoingMessage } from '@/lib/whatsapp/adminTypes';
import { errorMessage, useWaData, useWaHub } from '@/components/admin/whatsapp/hub';
import {
  ActionMenu,
  Avatar,
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  IconButton,
  LoadingBlock,
  MAX_UPLOAD_BYTES,
  Modal,
  SessionGate,
  SkeletonRows,
  Toggle,
  cx,
  formatBytes,
  formatClock,
  formatDayLabel,
  formatListTime,
  inputClass,
  readFileAsBase64,
  sameDay,
  type MenuItem,
  type PickedFile,
} from '@/components/admin/whatsapp/ui';

const CHATS_POLL_MS = 15_000;
const MESSAGES_POLL_MS = 5_000;
const PAGE_SIZE = 50;
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

type ChatFilter = 'all' | 'unread' | 'groups';
type ComposerMode = { kind: 'reply'; message: WaMessage } | { kind: 'edit'; message: WaMessage } | null;
type ExtraDialog = 'location' | 'contact' | 'poll' | null;

function snippetOf(chat: WaChat, tr: (en: string, ar: string) => string): string {
  const last = chat.lastMessage;
  if (!last) return '';
  const text = last.body.trim() || (last.hasMedia ? tr('Attachment', 'مرفق') : '');
  return last.fromMe ? `${tr('You', 'أنت')}: ${text}` : text;
}

function AckMark({ ack }: { ack: number | null }) {
  if (ack === null) return null;
  if (ack < 0) return <FiAlertCircle className="size-3.5 text-rose-500" aria-label="Failed" />;
  if (ack === 0) return <FiClock className="size-3 opacity-70" aria-label="Pending" />;
  const read = ack >= 3;
  return (
    <span className={cx('inline-flex items-center', read ? 'text-sky-500' : 'opacity-70')} aria-label={read ? 'Read' : ack === 2 ? 'Delivered' : 'Sent'}>
      <FiCheck className="size-3.5" />
      {ack >= 2 ? <FiCheck className="-ms-2 size-3.5" /> : null}
    </span>
  );
}

// -----------------------------------------------------------------------------
// Chat list
// -----------------------------------------------------------------------------

function ChatList({
  chats,
  loading,
  error,
  selectedId,
  onSelect,
  onReload,
  onNewChat,
}: {
  chats: WaChat[] | null;
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  onSelect: (chat: WaChat) => void;
  onReload: () => void;
  onNewChat: () => void;
}) {
  const { tr, locale } = useWaHub();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (chats ?? []).filter((chat) => {
      if (filter === 'unread' && chat.unreadCount === 0) return false;
      if (filter === 'groups' && !chat.isGroup) return false;
      if (!term) return true;
      return chat.name.toLowerCase().includes(term) || chat.id.includes(term) || (chat.lastMessage?.body ?? '').toLowerCase().includes(term);
    });
  }, [chats, search, filter]);

  const unreadTotal = (chats ?? []).filter((chat) => chat.unreadCount > 0).length;
  const filters: Array<{ value: ChatFilter; label: string }> = [
    { value: 'all', label: tr('All', 'الكل') },
    { value: 'unread', label: unreadTotal > 0 ? `${tr('Unread', 'غير مقروءة')} · ${unreadTotal}` : tr('Unread', 'غير مقروءة') },
    { value: 'groups', label: tr('Groups', 'المجموعات') },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2.5 border-b border-[color:var(--border)] p-3">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <FiSearch className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[color:var(--text-subtle)]" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tr('Search chats', 'ابحث في المحادثات')}
              aria-label={tr('Search chats', 'ابحث في المحادثات')}
              className={cx(inputClass, 'ps-9')}
            />
          </div>
          <IconButton label={tr('New chat', 'محادثة جديدة')} onClick={onNewChat}>
            <FiPlus className="size-5" />
          </IconButton>
          <IconButton label={tr('Refresh', 'تحديث')} onClick={onReload}>
            <FiRefreshCw className={cx('size-4', loading && 'animate-spin')} />
          </IconButton>
        </div>
        <div className="flex gap-1.5">
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={filter === item.value}
              onClick={() => setFilter(item.value)}
              className={cx(
                'rounded-full px-3 py-1 text-xs font-semibold transition',
                filter === item.value
                  ? 'bg-[color:var(--primary)] text-[color:var(--primary-foreground)]'
                  : 'bg-[color:var(--muted)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && !chats ? (
          <div className="p-3">
            <ErrorNote message={error} onRetry={onReload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
          </div>
        ) : chats === null ? (
          <SkeletonRows count={8} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<FiInbox />}
            title={chats.length === 0 ? tr('No chats yet', 'لا توجد محادثات بعد') : tr('Nothing matches', 'لا توجد نتائج')}
            description={
              chats.length === 0
                ? tr('Chats appear here once this session has sent or received messages.', 'تظهر المحادثات هنا بعد إرسال أو استقبال رسائل في هذه الجلسة.')
                : undefined
            }
          />
        ) : (
          <ul className="p-1.5">
            {visible.map((chat) => {
              const active = chat.id === selectedId;
              return (
                <li key={chat.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(chat)}
                    aria-current={active ? 'true' : undefined}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-start outline-none transition',
                      'focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]',
                      active ? 'bg-[color:var(--muted)]' : 'hover:bg-[color:var(--muted)]/60'
                    )}
                  >
                    <Avatar name={chat.name} src={chat.picture} size={44} group={chat.isGroup} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cx('truncate text-sm text-[color:var(--text)]', chat.unreadCount > 0 ? 'font-bold' : 'font-semibold')}>{chat.name}</span>
                        <span className={cx('shrink-0 text-[11px]', chat.unreadCount > 0 ? 'font-semibold text-[color:var(--primary)]' : 'text-[color:var(--text-subtle)]')}>
                          {formatListTime(chat.lastMessage?.timestamp ?? 0, locale)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className={cx('truncate text-xs', chat.unreadCount > 0 ? 'text-[color:var(--text)]' : 'text-[color:var(--text-muted)]')} dir="auto">
                          {snippetOf(chat, tr) || '\u00a0'}
                        </span>
                        {chat.unreadCount > 0 ? (
                          <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-[color:var(--primary)] px-1.5 text-[11px] font-bold leading-5 text-[color:var(--primary-foreground)]">
                            {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Message bubble
// -----------------------------------------------------------------------------

function MediaBlock({ message }: { message: WaMessage }) {
  const { tr } = useWaHub();
  const media = message.media;
  if (!media) {
    return message.hasMedia ? (
      <p className="flex items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2 text-xs text-[color:var(--text-muted)] dark:bg-white/5">
        <FiFile className="size-4 shrink-0" aria-hidden="true" />
        {tr('Attachment (not stored on the server)', 'مرفق (غير محفوظ على الخادم)')}
      </p>
    ) : null;
  }
  if (!media.url) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-black/5 px-2.5 py-2 text-xs text-[color:var(--text-muted)] dark:bg-white/5">
        <FiFile className="size-4 shrink-0" aria-hidden="true" />
        {media.filename ?? media.mimetype}
      </p>
    );
  }
  if (media.mimetype.startsWith('image/')) {
    return (
      <a href={media.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg">
        {/* eslint-disable-next-line @next/next/no-img-element -- served by the authenticated media proxy */}
        <img src={media.url} alt={media.filename ?? tr('Image', 'صورة')} loading="lazy" className="max-h-72 w-auto max-w-full rounded-lg object-contain" />
      </a>
    );
  }
  if (media.mimetype.startsWith('video/')) {
    return <video src={media.url} controls preload="metadata" className="max-h-72 max-w-full rounded-lg" />;
  }
  if (media.mimetype.startsWith('audio/')) {
    return <audio src={media.url} controls preload="none" className="w-64 max-w-full" />;
  }
  return (
    <a
      href={media.url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2.5 rounded-lg bg-black/5 px-3 py-2.5 text-sm font-medium text-[color:var(--text)] hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
    >
      <FiDownload className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate" dir="ltr">
        {media.filename ?? media.mimetype}
      </span>
    </a>
  );
}

function MessageBubble({
  message,
  showAuthor,
  menuSide,
  onReply,
  onEdit,
  onReact,
  onStar,
  onForward,
  onDelete,
}: {
  message: WaMessage;
  showAuthor: boolean;
  menuSide: 'top' | 'bottom';
  onReply: () => void;
  onEdit: () => void;
  onReact: (emoji: string) => void;
  onStar: () => void;
  onForward: () => void;
  onDelete: () => void;
}) {
  const { tr, locale } = useWaHub();
  const { toast } = useAppFeedback();
  const mine = message.fromMe;
  const revoked = message.kind === 'revoked';
  const canEdit = mine && !message.hasMedia && message.kind === 'chat' && Boolean(message.body);

  const items: MenuItem[] = [
    { label: tr('Reply', 'رد'), icon: <FiCornerUpLeft />, onSelect: onReply },
    ...(message.body
      ? [{
          label: tr('Copy text', 'نسخ النص'),
          icon: <FiCopy />,
          onSelect: () => void navigator.clipboard.writeText(message.body).then(() => toast({ tone: 'success', message: tr('Copied.', 'تم النسخ.') })),
        }]
      : []),
    { label: tr('Forward', 'إعادة توجيه'), icon: <FiCornerUpRight />, onSelect: onForward },
    { label: tr('Star', 'تمييز بنجمة'), icon: <FiStar />, onSelect: onStar },
    ...(canEdit ? [{ label: tr('Edit', 'تعديل'), icon: <FiEdit2 />, onSelect: onEdit }] : []),
    { label: mine ? tr('Delete for everyone', 'حذف لدى الجميع') : tr('Delete', 'حذف'), icon: <FiTrash2 />, onSelect: onDelete, tone: 'danger' },
  ];

  return (
    <div className={cx('group flex items-end gap-1', mine ? 'flex-row-reverse' : 'flex-row')}>
      <div
        className={cx(
          'max-w-[min(34rem,82%)] space-y-1.5 rounded-2xl px-3 py-2 text-sm shadow-sm',
          mine
            ? 'rounded-ee-md bg-teal-100 text-teal-950 dark:bg-teal-900/50 dark:text-teal-50'
            : 'rounded-es-md border border-[color:var(--border)] bg-[color:var(--surface)] text-[color:var(--text)]'
        )}
      >
        {showAuthor ? (
          <p className="text-xs font-semibold text-[color:var(--primary)]" dir="auto">
            {message.authorName || `+${chatIdToNumber(message.author)}`}
          </p>
        ) : null}
        {message.replyTo ? (
          <p className="line-clamp-2 rounded-lg bg-black/5 px-2.5 py-1.5 text-xs text-[color:var(--text-muted)] dark:bg-white/10" dir="auto">
            {message.replyTo.body || tr('Attachment', 'مرفق')}
          </p>
        ) : null}
        {revoked ? (
          <p className="italic text-[color:var(--text-muted)]">{tr('This message was deleted', 'تم حذف هذه الرسالة')}</p>
        ) : (
          <>
            <MediaBlock message={message} />
            {message.kind === 'location' ? (
              <p className="flex items-center gap-1.5 font-medium">
                <FiMapPin className="size-4 shrink-0" aria-hidden="true" />
                <span dir="auto">{message.body}</span>
              </p>
            ) : message.kind === 'vcard' ? (
              <p className="flex items-center gap-1.5 font-medium">
                <FiUser className="size-4 shrink-0" aria-hidden="true" />
                <span dir="auto">{message.body || tr('Contact card', 'بطاقة جهة اتصال')}</span>
              </p>
            ) : message.body ? (
              <p className="whitespace-pre-wrap break-words leading-6 [overflow-wrap:anywhere]" dir="auto">
                {message.body}
              </p>
            ) : null}
          </>
        )}
        <p className={cx('flex items-center justify-end gap-1 text-[11px]', mine ? 'text-teal-900/70 dark:text-teal-100/70' : 'text-[color:var(--text-subtle)]')}>
          <span dir="ltr">{formatClock(message.timestamp, locale)}</span>
          {mine ? <AckMark ack={message.ack} /> : null}
        </p>
      </div>
      {revoked ? null : (
        <div className="opacity-60 transition focus-within:opacity-100 group-hover:opacity-100 sm:opacity-0">
          <ActionMenu
            label={tr('Message actions', 'إجراءات الرسالة')}
            items={items}
            side={menuSide}
            align={mine ? 'end' : 'start'}
            buttonClassName="size-8"
            header={(close) => (
              <div className="mb-1 flex justify-between gap-0.5 border-b border-[color:var(--border)] px-1 pb-1">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`${tr('React with', 'تفاعل بـ')} ${emoji}`}
                    onClick={() => {
                      close();
                      onReact(emoji);
                    }}
                    className="rounded-lg p-1.5 text-lg leading-none transition hover:bg-[color:var(--muted)]"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          />
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Composer extras
// -----------------------------------------------------------------------------

function LocationDialog({ onClose, onSend }: { onClose: () => void; onSend: (message: WaOutgoingMessage) => void }) {
  const { tr } = useWaHub();
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [title, setTitle] = useState('');
  const lat = Number(latitude);
  const lng = Number(longitude);
  const valid = latitude.trim() !== '' && longitude.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('Send location', 'إرسال موقع')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSend({ type: 'location', latitude: lat, longitude: lng, title: title.trim() || undefined })}>
            {tr('Send', 'إرسال')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={tr('Latitude', 'خط العرض')}>
            <input value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="23.5880" inputMode="decimal" dir="ltr" className={inputClass} />
          </Field>
          <Field label={tr('Longitude', 'خط الطول')}>
            <input value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="58.3829" inputMode="decimal" dir="ltr" className={inputClass} />
          </Field>
        </div>
        <Field label={tr('Place name (optional)', 'اسم المكان (اختياري)')}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} />
        </Field>
      </div>
    </Modal>
  );
}

function ContactDialog({ onClose, onSend }: { onClose: () => void; onSend: (message: WaOutgoingMessage) => void }) {
  const { tr } = useWaHub();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const valid = name.trim().length > 0 && phone.replace(/\D/g, '').length >= 8;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('Send contact card', 'إرسال بطاقة جهة اتصال')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSend({ type: 'contact', contacts: [{ name: name.trim(), phone: phone.trim() }] })}>
            {tr('Send', 'إرسال')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={tr('Name', 'الاسم')}>
          <input value={name} onChange={(event) => setName(event.target.value)} className={inputClass} autoFocus />
        </Field>
        <Field label={tr('Phone with country code', 'الهاتف مع رمز الدولة')}>
          <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+96890000000" inputMode="tel" dir="ltr" className={inputClass} />
        </Field>
      </div>
    </Modal>
  );
}

function PollDialog({ onClose, onSend }: { onClose: () => void; onSend: (message: WaOutgoingMessage) => void }) {
  const { tr } = useWaHub();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const filled = options.map((option) => option.trim()).filter(Boolean);
  const valid = question.trim().length > 0 && filled.length >= 2;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('Create poll', 'إنشاء استطلاع')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" disabled={!valid} onClick={() => onSend({ type: 'poll', name: question.trim(), options: filled, multipleAnswers: multiple })}>
            {tr('Send poll', 'إرسال الاستطلاع')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={tr('Question', 'السؤال')}>
          <input value={question} onChange={(event) => setQuestion(event.target.value)} className={inputClass} autoFocus />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium text-[color:var(--text)]">{tr('Options', 'الخيارات')}</legend>
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                value={option}
                onChange={(event) => setOptions(options.map((item, i) => (i === index ? event.target.value : item)))}
                placeholder={`${tr('Option', 'خيار')} ${index + 1}`}
                aria-label={`${tr('Option', 'خيار')} ${index + 1}`}
                className={inputClass}
              />
              {options.length > 2 ? (
                <IconButton label={tr('Remove option', 'إزالة الخيار')} onClick={() => setOptions(options.filter((_, i) => i !== index))}>
                  <FiX className="size-4" />
                </IconButton>
              ) : null}
            </div>
          ))}
          {options.length < 12 ? (
            <Button size="sm" icon={<FiPlus className="size-3.5" />} onClick={() => setOptions([...options, ''])}>
              {tr('Add option', 'إضافة خيار')}
            </Button>
          ) : null}
        </fieldset>
        <Toggle checked={multiple} onChange={setMultiple} label={tr('Allow several answers', 'السماح بعدة إجابات')} />
      </div>
    </Modal>
  );
}

function NewChatDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (chatId: string, name: string) => void }) {
  const { tr, call } = useWaHub();
  const [phone, setPhone] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = phone.replace(/\D/g, '').length >= 8;

  const submit = async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await call<{ phone: string; numberExists: boolean; chatId: string }>('contacts.check', { phone });
      if (!result.numberExists) {
        setError(tr('This number is not on WhatsApp.', 'هذا الرقم غير مسجل في واتساب.'));
        return;
      }
      onOpen(result.chatId, `+${result.phone}`);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={tr('New chat', 'محادثة جديدة')}
      description={tr('The number is checked on WhatsApp before the chat opens.', 'يتم التحقق من الرقم في واتساب قبل فتح المحادثة.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={checking} disabled={!valid} onClick={() => void submit()}>
            {tr('Open chat', 'فتح المحادثة')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field label={tr('Phone with country code', 'الهاتف مع رمز الدولة')} hint={tr('8-digit numbers are treated as Omani (+968).', 'الأرقام المكونة من 8 خانات تُعامل كأرقام عُمانية (+968).')}>
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="96890000000"
            inputMode="tel"
            dir="ltr"
            autoFocus
            className={inputClass}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && valid) void submit();
            }}
          />
        </Field>
      </div>
    </Modal>
  );
}

function ForwardDialog({ chats, onClose, onPick }: { chats: WaChat[]; onClose: () => void; onPick: (chat: WaChat) => void }) {
  const { tr } = useWaHub();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const visible = chats.filter((chat) => !term || chat.name.toLowerCase().includes(term) || chat.id.includes(term)).slice(0, 60);

  return (
    <Modal open onClose={onClose} size="sm" title={tr('Forward to…', 'إعادة توجيه إلى…')}>
      <div className="space-y-3">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr('Search chats', 'ابحث في المحادثات')} aria-label={tr('Search chats', 'ابحث في المحادثات')} className={inputClass} autoFocus />
        {visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-[color:var(--text-muted)]">{tr('Nothing matches', 'لا توجد نتائج')}</p>
        ) : (
          <ul className="max-h-80 space-y-0.5 overflow-y-auto">
            {visible.map((chat) => (
              <li key={chat.id}>
                <button type="button" onClick={() => onPick(chat)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-[color:var(--muted)]">
                  <Avatar name={chat.name} src={chat.picture} size={36} group={chat.isGroup} />
                  <span className="min-w-0 truncate text-sm font-medium text-[color:var(--text)]">{chat.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Thread
// -----------------------------------------------------------------------------

function Thread({
  chat,
  chats,
  onBack,
  onChatsChanged,
  onChatRemoved,
}: {
  chat: WaChat;
  chats: WaChat[];
  onBack: () => void;
  onChatsChanged: () => void;
  onChatRemoved: () => void;
}) {
  const { tr, locale, call, session } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const messages = useWaData(`messages:${session}:${chat.id}`, () => call<WaMessage[]>('chats.messages', { chatId: chat.id, limit }), MESSAGES_POLL_MS);

  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<PickedFile | null>(null);
  const [mode, setMode] = useState<ComposerMode>(null);
  const [sending, setSending] = useState(false);
  const [extra, setExtra] = useState<ExtraDialog>(null);
  const [forwarding, setForwarding] = useState<WaMessage | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);

  const list = messages.data;
  const lastId = list && list.length > 0 ? list[list.length - 1].id : null;

  useEffect(() => {
    const node = scrollRef.current;
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight;
  }, [lastId]);

  const fail = (error: unknown) => toast({ tone: 'error', title: tr('WhatsApp refused the action', 'رفض واتساب الإجراء'), message: errorMessage(error), durationMs: 7000 });

  const deliver = async (message: WaOutgoingMessage) => {
    setSending(true);
    try {
      await call('messages.send', { chatId: chat.id, message: mode?.kind === 'reply' ? { ...message, replyTo: mode.message.id } : message });
      stickToBottom.current = true;
      setText('');
      setAttachment(null);
      setMode(null);
      setExtra(null);
      messages.reload();
      onChatsChanged();
    } catch (error) {
      fail(error);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const submit = async () => {
    const body = text.trim();
    if (sending) return;
    if (mode?.kind === 'edit') {
      if (!body) return;
      setSending(true);
      try {
        await call('messages.edit', { chatId: chat.id, messageId: mode.message.id, text: body });
        setText('');
        setMode(null);
        messages.reload();
      } catch (error) {
        fail(error);
      } finally {
        setSending(false);
      }
      return;
    }
    if (attachment) {
      const file = { data: attachment.data, mimetype: attachment.mimetype, filename: attachment.filename };
      const type = attachment.mimetype.startsWith('image/') ? 'image' : attachment.mimetype.startsWith('video/') ? 'video' : 'file';
      await deliver({ type, file, caption: body || undefined });
      return;
    }
    if (body) await deliver({ type: 'text', text: body });
  };

  const pickFile = async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      toast({ tone: 'error', message: tr('Files up to 16 MB can be sent.', 'يمكن إرسال ملفات حتى 16 ميغابايت.') });
      return;
    }
    try {
      setAttachment(await readFileAsBase64(file));
      inputRef.current?.focus();
    } catch (error) {
      fail(error);
    }
  };

  const messageAction = async (action: string, params: Record<string, unknown>, done?: string) => {
    try {
      await call(action, { chatId: chat.id, ...params });
      if (done) toast({ tone: 'success', message: done });
      messages.reload();
    } catch (error) {
      fail(error);
    }
  };

  const removeMessage = async (message: WaMessage) => {
    const ok = await confirm({
      title: tr('Delete this message?', 'حذف هذه الرسالة؟'),
      message: message.fromMe
        ? tr('It is removed for everyone in the chat.', 'تُحذف لدى جميع من في المحادثة.')
        : tr('It is removed from this WhatsApp account.', 'تُحذف من حساب واتساب هذا.'),
      confirmLabel: tr('Delete', 'حذف'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (ok) await messageAction('messages.delete', { messageId: message.id }, tr('Message deleted.', 'تم حذف الرسالة.'));
  };

  const chatAction = async (action: string, done: string, removes = false) => {
    try {
      await call(action, { chatId: chat.id });
      toast({ tone: 'success', message: done });
      if (removes) onChatRemoved();
      else {
        messages.reload();
        onChatsChanged();
      }
    } catch (error) {
      fail(error);
    }
  };

  const confirmChatAction = async (action: 'chats.clear' | 'chats.delete') => {
    const ok = await confirm({
      title: action === 'chats.delete' ? tr(`Delete the chat with ${chat.name}?`, `حذف المحادثة مع ${chat.name}؟`) : tr(`Clear all messages with ${chat.name}?`, `مسح كل الرسائل مع ${chat.name}؟`),
      message: tr('This only affects this WhatsApp account and cannot be undone.', 'يؤثر ذلك على حساب واتساب هذا فقط ولا يمكن التراجع عنه.'),
      confirmLabel: action === 'chats.delete' ? tr('Delete chat', 'حذف المحادثة') : tr('Clear messages', 'مسح الرسائل'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (!ok) return;
    await chatAction(action, action === 'chats.delete' ? tr('Chat deleted.', 'تم حذف المحادثة.') : tr('Messages cleared.', 'تم مسح الرسائل.'), action === 'chats.delete');
  };

  const headerMenu: MenuItem[] = [
    { label: tr('Mark as unread', 'تعليم كغير مقروءة'), icon: <FiMessageSquare />, onSelect: () => void chatAction('chats.markUnread', tr('Marked as unread.', 'تم التعليم كغير مقروءة.')) },
    chat.archived
      ? { label: tr('Unarchive', 'إلغاء الأرشفة'), icon: <FiArchive />, onSelect: () => void chatAction('chats.unarchive', tr('Chat unarchived.', 'تم إلغاء أرشفة المحادثة.')) }
      : { label: tr('Archive', 'أرشفة'), icon: <FiArchive />, onSelect: () => void chatAction('chats.archive', tr('Chat archived.', 'تمت أرشفة المحادثة.')) },
    { label: tr('Clear messages', 'مسح الرسائل'), icon: <FiTrash2 />, onSelect: () => void confirmChatAction('chats.clear'), tone: 'danger' },
    { label: tr('Delete chat', 'حذف المحادثة'), icon: <FiTrash2 />, onSelect: () => void confirmChatAction('chats.delete'), tone: 'danger' },
  ];

  const extraItems: MenuItem[] = [
    { label: tr('Location', 'موقع'), icon: <FiMapPin />, onSelect: () => setExtra('location') },
    { label: tr('Contact card', 'بطاقة جهة اتصال'), icon: <FiUser />, onSelect: () => setExtra('contact') },
    { label: tr('Poll', 'استطلاع'), icon: <FiBarChart2 />, onSelect: () => setExtra('poll') },
  ];

  const canSend = !sending && (mode?.kind === 'edit' ? text.trim().length > 0 : text.trim().length > 0 || attachment !== null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-3 border-b border-[color:var(--border)] px-3 py-2.5">
        <IconButton label={tr('Back to chats', 'العودة للمحادثات')} onClick={onBack} className="lg:hidden">
          <FiArrowLeft className="size-5 rtl:rotate-180" />
        </IconButton>
        <Avatar name={chat.name} src={chat.picture} size={40} group={chat.isGroup} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[color:var(--text)]">{chat.name}</p>
          <p className="truncate text-xs text-[color:var(--text-muted)]" dir="ltr">
            {chat.isGroup ? tr('Group', 'مجموعة') : `+${chatIdToNumber(chat.id)}`}
          </p>
        </div>
        <IconButton label={tr('Refresh messages', 'تحديث الرسائل')} onClick={messages.reload}>
          <FiRefreshCw className={cx('size-4', (messages.loading || messages.refreshing) && 'animate-spin')} />
        </IconButton>
        <ActionMenu label={tr('Chat actions', 'إجراءات المحادثة')} items={headerMenu} />
      </header>

      <div
        ref={scrollRef}
        onScroll={(event) => {
          const node = event.currentTarget;
          stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
        }}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-[color:var(--muted)]/50 px-3 py-4 sm:px-5"
      >
        {messages.error && !list ? (
          <ErrorNote message={messages.error} onRetry={messages.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
        ) : list === null ? (
          <LoadingBlock label={tr('Loading messages…', 'جارٍ تحميل الرسائل…')} />
        ) : list.length === 0 ? (
          <EmptyState icon={<FiMessageSquare />} title={tr('No messages yet', 'لا توجد رسائل بعد')} description={tr('Write the first message below.', 'اكتب أول رسالة في الأسفل.')} />
        ) : (
          <>
            {list.length >= limit ? (
              <div className="flex justify-center pb-2">
                <Button
                  size="sm"
                  loading={messages.refreshing}
                  onClick={() => {
                    stickToBottom.current = false;
                    setLimit((value) => Math.min(200, value + PAGE_SIZE));
                    messages.reload();
                  }}
                  disabled={limit >= 200}
                >
                  {limit >= 200 ? tr('Showing the latest 200 messages', 'تُعرض آخر 200 رسالة') : tr('Load earlier messages', 'تحميل رسائل أقدم')}
                </Button>
              </div>
            ) : null}
            {list.map((message, index) => {
              const previous = index > 0 ? list[index - 1] : null;
              const newDay = !previous || !sameDay(previous.timestamp, message.timestamp);
              return (
                <div key={message.id} className="space-y-2">
                  {newDay ? (
                    <div className="flex justify-center py-1">
                      <span className="rounded-full bg-[color:var(--surface)] px-3 py-1 text-[11px] font-semibold text-[color:var(--text-muted)] shadow-sm ring-1 ring-[color:var(--border)]">
                        {formatDayLabel(message.timestamp, locale)}
                      </span>
                    </div>
                  ) : null}
                  <MessageBubble
                    message={message}
                    showAuthor={chat.isGroup && !message.fromMe && (newDay || previous?.author !== message.author || previous?.fromMe === true)}
                    menuSide={index < 4 ? 'bottom' : 'top'}
                    onReply={() => {
                      setMode({ kind: 'reply', message });
                      inputRef.current?.focus();
                    }}
                    onEdit={() => {
                      setMode({ kind: 'edit', message });
                      setAttachment(null);
                      setText(message.body);
                      inputRef.current?.focus();
                    }}
                    onReact={(emoji) => void messageAction('messages.react', { messageId: message.id, reaction: emoji }, tr('Reaction sent.', 'تم إرسال التفاعل.'))}
                    onStar={() => void messageAction('messages.star', { messageId: message.id, star: true }, tr('Message starred.', 'تم تمييز الرسالة.'))}
                    onForward={() => setForwarding(message)}
                    onDelete={() => void removeMessage(message)}
                  />
                </div>
              );
            })}
          </>
        )}
      </div>

      <footer className="border-t border-[color:var(--border)] bg-[color:var(--surface)] p-2.5">
        {mode ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl bg-[color:var(--muted)] px-3 py-2">
            {mode.kind === 'reply' ? <FiCornerUpLeft className="size-4 shrink-0 text-[color:var(--primary)]" aria-hidden="true" /> : <FiEdit2 className="size-4 shrink-0 text-[color:var(--primary)]" aria-hidden="true" />}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[color:var(--primary)]">{mode.kind === 'reply' ? tr('Replying to', 'رد على') : tr('Editing message', 'تعديل الرسالة')}</p>
              <p className="truncate text-xs text-[color:var(--text-muted)]" dir="auto">
                {mode.message.body || tr('Attachment', 'مرفق')}
              </p>
            </div>
            <IconButton
              label={tr('Cancel', 'إلغاء')}
              className="size-7"
              onClick={() => {
                if (mode.kind === 'edit') setText('');
                setMode(null);
              }}
            >
              <FiX className="size-4" />
            </IconButton>
          </div>
        ) : null}
        {attachment ? (
          <div className="mb-2 flex items-center gap-2.5 rounded-xl bg-[color:var(--muted)] px-3 py-2">
            <FiPaperclip className="size-4 shrink-0 text-[color:var(--text-muted)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[color:var(--text)]" dir="ltr">{attachment.filename}</p>
              <p className="text-xs text-[color:var(--text-muted)]">
                {formatBytes(attachment.size)} · {tr('your text is sent as the caption', 'يُرسل النص كتعليق على الملف')}
              </p>
            </div>
            <IconButton label={tr('Remove attachment', 'إزالة المرفق')} className="size-7" onClick={() => setAttachment(null)}>
              <FiX className="size-4" />
            </IconButton>
          </div>
        ) : null}
        <div className="flex items-end gap-1.5">
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void pickFile(file);
            }}
          />
          <IconButton label={tr('Attach a file', 'إرفاق ملف')} disabled={mode?.kind === 'edit'} onClick={() => fileRef.current?.click()}>
            <FiPaperclip className="size-5" />
          </IconButton>
          <ActionMenu label={tr('More to send', 'خيارات إرسال أخرى')} items={mode?.kind === 'edit' ? [] : extraItems} side="top" align="start" icon={<FiPlus className="size-5" />} />
          <textarea
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={Math.min(5, Math.max(1, text.split('\n').length))}
            placeholder={attachment ? tr('Add a caption…', 'أضف تعليقاً…') : tr('Write a message…', 'اكتب رسالة…')}
            aria-label={tr('Message', 'الرسالة')}
            dir="auto"
            className={cx(inputClass, 'min-h-10 flex-1 resize-none')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (canSend) void submit();
              }
            }}
          />
          <Button variant="primary" loading={sending} disabled={!canSend} onClick={() => void submit()} className="size-10 px-0" aria-label={tr('Send', 'إرسال')}>
            {sending ? null : <FiSend className="size-4 rtl:-scale-x-100" aria-hidden="true" />}
          </Button>
        </div>
        <p className="mt-1.5 hidden px-1 text-[11px] text-[color:var(--text-subtle)] sm:block">
          {tr('Enter to send · Shift + Enter for a new line', 'Enter للإرسال · Shift + Enter لسطر جديد')}
        </p>
      </footer>

      {extra === 'location' ? <LocationDialog onClose={() => setExtra(null)} onSend={(message) => void deliver(message)} /> : null}
      {extra === 'contact' ? <ContactDialog onClose={() => setExtra(null)} onSend={(message) => void deliver(message)} /> : null}
      {extra === 'poll' ? <PollDialog onClose={() => setExtra(null)} onSend={(message) => void deliver(message)} /> : null}
      {forwarding ? (
        <ForwardDialog
          chats={chats}
          onClose={() => setForwarding(null)}
          onPick={(target) => {
            const message = forwarding;
            setForwarding(null);
            void (async () => {
              try {
                await call('messages.forward', { toChatId: target.id, messageId: message.id });
                toast({ tone: 'success', message: tr(`Forwarded to ${target.name}.`, `تمت إعادة التوجيه إلى ${target.name}.`) });
                onChatsChanged();
              } catch (error) {
                fail(error);
              }
            })();
          }}
        />
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Page
// -----------------------------------------------------------------------------

function Inbox({ initialChatId }: { initialChatId: string | null }) {
  const { tr, call, session } = useWaHub();
  const chats = useWaData(`chats:${session}`, () => call<WaChat[]>('chats.list', { limit: 200 }), CHATS_POLL_MS);
  const [selected, setSelected] = useState<{ session: string; id: string; name: string } | null>(
    initialChatId ? { session, id: initialChatId, name: `+${chatIdToNumber(initialChatId)}` } : null
  );
  const [newChat, setNewChat] = useState(false);

  // A chat belongs to one session: switching sessions closes it.
  const selectedId = selected && selected.session === session ? selected.id : null;
  const activeChat: WaChat | null = useMemo(() => {
    if (!selectedId || !selected) return null;
    return (
      chats.data?.find((chat) => chat.id === selectedId) ?? {
        id: selectedId,
        name: selected.name,
        picture: null,
        isGroup: isGroupId(selectedId),
        unreadCount: 0,
        archived: false,
        lastMessage: null,
      }
    );
  }, [chats.data, selected, selectedId]);

  const openChat = (chat: WaChat) => {
    setSelected({ session, id: chat.id, name: chat.name });
    if (chat.unreadCount > 0) {
      chats.mutate((current) => current?.map((item) => (item.id === chat.id ? { ...item, unreadCount: 0 } : item)) ?? null);
      void call('chats.markRead', { chatId: chat.id }).catch(() => undefined);
    }
  };

  return (
    <Card className="overflow-hidden">
      <div className="grid h-[calc(100dvh-21rem)] min-h-[26rem] lg:h-[calc(100dvh-17.5rem)] lg:min-h-[32rem] lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        <div className={cx('min-h-0 border-[color:var(--border)] lg:border-e', activeChat ? 'hidden lg:block' : 'block')}>
          <ChatList
            chats={chats.data}
            loading={chats.loading || chats.refreshing}
            error={chats.error}
            selectedId={selectedId}
            onSelect={openChat}
            onReload={chats.reload}
            onNewChat={() => setNewChat(true)}
          />
        </div>
        <div className={cx('min-h-0', activeChat ? 'block' : 'hidden lg:block')}>
          {activeChat ? (
            <Thread
              key={`${session}:${activeChat.id}`}
              chat={activeChat}
              chats={chats.data ?? []}
              onBack={() => setSelected(null)}
              onChatsChanged={chats.reload}
              onChatRemoved={() => {
                setSelected(null);
                chats.reload();
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={<FiMessageSquare />}
                title={tr('Pick a chat', 'اختر محادثة')}
                description={tr('Choose a conversation on the side, or start a new one with any WhatsApp number.', 'اختر محادثة من القائمة، أو ابدأ محادثة جديدة مع أي رقم واتساب.')}
                action={
                  <Button variant="primary" icon={<FiPlus className="size-4" />} onClick={() => setNewChat(true)}>
                    {tr('New chat', 'محادثة جديدة')}
                  </Button>
                }
              />
            </div>
          )}
        </div>
      </div>
      {newChat ? (
        <NewChatDialog
          onClose={() => setNewChat(false)}
          onOpen={(chatId, name) => {
            setNewChat(false);
            setSelected({ session, id: chatId, name });
          }}
        />
      ) : null}
    </Card>
  );
}

export default function InboxView({ initialChatId }: { initialChatId: string | null }) {
  return (
    <SessionGate>
      <Inbox initialChatId={initialChatId} />
    </SessionGate>
  );
}
