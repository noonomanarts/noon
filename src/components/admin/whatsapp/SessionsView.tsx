'use client';

import { useEffect, useRef, useState } from 'react';
import {
  FiCamera,
  FiCheckCircle,
  FiHash,
  FiImage,
  FiLogOut,
  FiPlay,
  FiPlus,
  FiRefreshCw,
  FiServer,
  FiSettings,
  FiShield,
  FiSmartphone,
  FiSquare,
  FiStar,
  FiTrash2,
  FiUser,
} from 'react-icons/fi';
import { AnimatedTabs } from '@/components/ui/AnimatedTabs';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import type { WaServerInfo, WaSession, WaSessionsOverview } from '@/lib/whatsapp/adminTypes';
import { errorMessage, useWaData, useWaHub, localizeError, waCall } from '@/components/admin/whatsapp/hub';
import { sessionStatusMeta } from '@/components/admin/whatsapp/WhatsAppHubShell';
import {
  ActionMenu,
  Avatar,
  Button,
  Card,
  CopyButton,
  EmptyState,
  ErrorNote,
  Field,
  LoadingBlock,
  MAX_UPLOAD_BYTES,
  Modal,
  Pill,
  Toggle,
  cx,
  formatDateTime,
  inputClass,
  readFileAsBase64,
  type MenuItem,
} from '@/components/admin/whatsapp/ui';

const WEBHOOK_EVENTS = [
  'message',
  'message.any',
  'message.reaction',
  'message.ack',
  'message.revoked',
  'message.edited',
  'session.status',
  'presence.update',
  'poll.vote',
  'chat.archive',
  'call.received',
  'call.accepted',
  'call.rejected',
  'group.v2.join',
  'group.v2.leave',
  'group.v2.update',
  'group.v2.participants',
  'label.upsert',
  'label.deleted',
  'label.chat.added',
  'label.chat.deleted',
] as const;

type SessionCommand = 'start' | 'stop' | 'restart' | 'logout' | 'delete' | 'setPrimary';

type Dialog =
  | { kind: 'create' }
  | { kind: 'link'; name: string }
  | { kind: 'screenshot'; name: string }
  | { kind: 'profile'; name: string }
  | { kind: 'config'; name: string }
  | null;

// -----------------------------------------------------------------------------
// Server strip
// -----------------------------------------------------------------------------

function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className="min-w-0 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-3.5">
      <p className="text-xs font-medium text-[color:var(--text-subtle)]">{label}</p>
      <p
        className={cx(
          'mt-1 truncate text-lg font-semibold',
          tone === 'ok' && 'text-emerald-700 dark:text-emerald-300',
          tone === 'warn' && 'text-amber-700 dark:text-amber-300',
          tone === 'bad' && 'text-rose-700 dark:text-rose-300',
          !tone && 'text-[color:var(--text)]'
        )}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 truncate text-xs text-[color:var(--text-muted)]">{hint}</p> : null}
    </div>
  );
}

