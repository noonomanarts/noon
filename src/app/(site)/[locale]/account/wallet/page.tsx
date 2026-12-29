import { redirect } from 'next/navigation';
import { isLocale, type Locale } from '@/lib/locale';
import { getCurrentUser } from '@/lib/session';
import { getWalletByUserId, getWalletTransactions } from '@/lib/db/wallet';
import { WalletSection } from '@/components/site/WalletSection';

export default async function AccountWalletPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : 'en';
  const query = await searchParams;
  // Rendered as a link, so accept only pages of this site.
  const requestedReturnUrl = typeof query.returnUrl === 'string' ? query.returnUrl : '';
  const returnUrl =
    requestedReturnUrl.startsWith(`/${locale}/`) && !/[\\]|\/\/|:/.test(requestedReturnUrl)
      ? requestedReturnUrl
      : undefined;
  const requestedAmount = typeof query.amount === 'string' ? Number(query.amount) : NaN;
  const suggestedAmount =
    Number.isFinite(requestedAmount) && requestedAmount > 0 ? Number(requestedAmount.toFixed(3)) : undefined;

  const user = await getCurrentUser();
  if (!user) {
    const backTo = returnUrl
      ? `/${locale}/account/wallet?returnUrl=${encodeURIComponent(returnUrl)}${suggestedAmount ? `&amount=${suggestedAmount}` : ''}`
      : `/${locale}/account/wallet`;
    redirect(`/${locale}/login?next=${encodeURIComponent(backTo)}`);
  }

  let wallet = await getWalletByUserId(user.id);
  if (!wallet) {
    wallet = {
      id: '',
      user_id: user.id,
      balance: 0,
      available_balance: 0,
      blocked_balance: 0,
      currency: 'OMR',
      created_at: new Date(),
      updated_at: new Date(),
    };
  }

  const transactions = wallet.id ? await getWalletTransactions(wallet.id) : [];

  return (
    <WalletSection
      wallet={wallet}
      transactions={transactions}
      locale={locale}
      returnUrl={returnUrl}
      suggestedAmount={suggestedAmount}
      topupJustFinished={typeof query.topup === 'string'}
    />
  );
}
