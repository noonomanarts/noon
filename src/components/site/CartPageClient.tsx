'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Locale } from '@/lib/locale';
import { formatBookingDate, formatBookingTime } from '@/lib/forms/bookingSummaryFormat';
import { formatAmountWithCurrency } from '@/lib/formatNumber';
import { getFriendlyError } from '@/lib/friendlyErrors';
import { FiArrowRight, FiShoppingCart, FiTrash2 } from 'react-icons/fi';
import {
  MobilePayBar,
  PayAlert,
  PayPage,
  PaySteps,
  QuantityStepper,
  payCardClass,
  primaryButtonClass,
  secondaryButtonClass,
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
    image: string | null;
    price: number;
    currency: string;
    stock_quantity: number;
    category_name_en: string;
    category_name_ar: string;
    category_slug: string;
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

function isValidCartItem(item: unknown): item is CartApiItem {
  if (!item || typeof item !== 'object') return false;

  const candidate = item as Partial<CartApiItem> & { kind?: unknown };

  if (candidate.kind === 'SHOP_PRODUCT') {
    return typeof (candidate as Partial<ShopCartApiItem>).id === 'string'
      && typeof (candidate as Partial<ShopCartApiItem>).productId === 'string'
      && typeof (candidate as Partial<ShopCartApiItem>).quantity === 'number'
      && typeof (candidate as Partial<ShopCartApiItem>).lineTotal === 'number';
  }

  if (candidate.kind === 'CLASS_BOOKING') {
    return typeof (candidate as Partial<ClassCartApiItem>).id === 'string'
      && typeof (candidate as Partial<ClassCartApiItem>).slug === 'string'
      && typeof (candidate as Partial<ClassCartApiItem>).title === 'string'
      && typeof (candidate as Partial<ClassCartApiItem>).currency === 'string'
      && typeof (candidate as Partial<ClassCartApiItem>).lineTotal === 'number';
  }

  if (candidate.kind === 'EVENT_BOOKING') {
    return typeof (candidate as Partial<EventCartApiItem>).id === 'string'
      && typeof (candidate as Partial<EventCartApiItem>).title === 'string'
      && typeof (candidate as Partial<EventCartApiItem>).currency === 'string';
  }

  return false;
}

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

export default function CartPageClient({ locale }: { locale: Locale }) {
  const isArabic = locale === 'ar';
  const [loading, setLoading] = useState(true);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [payload, setPayload] = useState<CartPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const t = {
    title: isArabic ? 'سلة المشتريات' : 'Your cart',
    steps: isArabic ? ['السلة', 'بياناتك', 'الدفع'] : ['Cart', 'Your details', 'Pay'],
    empty: isArabic ? 'سلتك فارغة' : 'Your cart is empty',
    emptyHint: isArabic ? 'اختر منتجاً أو ورشة لتبدأ.' : 'Choose a product or a class to start.',
    loadFailed: isArabic ? 'لم نتمكن من فتح السلة' : 'We could not open your cart',
    goToShop: isArabic ? 'اذهب إلى المتجر' : 'Go to the shop',
    goToClasses: isArabic ? 'شاهد الورش' : 'See classes',
    keepShopping: isArabic ? 'إضافة منتجات أخرى' : 'Add more products',
    people: isArabic ? 'عدد الأشخاص' : 'People',
    requestOnly: isArabic ? 'سنخبرك بالسعر' : 'We will tell you the price',
    each: isArabic ? 'للحبة' : 'each',
    total: isArabic ? 'المجموع' : 'Total',
    estimatedTotal: isArabic ? 'السعر التقريبي' : 'Estimated price',
    payableNow: isArabic ? 'تدفع الآن' : 'You pay now',
    deliveryNote: isArabic ? 'رسوم التوصيل تضاف في الخطوة التالية.' : 'Delivery is added in the next step.',
    remove: isArabic ? 'حذف' : 'Remove',
    next: isArabic ? 'التالي' : 'Next',
    increase: isArabic ? 'زيادة الكمية' : 'Add one',
    decrease: isArabic ? 'تقليل الكمية' : 'Remove one',
    loading: isArabic ? 'جاري التحميل...' : 'Loading...',
    noImage: isArabic ? 'بدون صورة' : 'No image',
    retry: isArabic ? 'حاول مرة أخرى' : 'Try again',
    scheduleConflictTitle: isArabic ? 'انتبه: لديك موعد آخر في نفس الوقت' : 'Note: you have another booking at this time',
  };

  const loadCart = useCallback(async () => {
    // `loading` starts true and is only cleared, so the placeholder shows on the
    // first load alone; later reloads keep the list on screen.
    setError(null);

    try {
      const response = await fetch('/api/cart', { cache: 'no-store' });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(typeof errPayload?.error === 'string' ? errPayload.error : 'Failed to load cart');
      }

      const nextPayload = (await response.json()) as CartPayload;
      setPayload(nextPayload);
    } catch (loadError) {
      setPayload({
        items: [],
        summary: {
          totalQuantity: 0,
          subtotal: 0,
          payableNowTotal: 0,
          requestOnlyTotal: 0,
          shopItemsCount: 0,
          classItemsCount: 0,
          eventItemsCount: 0,
          currency: 'OMR',
        },
      });
      setError(getFriendlyError(loadError, locale));
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadCart();
  }, [loadCart]);

  const updateQuantity = async (productId: string, quantity: number) => {
    setSavingItemId(productId);
    setError(null);

    try {
      const response = await fetch(`/api/cart/items/${productId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity }),
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(typeof errPayload?.error === 'string' ? errPayload.error : 'Failed to update quantity');
      }

      window.dispatchEvent(new Event('cart:changed'));
      await loadCart();
    } catch (requestError) {
      setError(getFriendlyError(requestError, locale));
    } finally {
      setSavingItemId(null);
    }
  };

  const removeItem = async (productId: string) => {
    setSavingItemId(productId);
    setError(null);

    try {
      const response = await fetch(`/api/cart/items/${productId}`, { method: 'DELETE' });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(typeof errPayload?.error === 'string' ? errPayload.error : 'Failed to remove item');
      }

      window.dispatchEvent(new Event('cart:changed'));
      await loadCart();
    } catch (requestError) {
      setError(getFriendlyError(requestError, locale));
    } finally {
      setSavingItemId(null);
    }
  };

  const currency = payload?.summary.currency ?? 'OMR';
  const money = (value: number, itemCurrency = currency) => formatAmountWithCurrency(value, itemCurrency, { locale });
  const subtotal = payload?.summary.subtotal ?? 0;
  const payableNowTotal = payload?.summary.payableNowTotal ?? 0;
  const items = Array.isArray(payload?.items) ? payload.items.filter(isValidCartItem) : [];
  const hasItems = items.length > 0;
  const hasShopItems = (payload?.summary.shopItemsCount ?? 0) > 0;
  const isRequestOnly = hasItems && payableNowTotal <= 0;
  const headlineLabel = isRequestOnly ? t.estimatedTotal : payload?.summary.eventItemsCount ? t.payableNow : t.total;
  const headlineAmount = isRequestOnly ? (subtotal > 0 ? money(subtotal) : t.requestOnly) : money(payableNowTotal);

  const nextButton = (
    <Link href={`/${locale}/checkout`} className={primaryButtonClass}>
      {t.next}
      <FiArrowRight className="size-5 rtl:rotate-180" aria-hidden="true" />
    </Link>
  );

  if (loading && !payload) {
    return (
      <PayPage>
        <p role="status" className="py-16 text-center text-lg text-[color:var(--text-muted)]">{t.loading}</p>
      </PayPage>
    );
  }

  if (!hasItems) {
    return (
      <PayPage narrow>
        <div className="py-10 text-center">
          <FiShoppingCart className="mx-auto size-16 text-[color:var(--text-subtle)]" aria-hidden="true" />
          <h1 className="mt-5 text-2xl font-bold text-[color:var(--text)]">{error ? t.loadFailed : t.empty}</h1>
          {error ? null : <p className="mt-2 text-base text-[color:var(--text-muted)]">{t.emptyHint}</p>}
          {error ? (
            <div className="mt-5 space-y-3">
              <PayAlert tone="error">{error}</PayAlert>
              <button type="button" onClick={() => void loadCart()} className={secondaryButtonClass}>{t.retry}</button>
            </div>
          ) : null}
          <div className="mt-6 grid gap-3">
            <Link href={`/${locale}/shop`} className={primaryButtonClass}>{t.goToShop}</Link>
            <Link href={`/${locale}/classes`} className={secondaryButtonClass}>{t.goToClasses}</Link>
          </div>
        </div>
      </PayPage>
    );
  }

  return (
    <PayPage>
      <PaySteps steps={t.steps} current={0} locale={locale} />
      <h1 className="text-2xl font-bold text-[color:var(--text)] sm:text-3xl">{t.title}</h1>

      {error ? <div className="mt-4"><PayAlert tone="error">{error}</PayAlert></div> : null}

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3">
          {items.map((item) => {
            const product = hasRenderableProduct(item) ? item.product : null;
            const imageSrc = product?.image ?? (item.kind === 'CLASS_BOOKING' ? item.image : null);
            const title = product
              ? (isArabic ? product.name_ar : product.name_en)
              : item.kind === 'SHOP_PRODUCT'
                ? t.noImage
                : isArabic && item.titleAr ? item.titleAr : item.title;
            const href = product
              ? `/${locale}/shop/product/${product.slug}`
              : item.kind === 'CLASS_BOOKING' ? `/${locale}/classes/${item.slug}` : null;
            const itemCurrency = product ? product.currency : item.kind === 'SHOP_PRODUCT' ? currency : item.currency;
            const lineTotal = item.lineTotal != null ? money(item.lineTotal, itemCurrency) : t.requestOnly;
            const saving = savingItemId === item.id;

            return (
              <article key={item.id} aria-busy={saving} className={`${payCardClass} ${saving ? 'opacity-60' : ''}`}>
                <div className="flex gap-4">
                  {imageSrc ? (
                    <div className="relative size-20 shrink-0 overflow-hidden bg-[color:var(--muted)] sm:size-24">
                      <Image src={imageSrc} alt="" fill sizes="96px" className="object-cover" />
                    </div>
                  ) : null}
                  <div className="flex-1 space-y-1">
                    <h2 className="text-lg font-bold leading-snug text-[color:var(--text)]">
                      {href ? <Link href={href} className="hover:underline">{title}</Link> : title}
                    </h2>
                    {product && item.kind === 'SHOP_PRODUCT' && item.quantity > 1 ? (
                      <p className="text-base text-[color:var(--text-muted)]">{money(product.price, product.currency)} {t.each}</p>
                    ) : null}
                    {item.kind === 'CLASS_BOOKING' ? (
                      <p className="text-base text-[color:var(--text-muted)]">{t.people}: {item.numberOfParticipants}</p>
                    ) : null}
                    {item.kind === 'EVENT_BOOKING' ? (
                      <p className="text-base text-[color:var(--text-muted)]">
                        {formatBookingDate(locale, item.selectedDate)} · {formatBookingTime(locale, item.selectedTime)}
                      </p>
                    ) : null}
                    <p className="text-lg font-bold text-[color:var(--text)]">{lineTotal}</p>
                  </div>
                </div>

                {item.kind === 'CLASS_BOOKING' && item.scheduleConflict ? (
                  <div className="mt-3">
                    <PayAlert tone="warning" title={t.scheduleConflictTitle}>
                      {isArabic ? item.scheduleConflict.titleAr || item.scheduleConflict.title : item.scheduleConflict.title}
                    </PayAlert>
                  </div>
                ) : null}

                <div className="mt-4 flex items-center justify-between gap-3">
                  {product && item.kind === 'SHOP_PRODUCT' ? (
                    <QuantityStepper
                      value={item.quantity}
                      min={1}
                      max={product.stock_quantity}
                      disabled={saving}
                      onChange={(quantity) => void updateQuantity(item.id, quantity)}
                      decreaseLabel={`${t.decrease}: ${title}`}
                      increaseLabel={`${t.increase}: ${title}`}
                    />
                  ) : <span />}
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`${t.remove}: ${title}`}
                    onClick={() => void removeItem(item.id)}
                    className="inline-flex min-h-12 shrink-0 items-center gap-2 px-3 text-base font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-900/20"
                  >
                    <FiTrash2 className="size-5" aria-hidden="true" />
                    {t.remove}
                  </button>
                </div>
              </article>
            );
          })}

          <Link href={`/${locale}/shop`} className={secondaryButtonClass}>{t.keepShopping}</Link>
        </section>

        <aside className={`${payCardClass} h-fit lg:sticky lg:top-24`}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-lg text-[color:var(--text)]">{headlineLabel}</span>
            <span className="shrink-0 text-2xl font-bold text-[color:var(--text)]">{headlineAmount}</span>
          </div>
          {hasShopItems ? <p className="mt-2 text-base text-[color:var(--text-muted)]">{t.deliveryNote}</p> : null}
          <div className="mt-5 hidden lg:block">{nextButton}</div>
        </aside>
      </div>

      <MobilePayBar label={headlineLabel} amount={headlineAmount}>{nextButton}</MobilePayBar>
    </PayPage>
  );
}