function ServerStrip({ server, sessions, primarySession }: { server: WaServerInfo | null; sessions: WaSession[]; primarySession: string }) {
  const { tr, locale } = useWaHub();
  const working = sessions.filter((item) => item.status === 'WORKING').length;
  const primary = sessions.find((item) => item.name === primarySession) ?? null;

  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatTile
        label={tr('WAHA server', 'خادم WAHA')}
        value={server === null ? '…' : server.reachable ? tr('Online', 'يعمل') : server.configured ? tr('Unreachable', 'غير متاح') : tr('Not configured', 'غير مُعد')}
        tone={server === null ? undefined : server.reachable ? 'ok' : 'bad'}
        hint={
          server?.reachable
            ? [server.version, server.startedAt ? `${tr('up since', 'يعمل منذ')} ${formatDateTime(server.startedAt, locale)}` : null].filter(Boolean).join(' · ')
            : (server?.error ? localizeError(server.error) : undefined)
        }
      />
      <StatTile
        label={tr('Engine', 'المحرك')}
        value={server?.engine ?? '—'}
        hint={server?.tier ? `${tr('Edition', 'الإصدار')}: ${server.tier}` : undefined}
      />
      <StatTile
        label={tr('Connected sessions', 'الجلسات المتصلة')}
        value={`${working} / ${sessions.length}`}
        tone={sessions.length === 0 ? undefined : working === sessions.length ? 'ok' : 'warn'}
        hint={sessions.length > working ? tr('Some sessions need attention', 'بعض الجلسات تحتاج انتباهك') : undefined}
      />
      <StatTile
        label={tr('Primary sender', 'المرسل الرئيسي')}
        value={primarySession || '—'}
        tone={primary ? (primary.status === 'WORKING' ? 'ok' : 'bad') : primarySession ? 'bad' : 'warn'}
        hint={
          primary?.me
            ? `+${primary.me.phone}`
            : primarySession && !primary
              ? tr('This session does not exist on the server', 'هذه الجلسة غير موجودة على الخادم')
              : tr('Used for OTP, reminders and broadcasts', 'تُستخدم للرموز والتذكيرات والإرسال الجماعي')
        }
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Session card
// -----------------------------------------------------------------------------

function SessionCard({
  session,
  busy,
  onCommand,
  onOpen,
}: {
  session: WaSession;
  busy: SessionCommand | null;
  onCommand: (command: SessionCommand) => void;
  onOpen: (dialog: Exclude<Dialog, null>) => void;
}) {
  const { tr } = useWaHub();
  const status = sessionStatusMeta(session.status, tr);
  const working = session.status === 'WORKING';
  const name = session.name;

  const guidance: Record<string, string> = {
    SCAN_QR_CODE: tr('Link a phone to start sending from this session.', 'اربط هاتفاً لبدء الإرسال من هذه الجلسة.'),
    STARTING: tr('The session is starting. This usually takes a few seconds.', 'الجلسة قيد التشغيل. يستغرق ذلك عادةً بضع ثوانٍ.'),
    STOPPED: tr('The session is stopped. Start it to reconnect.', 'الجلسة متوقفة. شغّلها لإعادة الاتصال.'),
    FAILED: tr('The session crashed. Restart it; if it fails again, log out and link the phone again.', 'تعطلت الجلسة. أعد تشغيلها، وإن فشلت مجدداً سجّل الخروج واربط الهاتف من جديد.'),
    PASSKEY_REQUIRED: tr('WhatsApp asks for a passkey on the phone to finish linking.', 'يطلب واتساب مفتاح المرور على الهاتف لإتمام الربط.'),
    PASSKEY_CONFIRMATION_REQUIRED: tr('Confirm the passkey on the phone to finish linking.', 'أكّد مفتاح المرور على الهاتف لإتمام الربط.'),
    UNKNOWN: tr('The server reported a status this panel does not know.', 'أبلغ الخادم عن حالة غير معروفة لهذه اللوحة.'),
  };

  const menu: MenuItem[] = [
    { label: tr('Restart', 'إعادة تشغيل'), icon: <FiRefreshCw />, onSelect: () => onCommand('restart') },
    ...(session.status === 'STOPPED' ? [] : [{ label: tr('Stop', 'إيقاف'), icon: <FiSquare />, onSelect: () => onCommand('stop') }]),
    ...(working
      ? [
          { label: tr('Screenshot', 'لقطة شاشة'), icon: <FiCamera />, onSelect: () => onOpen({ kind: 'screenshot', name }) },
          { label: tr('Edit WhatsApp profile', 'تعديل ملف واتساب'), icon: <FiUser />, onSelect: () => onOpen({ kind: 'profile', name }) },
        ]
      : []),
    { label: tr('Configuration', 'الإعدادات'), icon: <FiSettings />, onSelect: () => onOpen({ kind: 'config', name }) },
    ...(session.me ? [{ label: tr('Log out of WhatsApp', 'تسجيل الخروج من واتساب'), icon: <FiLogOut />, onSelect: () => onCommand('logout'), tone: 'danger' as const }] : []),
    { label: tr('Delete session', 'حذف الجلسة'), icon: <FiTrash2 />, onSelect: () => onCommand('delete'), tone: 'danger' as const },
  ];

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <Avatar name={session.me?.pushName || name} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h3 className="truncate font-mono text-base font-semibold text-[color:var(--text)]" dir="ltr">
              {name}
            </h3>
            <Pill tone={status.tone} dot pulse={status.pulse}>
              {status.label}
            </Pill>
            {session.isPrimary ? (
              <Pill tone="violet">
                <FiStar className="size-3" aria-hidden="true" />
                {tr('Primary sender', 'المرسل الرئيسي')}
              </Pill>
            ) : null}
          </div>
          {session.me ? (
            <p className="mt-1.5 truncate text-sm text-[color:var(--text-muted)]">
              {session.me.pushName ? <span className="font-medium text-[color:var(--text)]">{session.me.pushName} · </span> : null}
              <span dir="ltr">+{session.me.phone}</span>
            </p>
          ) : (
            <p className="mt-1.5 text-sm text-[color:var(--text-muted)]">{tr('No WhatsApp account linked', 'لا يوجد حساب واتساب مرتبط')}</p>
          )}
        </div>
        <ActionMenu label={tr('More actions', 'إجراءات أخرى')} items={menu} />
      </div>

      {!working ? (
        <p className="rounded-xl bg-[color:var(--muted)] px-3.5 py-2.5 text-sm leading-6 text-[color:var(--text-muted)]">
          {guidance[session.status] ?? guidance.UNKNOWN}
        </p>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center gap-2">
        {session.status === 'SCAN_QR_CODE' ? (
          <Button variant="primary" icon={<FiSmartphone className="size-4" />} onClick={() => onOpen({ kind: 'link', name })}>
            {tr('Link a phone', 'ربط هاتف')}
          </Button>
        ) : null}
        {session.status === 'STOPPED' ? (
          <Button variant="primary" icon={<FiPlay className="size-4" />} loading={busy === 'start'} onClick={() => onCommand('start')}>
            {tr('Start', 'تشغيل')}
          </Button>
        ) : null}
        {session.status === 'FAILED' || session.status === 'UNKNOWN' ? (
          <Button variant="primary" icon={<FiRefreshCw className="size-4" />} loading={busy === 'restart'} onClick={() => onCommand('restart')}>
            {tr('Restart', 'إعادة تشغيل')}
          </Button>
        ) : null}
        {session.status === 'STARTING' ? (
          <Button loading disabled>
            {tr('Starting…', 'جارٍ التشغيل…')}
          </Button>
        ) : null}
        {working && !session.isPrimary ? (
          <Button icon={<FiShield className="size-4" />} loading={busy === 'setPrimary'} onClick={() => onCommand('setPrimary')}>
            {tr('Make primary sender', 'تعيين كمرسل رئيسي')}
          </Button>
        ) : null}
        {working ? (
          <Button variant="ghost" icon={<FiCamera className="size-4" />} onClick={() => onOpen({ kind: 'screenshot', name })}>
            {tr('Screenshot', 'لقطة شاشة')}
          </Button>
        ) : null}
        {busy && busy !== 'start' && busy !== 'restart' && busy !== 'setPrimary' ? (
          <span className="text-xs text-[color:var(--text-muted)]">{tr('Working…', 'جارٍ التنفيذ…')}</span>
        ) : null}
        {session.engine ? <span className="ms-auto text-xs font-medium text-[color:var(--text-subtle)]">{session.engine}</span> : null}
      </div>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Create
// -----------------------------------------------------------------------------

function CreateSessionModal({ existing, onClose, onCreated }: { existing: string[]; onClose: () => void; onCreated: (name: string, overview: WaSessionsOverview) => void }) {
  const { tr } = useWaHub();
  const [name, setName] = useState(existing.includes('default') ? '' : 'default');
  const [start, setStart] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleaned = name.trim().toLowerCase();
  const invalid = cleaned.length > 0 && !/^[a-z0-9_-]{1,80}$/.test(cleaned);
  const duplicate = existing.includes(cleaned);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const url = webhookUrl.trim();
      const overview = await waCall<WaSessionsOverview>('sessions.create', {
        name: cleaned,
        start,
        ...(url ? { config: { webhooks: [{ url, events: ['message', 'session.status'] }] } } : {}),
      });
      onCreated(cleaned, overview);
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
      title={tr('New session', 'جلسة جديدة')}
      description={tr('A session is one linked WhatsApp account.', 'الجلسة هي حساب واتساب واحد مرتبط.')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr('Cancel', 'إلغاء')}
          </Button>
          <Button variant="primary" loading={saving} disabled={!cleaned || invalid || duplicate} onClick={() => void submit()}>
            {tr('Create session', 'إنشاء الجلسة')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorNote message={error} /> : null}
        <Field
          label={tr('Session name', 'اسم الجلسة')}
          hint={
            duplicate
              ? tr('A session with this name already exists.', 'توجد جلسة بهذا الاسم.')
              : invalid
                ? tr('Lowercase letters, digits, "-" and "_" only.', 'أحرف إنجليزية صغيرة وأرقام و "-" و "_" فقط.')
                : tr('The free WAHA Core edition only allows a session named "default".', 'نسخة WAHA Core المجانية تسمح فقط بجلسة باسم "default".')
          }
        >
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="default"
            dir="ltr"
            autoFocus
            className={cx(inputClass, 'font-mono', (invalid || duplicate) && 'border-rose-400')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && cleaned && !invalid && !duplicate) void submit();
            }}
          />
        </Field>
        <Toggle
          checked={start}
          onChange={setStart}
          label={tr('Start right away', 'التشغيل مباشرة')}
          description={tr('Shows the QR code as soon as the session is ready.', 'يعرض رمز QR فور جاهزية الجلسة.')}
        />
        <Field
          label={tr('Webhook URL (optional)', 'رابط Webhook (اختياري)')}
          hint={tr('Receives "message" and "session.status" events. Editable later under Configuration.', 'يستقبل أحداث "message" و "session.status". يمكن تعديله لاحقاً من الإعدادات.')}
        >
          <input value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://example.com/webhook" dir="ltr" className={inputClass} />
        </Field>
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Link a phone (QR or pairing code)
// -----------------------------------------------------------------------------

function QrPanel({ name }: { name: string }) {
  const { tr } = useWaHub();
  const qr = useWaData(`qr:${name}`, () => waCall<{ dataUrl: string }>('sessions.qr', { session: name }), 15_000);

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <ol className="list-decimal space-y-2.5 ps-5 text-sm leading-6 text-[color:var(--text-muted)]">
        <li>{tr('Open WhatsApp on the phone.', 'افتح واتساب على الهاتف.')}</li>
        <li>{tr('Go to Settings → Linked devices → Link a device.', 'اذهب إلى الإعدادات ← الأجهزة المرتبطة ← ربط جهاز.')}</li>
        <li>{tr('Point the phone at this code.', 'وجّه الهاتف نحو هذا الرمز.')}</li>
      </ol>
      <div className="mx-auto flex size-64 items-center justify-center rounded-2xl border border-[color:var(--border)] bg-white p-3">
        {qr.data ? (
          /* eslint-disable-next-line @next/next/no-img-element -- data URL generated on the server */
          <img src={qr.data.dataUrl} alt={tr('WhatsApp linking QR code', 'رمز QR لربط واتساب')} className="size-full" />
        ) : qr.error ? (
          <div className="space-y-3 text-center">
            <p className="text-xs leading-5 text-rose-600">{qr.error}</p>
            <Button size="sm" onClick={qr.reload}>
              {tr('Try again', 'إعادة المحاولة')}
            </Button>
          </div>
        ) : (
          <LoadingBlock label={tr('Loading code…', 'جارٍ تحميل الرمز…')} />
        )}
      </div>
      <p className="text-xs text-[color:var(--text-subtle)] sm:col-span-2">
        {tr('The code refreshes by itself every 15 seconds.', 'يتجدد الرمز تلقائياً كل 15 ثانية.')}
      </p>
    </div>
  );
}

function PairingCodePanel({ name }: { name: string }) {
  const { tr } = useWaHub();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await waCall<{ code: string }>('sessions.requestCode', { session: name, phoneNumber: phone });
      setCode(result.code || null);
      if (!result.code) setError(tr('WAHA did not return a code. Try the QR code instead.', 'لم يُرجع WAHA رمزاً. جرّب رمز QR.'));
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  const pretty = code && !code.includes('-') && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-[color:var(--text-muted)]">
        {tr(
          'Use this when you cannot scan a QR code. On the phone choose Linked devices → Link a device → Link with phone number instead.',
          'استخدم هذه الطريقة إذا تعذر مسح رمز QR. على الهاتف اختر الأجهزة المرتبطة ← ربط جهاز ← الربط برقم الهاتف.'
        )}
      </p>
      {error ? <ErrorNote message={error} /> : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label={tr('WhatsApp number with country code', 'رقم واتساب مع رمز الدولة')} className="flex-1">
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="96890000000"
            inputMode="tel"
            dir="ltr"
            className={inputClass}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && phone.replace(/\D/g, '').length >= 8) void request();
            }}
          />
        </Field>
        <Button variant="primary" icon={<FiHash className="size-4" />} loading={loading} disabled={phone.replace(/\D/g, '').length < 8} onClick={() => void request()}>
          {code ? tr('New code', 'رمز جديد') : tr('Get code', 'الحصول على الرمز')}
        </Button>
      </div>
      {pretty ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--muted)] px-5 py-4">
          <span className="font-mono text-3xl font-bold tracking-[0.3em] text-[color:var(--text)]" dir="ltr">
            {pretty}
          </span>
          <CopyButton value={code ?? ''} label={tr('Copy', 'نسخ')} copiedLabel={tr('Copied', 'تم النسخ')} />
        </div>
      ) : null}
    </div>
  );
}

