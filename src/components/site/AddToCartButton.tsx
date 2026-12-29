'use client';

import Link from 'next/link';
import { useState } from 'react';
import { getFriendlyError } from '@/lib/friendlyErrors';

export default function AddToCartButton({
  productId,
  locale,
  disabled,
  quantity = 1,
  showFeedback = true,
  buttonClassName,
  idleLabel,
  loadingLabel,
}: {
  productId: string;
  locale: 'en' | 'ar';
  disabled?: boolean;
  quantity?: number;
  showFeedback?: boolean;
  buttonClassName?: string;
  idleLabel?: string;
  loadingLabel?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isArabic = locale === 'ar';

  const handleAdd = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const response = await fetch('/api/cart/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, quantity: Math.max(1, Math.trunc(quantity || 1)) }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Failed to add product to cart');
      }

      window.dispatchEvent(new CustomEvent('cart:changed', { detail: { delta: Math.max(1, Math.trunc(quantity || 1)) } }));
      setMessage(isArabic ? 'تمت الإضافة ✓ اذهب إلى السلة' : 'Added ✓ Go to cart');
    } catch (requestError) {
      setError(getFriendlyError(requestError, locale));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => void handleAdd()}
        className={
          buttonClassName ??
          "inline-flex w-full items-center justify-center rounded-xl bg-[color:var(--primary)] min-h-14 px-4 py-3 text-lg font-bold text-[color:var(--primary-foreground)] transition hover:bg-[color:var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        }
      >
        {loading ? (loadingLabel ?? (isArabic ? 'جاري الإضافة...' : 'Adding...')) : (idleLabel ?? (isArabic ? 'أضف إلى السلة' : 'Add to Cart'))}
      </button>

      {showFeedback && message ? (
        <div role="status">
          <Link
            href={`/${locale}/cart`}
            className="inline-flex min-h-12 w-full items-center justify-center border border-[color:var(--primary)] px-2 py-2 text-center text-base font-bold leading-tight text-[color:var(--primary)] hover:bg-[color:var(--muted)]"
          >
            {message}
          </Link>
        </div>
      ) : null}
      {showFeedback && error ? <p role="alert" className="text-base font-medium text-rose-700 dark:text-rose-300">{error}</p> : null}
    </div>
  );
}
