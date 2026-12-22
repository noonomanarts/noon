'use client';

import { useRef, useState } from 'react';
import { FiEdit2, FiImage, FiPlus, FiRadio, FiSend, FiTag, FiTerminal, FiTrash2, FiWifi, FiX } from 'react-icons/fi';
import { AnimatedTabPanel, AnimatedTabs } from '@/components/ui/AnimatedTabs';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import type { WaChannel, WaLabel, WaRawResponse } from '@/lib/whatsapp/adminTypes';
import { errorMessage, useWaData, useWaHub } from '@/components/admin/whatsapp/hub';
import {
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
  Pill,
  SessionGate,
  cx,
  formatBytes,
  inputClass,
  readFileAsBase64,
  type PickedFile,
} from '@/components/admin/whatsapp/ui';

type ToolTab = 'status' | 'labels' | 'channels' | 'presence' | 'console';

// -----------------------------------------------------------------------------
// Status (stories)
// -----------------------------------------------------------------------------

const STATUS_COLORS = ['#128C7E', '#075E54', '#1F2937', '#7B3F8D', '#B45309', '#BE123C', '#1D4ED8'];

function StatusTool() {
  const { tr, call } = useWaHub();
  const { toast } = useAppFeedback();
  const [kind, setKind] = useState<'text' | 'media'>('text');
  const [text, setText] = useState('');
  const [color, setColor] = useState(STATUS_COLORS[0]);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const publish = async () => {
    setSending(true);
    setError(null);
    try {
      if (kind === 'text') {
        await call('status.sendText', { text: text.trim(), backgroundColor: color, font: 0 });
        setText('');
      } else if (file) {
        const mediaKind = file.mimetype.startsWith('video/') ? 'video' : file.mimetype.startsWith('audio/') ? 'voice' : 'image';
        await call('status.sendMedia', { kind: mediaKind, file: { data: file.data, mimetype: file.mimetype, filename: file.filename }, caption: caption.trim() || undefined });
        setFile(null);
        setCaption('');
      }
      toast({ tone: 'success', message: tr('Status published. Contacts see it for 24 hours.', 'تم نشر الحالة. تظهر لجهات الاتصال لمدة 24 ساعة.') });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSending(false);
    }
  };

  const ready = kind === 'text' ? text.trim().length > 0 : file !== null;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="space-y-4">
        <AnimatedTabs
          items={[
            { value: 'text', label: tr('Text', 'نص') },
            { value: 'media', label: tr('Photo, video or voice', 'صورة أو فيديو أو صوت') },
          ]}
          value={kind}
          onValueChange={setKind}
          size="sm"
        />
        {error ? <ErrorNote message={error} /> : null}
        {kind === 'text' ? (
          <>
            <Field label={tr('Status text', 'نص الحالة')} hint={`${text.length} / 700`}>
              <textarea value={text} maxLength={700} rows={5} onChange={(event) => setText(event.target.value)} dir="auto" className={inputClass} />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-[color:var(--text)]">{tr('Background', 'الخلفية')}</legend>
              <div className="flex flex-wrap gap-2">
                {STATUS_COLORS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-label={item}
                    aria-pressed={color === item}
                    onClick={() => setColor(item)}
                    style={{ backgroundColor: item }}
                    className={cx('size-9 rounded-full outline-none ring-offset-2 ring-offset-[color:var(--surface)] transition focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]', color === item && 'ring-2 ring-[color:var(--text)]')}
                  />
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*,audio/*"
              className="hidden"
              onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = '';
                if (!picked) return;
                if (picked.size > MAX_UPLOAD_BYTES) {
                  setError(tr('Files up to 16 MB can be posted.', 'يمكن نشر ملفات حتى 16 ميغابايت.'));
                  return;
                }
                setError(null);
                void readFileAsBase64(picked).then(setFile);
              }}
            />
            {file ? (
              <div className="flex items-center gap-3 rounded-xl bg-[color:var(--muted)] px-3.5 py-3">
                <FiImage className="size-5 shrink-0 text-[color:var(--text-muted)]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[color:var(--text)]" dir="ltr">{file.filename}</p>
                  <p className="text-xs text-[color:var(--text-muted)]">{formatBytes(file.size)}</p>
                </div>
                <IconButton label={tr('Remove file', 'إزالة الملف')} onClick={() => setFile(null)}>
                  <FiX className="size-4" />
                </IconButton>
              </div>
            ) : (
              <Button icon={<FiImage className="size-4" />} onClick={() => fileRef.current?.click()}>
                {tr('Choose a file', 'اختر ملفاً')}
              </Button>
            )}
            <Field label={tr('Caption (optional)', 'تعليق (اختياري)')}>
              <input value={caption} maxLength={700} onChange={(event) => setCaption(event.target.value)} dir="auto" className={inputClass} />
            </Field>
          </>
        )}
        <Button variant="primary" icon={<FiSend className="size-4 rtl:-scale-x-100" />} loading={sending} disabled={!ready} onClick={() => void publish()}>
          {tr('Publish status', 'نشر الحالة')}
        </Button>
      </div>

      <div aria-hidden="true" className="hidden lg:block">
        <p className="mb-2 text-xs font-medium text-[color:var(--text-subtle)]">{tr('Preview', 'معاينة')}</p>
        <div
          className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-3xl p-5 text-center text-lg font-semibold leading-8 text-white"
          style={{ backgroundColor: kind === 'text' ? color : '#111827' }}
        >
          {kind === 'text' ? (
            <span className="line-clamp-[10] whitespace-pre-wrap break-words" dir="auto">{text || tr('Your status text', 'نص حالتك')}</span>
          ) : file?.mimetype.startsWith('image/') ? (
            /* eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file */
            <img src={`data:${file.mimetype};base64,${file.data}`} alt="" className="max-h-full max-w-full rounded-xl object-contain" />
          ) : (
            <span className="text-sm font-normal opacity-70">{file ? file.filename : tr('No file chosen', 'لم يتم اختيار ملف')}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Labels
// -----------------------------------------------------------------------------

/** WhatsApp Business label palette, indexed by the label `color` number. */
const LABEL_COLORS = ['#ff9485', '#64c4ff', '#ffd429', '#dfaef0', '#99b6c1', '#55ccb3', '#ff9dff', '#d3a91d', '#6d7cce', '#d7e752', '#00d0e2', '#ffc5c7', '#93ceac', '#f74848', '#00a0f2', '#83e422', '#ffaf04', '#b5ebff', '#9ba6ff', '#9368cf'];

function LabelEditor({ initial, onClose, onSaved }: { initial: WaLabel | null; onClose: () => void; onSaved: () => void }) {
  const { tr, call } = useWaHub();
  const [name, setName] = useState(initial?.name ?? '');
  const [color, setColor] = useState(initial?.color ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (initial) await call('labels.update', { labelId: initial.id, name: name.trim(), color });
      else await call('labels.create', { name: name.trim(), color });
      onSaved();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={initial ? tr('Edit label', 'تعديل التصنيف') : tr('New label', 'تصنيف جديد')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{tr('Cancel', 'إلغاء')}</Button>
          <Button variant="primary" loading={saving} disabled={!name.trim()} onClick={() => void save()}>
            {tr('Save label', 'حفظ التصنيف')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field label={tr('Name', 'الاسم')}>
          <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={inputClass} autoFocus />
        </Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-[color:var(--text)]">{tr('Colour', 'اللون')}</legend>
          <div className="flex flex-wrap gap-2">
            {LABEL_COLORS.map((hex, index) => (
              <button
                key={hex}
                type="button"
                aria-label={`${tr('Colour', 'اللون')} ${index + 1}`}
                aria-pressed={color === index}
                onClick={() => setColor(index)}
                style={{ backgroundColor: hex }}
                className={cx('size-8 rounded-full outline-none ring-offset-2 ring-offset-[color:var(--surface)] transition focus-visible:ring-2 focus-visible:ring-[color:var(--primary)]', color === index && 'ring-2 ring-[color:var(--text)]')}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

function LabelsTool() {
  const { tr, call, session } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const labels = useWaData(`labels:${session}`, () => call<WaLabel[]>('labels.list'));
  const [editing, setEditing] = useState<WaLabel | 'new' | null>(null);

  const remove = async (label: WaLabel) => {
    const ok = await confirm({
      title: tr(`Delete the label "${label.name}"?`, `حذف التصنيف "${label.name}"؟`),
      message: tr('It is removed from every chat that carries it.', 'سيُزال من كل محادثة تحمله.'),
      confirmLabel: tr('Delete', 'حذف'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await call('labels.delete', { labelId: label.id });
      toast({ tone: 'success', message: tr('Label deleted.', 'تم حذف التصنيف.') });
      labels.reload();
    } catch (error) {
      toast({ tone: 'error', message: errorMessage(error), durationMs: 7000 });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm leading-6 text-[color:var(--text-muted)]">
          {tr('Labels organise chats in WhatsApp Business accounts. Regular WhatsApp accounts do not support them.', 'تنظّم التصنيفات المحادثات في حسابات واتساب للأعمال. حسابات واتساب العادية لا تدعمها.')}
        </p>
        <Button variant="primary" icon={<FiPlus className="size-4" />} onClick={() => setEditing('new')}>
          {tr('New label', 'تصنيف جديد')}
        </Button>
      </div>
      {labels.error && !labels.data ? (
        <ErrorNote message={labels.error} onRetry={labels.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
      ) : labels.data === null ? (
        <LoadingBlock label={tr('Loading labels…', 'جارٍ تحميل التصنيفات…')} />
      ) : labels.data.length === 0 ? (
        <EmptyState icon={<FiTag />} title={tr('No labels yet', 'لا توجد تصنيفات بعد')} />
      ) : (
        <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {labels.data.map((label) => (
            <li key={label.id} className="flex items-center gap-3 rounded-xl border border-[color:var(--border)] px-3.5 py-2.5">
              <span className="size-3.5 shrink-0 rounded-full" style={{ backgroundColor: label.colorHex ?? LABEL_COLORS[label.color % LABEL_COLORS.length] }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[color:var(--text)]">{label.name}</span>
              <IconButton label={tr(`Edit ${label.name}`, `تعديل ${label.name}`)} onClick={() => setEditing(label)}>
                <FiEdit2 className="size-4" />
              </IconButton>
              <IconButton label={tr(`Delete ${label.name}`, `حذف ${label.name}`)} tone="danger" onClick={() => void remove(label)}>
                <FiTrash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <LabelEditor
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast({ tone: 'success', message: tr('Label saved.', 'تم حفظ التصنيف.') });
            labels.reload();
          }}
        />
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Channels
// -----------------------------------------------------------------------------

function ChannelsTool() {
  const { tr, call, session } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const channels = useWaData(`channels:${session}`, () => call<WaChannel[]>('channels.list'));
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setSaving(true);
    setError(null);
    try {
      await call('channels.create', { name: name.trim(), description: description.trim() || undefined });
      setCreating(false);
      setName('');
      setDescription('');
      toast({ tone: 'success', message: tr('Channel created.', 'تم إنشاء القناة.') });
      channels.reload();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (channel: WaChannel) => {
    const owner = channel.role === 'OWNER';
    const ok = await confirm({
      title: owner ? tr(`Delete the channel "${channel.name}"?`, `حذف القناة "${channel.name}"؟`) : tr(`Unfollow "${channel.name}"?`, `إلغاء متابعة "${channel.name}"؟`),
      message: owner ? tr('The channel is removed for all followers. This cannot be undone.', 'تُحذف القناة لدى جميع المتابعين. لا يمكن التراجع.') : tr('This account stops receiving its updates.', 'سيتوقف هذا الحساب عن استقبال تحديثاتها.'),
      confirmLabel: owner ? tr('Delete', 'حذف') : tr('Unfollow', 'إلغاء المتابعة'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await call(owner ? 'channels.delete' : 'channels.unfollow', { channelId: channel.id });
      channels.reload();
    } catch (requestError) {
      toast({ tone: 'error', message: errorMessage(requestError), durationMs: 7000 });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm leading-6 text-[color:var(--text-muted)]">
          {tr('Channels this account owns or follows.', 'القنوات التي يملكها هذا الحساب أو يتابعها.')}
        </p>
        <Button variant="primary" icon={<FiPlus className="size-4" />} onClick={() => setCreating(true)}>
          {tr('New channel', 'قناة جديدة')}
        </Button>
      </div>
      {channels.error && !channels.data ? (
        <ErrorNote message={channels.error} onRetry={channels.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
      ) : channels.data === null ? (
        <LoadingBlock label={tr('Loading channels…', 'جارٍ تحميل القنوات…')} />
      ) : channels.data.length === 0 ? (
        <EmptyState icon={<FiRadio />} title={tr('No channels yet', 'لا توجد قنوات بعد')} />
      ) : (
        <ul className="grid gap-2.5 lg:grid-cols-2">
          {channels.data.map((channel) => (
            <li key={channel.id} className="flex items-center gap-3 rounded-xl border border-[color:var(--border)] px-3.5 py-3">
              <Avatar name={channel.name} src={channel.picture} size={44} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[color:var(--text)]">{channel.name}</p>
                {channel.description ? <p className="truncate text-xs text-[color:var(--text-muted)]" dir="auto">{channel.description}</p> : null}
              </div>
              {channel.role ? <Pill tone={channel.role === 'OWNER' ? 'violet' : 'gray'}>{channel.role}</Pill> : null}
              <IconButton label={channel.role === 'OWNER' ? tr(`Delete ${channel.name}`, `حذف ${channel.name}`) : tr(`Unfollow ${channel.name}`, `إلغاء متابعة ${channel.name}`)} tone="danger" onClick={() => void remove(channel)}>
                <FiTrash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {creating ? (
        <Modal
          open
          onClose={() => setCreating(false)}
          size="sm"
          title={tr('New channel', 'قناة جديدة')}
          footer={
            <>
              <Button variant="ghost" onClick={() => setCreating(false)}>{tr('Cancel', 'إلغاء')}</Button>
              <Button variant="primary" loading={saving} disabled={!name.trim()} onClick={() => void create()}>
                {tr('Create channel', 'إنشاء القناة')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {error ? <ErrorNote message={error} /> : null}
            <Field label={tr('Name', 'الاسم')}>
              <input value={name} maxLength={100} onChange={(event) => setName(event.target.value)} className={inputClass} autoFocus />
            </Field>
            <Field label={tr('Description (optional)', 'الوصف (اختياري)')}>
              <textarea value={description} maxLength={2048} rows={3} onChange={(event) => setDescription(event.target.value)} dir="auto" className={inputClass} />
            </Field>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Presence
// -----------------------------------------------------------------------------

function PresenceTool() {
  const { tr, call } = useWaHub();
  const { toast } = useAppFeedback();
  const [busy, setBusy] = useState<'online' | 'offline' | null>(null);

  const setPresence = async (presence: 'online' | 'offline') => {
    setBusy(presence);
    try {
      await call('presence.set', { presence });
      toast({ tone: 'success', message: presence === 'online' ? tr('The account now shows as online.', 'يظهر الحساب الآن متصلاً.') : tr('The account now shows as offline.', 'يظهر الحساب الآن غير متصل.') });
    } catch (error) {
      toast({ tone: 'error', message: errorMessage(error), durationMs: 7000 });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <p className="text-sm leading-6 text-[color:var(--text-muted)]">
        {tr(
          'While a session shows as online, the phone linked to it stops getting notification sounds for new messages. Set it to offline when nobody is answering from this panel.',
          'عندما تظهر الجلسة متصلة يتوقف الهاتف المرتبط عن إصدار تنبيهات الرسائل الجديدة. اجعلها غير متصلة عندما لا يرد أحد من هذه اللوحة.'
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={<FiWifi className="size-4" />} loading={busy === 'online'} disabled={busy !== null} onClick={() => void setPresence('online')}>
          {tr('Show as online', 'إظهار كمتصل')}
        </Button>
        <Button loading={busy === 'offline'} disabled={busy !== null} onClick={() => void setPresence('offline')}>
          {tr('Show as offline', 'إظهار كغير متصل')}
        </Button>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// API console
// -----------------------------------------------------------------------------

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

const PRESETS: Array<{ label: string; method: Method; path: string; body?: string }> = [
  { label: 'Server version', method: 'GET', path: '/api/server/version' },
  { label: 'Session details', method: 'GET', path: '/api/sessions/{session}' },
  { label: 'Account info', method: 'GET', path: '/api/sessions/{session}/me' },
  { label: 'Group count', method: 'GET', path: '/api/{session}/groups/count' },
  { label: 'Check number', method: 'GET', path: '/api/contacts/check-exists?phone=96890000000&session={session}' },
  { label: 'Send buttons', method: 'POST', path: '/api/sendButtons', body: '{\n  "session": "{session}",\n  "chatId": "96890000000@c.us",\n  "header": "Noon",\n  "body": "Choose an option",\n  "buttons": [{ "type": "reply", "text": "Yes" }]\n}' },
  { label: 'Reject call', method: 'POST', path: '/api/{session}/calls/reject', body: '{\n  "from": "96890000000@c.us",\n  "id": "CALL_ID"\n}' },
];

function ConsoleTool() {
  const { tr, call, session } = useWaHub();
  const { confirm } = useAppFeedback();
  const [method, setMethod] = useState<Method>('GET');
  const [path, setPath] = useState('/api/sessions/{session}');
  const [body, setBody] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<WaRawResponse | null>(null);

  const run = async () => {
    let parsed: unknown;
    if (method !== 'GET' && body.trim()) {
      try {
        parsed = JSON.parse(body.replaceAll('{session}', session)) as unknown;
      } catch {
        setError(tr('The request body is not valid JSON.', 'نص الطلب ليس JSON صحيحاً.'));
        return;
      }
    }
    if (method === 'DELETE') {
      const ok = await confirm({
        title: tr('Send this DELETE request?', 'إرسال طلب DELETE هذا؟'),
        message: `${method} ${path}`,
        confirmLabel: tr('Send', 'إرسال'),
        cancelLabel: tr('Cancel', 'إلغاء'),
        tone: 'danger',
      });
      if (!ok) return;
    }
    setRunning(true);
    setError(null);
    try {
      setResponse(await call<WaRawResponse>('raw', { method, path: path.trim(), ...(parsed !== undefined ? { body: parsed } : {}) }));
    } catch (requestError) {
      setResponse(null);
      setError(errorMessage(requestError));
    } finally {
      setRunning(false);
    }
  };

  const output = response ? (response.data !== null ? JSON.stringify(response.data, null, 2) : response.text || tr('(empty response)', '(رد فارغ)')) : '';

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm leading-6 text-[color:var(--text-muted)]">
        {tr(
          'Call any WAHA endpoint that has no dedicated screen here. Write {session} where the session name belongs. Requests run with the server API key, so treat this like a terminal.',
          'استدعِ أي واجهة من WAHA ليس لها شاشة هنا. اكتب {session} مكان اسم الجلسة. تُنفَّذ الطلبات بمفتاح API الخاص بالخادم، فتعامل معها كطرفية أوامر.'
        )}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              setMethod(preset.method);
              setPath(preset.path);
              setBody(preset.body ?? '');
              setResponse(null);
              setError(null);
            }}
            className="rounded-full px-3 py-1 text-xs font-medium text-[color:var(--text-muted)] ring-1 ring-inset ring-[color:var(--border)] transition hover:bg-[color:var(--muted)] hover:text-[color:var(--text)]"
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select value={method} onChange={(event) => setMethod(event.target.value as Method)} aria-label={tr('HTTP method', 'طريقة HTTP')} className={cx(inputClass, 'font-mono font-semibold sm:w-28')}>
          {(['GET', 'POST', 'PUT', 'DELETE'] as const).map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
        <input
          value={path}
          onChange={(event) => setPath(event.target.value)}
          aria-label={tr('WAHA path', 'مسار WAHA')}
          placeholder="/api/…"
          dir="ltr"
          spellCheck={false}
          className={cx(inputClass, 'flex-1 font-mono')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && path.trim()) void run();
          }}
        />
        <Button variant="primary" icon={<FiSend className="size-4" />} loading={running} disabled={!path.trim()} onClick={() => void run()}>
          {tr('Send', 'إرسال')}
        </Button>
      </div>
      {method !== 'GET' ? (
        <Field label={tr('JSON body', 'نص JSON')}>
          <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={7} dir="ltr" spellCheck={false} placeholder="{ }" className={cx(inputClass, 'font-mono text-xs leading-5')} />
        </Field>
      ) : null}
      {error ? <ErrorNote message={error} /> : null}
      {response ? (
        <div className="space-y-2">
          <Pill tone={response.ok ? 'green' : 'red'} dot>
            {tr('Status', 'الحالة')} {response.status}
          </Pill>
          <pre className="max-h-[28rem] overflow-auto rounded-xl border border-[color:var(--border)] bg-[color:var(--muted)] p-4 text-xs leading-5 text-[color:var(--text)]" dir="ltr">
            {output}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Page
// -----------------------------------------------------------------------------

function Tools() {
  const { tr } = useWaHub();
  const [tab, setTab] = useState<ToolTab>('status');

  return (
    <Card className="space-y-5 p-4 sm:p-5">
      <AnimatedTabs
        items={[
          { value: 'status', label: tr('Status', 'الحالة'), icon: <FiImage className="size-4" /> },
          { value: 'labels', label: tr('Labels', 'التصنيفات'), icon: <FiTag className="size-4" /> },
          { value: 'channels', label: tr('Channels', 'القنوات'), icon: <FiRadio className="size-4" /> },
          { value: 'presence', label: tr('Presence', 'الظهور'), icon: <FiWifi className="size-4" /> },
          { value: 'console', label: tr('API console', 'طرفية API'), icon: <FiTerminal className="size-4" /> },
        ]}
        value={tab}
        onValueChange={setTab}
        ariaLabel={tr('WhatsApp tools', 'أدوات واتساب')}
      />
      <AnimatedTabPanel tabKey={tab}>
        {tab === 'status' ? <StatusTool /> : null}
        {tab === 'labels' ? <LabelsTool /> : null}
        {tab === 'channels' ? <ChannelsTool /> : null}
        {tab === 'presence' ? <PresenceTool /> : null}
        {tab === 'console' ? <ConsoleTool /> : null}
      </AnimatedTabPanel>
    </Card>
  );
}

export default function ToolsView() {
  return (
    <SessionGate>
      <Tools />
    </SessionGate>
  );
}
