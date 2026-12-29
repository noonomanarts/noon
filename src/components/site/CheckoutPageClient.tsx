'use client';

import { formatBookingDate, formatBookingTime } from '@/lib/forms/bookingSummaryFormat';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FiCheck, FiEdit2 } from 'react-icons/fi';
import type { Locale } from '@/lib/locale';
import { MuscatLocationPicker } from '@/components/site/MuscatLocationPicker';
import { formatAmountWithCurrency } from '@/lib/formatNumber';
import { getFriendlyError } from '@/lib/friendlyErrors';
import {
  confirmAmwalPayment,
  getAmwalCheckoutErrorPayload,
  retryUnconfirmedAmwalPayments,
  startAmwalCheckout,
  type AmwalClientCheckout,
} from '@/lib/amwalClient';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import {
  MobilePayBar,
  OptionalSection,
  PayAlert,
  PayMethodChoice,
  PayPage,
  PaySteps,
  SecurePaymentNote,
  payCardClass,
  primaryButtonClass,
  secondaryButtonClass,
  type PayMethod,
} from '@/components/site/PaymentUi';

type ShopCartApiItem = {
  id: string;
  kind: 'SHOP_PRODUCT';
  productId: string;
  quantity: number;
  lineTotal: number;
  product: {
    id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    price: number;
    currency: string;
  };
};

type ClassCartApiItem = {
  id: string;
  kind: 'CLASS_BOOKING';
  classId: string;
  slug: string;
  title: string;
  titleAr: string | null;
  image: string | null;
  startDateTime: string | null;
  price: number;
  currency: string;
  numberOfParticipants: number;
  lineTotal: number;
  scheduleConflict?: {
    classId: string;
    slug: string;
    title: string;
    titleAr: string | null;
    startDateTime: string;
    endDateTime: string | null;
  } | null;
};

type EventCartApiItem = {
  id: string;
  kind: 'EVENT_BOOKING';
  eventType: 'COOKING_COMPETITION' | 'PRIVATE_CLASS' | 'BIRTHDAY_PARTY';
  title: string;
  titleAr: string;
  selectedDate: string;
  selectedTime: string;
  estimatedTotal: number | null;
  currency: string;
  lineTotal: number | null;
};

type CartApiItem = ShopCartApiItem | ClassCartApiItem | EventCartApiItem;

type CartPayload = {
  items: CartApiItem[];
  summary: {
    totalQuantity: number;
    subtotal: number;
    payableNowTotal: number;
    requestOnlyTotal: number;
    shopItemsCount: number;
    classItemsCount: number;
    eventItemsCount: number;
    currency: string;
  };
};

function hasRenderableProduct(item: CartApiItem): item is ShopCartApiItem {
  return (
    item.kind === 'SHOP_PRODUCT'
    && typeof item.product === 'object'
    && item.product !== null
    && typeof item.product.slug === 'string'
    && typeof item.product.name_en === 'string'
    && typeof item.product.currency === 'string'
  );
}

type WalletPayload = {
  balance: number;
  available_balance: number;
  currency: string;
};

type CheckoutResult = {
  summary: {
    shopOrderId: string | null;
    shopOrderNumber: string | null;
    shopTotal: number;
    payableTotal: number;
    currency: string;
    classBookingsCount: number;
    eventRequestsCount: number;
    summerCampPromoCode?: string | null;
  };
};

type CardPaymentState = {
  state: 'WAITING' | 'NOT_PAID' | 'PROCESSING' | 'COMPLETED' | 'ORDER_FAILED';
  amount: number;
  currency: string;
  summary?: CheckoutResult['summary'];
  error?: string;
};

/** The card payment started last. `closed`: the bank window was cancelled or failed. */
type SavedCardPayment = { reference: string; closed: boolean; savedAt: number };

type DeliveryLocation = {
  lat: number;
  lng: number;
};

type PromoValidationPayload = {
  valid: true;
  promoCode: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  discountAmount: number;
};

/** Remembers which order amount the discount was worked out for. */
type AppliedPromo = PromoValidationPayload & { subtotal: number };

type DeliveryForm = {
  area: string;
  streetAddress: string;
  postalCode: string;
  recipientFullName: string;
  recipientPhone: string;
  notes: string;
};

type RequiredField = 'area' | 'streetAddress' | 'recipientFullName' | 'recipientPhone';
type FieldErrors = Partial<Record<RequiredField | 'location', boolean>>;

type CheckoutDraft = {
  form: DeliveryForm;
  selectedLocation: DeliveryLocation | null;
  appliedPromo: AppliedPromo | null;
  step: 'details' | 'pay';
};

const SHIPPING_FEE = 2;
const CHECKOUT_DRAFT_STORAGE_KEY = 'checkout_draft_v2';
const CARD_PAYMENT_STORAGE_KEY = 'checkout_card_payment';
const CARD_PAYMENT_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 3;
const CARD_CALLBACK_URL = '/api/wallet/topup/callback';
const REQUIRED_FIELDS: RequiredField[] = ['recipientFullName', 'recipientPhone', 'area', 'streetAddress'];

