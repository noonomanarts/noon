import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import WhatsAppHubShell from '@/components/admin/whatsapp/WhatsAppHubShell';
import { getSessionUserById } from '@/lib/db/users';
import { isLocale, type Locale } from '@/lib/locale';
import { readSessionUserId } from '@/lib/sessionToken';

/**
 * Shared frame of the WhatsApp hub: admin-only gate, header, section tabs and
 * the session context every page below reads.
 */
export default async function AdminWhatsAppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : 'en';

  const sessionId = readSessionUserId(await cookies());
  if (!sessionId) {
    redirect(`/${locale}/login`);
  }

  const user = await getSessionUserById(sessionId);
  if (!user || user.role !== 'ADMIN') {
    redirect(`/${locale}/account`);
  }

  return <WhatsAppHubShell locale={locale}>{children}</WhatsAppHubShell>;
}
