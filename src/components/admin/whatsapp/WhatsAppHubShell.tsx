'use client';

import type { ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  FiFileText,
  FiInbox,
  FiSend,
  FiSmartphone,
  FiTool,
  FiUser,
  FiUsers,
} from 'react-icons/fi';
import { AnimatedTabs, type AnimatedTabItem } from '@/components/ui/AnimatedTabs';
import type { Locale } from '@/lib/locale';
import type { WaSessionStatus } from '@/lib/whatsapp/adminTypes';
import { WhatsAppHubProvider, useWaHub } from '@/components/admin/whatsapp/hub';
import { Pill, inputClass, type PillTone } from '@/components/admin/whatsapp/ui';

type HubTab = 'sessions' | 'chats' | 'broadcast' | 'contacts' | 'groups' | 'templates' | 'tools';

const TAB_PATHS: Record<HubTab, string> = {
  sessions: '',
  chats: '/chats',
  broadcast: '/broadcast',
  contacts: '/contacts',
  groups: '/groups',
  templates: '/templates',
  tools: '/tools',
};

/** Tabs whose content acts on the session picked in the header. */
const SESSION_BOUND: ReadonlySet<HubTab> = new Set(['chats', 'contacts', 'groups', 'tools']);

export function sessionStatusMeta(status: WaSessionStatus, tr: (en: string, ar: string) => string): { label: string; tone: PillTone; pulse: boolean } {
  switch (status) {
    case 'WORKING':
      return { label: tr('Connected', 'متصل'), tone: 'green', pulse: false };
    case 'SCAN_QR_CODE':
      return { label: tr('Waiting for link', 'بانتظار الربط'), tone: 'amber', pulse: true };
    case 'STARTING':
      return { label: tr('Starting', 'جارٍ التشغيل'), tone: 'blue', pulse: true };
    case 'PASSKEY_REQUIRED':
    case 'PASSKEY_CONFIRMATION_REQUIRED':
      return { label: tr('Passkey needed', 'مطلوب مفتاح المرور'), tone: 'amber', pulse: true };
    case 'FAILED':
      return { label: tr('Failed', 'فشل'), tone: 'red', pulse: false };
    case 'STOPPED':
      return { label: tr('Stopped', 'متوقف'), tone: 'gray', pulse: false };
    default:
      return { label: tr('Unknown', 'غير معروف'), tone: 'gray', pulse: false };
  }
}

function resolveTab(pathname: string, basePath: string): HubTab {
  const rest = pathname.startsWith(basePath) ? pathname.slice(basePath.length) : '';
  const segment = rest.split('/').filter(Boolean)[0] ?? '';
  return segment in TAB_PATHS ? (segment as HubTab) : 'sessions';
}

function HubHeader({ basePath }: { basePath: string }) {
  const { tr, sessions, session, setSession, activeSession, primarySession } = useWaHub();
  const pathname = usePathname();
  const router = useRouter();
  const tab = resolveTab(pathname, basePath);
  const needsAttention = sessions.filter((item) => item.status !== 'WORKING').length;

  const tabs: AnimatedTabItem<HubTab>[] = [
    { value: 'sessions', label: tr('Sessions', 'الجلسات'), icon: <FiSmartphone className="size-4" />, badge: needsAttention > 0 ? needsAttention : undefined },
    { value: 'chats', label: tr('Inbox', 'المحادثات'), icon: <FiInbox className="size-4" /> },
    { value: 'broadcast', label: tr('Broadcast', 'إرسال جماعي'), icon: <FiSend className="size-4" /> },
    { value: 'contacts', label: tr('Contacts', 'جهات الاتصال'), icon: <FiUser className="size-4" /> },
    { value: 'groups', label: tr('Groups', 'المجموعات'), icon: <FiUsers className="size-4" /> },
    { value: 'templates', label: tr('Templates', 'القوالب'), icon: <FiFileText className="size-4" /> },
    { value: 'tools', label: tr('Tools', 'الأدوات'), icon: <FiTool className="size-4" /> },
  ];

  const status = activeSession ? sessionStatusMeta(activeSession.status, tr) : null;

  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[color:var(--text)]">{tr('WhatsApp', 'واتساب')}</h1>
          <p className="mt-1 text-sm text-[color:var(--text-muted)]">
            {tr('Accounts, conversations and campaigns in one place.', 'الحسابات والمحادثات والحملات في مكان واحد.')}
          </p>
        </div>

        {SESSION_BOUND.has(tab) && sessions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {status ? (
              <Pill tone={status.tone} dot pulse={status.pulse}>
                {status.label}
              </Pill>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-[color:var(--text-muted)]">
              <span className="shrink-0 whitespace-nowrap">{tr('Working session', 'جلسة العمل')}</span>
              <select
                value={session}
                onChange={(event) => setSession(event.target.value)}
                className={`${inputClass} min-w-40 py-1.5 font-semibold`}
              >
                {sessions.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                    {item.me?.phone ? ` · +${item.me.phone}` : ''}
                    {item.isPrimary ? ` · ${tr('primary', 'الرئيسية')}` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : tab === 'broadcast' || tab === 'templates' ? (
          <Pill tone={primarySession ? 'blue' : 'amber'}>
            {primarySession
              ? tr(`Sends through "${primarySession}"`, `الإرسال عبر "${primarySession}"`)
              : tr('No primary sender set', 'لم يتم تحديد المرسل الرئيسي')}
          </Pill>
        ) : null}
      </div>

      <AnimatedTabs
        items={tabs}
        value={tab}
        onValueChange={(next) => router.push(`${basePath}${TAB_PATHS[next]}`)}
        variant="underline"
        ariaLabel={tr('WhatsApp sections', 'أقسام واتساب')}
        className="w-full"
      />
    </header>
  );
}

export default function WhatsAppHubShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const basePath = `/${locale}/admin/whatsapp`;
  return (
    <WhatsAppHubProvider locale={locale}>
      <div className="space-y-5">
        <HubHeader basePath={basePath} />
        {children}
      </div>
    </WhatsAppHubProvider>
  );
}