function readDraft(): CheckoutDraft | null {
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_DRAFT_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<CheckoutDraft>) : null;
    return parsed?.form && typeof parsed.form === 'object' ? (parsed as CheckoutDraft) : null;
  } catch {
    return null;
  }
}

function readSavedCardPayment(): SavedCardPayment | null {
  try {
    const raw = window.localStorage.getItem(CARD_PAYMENT_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<SavedCardPayment>) : null;
    if (!parsed || typeof parsed.reference !== 'string' || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > CARD_PAYMENT_MAX_AGE_MS) return null;
    return { reference: parsed.reference, closed: parsed.closed === true, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

function saveCardPayment(payment: SavedCardPayment | null): void {
  try {
    if (payment) {
      window.localStorage.setItem(CARD_PAYMENT_STORAGE_KEY, JSON.stringify(payment));
    } else {
      window.localStorage.removeItem(CARD_PAYMENT_STORAGE_KEY);
    }
  } catch {
    // Private mode: the server still finishes the order on its own.
  }
}

export default function CheckoutPageClient({
  locale,
  defaultRecipient,
}: {
  locale: Locale;
  defaultRecipient: { fullName: string; phone: string };
}) {
  const isArabic = locale === 'ar';
  const { confirm } = useAppFeedback();
  const [cart, setCart] = useState<CartPayload | null>(null);
  const [wallet, setWallet] = useState<WalletPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [step, setStep] = useState<'details' | 'pay'>('details');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [checkoutResult, setCheckoutResult] = useState<CheckoutResult | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<DeliveryLocation | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [payMethod, setPayMethod] = useState<PayMethod>('ONLINE');
  /** Set while we do not know for sure how a card payment ended. */
  const [unsettled, setUnsettled] = useState<'unknown' | 'paid' | null>(null);
  /** Card was charged but the order could not be placed: the reason. */
  const [paidWithoutOrder, setPaidWithoutOrder] = useState<{ amount: string; reason: string } | null>(null);
  const [form, setForm] = useState<DeliveryForm>({
    area: '',
    streetAddress: '',
    postalCode: '',
    recipientFullName: defaultRecipient.fullName,
    recipientPhone: defaultRecipient.phone,
    notes: '',
  });

  // Errors can render far from the button; bring them into view so a failed
  // tap never looks like "nothing happened".
  const errorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (error || paidWithoutOrder) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [error, paidWithoutOrder]);

  const t = {
    loading: isArabic ? 'جاري التحميل...' : 'Loading...',
    stepCart: isArabic ? 'السلة' : 'Cart',
    stepDetails: isArabic ? 'بياناتك' : 'Your details',
    stepPay: isArabic ? 'الدفع' : 'Pay',
    stepSend: isArabic ? 'إرسال الطلب' : 'Send request',
    loginTitle: isArabic ? 'سجّل الدخول لتكمل' : 'Sign in to continue',
    loginHint: isArabic ? 'منتجاتك محفوظة في السلة.' : 'Your items are saved in your cart.',
    login: isArabic ? 'تسجيل الدخول' : 'Sign in',
    register: isArabic ? 'ليس لدي حساب' : 'I do not have an account',
    empty: isArabic ? 'سلتك فارغة' : 'Your cart is empty',
    loadFailed: isArabic ? 'لم نتمكن من فتح الطلب' : 'We could not open your order',
    retry: isArabic ? 'حاول مرة أخرى' : 'Try again',
    goToShop: isArabic ? 'اذهب إلى المتجر' : 'Go to the shop',
    detailsTitle: isArabic ? 'أين نوصل طلبك؟' : 'Where should we deliver?',
    onlyMuscat: isArabic ? 'نوصل داخل مسقط فقط.' : 'We deliver in Muscat only.',
    fullName: isArabic ? 'اسم المستلم' : 'Name',
    phone: isArabic ? 'رقم الهاتف' : 'Phone number',
    area: isArabic ? 'المنطقة' : 'Area',
    areaExample: isArabic ? 'مثال: الخوير' : 'Example: Al Khuwair',
    street: isArabic ? 'الشارع ورقم البيت' : 'Street and house number',
    streetExample: isArabic ? 'مثال: شارع 25، بيت 10' : 'Example: Street 25, House 10',
    more: isArabic ? 'إضافة ملاحظة (اختياري)' : 'Add a note (optional)',
    postalCode: isArabic ? 'الرمز البريدي' : 'Postal code',
    notes: isArabic ? 'ملاحظة للتوصيل' : 'Note for delivery',
    next: isArabic ? 'التالي: الدفع' : 'Next: pay',
    detailsMissing: isArabic ? 'أكمل الخانات الحمراء ثم اضغط التالي.' : 'Fill in the red boxes, then press Next.',
    payTitle: isArabic ? 'راجع طلبك وادفع' : 'Check your order and pay',
    sendTitle: isArabic ? 'راجع طلبك وأرسله' : 'Check your request and send it',
    deliverTo: isArabic ? 'التوصيل إلى' : 'Deliver to',
    edit: isArabic ? 'تعديل' : 'Change',
    yourOrder: isArabic ? 'طلبك' : 'Your order',
    people: isArabic ? 'عدد الأشخاص' : 'People',
    priceLater: isArabic ? 'سنخبرك بالسعر' : 'We will tell you the price',
    notChargedNow: isArabic ? 'لا تدفعه الآن' : 'Not paid now',
    items: isArabic ? 'المنتجات والورش' : 'Items',
    shipping: isArabic ? 'التوصيل' : 'Delivery',
    discount: isArabic ? 'الخصم' : 'Discount',
    total: isArabic ? 'المجموع' : 'Total',
    haveCode: isArabic ? 'لديك كود خصم؟' : 'Have a promo code?',
    apply: isArabic ? 'تطبيق' : 'Apply',
    remove: isArabic ? 'إزالة' : 'Remove',
    codeWorks: isArabic ? 'تم تطبيق الخصم' : 'Discount added',
    codeMissing: isArabic ? 'اكتب كود الخصم أولاً.' : 'Type your promo code first.',
    processing: isArabic ? 'لحظة من فضلك...' : 'One moment...',
    payByCard: isArabic ? 'ادفع ببطاقتك البنكية.' : 'Pay with your bank card.',
    cardCancelled: isArabic ? 'لم يكتمل الدفع. طلبك محفوظ، ويمكنك المحاولة مرة أخرى.' : 'The payment was not finished. Your order is saved and you can try again.',
    cardFailed: isArabic ? 'لم يقبل البنك الدفع. حاول مرة أخرى أو استخدم بطاقة أخرى.' : 'The bank did not accept the payment. Try again or use another card.',
    unknownTitle: isArabic ? 'لم يصلنا تأكيد الدفع بعد' : 'We have not received your payment yet',
    unknownText: isArabic
      ? 'إذا خُصم المبلغ من بطاقتك فلا تدفع مرة أخرى. انتظر قليلاً ثم اضغط «تحقق الآن».'
      : 'If money was taken from your card, do not pay again. Wait a moment, then press “Check now”.',
    receivedTitle: isArabic ? 'وصلنا المبلغ' : 'We received your payment',
    receivedText: isArabic
      ? 'نحن نجهّز طلبك. لا تدفع مرة أخرى. اضغط «تحقق الآن» بعد قليل.'
      : 'We are preparing your order. Do not pay again. Press “Check now” in a moment.',
    checkNow: isArabic ? 'تحقق الآن' : 'Check now',
    didNotPay: isArabic ? 'لم أدفع، أرجعني إلى الدفع' : 'I did not pay, take me back',
    moneySafeTitle: isArabic ? 'وصلنا المبلغ لكن لم يكتمل الطلب' : 'We received your payment, but the order was not completed',
    send: isArabic ? 'أرسل الطلب' : 'Send request',
    sendHint: isArabic ? 'لن تدفع شيئاً الآن. سيراجع فريقنا طلبك ويتواصل معك.' : 'You pay nothing now. Our team will check your request and contact you.',
    paidTitle: isArabic ? 'تم الدفع بنجاح' : 'Payment complete',
    sentTitle: isArabic ? 'تم إرسال طلبك' : 'Your request was sent',
    paidAmount: isArabic ? 'المبلغ المدفوع' : 'You paid',
    orderNumber: isArabic ? 'رقم الطلب' : 'Order number',
    classBookingsDone: isArabic ? 'ورش محجوزة' : 'Classes booked',
    futurePromo: isArabic ? 'كود خصم لحجزك القادم' : 'Promo code for your next booking',
    myOrders: isArabic ? 'شاهد طلباتي' : 'See my orders',
    home: isArabic ? 'الصفحة الرئيسية' : 'Home page',
    conflictTitle: isArabic ? 'لديك موعد آخر في نفس الوقت' : 'You have another booking at this time',
    conflictContinue: isArabic ? 'نعم، أكمل' : 'Yes, continue',
    cancel: isArabic ? 'إلغاء' : 'Cancel',
  };

  /** `quiet` refreshes prices and balance without hiding the page. */
  const loadData = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setError(null);
    setUnauthorized(false);

    try {
      const cartRes = await fetch('/api/cart', { cache: 'no-store' });
      if (!cartRes.ok) {
        const errPayload = await cartRes.json().catch(() => ({}));
        throw new Error(typeof errPayload?.error === 'string' ? errPayload.error : 'Failed to load cart');
      }

      const cartPayload = (await cartRes.json()) as CartPayload;
      setCart(cartPayload);

      if ((cartPayload.summary.payableNowTotal ?? 0) <= 0) {
        setWallet(null);
        return;
      }

      const walletRes = await fetch('/api/wallet/balance', { cache: 'no-store' });
      if (walletRes.status === 401) {
        setUnauthorized(true);
        setWallet(null);
        return;
      }
      // Paying by card does not need the wallet, so just leave that choice out.
      setWallet(walletRes.ok ? ((await walletRes.json()) as WalletPayload) : null);
    } catch (loadError) {
      setCart(null);
      setError(getFriendlyError(loadError, locale));
    } finally {
      setLoading(false);
    }
  }, [locale]);

  const showResult = useCallback((summary: CheckoutResult['summary']) => {
    try {
      window.sessionStorage.removeItem(CHECKOUT_DRAFT_STORAGE_KEY);
    } catch {
      // Nothing was stored.
    }
    setUnsettled(null);
    setCheckoutResult({ summary });
    window.dispatchEvent(new CustomEvent('cart:changed', { detail: { count: 0 } }));
    window.scrollTo({ top: 0 });
  }, []);

  /**
   * Asks the server how the last card payment ended and shows it. The server
   * also finishes the order if that is still open, so this never needs a second
   * payment. Returns 'open' when the shopper can (still) pay.
   */
  const settleCardPayment = useCallback(async (): Promise<'open' | 'handled'> => {
    const saved = readSavedCardPayment();
    if (!saved) return 'open';

    let payment: CardPaymentState;
    try {
      const response = await fetch(`/api/checkout/card?reference=${encodeURIComponent(saved.reference)}`, { cache: 'no-store' });
      if (response.status === 404) {
        saveCardPayment(null);
        return 'open';
      }
      // Signed out: the page asks to sign in and comes back here.
      if (response.status === 401) return 'open';
      if (!response.ok) throw new Error('Failed to load payment');
      payment = (await response.json()) as CardPaymentState;
    } catch {
      setUnsettled('unknown');
      return 'handled';
    }

    if (payment.state === 'COMPLETED' && payment.summary) {
      saveCardPayment(null);
      showResult(payment.summary);
      return 'handled';
    }
    if (payment.state === 'ORDER_FAILED') {
      saveCardPayment(null);
      setUnsettled(null);
      setPaidWithoutOrder({
        amount: formatAmountWithCurrency(payment.amount, payment.currency, { locale }),
        reason: getFriendlyError(payment.error, locale),
      });
      setPayMethod('WALLET');
      await loadData(true);
      return 'handled';
    }
    if (payment.state === 'PROCESSING') {
      setUnsettled('paid');
      return 'handled';
    }
    if (payment.state === 'WAITING' && !saved.closed) {
      setUnsettled('unknown');
      return 'handled';
    }

    setUnsettled(null);
    return 'open';
  }, [loadData, locale, showResult]);

  useEffect(() => {
    // Address typed earlier survives a trip to the wallet page or a refresh.
    const draft = readDraft();
    if (draft) {
      setForm((prev) => ({
        ...prev,
        ...draft.form,
        recipientFullName: draft.form.recipientFullName || prev.recipientFullName,
        recipientPhone: draft.form.recipientPhone || prev.recipientPhone,
      }));
      setSelectedLocation(draft.selectedLocation ?? null);
      setAppliedPromo(draft.appliedPromo ?? null);
      setStep(draft.step === 'pay' ? 'pay' : 'details');
    }
    setDraftReady(true);
    void (async () => {
      if (readSavedCardPayment()) {
        // Deliver a bank answer that got lost on the way before asking about it.
        await retryUnconfirmedAmwalPayments().catch(() => 0);
        await settleCardPayment();
      }
      await loadData();
    })();
  }, [loadData, settleCardPayment]);

  useEffect(() => {
    if (!draftReady || checkoutResult) return;
    try {
      const draft: CheckoutDraft = { form, selectedLocation, appliedPromo, step };
      window.sessionStorage.setItem(CHECKOUT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Private mode: the form still works, it is just not remembered.
    }
  }, [appliedPromo, checkoutResult, draftReady, form, selectedLocation, step]);

  const currency = cart?.summary.currency ?? wallet?.currency ?? 'OMR';
  const money = (value: number, itemCurrency = currency) => formatAmountWithCurrency(value, itemCurrency, { locale });
  const items = cart?.items ?? [];
  const hasItems = items.length > 0;
  const hasShopItems = (cart?.summary.shopItemsCount ?? 0) > 0;
  const payableItemsTotal = cart?.summary.payableNowTotal ?? 0;
  const isRequestOnlyCart = hasItems && payableItemsTotal <= 0;
  // Promo codes apply to shop products only, exactly as the server charges them.
  const shopSubtotal = Number(
    items.reduce((sum, item) => (item.kind === 'SHOP_PRODUCT' ? sum + item.lineTotal : sum), 0).toFixed(3)
  );
  const activePromo = appliedPromo && hasShopItems && appliedPromo.subtotal === shopSubtotal ? appliedPromo : null;
  const discountAmount = activePromo?.discountAmount ?? 0;
  const total = Number(
    (Math.max(0, payableItemsTotal - discountAmount) + (hasShopItems ? SHIPPING_FEE : 0)).toFixed(3)
  );
  const walletBalance = wallet?.balance ?? 0;
  const canUseWallet = walletBalance > 0 && walletBalance >= total;
  const activePayMethod: PayMethod = canUseWallet ? payMethod : 'ONLINE';
  const findMissingFields = (): FieldErrors => {
    if (!hasShopItems) return {};
    const missing: FieldErrors = {};
    for (const field of REQUIRED_FIELDS) {
      if (!form[field].trim()) missing[field] = true;
    }
    if (!selectedLocation) missing.location = true;
    return missing;
  };
  const detailsComplete = Object.keys(findMissingFields()).length === 0;
  // A restored draft can say "pay" while the address is still incomplete.
  const showDetails = hasShopItems && (step === 'details' || !detailsComplete);
  const conflictingClassItems = useMemo(
    () =>
      (cart?.items ?? []).filter(
        (item): item is ClassCartApiItem => item.kind === 'CLASS_BOOKING' && Boolean(item.scheduleConflict)
      ),
    [cart]
  );

  const setField = (field: keyof DeliveryForm, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => ({ ...prev, [field]: false }));
  };

  const goToStep = (next: 'details' | 'pay') => {
    setError(null);
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  const submitDetails = (event: FormEvent) => {
    event.preventDefault();
    const missing = findMissingFields();
    setFieldErrors(missing);
    if (Object.keys(missing).length > 0) {
      setError(t.detailsMissing);
      return;
    }
    goToStep('pay');
  };

  const applyPromoCode = async () => {
    setPromoError(null);
    const code = promoCodeInput.trim();
    if (!code) {
      setPromoError(t.codeMissing);
      return;
    }

    setPromoLoading(true);
    try {
      const response = await fetch('/api/shop/promo-codes/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal: shopSubtotal }),
      });
      const payload = (await response.json().catch(() => ({}))) as PromoValidationPayload & { error?: string };
      if (!response.ok || !payload.valid) {
        throw new Error(payload.error || 'Invalid promo code');
      }

      setAppliedPromo({ ...payload, subtotal: shopSubtotal });
      setPromoCodeInput('');
    } catch (promoFailure) {
      setAppliedPromo(null);
      setPromoError(getFriendlyError(promoFailure, locale));
    } finally {
      setPromoLoading(false);
    }
  };

  const orderBody = () => ({
    ...form,
    location: selectedLocation,
    promoCode: activePromo?.promoCode ?? null,
  });

  const payByCard = async () => {
    if ((await settleCardPayment()) === 'handled') return;

    const response = await fetch('/api/checkout/card', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...orderBody(), locale, expectedTotal: total }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      reference?: string;
      checkout?: AmwalClientCheckout;
      error?: string;
    };
    if (!response.ok || !payload.reference || !payload.checkout) {
      // Something in the cart changed (price, stock, seats): show the new state.
      if (response.status === 409) await loadData(true);
      throw new Error(payload.error || 'Checkout failed');
    }

    const { reference } = payload;
    const remember = (closed: boolean) => saveCardPayment({ reference, closed, savedAt: Date.now() });

    // Before the bank window opens, so its answer always finds the reference.
    remember(false);
    try {
      await startAmwalCheckout({
        checkout: payload.checkout,
        onComplete: async (gatewayPayload) => {
          setProcessing(true);
          try {
            await confirmAmwalPayment(CARD_CALLBACK_URL, { reference, gatewayPayload });
            if ((await settleCardPayment()) === 'open') setError(t.cardFailed);
          } finally {
            setProcessing(false);
          }
        },
        onConfirmError: () => setUnsettled('unknown'),
        onCancel: () => {
          remember(true);
          setError(t.cardCancelled);
        },
        onError: async (gatewayPayload) => {
          await fetch(CARD_CALLBACK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference, gatewayPayload: getAmwalCheckoutErrorPayload(gatewayPayload) }),
          }).catch(() => undefined);
          remember(true);
          if ((await settleCardPayment()) === 'open') setError(t.cardFailed);
        },
      });
    } catch (startError) {
      // The bank window never opened, so nothing can have been paid.
      remember(true);
      console.error('Failed to open the card payment window:', startError);
      throw new Error('Checkout failed');
    }
  };

  const submitCheckout = async () => {
    setError(null);
    setPaidWithoutOrder(null);

    if (conflictingClassItems.length > 0) {
      const names = conflictingClassItems
        .map((item) => (isArabic && item.titleAr ? item.titleAr : item.title))
        .join(isArabic ? '، ' : ', ');
      const confirmed = await confirm({
        title: t.conflictTitle,
        message: isArabic ? `${names}. هل تريد أن تكمل؟` : `${names}. Do you want to continue?`,
        confirmLabel: t.conflictContinue,
        cancelLabel: t.cancel,
        tone: 'danger',
      });
      if (!confirmed) return;
    }

    setProcessing(true);
    try {
      if (!isRequestOnlyCart && activePayMethod === 'ONLINE') {
        await payByCard();
        return;
      }

      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderBody()),
      });
      const payload = (await response.json().catch(() => ({}))) as CheckoutResult & { success?: boolean; error?: string };
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Checkout failed');
      }

      showResult(payload.summary);
    } catch (checkoutError) {
      setError(getFriendlyError(checkoutError, locale));
    } finally {
      setProcessing(false);
    }
  };

  const checkAgain = async () => {
    setProcessing(true);
    try {
      await retryUnconfirmedAmwalPayments().catch(() => 0);
      await settleCardPayment();
    } finally {
      setProcessing(false);
    }
  };

  const backToPayment = () => {
    const saved = readSavedCardPayment();
    if (saved) saveCardPayment({ ...saved, closed: true });
    setUnsettled(null);
  };

  if (loading) {
    return (
      <PayPage>
        <p role="status" className="py-16 text-center text-lg text-[color:var(--text-muted)]">{t.loading}</p>
      </PayPage>
    );
  }

  if (checkoutResult) {
    const { summary } = checkoutResult;
    const paid = summary.payableTotal > 0;
    return (
      <PayPage narrow>
        <div className="py-6 text-center">
          <span className="mx-auto inline-flex size-20 items-center justify-center bg-emerald-600 text-white">
            <FiCheck className="size-12" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-3xl font-bold text-[color:var(--text)]">{paid ? t.paidTitle : t.sentTitle}</h1>
          {!paid ? <p className="mt-3 text-base leading-7 text-[color:var(--text-muted)]">{isArabic ? 'سيراجع فريقنا طلبك ويتواصل معك.' : 'Our team will check it and contact you.'}</p> : null}
          <dl className={`${payCardClass} mt-6 space-y-3 text-base`}>
            {paid ? (
              <div className="flex justify-between gap-4"><dt>{t.paidAmount}</dt><dd className="text-xl font-bold">{money(summary.payableTotal, summary.currency)}</dd></div>
            ) : null}
            {summary.shopOrderNumber ? (
              <div className="flex justify-between gap-4"><dt className="shrink-0">{t.orderNumber}</dt><dd className="font-bold" dir="ltr">{summary.shopOrderNumber}</dd></div>
            ) : null}
            {summary.classBookingsCount > 0 ? (
              <div className="flex justify-between gap-4"><dt>{t.classBookingsDone}</dt><dd className="font-bold">{summary.classBookingsCount}</dd></div>
            ) : null}
            {paid && summary.eventRequestsCount > 0 ? <div>{t.sentTitle}</div> : null}
            {summary.summerCampPromoCode ? (
              <div className="flex justify-between gap-4"><dt className="shrink-0">{t.futurePromo}</dt><dd className="font-bold" dir="ltr">{summary.summerCampPromoCode}</dd></div>
            ) : null}
          </dl>
          <div className="mt-6 grid gap-3">
            {paid || defaultRecipient.fullName ? (
              <Link href={`/${locale}/account/orders`} className={primaryButtonClass}>{t.myOrders}</Link>
            ) : null}
            <Link href={`/${locale}`} className={secondaryButtonClass}>{t.home}</Link>
          </div>
        </div>
      </PayPage>
    );
  }

  if (unsettled) {
    return (
      <PayPage narrow>
        <div className="space-y-5 py-10 text-center" role="status">
          <h1 className="text-2xl font-bold text-[color:var(--text)]">{unsettled === 'paid' ? t.receivedTitle : t.unknownTitle}</h1>
          <p className="text-lg leading-8 text-[color:var(--text)]">{unsettled === 'paid' ? t.receivedText : t.unknownText}</p>
          <button type="button" onClick={() => void checkAgain()} disabled={processing} className={primaryButtonClass}>
            {processing ? t.processing : t.checkNow}
          </button>
          {unsettled === 'unknown' ? (
            <button type="button" onClick={backToPayment} disabled={processing} className={secondaryButtonClass}>{t.didNotPay}</button>
          ) : null}
        </div>
      </PayPage>
    );
  }

  if (!hasItems) {
    return (
      <PayPage narrow>
        <div className="space-y-5 py-10 text-center">
          <h1 className="text-2xl font-bold text-[color:var(--text)]">{error ? t.loadFailed : t.empty}</h1>
          {error ? (
            <>
              <PayAlert tone="error">{error}</PayAlert>
              <button type="button" onClick={() => void loadData()} className={primaryButtonClass}>{t.retry}</button>
            </>
          ) : (
            <Link href={`/${locale}/shop`} className={primaryButtonClass}>{t.goToShop}</Link>
          )}
        </div>
      </PayPage>
    );
  }

  if (unauthorized) {
    const next = encodeURIComponent(`/${locale}/checkout`);
    return (
      <PayPage narrow>
        <div className="py-10 text-center">
          <h1 className="text-2xl font-bold text-[color:var(--text)]">{t.loginTitle}</h1>
          <p className="mt-2 text-base text-[color:var(--text-muted)]">{t.loginHint}</p>
          <div className="mt-6 grid gap-3">
            <Link href={`/${locale}/login?next=${next}`} className={primaryButtonClass}>{t.login}</Link>
            <Link href={`/${locale}/register?next=${next}`} className={secondaryButtonClass}>{t.register}</Link>
          </div>
        </div>
      </PayPage>
    );
  }

  const steps = [t.stepCart, ...(hasShopItems ? [t.stepDetails] : []), isRequestOnlyCart ? t.stepSend : t.stepPay];
  const errorBlock = error || paidWithoutOrder ? (
    <div ref={errorRef} className="mt-4 scroll-mt-28 space-y-4">
      {paidWithoutOrder ? (
        <PayAlert tone="warning" title={t.moneySafeTitle}>
          <p>{paidWithoutOrder.reason}</p>
          <p>
            {isArabic
              ? `مبلغك ${paidWithoutOrder.amount} محفوظ في محفظتك. لا تدفع بالبطاقة مرة أخرى.`
              : `Your ${paidWithoutOrder.amount} is safe in your wallet. Do not pay by card again.`}
          </p>
        </PayAlert>
      ) : null}
      {error ? <PayAlert tone="error">{error}</PayAlert> : null}
    </div>
  ) : null;

  if (showDetails) {
    const textField = (
      field: RequiredField,
      label: string,
      options: { placeholder?: string; type?: string; autoComplete: string }
    ) => (
      <label className="block">
        <span className="mb-2 block text-base font-semibold text-[color:var(--text)]">{label}</span>
        <input
          type={options.type ?? 'text'}
          inputMode={options.type === 'tel' ? 'tel' : undefined}
          dir={options.type === 'tel' ? 'ltr' : undefined}
          autoComplete={options.autoComplete}
          placeholder={options.placeholder}
          value={form[field]}
          onChange={(event) => setField(field, event.target.value)}
          aria-invalid={fieldErrors[field] || undefined}
          className={`w-full ${isArabic && options.type === 'tel' ? 'text-right' : ''}`}
        />
      </label>
    );

    return (
      <PayPage narrow>
        <PaySteps steps={steps} current={1} locale={locale} />
        <h1 className="text-2xl font-bold text-[color:var(--text)] sm:text-3xl">{t.detailsTitle}</h1>
        <p className="mt-2 text-base text-[color:var(--text-muted)]">{t.onlyMuscat}</p>
        {errorBlock}
        <form noValidate onSubmit={submitDetails} className="mt-6 space-y-6">
          {textField('recipientFullName', t.fullName, { autoComplete: 'name' })}
          {textField('recipientPhone', t.phone, { type: 'tel', autoComplete: 'tel' })}
          {textField('area', t.area, { placeholder: t.areaExample, autoComplete: 'address-level2' })}
          {textField('streetAddress', t.street, { placeholder: t.streetExample, autoComplete: 'street-address' })}
          <MuscatLocationPicker
            locale={locale}
            value={selectedLocation}
            invalid={Boolean(fieldErrors.location)}
            onChange={(location) => {
              setSelectedLocation(location);
              setFieldErrors((prev) => ({ ...prev, location: false }));
            }}
          />
          <OptionalSection label={t.more} defaultOpen={Boolean(form.notes || form.postalCode)}>
            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 block text-base font-semibold text-[color:var(--text)]">{t.notes}</span>
                <textarea rows={3} value={form.notes} onChange={(event) => setField('notes', event.target.value)} className="w-full" />
              </label>
              <label className="block">
                <span className="mb-2 block text-base font-semibold text-[color:var(--text)]">{t.postalCode}</span>
                <input
                  value={form.postalCode}
                  inputMode="numeric"
                  autoComplete="postal-code"
                  onChange={(event) => setField('postalCode', event.target.value)}
                  className="w-full"
                />
              </label>
            </div>
          </OptionalSection>
          <button type="submit" className={primaryButtonClass}>{t.next}</button>
        </form>
      </PayPage>
    );
  }

  const mainAction = (
    <button type="button" onClick={() => void submitCheckout()} disabled={processing} className={primaryButtonClass}>
      {processing ? t.processing : isRequestOnlyCart ? t.send : isArabic ? `ادفع ${money(total)}` : `Pay ${money(total)}`}
    </button>
  );

  return (
    <PayPage>
      <PaySteps steps={steps} current={steps.length - 1} locale={locale} />
      <h1 className="text-2xl font-bold text-[color:var(--text)] sm:text-3xl">{isRequestOnlyCart ? t.sendTitle : t.payTitle}</h1>
      {errorBlock}
      {conflictingClassItems.length > 0 ? (
        <div className="mt-4">
          <PayAlert tone="warning" title={t.conflictTitle}>
            {conflictingClassItems.map((item) => (isArabic && item.titleAr ? item.titleAr : item.title)).join(isArabic ? '، ' : ', ')}
          </PayAlert>
        </div>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_380px] lg:gap-6">
        <div className="space-y-4">
          <section className={payCardClass}>
            <h2 className="text-lg font-bold text-[color:var(--text)]">{t.yourOrder}</h2>
            <ul className="mt-2 divide-y divide-[color:var(--border)]">
              {items.map((item) => {
                const product = hasRenderableProduct(item) ? item.product : null;
                const label = product
                  ? (isArabic ? product.name_ar : product.name_en)
                  : item.kind === 'SHOP_PRODUCT' ? '' : isArabic && item.titleAr ? item.titleAr : item.title;
                const detail = item.kind === 'SHOP_PRODUCT'
                  ? `${item.quantity} × ${money(product?.price ?? 0, product?.currency)}`
                  : item.kind === 'CLASS_BOOKING'
                    ? `${t.people}: ${item.numberOfParticipants}`
                    : `${formatBookingDate(locale, item.selectedDate)} · ${formatBookingTime(locale, item.selectedTime)}`;
                return (
                  <li key={item.id} className="flex items-start justify-between gap-4 py-3 text-base">
                    <div>
                      <p className="font-semibold text-[color:var(--text)]">{label}</p>
                      <p className="mt-0.5 text-[color:var(--text-muted)]">{detail}</p>
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="font-semibold text-[color:var(--text)]">
                        {item.lineTotal != null ? money(item.lineTotal, product?.currency) : t.priceLater}
                      </p>
                      {item.kind === 'EVENT_BOOKING' && !isRequestOnlyCart ? (
                        <p className="mt-0.5 text-sm text-[color:var(--text-muted)]">{t.notChargedNow}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {hasShopItems ? (
            <section className={payCardClass}>
              <div className="flex items-start justify-between gap-4">
                <div className="text-base leading-7 text-[color:var(--text)]">
                  <h2 className="text-lg font-bold">{t.deliverTo}</h2>
                  <p>{form.recipientFullName} · <bdi dir="ltr">{form.recipientPhone}</bdi></p>
                  <p>{form.area}{isArabic ? '، ' : ', '}{form.streetAddress}</p>
                </div>
                <button
                  type="button"
                  onClick={() => goToStep('details')}
                  className="inline-flex min-h-12 shrink-0 items-center gap-2 px-3 text-base font-semibold text-[color:var(--primary)] hover:bg-[color:var(--muted)]"
                >
                  <FiEdit2 className="size-4" aria-hidden="true" />
                  {t.edit}
                </button>
              </div>
            </section>
          ) : null}
        </div>

        <aside className={`${payCardClass} h-fit lg:sticky lg:top-24`}>
          {isRequestOnlyCart ? (
            <p className="text-base leading-7 text-[color:var(--text)]">{t.sendHint}</p>
          ) : (
            <>
              <dl className="space-y-3 text-base text-[color:var(--text)]">
                {hasShopItems ? (
                  <>
                    <div className="flex justify-between gap-4"><dt>{t.items}</dt><dd>{money(payableItemsTotal)}</dd></div>
                    <div className="flex justify-between gap-4"><dt>{t.shipping}</dt><dd>{money(SHIPPING_FEE)}</dd></div>
                  </>
                ) : null}
                {discountAmount > 0 ? (
                  <div className="flex justify-between gap-4 font-semibold text-emerald-700 dark:text-emerald-300">
                    <dt>{t.discount}</dt><dd><bdi dir="ltr">−{discountAmount}</bdi> {isArabic && currency === 'OMR' ? 'ريال' : currency}</dd>
                  </div>
                ) : null}
                <div className={`flex items-baseline justify-between gap-4 ${hasShopItems ? 'border-t border-[color:var(--border)] pt-3' : ''}`}>
                  <dt className="text-lg font-bold">{t.total}</dt><dd className="text-2xl font-bold">{money(total)}</dd>
                </div>
              </dl>

              {hasShopItems ? (
                <div className="mt-3 border-t border-[color:var(--border)] pt-1">
                  {activePromo ? (
                    <div className="flex items-center justify-between gap-3 py-2 text-base">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">{t.codeWorks}: <bdi dir="ltr">{activePromo.promoCode}</bdi></span>
                      <button type="button" onClick={() => setAppliedPromo(null)} className="min-h-12 shrink-0 px-2 font-semibold text-rose-700 dark:text-rose-300">{t.remove}</button>
                    </div>
                  ) : (
                    <OptionalSection label={t.haveCode}>
                      <form
                        className="flex gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void applyPromoCode();
                        }}
                      >
                        <input
                          value={promoCodeInput}
                          onChange={(event) => setPromoCodeInput(event.target.value.toUpperCase())}
                          aria-label={t.haveCode}
                          aria-invalid={promoError ? true : undefined}
                          dir="ltr"
                          autoComplete="off"
                          className="flex-1"
                        />
                        <button type="submit" disabled={promoLoading} className="min-h-12 shrink-0 border border-[color:var(--input-border)] px-4 text-base font-semibold text-[color:var(--text)] hover:bg-[color:var(--muted)] disabled:opacity-60">
                          {t.apply}
                        </button>
                      </form>
                      {promoError ? <p role="alert" className="mt-2 text-base font-medium text-rose-700 dark:text-rose-300">{promoError}</p> : null}
                    </OptionalSection>
                  )}
                </div>
              ) : null}

              <div className="mt-3 border-t border-[color:var(--border)] pt-4">
                {canUseWallet ? (
                  <PayMethodChoice locale={locale} value={activePayMethod} balance={money(walletBalance)} onChange={setPayMethod} />
                ) : (
                  <p className="text-center text-base font-semibold text-[color:var(--text)]">{t.payByCard}</p>
                )}
                {activePayMethod === 'ONLINE' ? <SecurePaymentNote locale={locale} /> : null}
              </div>
            </>
          )}
          <div className="mt-5 hidden lg:block">{mainAction}</div>
        </aside>
      </div>

      <MobilePayBar label={isRequestOnlyCart ? t.yourOrder : t.total} amount={isRequestOnlyCart ? String(items.length) : money(total)}>
        {mainAction}
      </MobilePayBar>
    </PayPage>
  );
}
