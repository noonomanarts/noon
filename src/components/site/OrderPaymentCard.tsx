'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatNoonDateTime } from '@/lib/dateTime';
import type { Locale } from '@/lib/locale';
import { formatAmountWithCurrency } from '@/lib/formatNumber';
import { getFriendlyError } from '@/lib/friendlyErrors';
import { PayAlert, PayMethodChoice, SecurePaymentNote, primaryButtonClass } from '@/components/site/PaymentUi';
import { getPaymentMethodLabel } from '@/lib/paymentMethod';
import { confirmAmwalPayment, getAmwalCheckoutErrorPayload, startAmwalCheckout } from '@/lib/amwalClient';

type WalletPayload = {
  balance: number;
  available_balance: number;
  currency: string;
};

type EventPaymentResult = {
  success: boolean;
  booking?: {
    bookingNumber?: string;
    paymentStatus?: string;
    paymentMethod?: string | null;
    paidAt?: string | null;
  };
  wallet?: WalletPayload;
  checkout?: {
    scriptUrl: string;
    config: Record<string, unknown>;
    reference?: string;
  };
  error?: string;
};

type OrderPaymentCardProps = {
  locale: Locale;
  orderType: 'class' | 'event' | 'shop';
  orderId: string;
  orderStatus: string;
  paymentStatus: string | null;
  paymentMethod: string | null;
  totalAmount: number | null;
  currency: string;
  paidAt?: string | Date | null;
};

const PAYABLE_EVENT_STATUSES = new Set(['CLIENT_CONFIRMED', 'PENDING_PAYMENT']);

function formatAmount(value: number | null, currency: string, locale: Locale) {
  return formatAmountWithCurrency(Number.isFinite(value ?? NaN) ? value : null, currency, { locale });
}

