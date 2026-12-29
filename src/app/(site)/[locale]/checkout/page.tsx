import CheckoutPageClient from '@/components/site/CheckoutPageClient';
import { isLocale, type Locale } from '@/lib/locale';
import { getCurrentUser } from '@/lib/session';

export default async function CheckoutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : 'en';
  const user = await getCurrentUser();

  return (
    <CheckoutPageClient
      locale={locale}
      defaultRecipient={{ fullName: user?.fullName ?? '', phone: user?.phoneNumber ?? '' }}
    />
  );
}
