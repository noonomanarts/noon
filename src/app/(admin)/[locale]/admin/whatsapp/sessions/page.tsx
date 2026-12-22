import { redirect } from 'next/navigation';
import { isLocale } from '@/lib/locale';

/** Sessions now live on the hub landing page; old links keep working. */
export default async function AdminWhatsAppSessionsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect(`/${isLocale(locale) ? locale : 'en'}/admin/whatsapp`);
}
