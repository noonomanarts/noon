'use client';

import { getFriendlyError } from '@/lib/friendlyErrors';
import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FiArrowRight, FiPlus, FiX } from 'react-icons/fi';
import type { Wallet, WalletTransaction } from '@/lib/db/types';
import { PayAlert, SecurePaymentNote, primaryButtonClass, secondaryButtonClass } from '@/components/site/PaymentUi';
import { formatNotificationContent } from '@/lib/notifications/formatNotification';
import { formatAmountWithCurrency, formatPlainNumber } from '@/lib/formatNumber';
import {
  buildAmwalErrorUiMessage,
  getAmwalCheckoutErrorPayload,
  isGenericAmwalCheckoutFailure,
  startAmwalCheckout,
  confirmAmwalPayment,
} from '@/lib/amwalClient';

type WalletTopupCheckoutPayload = {
  payment?: {
    reference?: string;
    returnUrl?: string;
    checkout?: {
      scriptUrl: string;
      config: Record<string, unknown>;
    };
  };
  error?: string;
};

type WalletTopupStatusPayload = {
  payment?: {
    status?: string;
  };
  diagnostics?: {
    failureReason?: string | null;
    gatewayMessage?: string | null;
    gatewayDetail?: string | null;
    environment?: string | null;
    responseCode?: string | null;
  };
};

const TRANSACTION_LABELS: Record<string, { ar: string; en: string }> = {
  DEPOSIT: { ar: 'إضافة رصيد', en: 'Money added' },
  ADMIN_CREDIT: { ar: 'رصيد من نون', en: 'Credit from Noon' },
  ADMIN_DEDUCT: { ar: 'خصم من نون', en: 'Taken by Noon' },
  SHOP_PURCHASE: { ar: 'شراء من الموقع', en: 'Purchase' },
  CLASS_BOOKING: { ar: 'حجز ورشة', en: 'Class booking' },
  EVENT_BOOKING: { ar: 'حجز فعالية', en: 'Event booking' },
  POINTS_CONVERSION: { ar: 'تحويل نقاط', en: 'Points changed to money' },
  REFUND: { ar: 'مبلغ مسترجع', en: 'Refund' },
  REFUNDED: { ar: 'مبلغ مسترجع', en: 'Refund' },
  TRANSFER_IN: { ar: 'تحويل وصلك', en: 'Money received' },
  TRANSFER_OUT: { ar: 'تحويل أرسلته', en: 'Money sent' },
  WITHDRAWAL_REQUEST: { ar: 'طلب سحب نقدي', en: 'Cash withdrawal' },
};

function getTransactionLabel(type: string, isArabic: boolean): string {
  const label = TRANSACTION_LABELS[type];
  if (label) return isArabic ? label.ar : label.en;
  return type.replace(/_/g, ' ');
}

interface WalletSectionProps {
  wallet: Wallet;
  transactions: WalletTransaction[];
  locale: 'en' | 'ar';
  /** Page to go back to after topping up (e.g. the checkout). */
  returnUrl?: string;
  /** Amount the shopper is short of; prefilled so nothing has to be typed. */
  suggestedAmount?: number;
  /** The visitor is coming back from the payment window. */
  topupJustFinished?: boolean;
}

