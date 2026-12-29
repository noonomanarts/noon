import { pool } from '@/lib/db/pool';
import { normalizeCart, type CartItem, type CartState } from '@/lib/cart';
import {
  CARD_PAYMENT_ALREADY_HANDLED_ERROR,
  parseCartOrderDetails,
  placeCartOrder,
  type CartOrderSummary,
} from '@/lib/cartOrder';
import { getSessionUserById } from '@/lib/db/users';
import { getWalletTopupPaymentByReference, sendWalletTopupPaidNotifications } from '@/lib/db/wallet';
import type { WalletTopupPayment } from '@/lib/db/types';

/**
 * Paying for the cart by bank card.
 *
 * The card payment is recorded as a wallet top-up that carries the order to
 * place (`metadata.cartOrder`). Once the bank confirms it, the money enters the
 * wallet and the order takes it straight out again. If the order can no longer
 * be placed (sold out, class full), the money is already safe in the wallet.
 */
type StoredCartOrder = {
  items: unknown[];
  details: Record<string, unknown>;
  result?: CartOrderSummary;
  failure?: string;
};

export type CardOrderState = {
  state: 'WAITING' | 'NOT_PAID' | 'PROCESSING' | 'COMPLETED' | 'ORDER_FAILED';
  reference: string;
  amount: number;
  currency: string;
  summary?: CartOrderSummary;
  error?: string;
};

function getStoredCartOrder(payment: WalletTopupPayment): StoredCartOrder | null {
  const stored = payment.metadata?.cartOrder as StoredCartOrder | undefined;
  return stored && typeof stored === 'object' && Array.isArray(stored.items) ? stored : null;
}

/** The order holds the customer's address: never return it from public endpoints. */
export function withoutCartOrder<T extends { metadata?: Record<string, unknown> | null }>(payment: T): T {
  if (!payment.metadata || !('cartOrder' in payment.metadata)) return payment;
  const metadata = { ...payment.metadata };
  delete metadata.cartOrder;
  return { ...payment, metadata };
}

/** Places the order of a paid card payment. Safe to call any number of times. */
export async function completeCardOrder(reference: string): Promise<void> {
  const payment = await getWalletTopupPaymentByReference(reference);
  const stored = payment ? getStoredCartOrder(payment) : null;
  if (!payment || !stored || payment.status !== 'PAID' || stored.result || stored.failure) return;

  const user = await getSessionUserById(payment.user_id);
  const outcome = user
    ? await placeCartOrder({
        user,
        items: normalizeCart({ items: stored.items }).items,
        details: parseCartOrderDetails(stored.details),
        cardPayment: { reference: payment.reference, amount: payment.amount },
      })
    : { ok: false as const, error: 'Unauthorized' };

  if (outcome.ok || outcome.error === CARD_PAYMENT_ALREADY_HANDLED_ERROR) return;

  const failed = await pool.query(
    `UPDATE wallet_topup_payments
     SET metadata = jsonb_set(metadata, '{cartOrder,failure}', to_jsonb($2::text)), updated_at = NOW()
     WHERE reference = $1
       AND metadata->'cartOrder'->'result' IS NULL
       AND metadata->'cartOrder'->'failure' IS NULL
     RETURNING id`,
    [payment.reference, outcome.error]
  );
  if (failed.rows.length > 0) {
    // The money stays in the wallet, so now it really is a top-up.
    console.error('Card payment received but the order could not be placed:', {
      reference: payment.reference,
      reason: outcome.error,
    });
    await sendWalletTopupPaidNotifications(payment);
  }
}

/** For payment callbacks: recording the payment must succeed even if ordering hits a problem. */
export async function tryCompleteCardOrder(reference: string): Promise<void> {
  try {
    await completeCardOrder(reference);
  } catch (error) {
    console.error('Failed to place the order of a card payment; it will be tried again:', { reference, error });
  }
}

export function describeCardOrder(payment: WalletTopupPayment): CardOrderState | null {
  const stored = getStoredCartOrder(payment);
  if (!stored) return null;

  const base = { reference: payment.reference, amount: Number(payment.amount), currency: payment.currency };
  if (stored.result) return { ...base, state: 'COMPLETED', summary: stored.result };
  if (stored.failure) return { ...base, state: 'ORDER_FAILED', error: stored.failure };
  if (payment.status === 'PAID') return { ...base, state: 'PROCESSING' };
  return { ...base, state: payment.status === 'PENDING' ? 'WAITING' : 'NOT_PAID' };
}

/**
 * Takes the ordered items out of the shopper's cart, once per payment, keeping
 * anything added afterwards. Returns null when there is nothing to change.
 */
export async function takeOrderedItemsOutOfCart(payment: WalletTopupPayment, cart: CartState): Promise<CartState | null> {
  const stored = getStoredCartOrder(payment);
  if (!stored?.result) return null;

  const claimed = await pool.query(
    `UPDATE wallet_topup_payments
     SET metadata = jsonb_set(metadata, '{cartOrder,cartCleared}', 'true'::jsonb)
     WHERE reference = $1 AND metadata->'cartOrder'->'cartCleared' IS NULL
     RETURNING id`,
    [payment.reference]
  );
  if (claimed.rows.length === 0) return null;

  const ordered = new Map(normalizeCart({ items: stored.items }).items.map((item) => [item.id, item]));
  const items = cart.items.flatMap((item): CartItem[] => {
    const orderedItem = ordered.get(item.id);
    if (!orderedItem) return [item];
    if (item.kind === 'SHOP_PRODUCT' && orderedItem.kind === 'SHOP_PRODUCT' && item.quantity > orderedItem.quantity) {
      return [{ ...item, quantity: item.quantity - orderedItem.quantity }];
    }
    return [];
  });
  return { ...cart, items };
}
