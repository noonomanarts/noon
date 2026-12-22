import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AdminWhatsAppPageClient from '@/components/admin/AdminWhatsAppPageClient';
import { getAllUsers, getSessionUserById } from '@/lib/db/users';
import { isLocale, type Locale } from '@/lib/locale';
import { readSessionUserId } from '@/lib/sessionToken';

export default async function AdminWhatsAppBroadcastPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : 'en';

  // This page reads the customer list, so it checks the admin itself instead
  // of relying on the hub layout (a page can render before its layout redirects).
  const sessionId = readSessionUserId(await cookies());
  if (!sessionId) {
    redirect(`/${locale}/login`);
  }

  const user = await getSessionUserById(sessionId);
  if (!user || user.role !== 'ADMIN') {
    redirect(`/${locale}/account`);
  }

  const users = await getAllUsers({ status: 'ACTIVE', take: 1000 });

  return (
    <AdminWhatsAppPageClient
      locale={locale}
      users={users.map((item) => ({
        id: item.id,
        fullName: item.fullName,
        email: item.email,
        phoneNumber: item.phoneNumber,
        role: item.role,
      }))}
    />
  );
}