export function WalletSection({
  wallet,
  transactions,
  locale,
  returnUrl,
  suggestedAmount,
  topupJustFinished = false,
}: WalletSectionProps) {
  const router = useRouter();
  const [walletData, setWalletData] = useState(wallet);
  const [transactionsData, setTransactionsData] = useState(transactions);
  const [transactionsPage, setTransactionsPage] = useState(1);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showDepositModal, setShowDepositModal] = useState(Boolean(suggestedAmount) && !topupJustFinished);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [depositAmount, setDepositAmount] = useState(suggestedAmount ? String(suggestedAmount) : '');
  const [depositDescription, setDepositDescription] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawDescription, setWithdrawDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [topupPaid, setTopupPaid] = useState(false);
  const [cancelingTransactionId, setCancelingTransactionId] = useState<string | null>(null);

  // Bonus points state
  const [bonusPoints, setBonusPoints] = useState(0);
  const [convertAmount, setConvertAmount] = useState('');
  const [convertLoading, setConvertLoading] = useState(false);
  const [conversionRate, setConversionRate] = useState(0.05);

  const isArabic = locale === 'ar';
  const transactionsPerPage = 8;
  const blockedBalance = walletData.blocked_balance ?? 0;
  const money = (value: number) => formatAmountWithCurrency(value, walletData.currency, { locale });
  // The server only accepts this page as the return page of a top-up, so the
  // checkout link travels along as a query parameter.
  const topupReturnUrl = returnUrl
    ? `/${locale}/account/wallet?returnUrl=${encodeURIComponent(returnUrl)}${suggestedAmount ? `&amount=${suggestedAmount}` : ''}`
    : `/${locale}/account/wallet`;

  const buildFailureMessage = useCallback((reason?: string | null, code?: string | null, detail?: string | null, environment?: string | null) => {
    return buildAmwalErrorUiMessage({
      locale,
      context: 'wallet-topup',
      reason,
      code,
      detail,
      environment,
    });
  }, [locale]);

  const redirectWithTopupStatus = useCallback((
    status: 'paid' | 'failed' | 'cancelled' | 'pending',
    reference?: string,
    targetPath?: string,
    reason?: string,
  ) => {
    if (typeof window === 'undefined') return;
    const fallbackTarget = `/${locale}/account/wallet`;
    const destination = new URL(targetPath && targetPath.startsWith('/') ? targetPath : fallbackTarget, window.location.origin);
    destination.searchParams.set('topup', status);
    if (reference) {
      destination.searchParams.set('reference', reference);
    }
    if (reason) {
      destination.searchParams.set('reason', reason);
    }
    window.location.href = `${destination.pathname}${destination.search}`;
  }, [locale]);

  const transactionsTotalPages = Math.max(1, Math.ceil(transactionsData.length / transactionsPerPage));
  const effectiveTransactionsPage = Math.min(transactionsPage, transactionsTotalPages);
  const paginatedTransactions = useMemo(() => {
    const start = (effectiveTransactionsPage - 1) * transactionsPerPage;
    return transactionsData.slice(start, start + transactionsPerPage);
  }, [transactionsData, effectiveTransactionsPage]);

  const playNotificationSound = () => {
    if (typeof window === 'undefined') return;
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    try {
      const audioContext = new AudioContextClass();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.value = 740;
      gainNode.gain.value = 0.07;

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.12);
      oscillator.onended = () => {
        audioContext.close();
      };
    } catch {
      // Ignore playback errors
    }
  };

  useEffect(() => {
    setWalletData(wallet);
    setTransactionsData(transactions);
  }, [wallet, transactions]);

  // Fetch bonus points and conversion rate on mount
  useEffect(() => {
    const fetchPoints = async () => {
      try {
        const res = await fetch('/api/wallet/points');
        if (res.ok) {
          const data = await res.json() as { points?: number };
          setBonusPoints(data.points ?? 0);
        }
      } catch { /* ignore */ }
    };
    const fetchRate = async () => {
      try {
        const res = await fetch('/api/admin/settings/loyalty-rate');
        if (res.ok) {
          const data = await res.json() as { rate?: number };
          if (data.rate) setConversionRate(data.rate);
        }
      } catch { /* ignore */ }
    };
    void fetchPoints();
    void fetchRate();
  }, []);

  const refreshWalletBalance = useCallback(async () => {
    try {
      const response = await fetch('/api/wallet/balance');
      if (!response.ok) return;
      const data = await response.json();
      setWalletData((prev) => ({
        ...prev,
        balance: typeof data.balance === 'number' ? data.balance : prev.balance,
        available_balance: typeof data.available_balance === 'number' ? data.available_balance : prev.available_balance,
        blocked_balance: typeof data.blocked_balance === 'number' ? data.blocked_balance : prev.blocked_balance,
        currency: typeof data.currency === 'string' ? data.currency : prev.currency,
      }));
    } catch {
      // ignore refresh errors
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const searchParams = new URLSearchParams(window.location.search);
    const topupStatus = searchParams.get('topup');
    const reference = searchParams.get('reference');
    const failureReason = searchParams.get('reason');

    if (!topupStatus) return;

    if (topupStatus === 'paid') {
      setMessage(isArabic ? 'تم الدفع. أضفنا المبلغ إلى محفظتك.' : 'Payment complete. The money is in your wallet.');
      setTopupPaid(true);
      void refreshWalletBalance();
      return;
    }

    if (topupStatus === 'cancelled') {
      setMessage(isArabic ? 'تم إلغاء الدفع. لم يُخصم شيء من بطاقتك.' : 'You cancelled. Your card was not charged.');
      return;
    }

    if (topupStatus === 'failed') {
      setMessage(buildFailureMessage(failureReason));

      if (reference && isGenericAmwalCheckoutFailure(failureReason)) {
        void fetch(`/api/wallet/topup/status?reference=${encodeURIComponent(reference)}`, {
          cache: 'no-store',
        })
          .then(async (response) => {
            const payload = (await response.json().catch(() => ({}))) as WalletTopupStatusPayload;
            if (!response.ok) return;

            setMessage(buildFailureMessage(
              payload.diagnostics?.gatewayMessage || payload.diagnostics?.failureReason,
              payload.diagnostics?.responseCode,
              payload.diagnostics?.gatewayDetail,
              payload.diagnostics?.environment,
            ));
          })
          .catch(() => undefined);
      }

      return;
    }

    if (topupStatus === 'pending' && reference) {
      void fetch(`/api/wallet/topup/status?reference=${encodeURIComponent(reference)}`, {
        cache: 'no-store',
      })
        .then(async (response) => {
          const payload = (await response.json().catch(() => ({}))) as WalletTopupStatusPayload;

          if (payload.payment?.status === 'PAID') {
            setMessage(isArabic ? 'تم الدفع. أضفنا المبلغ إلى محفظتك.' : 'Payment complete. The money is in your wallet.');
            setTopupPaid(true);
            await refreshWalletBalance();
            return;
          }

          if (payload.payment?.status === 'FAILED') {
            setMessage(buildFailureMessage(
              payload.diagnostics?.gatewayMessage || payload.diagnostics?.failureReason,
              payload.diagnostics?.responseCode,
              payload.diagnostics?.gatewayDetail,
              payload.diagnostics?.environment,
            ));
            return;
          }

          setMessage(
            isArabic
              ? 'تم استلام طلب الدفع، ويتم تحديث حالة الشحن الآن.'
              : 'Payment was received and the top-up status is being updated.'
          );
        })
        .catch(() => {
          setMessage(
            isArabic
              ? 'تم إنشاء الدفع. تحقّق من حالة الشحن بعد لحظات.'
              : 'Payment was created. Check the top-up status again in a moment.'
          );
        });
    }
  }, [buildFailureMessage, isArabic, refreshWalletBalance]);

  useEffect(() => {
    const source = new EventSource('/api/stream');

    const handleWalletUpdated = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as {
          balance?: number;
          available_balance?: number;
          blocked_balance?: number;
          currency?: string;
        };

        setWalletData((prev) => ({
          ...prev,
          balance: data.balance ?? prev.balance,
          available_balance: data.available_balance ?? prev.available_balance,
          blocked_balance: data.blocked_balance ?? prev.blocked_balance,
          currency: data.currency ?? prev.currency,
        }));
        if (typeof data.balance !== 'number' || typeof data.available_balance !== 'number') {
          void refreshWalletBalance();
        }
      } catch {
        // Ignore malformed event
      }
    };

    const handleWalletNotification = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as { messageEn?: string; messageAr?: string };
        const text = isArabic ? data.messageAr : data.messageEn;
        if (text) {
          setMessage(text);
          playNotificationSound();
        }
        void refreshWalletBalance();
      } catch {
        // Ignore malformed event
      }
    };

    const handleNotificationCreated = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as {
          notification?: {
            type?: string;
            title?: string;
            message?: string;
            data?: Record<string, unknown> | null;
          };
        };
        const notification = data.notification;
        const localized = notification?.type
          ? formatNotificationContent(
              {
                type: notification.type,
                title: notification.title,
                message: notification.message,
                data: notification.data,
              },
              locale
            )
          : null;
        const text = localized?.message || notification?.message || notification?.title;
        if (text) {
          setMessage(text);
          playNotificationSound();
        }
      } catch {
        // Ignore malformed event
      }
    };

    source.addEventListener('wallet_updated', handleWalletUpdated as EventListener);
    source.addEventListener('wallet_notification', handleWalletNotification as EventListener);
    source.addEventListener('notification_created', handleNotificationCreated as EventListener);

    return () => {
      source.removeEventListener('wallet_updated', handleWalletUpdated as EventListener);
      source.removeEventListener('wallet_notification', handleWalletNotification as EventListener);
      source.removeEventListener('notification_created', handleNotificationCreated as EventListener);
      source.close();
    };
  }, [isArabic, locale, refreshWalletBalance]);

  // Escape closes whichever wallet dialog is open.
  useEffect(() => {
    if (!showDepositModal && !showWithdrawModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDepositModal(false);
        setShowWithdrawModal(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showDepositModal, showWithdrawModal]);

  const handleDeposit = () => {
    setMessage('');
    setDepositAmount(suggestedAmount && !topupPaid ? String(suggestedAmount) : '');
    setDepositDescription('');
    setShowDepositModal(true);
  };

  const handleWithdraw = () => {
    setMessage('');
    setWithdrawAmount('');
    setWithdrawDescription('');
    setShowWithdrawModal(true);
  };

  const submitDeposit = async () => {
    if (!depositAmount || parseFloat(depositAmount) <= 0) {
      setMessage(isArabic ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid amount');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/wallet/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: parseFloat(depositAmount),
          returnUrl: topupReturnUrl,
          metadata: {
            description: depositDescription || undefined,
            source: 'wallet_section',
            locale,
          },
        }),
      });

      if (response.ok) {
        const payload = (await response.json()) as WalletTopupCheckoutPayload;
        const payment = payload.payment;
        const checkout = payment?.checkout;
        const reference = typeof payment?.reference === 'string' ? payment.reference : undefined;
        const targetReturnUrl = typeof payment?.returnUrl === 'string' ? payment.returnUrl : topupReturnUrl;

        if (!checkout || !reference) {
          setMessage(isArabic ? 'تعذر تجهيز نافذة الدفع.' : 'Failed to prepare the payment window.');
          return;
        }

        setShowDepositModal(false);
        setMessage(isArabic ? 'سيتم فتح نافذة الدفع الآن.' : 'Opening the payment window now.');

        await startAmwalCheckout({
          checkout,
          onComplete: async (gatewayPayload) => {
            const { ok, payload: callbackPayload } = await confirmAmwalPayment<{
              error?: string;
              topupStatus?: string;
            }>('/api/wallet/topup/callback', { reference, gatewayPayload });

            if (!ok) {
              throw new Error(callbackPayload.error || 'Failed to confirm payment');
            }

            const topupStatus = callbackPayload.topupStatus === 'PAID'
              ? 'paid'
              : callbackPayload.topupStatus === 'CANCELLED'
                ? 'cancelled'
                : callbackPayload.topupStatus === 'FAILED'
                  ? 'failed'
                  : 'pending';

            redirectWithTopupStatus(topupStatus, reference, targetReturnUrl);
          },
          onConfirmError: () => {
            // The gateway finished but we could not record it. Do not report a
            // failure: show "being updated" and let the saved result be re-sent.
            redirectWithTopupStatus('pending', reference, targetReturnUrl);
          },
          onCancel: () => {
            redirectWithTopupStatus('cancelled', reference, targetReturnUrl);
          },
          onError: async (gatewayPayload) => {
            const errorPayload = getAmwalCheckoutErrorPayload(gatewayPayload);

            console.error('Amwal wallet top-up error:', gatewayPayload);

            await fetch('/api/wallet/topup/callback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference, gatewayPayload: errorPayload }),
            }).catch(() => undefined);

            redirectWithTopupStatus('failed', reference, targetReturnUrl);
          },
        });
      } else {
        const data = await response.json();
        setMessage(getFriendlyError(data.error, locale));
      }
    } catch {
      setMessage(isArabic ? 'خطأ في الاتصال' : 'Connection error');
    } finally {
      setLoading(false);
    }
  };

  const submitWithdraw = async () => {
    if (!withdrawAmount || parseFloat(withdrawAmount) <= 0) {
      setMessage(isArabic ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid amount');
      return;
    }

    if (parseFloat(withdrawAmount) > (walletData.available_balance || 0)) {
      setMessage(isArabic ? 'المقدار القابل للسحب غير كافٍ' : 'Insufficient withdrawable amount');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: parseFloat(withdrawAmount),
          reason: withdrawDescription || undefined,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const requestedAmount = parseFloat(withdrawAmount);
        setWalletData((prev) => ({
          ...prev,
          balance: Math.max(0, prev.balance - requestedAmount),
          available_balance: Math.max(0, (prev.available_balance || 0) - requestedAmount),
          blocked_balance: (prev.blocked_balance || 0) + requestedAmount,
        }));
        void refreshWalletBalance();
        if (data?.transaction) {
          setTransactionsData((prev) => [
            {
              id: data.transaction.id,
              wallet_id: walletData.id,
              amount: data.transaction.amount,
              type: 'WITHDRAWAL_REQUEST',
              reason: withdrawDescription || null,
              status: data.transaction.status || 'PENDING',
              created_at: data.transaction.created_at ? new Date(data.transaction.created_at) : new Date(),
            },
            ...prev,
          ]);
        }
        setMessage(isArabic ? 'تم إرسال طلب السحب بنجاح. سيتم مراجعته من قبل الإدارة.' : 'Withdrawal request submitted successfully. It will be reviewed by administration.');
        setShowWithdrawModal(false);
      } else {
        const data = await response.json();
        setMessage(data.error || (isArabic ? 'فشل في إرسال طلب السحب' : 'Failed to submit withdrawal request'));
      }
    } catch {
      setMessage(isArabic ? 'خطأ في الاتصال' : 'Connection error');
    } finally {
      setLoading(false);
    }
  };

  const handleTransfer = async () => {
    if (!transferTo || !transferAmount) {
      setMessage(isArabic ? 'يرجى ملء جميع الحقول' : 'Please fill all fields');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/wallet/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toPhone: transferTo,
          amount: Number(transferAmount),
          reason: transferReason,
        }),
      });

      if (response.ok) {
        setMessage(isArabic ? 'تم التحويل بنجاح' : 'Transfer successful');
        setShowTransfer(false);
        setTransferAmount('');
        setTransferTo('');
        setTransferReason('');
        void refreshWalletBalance();
        router.refresh();
      } else {
        const data = await response.json();
        setMessage(data.error || (isArabic ? 'فشل في التحويل' : 'Transfer failed'));
      }
    } catch {
      setMessage(isArabic ? 'خطأ في الاتصال' : 'Connection error');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelWithdrawalRequest = async (transactionId: string) => {
    setCancelingTransactionId(transactionId);
    try {
      const response = await fetch('/api/wallet/withdraw/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId }),
      });

      if (!response.ok) {
        const data = await response.json();
        setMessage(data.error || (isArabic ? 'فشل في إلغاء طلب السحب' : 'Failed to cancel withdrawal request'));
        return;
      }

      setTransactionsData((prev) =>
        prev.map((item) =>
          item.id === transactionId
            ? { ...item, status: 'CANCELLED', reason: item.reason ? `${item.reason} - Cancelled by user` : 'Cancelled by user' }
            : item
        )
      );

      setMessage(isArabic ? 'تم إلغاء طلب السحب وإرجاع المبلغ.' : 'Withdrawal request cancelled and funds restored.');
      void refreshWalletBalance();
    } catch {
      setMessage(isArabic ? 'خطأ في الاتصال' : 'Connection error');
    } finally {
      setCancelingTransactionId(null);
    }
  };

  const handleConvertPoints = async () => {
    const pts = Math.floor(Number(convertAmount) || 0);
    if (pts <= 0 || pts > bonusPoints) {
      setMessage(isArabic ? 'يرجى إدخال عدد نقاط صحيح' : 'Please enter a valid number of points');
      return;
    }

    setConvertLoading(true);
    try {
      const response = await fetch('/api/wallet/points/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points: pts }),
      });

      if (response.ok) {
        const data = await response.json() as { pointsUsed?: number; amountCredited?: number };
        setBonusPoints((prev) => prev - (data.pointsUsed ?? pts));
        setConvertAmount('');
        setMessage(
          isArabic
            ? `تم تحويل ${data.pointsUsed ?? pts} نقطة إلى ${(data.amountCredited ?? 0).toFixed(3)} ريال عماني بنجاح`
            : `Successfully converted ${data.pointsUsed ?? pts} points to ${(data.amountCredited ?? 0).toFixed(3)} OMR`
        );
        void refreshWalletBalance();
        router.refresh();
      } else {
        const data = await response.json() as { error?: string };
        setMessage(data.error || (isArabic ? 'فشل في تحويل النقاط' : 'Failed to convert points'));
      }
    } catch {
      setMessage(isArabic ? 'خطأ في الاتصال' : 'Connection error');
    } finally {
      setConvertLoading(false);
    }
  };

  return (
    <>
      {/* Add money */}
      {showDepositModal && (
        <div role="dialog" aria-modal="true" aria-labelledby="wallet-topup-title" className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/50 sm:items-center sm:p-4">
          <form
            className="w-full max-w-md bg-[color:var(--surface)] p-5 sm:p-6"
            onSubmit={(event) => {
              event.preventDefault();
              void submitDeposit();
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id="wallet-topup-title" className="text-xl font-bold text-[color:var(--text)]">
                {isArabic ? 'أضف رصيداً إلى محفظتك' : 'Add money to your wallet'}
              </h3>
              <button
                type="button"
                aria-label={isArabic ? 'إغلاق' : 'Close'}
                onClick={() => setShowDepositModal(false)}
                className="inline-flex size-12 shrink-0 items-center justify-center text-[color:var(--text-muted)] hover:bg-[color:var(--muted)]"
              >
                <FiX className="size-6" aria-hidden="true" />
              </button>
            </div>

            {message ? <div className="mt-3"><PayAlert tone="error">{message}</PayAlert></div> : null}
            {suggestedAmount && !topupPaid ? (
              <p className="mt-3 text-base leading-7 text-[color:var(--text-muted)]">
                {isArabic ? `تحتاج ${money(suggestedAmount)} لإكمال طلبك.` : `You need ${money(suggestedAmount)} to finish your order.`}
              </p>
            ) : null}

            <label className="mt-4 block">
              <span className="mb-2 block text-base font-semibold text-[color:var(--text)]">
                {isArabic ? 'المبلغ بالريال' : `Amount (${walletData.currency})`}
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={depositAmount}
                onChange={(event) => setDepositAmount(event.target.value)}
                className="w-full text-2xl font-bold"
              />
            </label>
            {!suggestedAmount ? (
              <div className="mt-3 grid grid-cols-4 gap-2">
                {[5, 10, 20, 50].map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={Number(depositAmount) === value}
                    onClick={() => setDepositAmount(String(value))}
                    className={`min-h-12 border text-lg font-bold ${
                      Number(depositAmount) === value
                        ? 'border-[color:var(--primary)] bg-[color:var(--primary)] text-[color:var(--primary-foreground)]'
                        : 'border-[color:var(--input-border)] text-[color:var(--text)] hover:bg-[color:var(--muted)]'
                    }`}
                  >
                    {value}
                  </button>
                ))}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loading || !depositAmount || parseFloat(depositAmount) <= 0}
              className={`${primaryButtonClass} mt-5`}
            >
              {loading
                ? (isArabic ? 'لحظة من فضلك...' : 'One moment...')
                : (isArabic ? 'ادفع بالبطاقة' : 'Pay by card')}
            </button>
            <SecurePaymentNote locale={locale} />
            <p className="mt-2 text-center text-sm leading-6 text-[color:var(--text-muted)]">
              {isArabic ? 'هذا الرصيد للشراء من الموقع ولا يمكن سحبه نقداً.' : 'This money is for buying on this website. It cannot be withdrawn as cash.'}
            </p>
          </form>
        </div>
      )}

      {/* Withdraw Modal */}
      {showWithdrawModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[color:var(--surface)] shadow-2xl border border-white/20 dark:bg-zinc-800 dark:border-zinc-700/50 transform transition-all duration-300 scale-100">
            <div className="border-b border-[color:var(--border)]/60 px-6 py-5 dark:border-zinc-700/60">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold text-[color:var(--text)] dark:text-white bg-gradient-to-r from-coral to-coral-light bg-clip-text text-transparent">
                  {isArabic ? "طلب سحب رصيد" : "Request Withdrawal"}
                </h3>
                <button
                  type="button"
                  aria-label={isArabic ? 'إغلاق' : 'Close'}
                  onClick={() => setShowWithdrawModal(false)}
                  className="text-zinc-400 hover:text-[color:var(--text-muted)] dark:hover:text-zinc-300 rounded-full p-1 hover:bg-[color:var(--muted)] dark:hover:bg-zinc-700 transition-colors duration-200"
                >
                  <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {message ? (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {message}
                </p>
              ) : null}
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-3">
                  {isArabic ? "المبلغ" : "Amount"} ({walletData.currency})
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 px-4 py-3 focus:border-coral focus:outline-none focus:ring-2 focus:ring-coral/20 dark:border-zinc-600 dark:bg-zinc-700 dark:text-white transition-all duration-200"
                  placeholder="0"
                  min="0"
                  max={walletData.available_balance || 0}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-3">
                  {isArabic ? "الوصف (اختياري)" : "Description (Optional)"}
                </label>
                <input
                  type="text"
                  value={withdrawDescription}
                  onChange={(e) => setWithdrawDescription(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 px-4 py-3 focus:border-coral focus:outline-none focus:ring-2 focus:ring-coral/20 dark:border-zinc-600 dark:bg-zinc-700 dark:text-white transition-all duration-200"
                  placeholder={isArabic ? "سبب السحب" : "Withdrawal reason"}
                />
              </div>

              <div className="rounded-xl noon-soft-yellow p-4 border border-yellow/30 dark:border-yellow/35">
                <p className="text-sm text-yellow-900 dark:text-yellow-200 font-medium">
                  {isArabic ? 'المقدار القابل للسحب:' : 'Withdrawable amount:'} <span className="font-semibold">{formatAmountWithCurrency(walletData.available_balance ?? 0, walletData.currency, { locale })}</span>
                </p>
                {withdrawAmount && parseFloat(withdrawAmount) > (walletData.available_balance || 0) && (
                  <p className="text-sm text-red-600 dark:text-red-400 mt-2 font-medium">
                    {isArabic ? 'المبلغ المطلوب أكبر من المقدار القابل للسحب' : 'Amount exceeds withdrawable amount'}
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-[color:var(--border)]/60 px-6 py-5 dark:border-zinc-700/60">
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setShowWithdrawModal(false)}
                  className="rounded-lg border border-zinc-300 px-5 py-2.5 text-sm font-medium text-zinc-700 hover:bg-[color:var(--muted)] hover:border-zinc-400 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-700 transition-all duration-200"
                  disabled={loading}
                >
                  {isArabic ? "إلغاء" : "Cancel"}
                </button>
                <button
                  onClick={submitWithdraw}
                  disabled={loading || !withdrawAmount || parseFloat(withdrawAmount) <= 0 || parseFloat(withdrawAmount) > (walletData.available_balance || 0)}
                  className="noon-btn-coral px-5 py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-xl transform hover:scale-105"
                >
                  {loading ? (
                    <div className="flex items-center gap-2">
                      <div className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                      {isArabic ? "جاري..." : "Processing..."}
                    </div>
                  ) : (
                    isArabic ? "طلب سحب" : "Request Withdrawal"
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="bg-[color:var(--surface)] rounded-xl shadow-sm border border-[color:var(--border)]/40 p-6">
      <h3 className="text-lg font-semibold mb-4">
        {isArabic ? 'المحفظة' : 'Wallet'}
      </h3>

      {message && !showDepositModal && !showWithdrawModal ? (
        <div className="mb-4">
          <PayAlert tone={topupPaid ? 'success' : 'warning'}>{message}</PayAlert>
        </div>
      ) : null}

      {returnUrl ? (
        <Link href={returnUrl} className={`${topupPaid ? primaryButtonClass : secondaryButtonClass} mb-4`}>
          {topupPaid ? (isArabic ? 'أكمل طلبك الآن' : 'Finish your order now') : (isArabic ? 'العودة إلى الطلب' : 'Back to your order')}
          <FiArrowRight className="size-5 rtl:rotate-180" aria-hidden="true" />
        </Link>
      ) : null}

      {/* Balance */}
      <div className="noon-soft-teal p-5">
        <p className="text-base text-[color:var(--text)]">{isArabic ? 'رصيدك للشراء' : 'Money you can spend here'}</p>
        <p className="mt-1 text-4xl font-bold text-[color:var(--text)]">{money(walletData.balance)}</p>
        {!(returnUrl && topupPaid) ? (
          <button type="button" onClick={handleDeposit} disabled={loading} className={`${primaryButtonClass} mt-4`}>
            <FiPlus className="size-5" aria-hidden="true" />
            {isArabic ? 'أضف رصيداً' : 'Add money'}
          </button>
        ) : null}
      </div>

      <dl className="my-4 space-y-3 border border-[color:var(--border)] p-4 text-base">
        <div className="flex justify-between gap-4">
          <dt>{isArabic ? 'يمكنك سحبه نقداً' : 'You can withdraw as cash'}</dt>
          <dd className="shrink-0 font-bold">{money(walletData.available_balance ?? 0)}</dd>
        </div>
        {blockedBalance > 0 ? (
          <div className="flex justify-between gap-4">
            <dt>{isArabic ? 'طلبات سحب قيد المراجعة' : 'Withdrawals being checked'}</dt>
            <dd className="shrink-0 font-bold">{money(blockedBalance)}</dd>
          </div>
        ) : null}
      </dl>

      {/* Actions */}
      <div className="mb-6 grid grid-cols-2 gap-3">
        <button type="button" onClick={handleWithdraw} disabled={loading} className={secondaryButtonClass}>
          {isArabic ? 'سحب نقداً' : 'Withdraw'}
        </button>
        <button
          type="button"
          onClick={() => setShowTransfer(!showTransfer)}
          disabled={loading}
          aria-expanded={showTransfer}
          className={secondaryButtonClass}
        >
          {isArabic ? 'تحويل لشخص آخر' : 'Send to someone'}
        </button>
      </div>

      {/* Transfer Form */}
      {showTransfer && (
        <div className="border border-[color:var(--border)]/60 rounded-lg p-4 mb-6 bg-gray-50/50">
          <h4 className="font-medium mb-3">
            {isArabic ? 'تحويل الأموال' : 'Transfer Funds'}
          </h4>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium mb-1">
                {isArabic ? 'رقم هاتف المستلم (مع رمز البلد)' : 'Recipient Phone (with country code)'}
              </label>
              <input
                type="text"
                value={transferTo}
                onChange={(e) => setTransferTo(e.target.value)}
                placeholder="96812345678"
                className="w-full rounded-lg border border-zinc-300 px-4 py-3 focus:border-purple focus:outline-none focus:ring-2 focus:ring-purple/20 dark:border-zinc-600 dark:bg-zinc-700 dark:text-white transition-all duration-200"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                {isArabic ? 'المبلغ' : 'Amount'}
              </label>
              <input
                type="number"
                step="0.001"
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-4 py-3 focus:border-purple focus:outline-none focus:ring-2 focus:ring-purple/20 dark:border-zinc-600 dark:bg-zinc-700 dark:text-white transition-all duration-200"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                {isArabic ? 'السبب' : 'Reason'} ({isArabic ? 'اختياري' : 'Optional'})
              </label>
              <input
                type="text"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-4 py-3 focus:border-purple focus:outline-none focus:ring-2 focus:ring-purple/20 dark:border-zinc-600 dark:bg-zinc-700 dark:text-white transition-all duration-200"
              />
            </div>
            <button
              onClick={handleTransfer}
              disabled={loading}
              className="noon-btn-purple w-full px-5 py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:shadow-xl transform hover:scale-105 transition-all duration-200"
            >
              {loading ? (isArabic ? 'جاري المعالجة...' : 'Processing...') : (isArabic ? 'تحويل' : 'Transfer')}
            </button>
          </div>
        </div>
      )}

      {/* Bonus Points */}
      <div className="rounded-lg bg-gradient-to-r from-purple-50 to-indigo-50 p-4 mb-4 border border-purple-200/60 dark:from-purple-900/20 dark:to-indigo-900/20 dark:border-purple-800/40">
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="text-sm font-medium text-purple-700 dark:text-purple-300">
              {isArabic ? 'نقاط المكافآت' : 'Bonus Points'}
            </div>
            <div className="text-2xl font-bold text-purple-800 dark:text-purple-200">
              {bonusPoints.toLocaleString()}
              <span className="ms-1 text-sm font-normal text-purple-600 dark:text-purple-400">
                {isArabic ? 'نقطة' : 'pts'}
              </span>
            </div>
            <div className="text-xs text-purple-600/80 dark:text-purple-400/80 mt-0.5">
              {isArabic
                ? `1 نقطة = ${conversionRate} ريال عماني`
                : `1 point = ${conversionRate} OMR`}
            </div>
          </div>
        </div>
        {bonusPoints > 0 && (
          <div className="flex items-center gap-2 mt-3">
            <input
              type="number"
              min={1}
              max={bonusPoints}
              value={convertAmount}
              onChange={(e) => setConvertAmount(e.target.value)}
              placeholder={isArabic ? 'عدد النقاط' : 'Points to convert'}
              className="flex-1 rounded-lg border border-purple-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-purple-700 dark:bg-purple-900/30 dark:text-purple-100"
            />
            <button
              onClick={() => void handleConvertPoints()}
              disabled={convertLoading || !convertAmount || Number(convertAmount) <= 0 || Number(convertAmount) > bonusPoints}
              className="shrink-0 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {convertLoading
                ? (isArabic ? 'جاري...' : 'Converting...')
                : (isArabic ? 'تحويل إلى رصيد' : 'Convert to Credit')}
            </button>
          </div>
        )}
        {convertAmount && Number(convertAmount) > 0 && Number(convertAmount) <= bonusPoints && (
          <p className="mt-2 text-xs text-purple-600 dark:text-purple-400">
            {isArabic
              ? `سيتم إضافة ${(Number(convertAmount) * conversionRate).toFixed(3)} ريال عماني إلى رصيد محفظتك`
              : `${(Number(convertAmount) * conversionRate).toFixed(3)} OMR will be added to your wallet balance`}
          </p>
        )}
      </div>

      {/* Transaction History */}
      <div>
        <h4 className="font-medium mb-3">
          {isArabic ? 'تاريخ المعاملات' : 'Transaction History'}
        </h4>
        <div className="space-y-2">
          {transactionsData.length === 0 ? (
            <p className="text-[color:var(--text-subtle)] text-sm">
              {isArabic ? 'لم يتم العثور على معاملات' : 'No transactions found'}
            </p>
          ) : (
            paginatedTransactions.map((transaction) => (
              <div key={transaction.id} className="flex justify-between items-center py-3 border-b border-zinc-100/60 last:border-b-0">
                <div>
                  <div className="font-medium">
                    {getTransactionLabel(transaction.type, isArabic)}
                  </div>
                  {/* These carry a fixed English note that only repeats the label. */}
                  {transaction.reason && !(isArabic && /^(SHOP_PURCHASE|CLASS_BOOKING|EVENT_BOOKING)$/.test(transaction.type)) && (
                    <div className="text-sm text-[color:var(--text-muted)]">{transaction.reason}</div>
                  )}
                  <div className="text-xs text-[color:var(--text-subtle)]">
                    {new Date(transaction.created_at).toLocaleDateString(locale === 'ar' ? 'ar-OM-u-nu-latn' : 'en-OM', {
                      timeZone: 'Asia/Muscat',
                    })}
                  </div>
                  {transaction.type === 'WITHDRAWAL_REQUEST' && transaction.status === 'PENDING' && (
                    <button
                      onClick={() => handleCancelWithdrawalRequest(transaction.id)}
                      disabled={cancelingTransactionId === transaction.id}
                      className="mt-2 rounded-md border border-[color:var(--noon-coral)]/40 px-2.5 py-1 text-xs font-semibold text-[color:var(--noon-coral)] hover:bg-[color:var(--noon-coral-soft)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {cancelingTransactionId === transaction.id
                        ? (isArabic ? 'جاري الإلغاء...' : 'Cancelling...')
                        : (isArabic ? 'إلغاء الطلب' : 'Cancel Request')}
                    </button>
                  )}
                </div>
                <div className={`font-medium ${
                  transaction.amount > 0 ? 'text-green-600' : 'text-red-600'
                }`}>
                  <span dir="ltr">{transaction.amount > 0 ? '+' : ''}{formatPlainNumber(transaction.amount)}</span> {isArabic && walletData.currency === 'OMR' ? 'ريال' : walletData.currency}
                </div>
              </div>
            ))
          )}
        </div>

        {transactionsData.length > transactionsPerPage && (
          <div className="mt-4 flex items-center justify-between border-t border-[color:var(--border)]/70 pt-4 dark:border-zinc-700/60">
            <p className="text-xs text-[color:var(--text-subtle)] dark:text-zinc-400">
              {isArabic
                ? `صفحة ${effectiveTransactionsPage} من ${transactionsTotalPages}`
                : `Page ${effectiveTransactionsPage} of ${transactionsTotalPages}`}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setTransactionsPage(Math.max(1, effectiveTransactionsPage - 1))}
                disabled={effectiveTransactionsPage === 1}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-[color:var(--muted)] disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {isArabic ? 'السابق' : 'Previous'}
              </button>
              <button
                onClick={() => setTransactionsPage(Math.min(transactionsTotalPages, effectiveTransactionsPage + 1))}
                disabled={effectiveTransactionsPage === transactionsTotalPages}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-[color:var(--muted)] disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {isArabic ? 'التالي' : 'Next'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