function LinkModal({ name, onClose, onCommand, busy }: { name: string; onClose: () => void; onCommand: (command: SessionCommand) => void; busy: SessionCommand | null }) {
  const { tr, sessions, refreshSessions } = useWaHub();
  const [method, setMethod] = useState<'qr' | 'code'>('qr');
  const session = sessions.find((item) => item.name === name) ?? null;
  const status = session?.status ?? 'STARTING';

  // The hub polls slowly; while linking, follow the status closely.
  useEffect(() => {
    const timer = window.setInterval(refreshSessions, 3_000);
    return () => window.clearInterval(timer);
  }, [refreshSessions]);

  return (
    <Modal
      open
      onClose={onClose}
      title={tr(`Link a phone to "${name}"`, `ربط هاتف بالجلسة "${name}"`)}
      footer={
        <Button variant={status === 'WORKING' ? 'primary' : 'secondary'} onClick={onClose}>
          {status === 'WORKING' ? tr('Done', 'تم') : tr('Close', 'إغلاق')}
        </Button>
      }
    >
      {status === 'WORKING' ? (
        <EmptyState
          icon={<FiCheckCircle className="text-emerald-600" />}
          title={tr('Phone linked', 'تم ربط الهاتف')}
          description={
            session?.me
              ? tr(`Connected as ${session.me.pushName || ''} +${session.me.phone}.`, `متصل باسم ${session.me.pushName || ''} +${session.me.phone}.`)
              : tr('The session is connected and ready to send.', 'الجلسة متصلة وجاهزة للإرسال.')
          }
        />
      ) : status === 'SCAN_QR_CODE' ? (
        <div className="space-y-5">
          <AnimatedTabs
            items={[
              { value: 'qr', label: tr('Scan QR code', 'مسح رمز QR') },
              { value: 'code', label: tr('Use phone number', 'استخدام رقم الهاتف') },
            ]}
            value={method}
            onValueChange={setMethod}
            size="sm"
            fullWidth
          />
          {method === 'qr' ? <QrPanel name={name} /> : <PairingCodePanel name={name} />}
        </div>
      ) : status === 'STOPPED' || status === 'FAILED' ? (
        <EmptyState
          icon={<FiSmartphone />}
          title={status === 'FAILED' ? tr('The session failed', 'فشلت الجلسة') : tr('The session is stopped', 'الجلسة متوقفة')}
          description={tr('Start it to get a linking code.', 'شغّلها للحصول على رمز الربط.')}
          action={
            <Button variant="primary" loading={busy !== null} onClick={() => onCommand(status === 'FAILED' ? 'restart' : 'start')}>
              {status === 'FAILED' ? tr('Restart session', 'إعادة تشغيل الجلسة') : tr('Start session', 'تشغيل الجلسة')}
            </Button>
          }
        />
      ) : (
        <LoadingBlock label={tr('Preparing the session…', 'جارٍ تجهيز الجلسة…')} />
      )}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Screenshot
// -----------------------------------------------------------------------------

function ScreenshotModal({ name, onClose }: { name: string; onClose: () => void }) {
  const { tr } = useWaHub();
  const shot = useWaData(`shot:${name}`, () => waCall<{ dataUrl: string }>('sessions.screenshot', { session: name }));

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={tr(`Screenshot of "${name}"`, `لقطة شاشة للجلسة "${name}"`)}
      description={tr('What the WhatsApp Web window of this session shows right now.', 'ما تعرضه نافذة واتساب ويب لهذه الجلسة الآن.')}
      footer={
        <Button icon={<FiRefreshCw className="size-4" />} loading={shot.loading || shot.refreshing} onClick={shot.reload}>
          {tr('Refresh', 'تحديث')}
        </Button>
      }
    >
      {shot.data ? (
        /* eslint-disable-next-line @next/next/no-img-element -- data URL from the WAHA screenshot endpoint */
        <img src={shot.data.dataUrl} alt={tr('Session screenshot', 'لقطة شاشة الجلسة')} className="w-full rounded-xl border border-[color:var(--border)]" />
      ) : shot.error ? (
        <ErrorNote
          message={`${shot.error} ${tr('Screenshots need a browser-based engine (WEBJS).', 'لقطات الشاشة تتطلب محركاً يعمل بالمتصفح (WEBJS).')}`}
          onRetry={shot.reload}
          retryLabel={tr('Retry', 'إعادة المحاولة')}
        />
      ) : (
        <LoadingBlock label={tr('Taking screenshot…', 'جارٍ التقاط الصورة…')} />
      )}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// WhatsApp profile
// -----------------------------------------------------------------------------

type ProfileData = { id: string; name: string; picture: string | null; about: string | null };

function ProfileForm({ name, initial, onClose, onSaved }: { name: string; initial: ProfileData; onClose: () => void; onSaved: () => void }) {
  const { tr } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const [displayName, setDisplayName] = useState(initial.name);
  const [about, setAbout] = useState(initial.about ?? '');
  const [picture, setPicture] = useState(initial.picture);
  const [busy, setBusy] = useState<'save' | 'picture' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      if (displayName.trim() && displayName.trim() !== initial.name) {
        await waCall('profile.setName', { session: name, name: displayName.trim() });
      }
      if (about !== (initial.about ?? '')) {
        await waCall('profile.setStatus', { session: name, status: about });
      }
      toast({ tone: 'success', message: tr('WhatsApp profile updated.', 'تم تحديث ملف واتساب.') });
      onSaved();
      onClose();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setBusy(null);
    }
  };

  const uploadPicture = async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(tr('The picture is larger than 16 MB.', 'الصورة أكبر من 16 ميغابايت.'));
      return;
    }
    setBusy('picture');
    setError(null);
    try {
      const picked = await readFileAsBase64(file);
      await waCall('profile.setPicture', { session: name, file: picked });
      setPicture(`data:${picked.mimetype};base64,${picked.data}`);
      toast({ tone: 'success', message: tr('Profile picture updated.', 'تم تحديث صورة الملف.') });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(null);
    }
  };

  const removePicture = async () => {
    const ok = await confirm({
      title: tr('Remove profile picture?', 'إزالة صورة الملف؟'),
      message: tr('Customers will see the default WhatsApp avatar.', 'سيرى العملاء صورة واتساب الافتراضية.'),
      confirmLabel: tr('Remove', 'إزالة'),
      cancelLabel: tr('Cancel', 'إلغاء'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy('picture');
    setError(null);
    try {
      await waCall('profile.deletePicture', { session: name });
      setPicture(null);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      {error ? <ErrorNote message={error} /> : null}
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={displayName || name} src={picture} size={72} />
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void uploadPicture(file);
            }}
          />
          <Button icon={<FiImage className="size-4" />} loading={busy === 'picture'} onClick={() => fileRef.current?.click()}>
            {tr('Change picture', 'تغيير الصورة')}
          </Button>
          {picture ? (
            <Button variant="ghost" disabled={busy !== null} onClick={() => void removePicture()}>
              {tr('Remove', 'إزالة')}
            </Button>
          ) : null}
        </div>
      </div>
      <Field label={tr('Display name', 'الاسم الظاهر')} hint={tr('Up to 25 characters. Shown to people who do not have the number saved.', 'حتى 25 حرفاً. يظهر لمن لم يحفظ الرقم.')}>
        <input value={displayName} maxLength={25} onChange={(event) => setDisplayName(event.target.value)} className={inputClass} />
      </Field>
      <Field label={tr('About', 'النبذة')} hint={`${about.length} / 139`}>
        <textarea value={about} maxLength={139} rows={3} onChange={(event) => setAbout(event.target.value)} className={inputClass} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {tr('Cancel', 'إلغاء')}
        </Button>
        <Button variant="primary" loading={busy === 'save'} disabled={busy === 'picture' || !displayName.trim()} onClick={() => void save()}>
          {tr('Save profile', 'حفظ الملف')}
        </Button>
      </div>
    </div>
  );
}

function ProfileModal({ name, onClose }: { name: string; onClose: () => void }) {
  const { tr, refreshSessions } = useWaHub();
  const profile = useWaData(`profile:${name}`, () => waCall<ProfileData>('profile.get', { session: name }));

  return (
    <Modal open onClose={onClose} title={tr('WhatsApp profile', 'ملف واتساب')} description={tr(`How the account linked to "${name}" appears to customers.`, `كيف يظهر الحساب المرتبط بالجلسة "${name}" للعملاء.`)}>
      {profile.data ? (
        <ProfileForm name={name} initial={profile.data} onClose={onClose} onSaved={refreshSessions} />
      ) : profile.error ? (
        <ErrorNote message={profile.error} onRetry={profile.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
      ) : (
        <LoadingBlock label={tr('Loading profile…', 'جارٍ تحميل الملف…')} />
      )}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

type Config = Record<string, unknown>;
type Webhook = { url: string; events: string[]; hmacKey: string };

function asObject(value: unknown): Config {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : {};
}

function readWebhooks(config: Config): Webhook[] {
  const list = Array.isArray(config.webhooks) ? config.webhooks : [];
  return list.map((raw) => {
    const row = asObject(raw);
    return {
      url: typeof row.url === 'string' ? row.url : '',
      events: Array.isArray(row.events) ? row.events.filter((event): event is string => typeof event === 'string') : [],
      hmacKey: typeof asObject(row.hmac).key === 'string' ? (asObject(row.hmac).key as string) : '',
    };
  });
}

/** Writes the form's webhooks back, keeping fields the form does not edit (retries, headers). */
function writeWebhooks(config: Config, webhooks: Webhook[]): Config {
  const previous = Array.isArray(config.webhooks) ? config.webhooks : [];
  return {
    ...config,
    webhooks: webhooks.map((hook, index) => {
      const { hmac: _hmac, ...rest } = asObject(previous[index]);
      void _hmac;
      return { ...rest, url: hook.url.trim(), events: hook.events, ...(hook.hmacKey ? { hmac: { key: hook.hmacKey } } : {}) };
    }),
  };
}

function setPath(config: Config, section: string, key: string, value: unknown): Config {
  return { ...config, [section]: { ...asObject(config[section]), [key]: value } };
}

function ConfigForm({ name, initial, onClose }: { name: string; initial: Config; onClose: () => void }) {
  const { tr, applyOverview } = useWaHub();
  const { toast } = useAppFeedback();
  const [config, setConfig] = useState<Config>(initial);
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parseJson = (): Config | null => {
    try {
      const parsed = JSON.parse(jsonText || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      return parsed as Config;
    } catch {
      setError(tr('The JSON is not valid. Fix it before continuing.', 'صيغة JSON غير صحيحة. صحّحها قبل المتابعة.'));
      return null;
    }
  };

  const switchMode = (next: 'form' | 'json') => {
    setError(null);
    if (next === 'json') {
      setJsonText(JSON.stringify(config, null, 2));
      setMode('json');
      return;
    }
    const parsed = parseJson();
    if (parsed) {
      setConfig(parsed);
      setMode('form');
    }
  };

  const save = async () => {
    const finalConfig = mode === 'json' ? parseJson() : config;
    if (!finalConfig) return;
    const hooks = readWebhooks(finalConfig);
    if (hooks.some((hook) => !/^https?:\/\//i.test(hook.url.trim()))) {
      setError(tr('Every webhook needs a URL starting with http:// or https://.', 'كل Webhook يحتاج رابطاً يبدأ بـ http:// أو https://.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      applyOverview(await waCall<WaSessionsOverview>('sessions.updateConfig', { session: name, config: finalConfig }));
      toast({ tone: 'success', message: tr('Configuration saved. The session restarts to apply it.', 'تم حفظ الإعدادات. تُعاد تشغيل الجلسة لتطبيقها.') });
      onClose();
    } catch (requestError) {
      setError(errorMessage(requestError));
      setSaving(false);
    }
  };

  const webhooks = readWebhooks(config);
  const updateWebhooks = (next: Webhook[]) => setConfig((current) => writeWebhooks(current, next));
  const proxy = asObject(config.proxy);
  const ignore = asObject(config.ignore);
  const noweb = asObject(config.noweb);
  const store = asObject(noweb.store);

  const setProxy = (key: string, value: string) =>
    setConfig((current) => {
      const next = { ...asObject(current.proxy), [key]: value };
      if (!String(next.server ?? '').trim()) {
        const { proxy: _proxy, ...rest } = current;
        void _proxy;
        return key === 'server' ? rest : { ...current, proxy: next };
      }
      return { ...current, proxy: next };
    });

  return (
    <div className="space-y-5">
      <AnimatedTabs
        items={[
          { value: 'form', label: tr('Settings', 'الإعدادات') },
          { value: 'json', label: tr('Advanced (JSON)', 'متقدم (JSON)') },
        ]}
        value={mode}
        onValueChange={switchMode}
        size="sm"
      />
      {error ? <ErrorNote message={error} /> : null}

      {mode === 'json' ? (
        <Field label={tr('Session config', 'إعدادات الجلسة')} hint={tr('Sent to WAHA as is. Unknown keys are rejected by the server.', 'تُرسل إلى WAHA كما هي. المفاتيح غير المعروفة يرفضها الخادم.')}>
          <textarea
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            rows={16}
            dir="ltr"
            spellCheck={false}
            className={cx(inputClass, 'font-mono text-xs leading-5')}
          />
        </Field>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[color:var(--text)]">Webhooks</h3>
                <p className="text-xs text-[color:var(--text-subtle)]">{tr('WAHA posts the chosen events to these URLs.', 'يرسل WAHA الأحداث المختارة إلى هذه الروابط.')}</p>
              </div>
              <Button size="sm" icon={<FiPlus className="size-3.5" />} onClick={() => updateWebhooks([...webhooks, { url: '', events: ['message', 'session.status'], hmacKey: '' }])}>
                {tr('Add webhook', 'إضافة Webhook')}
              </Button>
            </div>
            {webhooks.length === 0 ? (
              <p className="rounded-xl bg-[color:var(--muted)] px-3.5 py-3 text-sm text-[color:var(--text-muted)]">{tr('No webhooks configured.', 'لا توجد Webhooks.')}</p>
            ) : (
              webhooks.map((hook, index) => (
                <div key={index} className="space-y-3 rounded-xl border border-[color:var(--border)] p-3.5">
                  <div className="flex items-end gap-2">
                    <Field label="URL" className="flex-1">
                      <input
                        value={hook.url}
                        onChange={(event) => updateWebhooks(webhooks.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)))}
                        placeholder="https://example.com/webhook"
                        dir="ltr"
                        className={inputClass}
                      />
                    </Field>
                    <Button variant="ghost" icon={<FiTrash2 className="size-4" />} onClick={() => updateWebhooks(webhooks.filter((_, i) => i !== index))}>
                      {tr('Remove', 'إزالة')}
                    </Button>
                  </div>
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-[color:var(--text)]">{tr('Events', 'الأحداث')}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {Array.from(new Set([...WEBHOOK_EVENTS, ...hook.events])).map((event) => {
                        const active = hook.events.includes(event);
                        return (
                          <button
                            key={event}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              updateWebhooks(
                                webhooks.map((item, i) =>
                                  i === index ? { ...item, events: active ? item.events.filter((name) => name !== event) : [...item.events, event] } : item
                                )
                              )
                            }
                            className={cx(
                              'rounded-full px-2.5 py-1 font-mono text-[11px] font-medium ring-1 ring-inset transition',
                              active
                                ? 'bg-[color:var(--primary)] text-[color:var(--primary-foreground)] ring-transparent'
                                : 'text-[color:var(--text-muted)] ring-[color:var(--border)] hover:bg-[color:var(--muted)]'
                            )}
                          >
                            {event}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <Field label={tr('HMAC secret (optional)', 'مفتاح HMAC (اختياري)')} hint={tr('Signs every request so your endpoint can verify it came from WAHA.', 'يوقّع كل طلب ليتحقق خادمك من أنه صادر عن WAHA.')}>
                    <input
                      value={hook.hmacKey}
                      onChange={(event) => updateWebhooks(webhooks.map((item, i) => (i === index ? { ...item, hmacKey: event.target.value } : item)))}
                      dir="ltr"
                      autoComplete="off"
                      className={cx(inputClass, 'font-mono')}
                    />
                  </Field>
                </div>
              ))
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[color:var(--text)]">{tr('Ignore incoming events from', 'تجاهل الأحداث الواردة من')}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['status', tr('Status updates (stories)', 'تحديثات الحالة')],
                  ['groups', tr('Groups', 'المجموعات')],
                  ['channels', tr('Channels', 'القنوات')],
                  ['broadcast', tr('Broadcast lists', 'قوائم البث')],
                ] as const
              ).map(([key, label]) => (
                <Toggle key={key} checked={ignore[key] === true} onChange={(next) => setConfig((current) => setPath(current, 'ignore', key, next))} label={label} />
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[color:var(--text)]">{tr('Proxy', 'البروكسي')}</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={tr('Server', 'الخادم')} hint="host:port">
                <input value={typeof proxy.server === 'string' ? proxy.server : ''} onChange={(event) => setProxy('server', event.target.value)} dir="ltr" className={inputClass} />
              </Field>
              <Field label={tr('Username', 'اسم المستخدم')}>
                <input value={typeof proxy.username === 'string' ? proxy.username : ''} onChange={(event) => setProxy('username', event.target.value)} dir="ltr" autoComplete="off" className={inputClass} />
              </Field>
              <Field label={tr('Password', 'كلمة المرور')}>
                <input type="password" value={typeof proxy.password === 'string' ? proxy.password : ''} onChange={(event) => setProxy('password', event.target.value)} dir="ltr" autoComplete="new-password" className={inputClass} />
              </Field>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[color:var(--text)]">{tr('Engine options', 'خيارات المحرك')}</h3>
            <Toggle
              checked={store.enabled === true}
              onChange={(next) => setConfig((current) => ({ ...current, noweb: { markOnline: true, ...asObject(current.noweb), store: { fullSync: false, ...asObject(asObject(current.noweb).store), enabled: next } } }))}
              label={tr('Keep chats and contacts (NOWEB store)', 'حفظ المحادثات وجهات الاتصال (مخزن NOWEB)')}
              description={tr('Required on the NOWEB engine for the Inbox, Contacts and Groups tabs. Re-link the phone after turning it on.', 'مطلوب في محرك NOWEB لتبويبات المحادثات وجهات الاتصال والمجموعات. أعد ربط الهاتف بعد تفعيله.')}
            />
            <Toggle
              checked={store.fullSync === true}
              disabled={store.enabled !== true}
              onChange={(next) => setConfig((current) => ({ ...current, noweb: { markOnline: true, ...asObject(current.noweb), store: { enabled: true, ...asObject(asObject(current.noweb).store), fullSync: next } } }))}
              label={tr('Full history sync', 'مزامنة السجل الكامل')}
              description={tr('Downloads about a year of history instead of three months.', 'يحمّل نحو سنة من السجل بدلاً من ثلاثة أشهر.')}
            />
            <Toggle
              checked={config.debug === true}
              onChange={(next) => setConfig((current) => ({ ...current, debug: next }))}
              label={tr('Debug logging', 'سجلات التصحيح')}
              description={tr('Verbose logs on the WAHA server for this session.', 'سجلات مفصلة على خادم WAHA لهذه الجلسة.')}
            />
          </section>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-[color:var(--border)] pt-4">
        <p className="text-xs text-[color:var(--text-subtle)]">{tr('Saving restarts the session.', 'الحفظ يعيد تشغيل الجلسة.')}</p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            {tr('Cancel', 'إلغاء')}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {tr('Save configuration', 'حفظ الإعدادات')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ConfigModal({ name, onClose }: { name: string; onClose: () => void }) {
  const { tr } = useWaHub();
  const details = useWaData(`config:${name}`, () => waCall<WaSession>('sessions.get', { session: name }));

  return (
    <Modal open onClose={onClose} size="lg" title={tr(`Configuration of "${name}"`, `إعدادات الجلسة "${name}"`)}>
      {details.data ? (
        <ConfigForm name={name} initial={details.data.config ?? {}} onClose={onClose} />
      ) : details.error ? (
        <ErrorNote message={details.error} onRetry={details.reload} retryLabel={tr('Retry', 'إعادة المحاولة')} />
      ) : (
        <LoadingBlock label={tr('Loading configuration…', 'جارٍ تحميل الإعدادات…')} />
      )}
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Page
// -----------------------------------------------------------------------------

export default function SessionsView() {
  const { tr, sessions, primarySession, sessionsLoaded, sessionsError, refreshSessions, applyOverview } = useWaHub();
  const { toast, confirm } = useAppFeedback();
  const server = useWaData('server', () => waCall<WaServerInfo>('server.info'), 60_000);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<Record<string, SessionCommand>>({});

  const runCommand = async (name: string, command: SessionCommand) => {
    const session = sessions.find((item) => item.name === name);
    if (command === 'logout' || command === 'delete' || (command === 'stop' && session?.isPrimary)) {
      const ok = await confirm({
        title:
          command === 'delete'
            ? tr(`Delete session "${name}"?`, `حذف الجلسة "${name}"؟`)
            : command === 'logout'
              ? tr(`Log "${name}" out of WhatsApp?`, `تسجيل خروج "${name}" من واتساب؟`)
              : tr(`Stop the primary sender "${name}"?`, `إيقاف المرسل الرئيسي "${name}"؟`),
        message:
          command === 'delete'
            ? tr('The session and its link to the phone are removed from the server. This cannot be undone.', 'تُحذف الجلسة وارتباطها بالهاتف من الخادم. لا يمكن التراجع عن ذلك.')
            : command === 'logout'
              ? tr('The phone is unlinked. You need to scan a new QR code to use this session again.', 'يُلغى ربط الهاتف. ستحتاج لمسح رمز QR جديد لاستخدام الجلسة مجدداً.')
              : tr('OTP codes, reminders and broadcasts stop going out until it is started again.', 'تتوقف رموز التحقق والتذكيرات والإرسال الجماعي حتى يُعاد تشغيلها.'),
        confirmLabel: command === 'delete' ? tr('Delete', 'حذف') : command === 'logout' ? tr('Log out', 'تسجيل الخروج') : tr('Stop', 'إيقاف'),
        cancelLabel: tr('Cancel', 'إلغاء'),
        tone: 'danger',
      });
      if (!ok) return;
    }

    setBusy((current) => ({ ...current, [name]: command }));
    try {
      applyOverview(await waCall<WaSessionsOverview>(`sessions.${command}`, { session: name }));
      const done: Record<SessionCommand, string> = {
        start: tr('Session is starting.', 'الجلسة قيد التشغيل.'),
        stop: tr('Session stopped.', 'تم إيقاف الجلسة.'),
        restart: tr('Session is restarting.', 'تُعاد تشغيل الجلسة.'),
        logout: tr('Logged out of WhatsApp.', 'تم تسجيل الخروج من واتساب.'),
        delete: tr('Session deleted.', 'تم حذف الجلسة.'),
        setPrimary: tr(`"${name}" is now the primary sender.`, `أصبحت "${name}" المرسل الرئيسي.`),
      };
      toast({ tone: 'success', message: done[command] });
    } catch (error) {
      toast({ tone: 'error', title: tr('Action failed', 'فشل الإجراء'), message: errorMessage(error), durationMs: 7000 });
    } finally {
      setBusy((current) => {
        const { [name]: _removed, ...rest } = current;
        void _removed;
        return rest;
      });
    }
  };

  const primaryMissing = sessionsLoaded && !sessionsError && Boolean(primarySession) && !sessions.some((item) => item.name === primarySession);

  return (
    <div className="space-y-5">
      <ServerStrip server={server.data} sessions={sessions} primarySession={primarySession} />

      {sessionsError ? <ErrorNote message={sessionsError} onRetry={refreshSessions} retryLabel={tr('Retry', 'إعادة المحاولة')} /> : null}
      {primaryMissing ? (
        <ErrorNote
          message={tr(
            `The primary sender "${primarySession}" does not exist on the WAHA server, so automatic messages cannot be sent. Create it or pick another session as primary.`,
            `المرسل الرئيسي "${primarySession}" غير موجود على خادم WAHA، لذا لن تُرسل الرسائل التلقائية. أنشئه أو اختر جلسة أخرى كمرسل رئيسي.`
          )}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-[color:var(--text)]">
          {tr('Sessions', 'الجلسات')}
          {sessions.length > 0 ? <span className="ms-2 text-sm font-normal text-[color:var(--text-subtle)]">{sessions.length}</span> : null}
        </h2>
        <div className="flex items-center gap-2">
          <Button icon={<FiRefreshCw className="size-4" />} onClick={() => { refreshSessions(); server.reload(); }}>
            {tr('Refresh', 'تحديث')}
          </Button>
          <Button variant="primary" icon={<FiPlus className="size-4" />} onClick={() => setDialog({ kind: 'create' })}>
            {tr('New session', 'جلسة جديدة')}
          </Button>
        </div>
      </div>

      {!sessionsLoaded ? (
        <Card>
          <LoadingBlock label={tr('Loading sessions…', 'جارٍ تحميل الجلسات…')} />
        </Card>
      ) : sessions.length === 0 && !sessionsError ? (
        <Card>
          <EmptyState
            icon={<FiServer />}
            title={tr('No sessions yet', 'لا توجد جلسات بعد')}
            description={tr('Create a session, link a phone with the QR code, and the site can start sending WhatsApp messages.', 'أنشئ جلسة واربط هاتفاً برمز QR ليبدأ الموقع بإرسال رسائل واتساب.')}
            action={
              <Button variant="primary" icon={<FiPlus className="size-4" />} onClick={() => setDialog({ kind: 'create' })}>
                {tr('Create the first session', 'إنشاء أول جلسة')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {sessions.map((session) => (
            <SessionCard
              key={session.name}
              session={session}
              busy={busy[session.name] ?? null}
              onCommand={(command) => void runCommand(session.name, command)}
              onOpen={setDialog}
            />
          ))}
        </div>
      )}

      {dialog?.kind === 'create' ? (
        <CreateSessionModal
          existing={sessions.map((item) => item.name)}
          onClose={() => setDialog(null)}
          onCreated={(name, overview) => {
            applyOverview(overview);
            setDialog({ kind: 'link', name });
          }}
        />
      ) : null}
      {dialog?.kind === 'link' ? (
        <LinkModal name={dialog.name} busy={busy[dialog.name] ?? null} onClose={() => setDialog(null)} onCommand={(command) => void runCommand(dialog.name, command)} />
      ) : null}
      {dialog?.kind === 'screenshot' ? <ScreenshotModal name={dialog.name} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'profile' ? <ProfileModal name={dialog.name} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'config' ? <ConfigModal name={dialog.name} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