function formatDateTime(locale: Locale, value: string | Date | null | undefined) {
  if (!value) return null;

  return formatNoonDateTime(value, locale === 'ar' ? 'ar-OM-u-nu-latn' : 'en-OM', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getStatusBadgeClasses(status: string) {
  switch (status) {
    case 'PAID':
      return 'bg-emerald-100 text-emerald-800';
    case 'REFUNDED':
      return 'bg-sky-100 text-sky-800';
    case 'FAILED':
      return 'bg-rose-100 text-rose-800';
    default:
      return 'bg-amber-100 text-amber-800';
  }
}

export function OrderPaymentCard({
  locale,
  orderType,
  orderId,
  orderStatus,
  paymentStatus,
  paymentMethod,
  totalAmount,
  currency,
  paidAt,
}: OrderPaymentCardProps) {
  const isArabic = locale === 'ar';
  const router = useRouter();

  const [wallet, setWallet] = useState<WalletPayload | null>(null);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [currentPaymentStatus, setCurrentPaymentStatus] = useState(paymentStatus ?? 'PENDING');
  const [currentPaymentMethod, setCurrentPaymentMethod] = useState<string | null>(paymentMethod);
  const [currentPaidAt, setCurrentPaidAt] = useState<string | Date | null | undefined>(paidAt);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'ONLINE' | 'WALLET'>('ONLINE');

  const normalizedTotalAmount = useMemo(() => {
    const parsed = typeof totalAmount === 'number' ? totalAmount : Number(totalAmount);
    return Number.isFinite(parsed) ? Number(parsed.toFixed(3)) : null;
  }, [totalAmount]);

  const hasAmount = normalizedTotalAmount !== null && normalizedTotalAmount > 0;
  const canPayEventOrder =
    orderType === 'event' &&
    currentPaymentStatus !== 'PAID' &&
    orderStatus !== 'CANCELLED' &&
    hasAmount &&
    PAYABLE_EVENT_STATUSES.has(orderStatus);
  const waitingForAmount = orderType === 'event' && currentPaymentStatus !== 'PAID' && !hasAmount;
  const waitingForApproval =
    orderType === 'event' &&
    currentPaymentStatus !== 'PAID' &&
    hasAmount &&
    orderStatus !== 'CANCELLED' &&
    !PAYABLE_EVENT_STATUSES.has(orderStatus);
  const walletBalance = wallet?.balance ?? 0;
  const hasEnoughBalance = walletBalance >= (normalizedTotalAmount ?? 0);

  const t = {
    title: isArabic ? 'الدفع' : 'Payment',
    total: isArabic ? 'المبلغ' : 'Amount',
    method: isArabic ? 'طريقة الدفع' : 'Paid by',
    processing: isArabic ? 'لحظة من فضلك...' : 'One moment...',
    paid: isArabic ? 'مدفوع' : 'Paid',
    pending: isArabic ? 'لم يُدفع بعد' : 'Not paid yet',
    refunded: isArabic ? 'تم إرجاع المبلغ' : 'Refunded',
    failed: isArabic ? 'لم يتم الدفع' : 'Payment failed',
    waitingAmount: isArabic
      ? 'سنحدد السعر النهائي، ثم يمكنك الدفع من هنا.'
      : 'We will set the final price. Then you can pay here.',
    waitingApproval: isArabic
      ? 'فريقنا يراجع طلبك. يمكنك الدفع بعد الموافقة.'
      : 'Our team is checking your request. You can pay once it is approved.',
    paidHint: isArabic ? 'استلمنا المبلغ. شكراً لك.' : 'We received your payment. Thank you.',
    paidAt: isArabic ? 'تاريخ الدفع' : 'Paid on',
    readyToPay: isArabic ? 'حجزك جاهز. ادفع الآن لتأكيده.' : 'Your booking is ready. Pay now to confirm it.',
    cancelled: isArabic ? 'تم إلغاء هذا الطلب.' : 'This order has been cancelled.',
    retry: isArabic ? 'لم يتم الدفع. يمكنك المحاولة مرة أخرى.' : 'The payment did not go through. You can try again.',
    paymentSuccess: isArabic ? 'تم الدفع بنجاح.' : 'Payment complete.',
  };

  const paymentStatusLabel =
    currentPaymentStatus === 'PAID'
      ? t.paid
      : currentPaymentStatus === 'REFUNDED'
        ? t.refunded
        : currentPaymentStatus === 'FAILED'
          ? t.failed
          : t.pending;

  const paymentMethodLabel = getPaymentMethodLabel(currentPaymentMethod, locale);

  const loadWallet = useCallback(async () => {
    if (!canPayEventOrder) {
      return;
    }

    setLoadingWallet(true);
    try {
      const response = await fetch('/api/wallet/balance', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Failed to load wallet');
      }

      setWallet(payload as WalletPayload);
    } catch {
      // Paying by card does not need the wallet, so just leave that choice out.
      setWallet(null);
    } finally {
      setLoadingWallet(false);
    }
  }, [canPayEventOrder]);

  useEffect(() => {
    if (canPayEventOrder) {
      void loadWallet();
    }
  }, [canPayEventOrder, loadWallet]);

  useEffect(() => {
    if (selectedPaymentMethod === 'WALLET' && !hasEnoughBalance) {
      setSelectedPaymentMethod('ONLINE');
    }
  }, [hasEnoughBalance, selectedPaymentMethod]);

  const handlePay = async () => {
    if (!canPayEventOrder) {
      return;
    }

    setError(null);
    setMessage(null);
    setProcessing(true);

    try {
      const response = await fetch(`/api/public/event-bookings/${orderId}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: selectedPaymentMethod,
          locale,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as EventPaymentResult;

      if (!response.ok) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Failed to process payment');
      }

      if (payload.checkout) {
        const reference = payload.checkout.reference || payload.booking?.bookingNumber;
        if (!reference) {
          throw new Error(isArabic ? 'بيانات الدفع غير مكتملة.' : 'Payment details are incomplete.');
        }

        await startAmwalCheckout({
          checkout: payload.checkout,
          onComplete: async (gatewayPayload) => {
            const { ok, payload: callbackPayload } = await confirmAmwalPayment<{
              error?: string;
              paymentStatus?: string;
            }>('/api/public/event-bookings/payment/callback', { reference, gatewayPayload });

            if (!ok || callbackPayload.paymentStatus !== 'PAID') {
              setError(
                callbackPayload.paymentStatus === 'PENDING'
                  ? (isArabic
                      ? 'الدفع قيد المعالجة. سيتم تحديث الحالة فور تأكيد البنك.'
                      : 'Your payment is still being processed. The status will update once the bank confirms it.')
                  : (isArabic ? 'فشل تأكيد الدفع.' : 'Payment was not completed.')
              );
              router.refresh();
              return;
            }

            setCurrentPaymentStatus('PAID');
            setCurrentPaymentMethod('ONLINE');
            setCurrentPaidAt(new Date().toISOString());
            setMessage(t.paymentSuccess);
            router.refresh();
          },
          onConfirmError: () => {
            setError(
              isArabic
                ? `تعذّر تسجيل الدفع بسبب مشكلة في الاتصال. إذا تم الخصم من بطاقتك فلا تدفع مرة أخرى؛ حدّث الصفحة بعد قليل أو تواصل معنا واذكر المرجع ${reference}.`
                : `We could not record your payment because of a connection problem. If your card was charged, do not pay again — refresh this page in a moment or contact us with reference ${reference}.`
            );
          },
          onCancel: () => {
            setError(isArabic ? 'تم إلغاء الدفع.' : 'Payment was cancelled.');
          },
          onError: async (gatewayPayload) => {
            await fetch('/api/public/event-bookings/payment/callback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference, gatewayPayload: getAmwalCheckoutErrorPayload(gatewayPayload) }),
            }).catch(() => undefined);
            setError(isArabic ? 'فشل الدفع. يرجى المحاولة مرة أخرى.' : 'Payment failed. Please try again.');
          },
        });
        return;
      }

      setCurrentPaymentStatus(payload.booking?.paymentStatus ?? 'PAID');
      setCurrentPaymentMethod(payload.booking?.paymentMethod ?? 'WALLET');
      setCurrentPaidAt(payload.booking?.paidAt ?? new Date().toISOString());
      if (payload.wallet) {
        setWallet(payload.wallet);
      }
      setMessage(t.paymentSuccess);
      router.refresh();
    } catch (paymentError) {
      setError(getFriendlyError(paymentError, locale));
    } finally {
      setProcessing(false);
    }
  };

  let helperText = t.paidHint;
  if (orderStatus === 'CANCELLED') {
    helperText = t.cancelled;
  } else if (currentPaymentStatus === 'FAILED') {
    helperText = t.retry;
  } else if (waitingForAmount) {
    helperText = t.waitingAmount;
  } else if (waitingForApproval) {
    helperText = t.waitingApproval;
  } else if (canPayEventOrder) {
    helperText = t.readyToPay;
  }

  const canUseWallet = wallet !== null && walletBalance > 0 && hasEnoughBalance;
  const amountLabel = formatAmount(normalizedTotalAmount, currency, locale);
  const paidAtLabel = formatDateTime(locale, currentPaidAt);

  return (
    <section className="border border-[color:var(--border)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-[color:var(--text)]">{t.title}</h2>
        <span className={`inline-flex shrink-0 px-3 py-1.5 text-base font-semibold ${getStatusBadgeClasses(currentPaymentStatus)}`}>
          {paymentStatusLabel}
        </span>
      </div>
      <p className="mt-2 text-base leading-7 text-[color:var(--text-muted)]">{helperText}</p>

      <dl className="mt-4 space-y-3 text-base text-[color:var(--text)]">
        {hasAmount ? (
          <div className="flex items-baseline justify-between gap-4">
            <dt>{t.total}</dt>
            <dd className="text-2xl font-bold">{amountLabel}</dd>
          </div>
        ) : null}
        {currentPaymentStatus === 'PAID' && currentPaymentMethod ? (
          <div className="flex justify-between gap-4"><dt>{t.method}</dt><dd className="font-semibold">{paymentMethodLabel}</dd></div>
        ) : null}
        {paidAtLabel ? (
          <div className="flex justify-between gap-4"><dt>{t.paidAt}</dt><dd className="font-semibold">{paidAtLabel}</dd></div>
        ) : null}
      </dl>

      {message ? <div className="mt-4"><PayAlert tone="success">{message}</PayAlert></div> : null}
      {error ? <div className="mt-4"><PayAlert tone="error">{error}</PayAlert></div> : null}

      {canPayEventOrder ? (
        <div className="mt-5">
          {/* The choice only appears when there really is one. */}
          {canUseWallet ? (
            <div className="mb-4">
              <PayMethodChoice
                locale={locale}
                value={selectedPaymentMethod}
                balance={formatAmount(walletBalance, currency, locale)}
                onChange={setSelectedPaymentMethod}
              />
            </div>
          ) : null}
          <button type="button" onClick={() => void handlePay()} disabled={processing || loadingWallet} className={primaryButtonClass}>
            {processing ? t.processing : isArabic ? `ادفع ${amountLabel}` : `Pay ${amountLabel}`}
          </button>
          <SecurePaymentNote locale={locale} />
        </div>
      ) : null}
    </section>
  );
}
