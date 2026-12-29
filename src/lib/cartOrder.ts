import type { PoolClient } from 'pg';
import { pool } from '@/lib/db/pool';
import type { CartItem, ClassCartItem, EventCartItem, ShopCartItem } from '@/lib/cart';
import type { UserPublic } from '@/lib/db/types';
import { validatePromoCode, createPromoCode, consumePromoCode } from '@/lib/db/promoCodes';
import { sendPaymentAdminNotifications } from '@/lib/paymentAdminNotifications';
import { sendUserTransactionWhatsApp } from '@/lib/whatsapp/transactionNotifications';
import { sendClassRegistrationMessage } from '@/lib/classCustomMessages';
import { getWorkersWithOrdersPermission } from '@/lib/db/worker';
import { notifyUser } from '@/lib/notificationService';
import { createShopSaleFinanceEntry } from '@/lib/db/finance';
import { ensureShopOrdersTables } from '@/lib/db/shop';
import { addBonusPoints } from '@/lib/db/wallet';
import { isRegistrationClosed } from '@/lib/classRegistration';
import { createEventBooking } from '@/lib/db/events';
import { sendAdminEventWhatsApp } from '@/lib/whatsapp/adminEventNotifications';

export const CART_TOTAL_CHANGED_ERROR = 'Cart total changed';
export const CARD_PAYMENT_ALREADY_HANDLED_ERROR = 'Card payment already handled';

const SHIPPING_FEE = 2;
const DELIVERY_CITY = 'Muscat';
const MUSCAT_BOUNDS = {
  west: 58.03,
  south: 23.2,
  east: 58.95,
  north: 23.9,
} as const;

function parseMuscatLocation(value: unknown): { latitude: number; longitude: number } | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const maybeLat = Number((value as { lat?: unknown }).lat);
  const maybeLng = Number((value as { lng?: unknown }).lng);

  if (!Number.isFinite(maybeLat) || !Number.isFinite(maybeLng)) {
    return null;
  }

  if (
    maybeLng < MUSCAT_BOUNDS.west ||
    maybeLng > MUSCAT_BOUNDS.east ||
    maybeLat < MUSCAT_BOUNDS.south ||
    maybeLat > MUSCAT_BOUNDS.north
  ) {
    return null;
  }

  return {
    latitude: Number(maybeLat.toFixed(6)),
    longitude: Number(maybeLng.toFixed(6)),
  };
}

function generateOrderNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `SO-${y}${m}${d}-${random}`;
}

function generateClassBookingNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CLS-${y}${m}${d}-${random}`;
}

export function getShopItems(items: CartItem[]): ShopCartItem[] {
  return items.filter((item): item is ShopCartItem => item.kind === 'SHOP_PRODUCT');
}

export function getClassItems(items: CartItem[]): ClassCartItem[] {
  return items.filter((item): item is ClassCartItem => item.kind === 'CLASS_BOOKING');
}

export function getEventItems(items: CartItem[]): EventCartItem[] {
  return items.filter((item): item is EventCartItem => item.kind === 'EVENT_BOOKING');
}

type LockedClassRow = {
  id: string;
  title: string;
  title_ar: string | null;
  price: number | string;
  currency: string;
  sub_category: string | null;
  seats_total: number | string | null;
  seats_booked: number | string | null;
  status: string;
  start_date_time: string | Date | null;
  registration_close_at: string | Date | null;
};

export type CartOrderDetails = {
  area: string;
  streetAddress: string;
  postalCode: string;
  recipientFullName: string;
  recipientPhone: string;
  notes: string;
  promoCode: string;
  location: { latitude: number; longitude: number } | null;
};

export type CartOrderSummary = {
  shopOrderId: string | null;
  shopOrderNumber: string | null;
  shopTotal: number;
  payableTotal: number;
  currency: string;
  classBookingsCount: number;
  eventRequestsCount: number;
  summerCampPromoCode: string | null;
};

export type CartOrderOutcome =
  | {
      ok: true;
      summary: CartOrderSummary;
      wallet: { balance: number; available_balance: number; currency: string };
    }
  | { ok: false; status: number; error: string; details?: Record<string, number> };

export function parseCartOrderDetails(body: Record<string, unknown>): CartOrderDetails {
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).trim() : '');
  return {
    area: text('area'),
    streetAddress: text('streetAddress'),
    postalCode: text('postalCode'),
    recipientFullName: text('recipientFullName'),
    recipientPhone: text('recipientPhone'),
    notes: text('notes'),
    promoCode: text('promoCode'),
    location: parseMuscatLocation(body.location),
  };
}

export function findDeliveryProblem(items: CartItem[], details: CartOrderDetails): string | null {
  if (getShopItems(items).length === 0) return null;
  if (!details.area || !details.streetAddress || !details.recipientFullName || !details.recipientPhone) {
    return 'Please complete all required address fields';
  }
  return details.location ? null : 'Please select a valid delivery location in Muscat';
}

async function saveCardOrderResult(client: PoolClient, reference: string, summary: CartOrderSummary): Promise<void> {
  await client.query(
    `UPDATE wallet_topup_payments
     SET metadata = jsonb_set(metadata, '{cartOrder,result}', $2::jsonb), updated_at = NOW()
     WHERE reference = $1`,
    [reference, JSON.stringify(summary)]
  );
}

/**
 * Checks a cart against live prices, stock and seats and pays for it from the
 * customer's wallet, all in one transaction.
 *
 *  - mode 'quote' runs every check and returns the amount, changing nothing.
 *  - cardPayment is a paid card payment whose money is already in the wallet;
 *    it is used up together with the order.
 */
export async function placeCartOrder({
  user,
  items,
  details,
  mode = 'order',
  cardPayment,
}: {
  user: UserPublic;
  items: CartItem[];
  details: CartOrderDetails;
  mode?: 'quote' | 'order';
  cardPayment?: { reference: string; amount: number };
}): Promise<CartOrderOutcome> {
  const shopItems = getShopItems(items);
  const classItems = getClassItems(items);
  const eventItems = getEventItems(items);
  const city = DELIVERY_CITY;
  const { area, streetAddress, postalCode, recipientFullName, recipientPhone, notes, promoCode, location } = details;

  // Some order columns are only added at runtime. Do it before any money moves.
  if (shopItems.length > 0) {
    await ensureShopOrdersTables();
  }

  const client = await pool.connect();
  let committed = false;

  let shopOrderNumber: string | null = null;
  let shopOrderId: string | null = null;
  let shopTotal = 0;
  let discountAmount = 0;
  const shippingFee = shopItems.length > 0 ? SHIPPING_FEE : 0;
  const createdClassBookings: Array<{ id: string; bookingNumber: string; totalAmount: number; currency: string; classTitle: string; classId: string }> = [];

  try {
    await client.query('BEGIN');

    // One paid card payment makes at most one order, however many times the
    // bank, the browser and the recovery job report it.
    if (cardPayment) {
      const claim = await client.query(
        `SELECT p.id
         FROM wallet_topup_payments p
         WHERE p.reference = $1
           AND p.user_id = $2
           AND p.status = 'PAID'
           AND p.metadata->'cartOrder'->'result' IS NULL
           AND p.metadata->'cartOrder'->'failure' IS NULL
         FOR UPDATE`,
        [cardPayment.reference, user.id]
      );
      if (claim.rows.length === 0) {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: CARD_PAYMENT_ALREADY_HANDLED_ERROR };
      }
    }

    let walletResult = await client.query(
      `SELECT id, balance, available_balance, currency
       FROM wallets
       WHERE user_id = $1
       FOR UPDATE`,
      [user.id]
    );

    if (walletResult.rows.length === 0) {
      walletResult = await client.query(
        `INSERT INTO wallets (user_id, balance, available_balance, currency)
         VALUES ($1, 0, 0, 'OMR')
         RETURNING id, balance, available_balance, currency`,
        [user.id]
      );
    }

    const walletRow = walletResult.rows[0];
    const walletBalance = Number(walletRow.balance ?? 0);
    const walletAvailable = Number(walletRow.available_balance ?? walletRow.balance ?? 0);
    const currency = String(walletRow.currency || 'OMR');

    // The bank's answer can arrive late, after the customer paid for this cart
    // another way. Ordering again would charge them twice.
    if (cardPayment) {
      const newerPurchase = await client.query(
        `SELECT 1
         FROM wallet_transactions wt
         JOIN wallet_topup_payments p ON p.reference = $2
         WHERE wt.wallet_id = $1
           AND wt.type = 'SHOP_PURCHASE'
           AND wt.created_at > p.created_at
         LIMIT 1`,
        [walletRow.id, cardPayment.reference]
      );
      if (newerPurchase.rows.length > 0) {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'Another order was placed after this payment' };
      }
    }

    let subtotal = 0;
    const orderItems: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      nameEn: string;
      nameAr: string;
      slug: string;
      image: string | null;
    }> = [];

    if (shopItems.length > 0) {
      const productIds = shopItems.map((item) => item.productId.trim()).filter((id) => id.length > 0);
      const productResult = await client.query(
        `SELECT p.id, p.slug, p.name_en, p.name_ar, p.image, p.price, p.currency, p.stock_quantity, p.is_active, p.available_online,
                c.is_active AS category_is_active
         FROM shop_products p
         JOIN shop_categories c ON c.id = p.category_id
         WHERE p.id = ANY($1::uuid[])
         FOR UPDATE OF p`,
        [productIds]
      );

      const productMap = new Map<string, (typeof productResult.rows)[number]>();
      for (const row of productResult.rows) {
        productMap.set(row.id as string, row);
      }

      for (const cartItem of shopItems) {
        const product = productMap.get(cartItem.productId);
        if (!product) {
          await client.query('ROLLBACK');
          return { ok: false, status: 409, error: 'A cart item is no longer available' };
        }

        const stock = Number(product.stock_quantity);
        const requestedQty = Math.max(1, Math.trunc(Number(cartItem.quantity)));
        if (!Boolean(product.is_active) || !Boolean(product.available_online) || !Boolean(product.category_is_active)) {
          await client.query('ROLLBACK');
          return { ok: false, status: 409, error: `${String(product.name_en)} is no longer available online` };
        }

        if (stock < requestedQty) {
          await client.query('ROLLBACK');
          return { ok: false, status: 409, error: `Insufficient stock for ${String(product.name_en)}` };
        }

        const unitPrice = Number(product.price);
        const lineTotal = unitPrice * requestedQty;
        subtotal += lineTotal;
        orderItems.push({
          productId: String(product.id),
          quantity: requestedQty,
          unitPrice,
          lineTotal,
          nameEn: String(product.name_en),
          nameAr: String(product.name_ar),
          slug: String(product.slug),
          image: product.image ? String(product.image) : null,
        });
      }

      subtotal = Number(subtotal.toFixed(3));

      if (promoCode) {
        const promoValidation = await validatePromoCode(promoCode, subtotal);
        if (!promoValidation.valid) {
          await client.query('ROLLBACK');
          return { ok: false, status: 400, error: promoValidation.reason };
        }
        discountAmount = Number(promoValidation.discountAmount.toFixed(3));

        // Take the use now, inside this transaction: a later failure rolls it
        // back, and a limited code cannot be redeemed past its limit.
        if (!(await consumePromoCode(client, promoValidation.promo.id))) {
          await client.query('ROLLBACK');
          return { ok: false, status: 409, error: 'Promo code usage limit reached' };
        }
      }
    }

    // Never trust class pricing or availability data from the client cart.
    // Lock each class once, validate the aggregate seat request, and use the
    // authoritative database values for both the charge and booking rows.
    const classRowsById = new Map<string, LockedClassRow>();
    const requestedSeatsByClass = new Map<string, number>();
    for (const item of classItems) {
      let classRow = classRowsById.get(item.classId);
      if (!classRow) {
        const classResult = await client.query<LockedClassRow>(
          `SELECT id, title, title_ar, price, currency, sub_category, seats_total, seats_booked, status, start_date_time, registration_close_at
           FROM classes
           WHERE id = $1
           FOR UPDATE`,
          [item.classId]
        );
        classRow = classResult.rows[0];
        if (classRow) {
          classRowsById.set(item.classId, classRow);
        }
      }

      if (!classRow || classRow.status !== 'PUBLISHED') {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'A class in your cart is no longer available' };
      }

      if (classRow.start_date_time && new Date(classRow.start_date_time).getTime() < Date.now()) {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'A class in your cart has already started' };
      }

      if (isRegistrationClosed(classRow.start_date_time, classRow.registration_close_at)) {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'Registration for a class in your cart is closed' };
      }

      requestedSeatsByClass.set(
        item.classId,
        (requestedSeatsByClass.get(item.classId) ?? 0) + item.numberOfParticipants
      );
    }

    for (const [classId, requestedSeats] of requestedSeatsByClass) {
      const classRow = classRowsById.get(classId);
      const seatsAvailable = classRow
        ? Math.max(0, Number(classRow.seats_total ?? 0) - Number(classRow.seats_booked ?? 0))
        : 0;
      if (!classRow || requestedSeats > seatsAvailable) {
        await client.query('ROLLBACK');
        return { ok: false, status: 409, error: 'Not enough seats available for a class in your cart' };
      }
    }

    const authoritativeClassItems = classItems.map((item) => {
      const classRow = classRowsById.get(item.classId) as LockedClassRow;
      const unitPrice = Number(classRow.price);
      const rawTotal = Number((unitPrice * item.numberOfParticipants).toFixed(3));
      return {
        cartItem: item,
        classRow,
        totalAmount: rawTotal,
        discountedTotal: rawTotal,
      };
    });

    const discountedSubtotal = Number(Math.max(0, subtotal - discountAmount).toFixed(3));

    // Summer Camp discount: 10% off when booking 2+ workshops or 2+ kids
    const summerCampItems = authoritativeClassItems.filter(({ classRow }) => classRow.sub_category === 'SUMMER_CAMP');
    let summerCampGetsDiscount = false;
    let shouldGenerateSummerCampPromo = false;
    if (summerCampItems.length > 0) {
      const totalSummerCampKids = summerCampItems.reduce((sum, item) => sum + item.cartItem.numberOfParticipants, 0);
      const priorBookingResult = await client.query(
        `SELECT 1
         FROM bookings b
         INNER JOIN classes c ON c.id = b.class_id
         WHERE b.user_id = $1
           AND NOT (b.class_id = ANY($2::uuid[]))
           AND c.sub_category = 'SUMMER_CAMP'
           AND b.payment_status = 'PAID'
           AND b.status IN ('CONFIRMED', 'COMPLETED')
         LIMIT 1`,
        [user.id, summerCampItems.map(i => i.cartItem.classId)]
      );
      const hasPriorBooking = priorBookingResult.rows.length > 0;
      summerCampGetsDiscount = summerCampItems.length >= 2 || totalSummerCampKids >= 2 || hasPriorBooking;
      shouldGenerateSummerCampPromo = !summerCampGetsDiscount && summerCampItems.length === 1 && totalSummerCampKids === 1;
    }

    const classTotal = Number(
      authoritativeClassItems.reduce((sum, item) => {
        const discountedTotal = item.classRow.sub_category === 'SUMMER_CAMP' && summerCampGetsDiscount
          ? Number((item.totalAmount * 0.9).toFixed(3))
          : item.totalAmount;
        item.discountedTotal = discountedTotal;
        return sum + discountedTotal;
      }, 0).toFixed(3)
    );
    const payableTotal = Number((discountedSubtotal + shippingFee + classTotal).toFixed(3));

    const summary: CartOrderSummary = {
      shopOrderId: null,
      shopOrderNumber: null,
      shopTotal: 0,
      payableTotal,
      currency,
      classBookingsCount: 0,
      eventRequestsCount: 0,
      summerCampPromoCode: null,
    };

    if (mode === 'quote') {
      await client.query('ROLLBACK');
      return { ok: true, summary, wallet: { balance: walletBalance, available_balance: walletAvailable, currency } };
    }

    // The customer agreed to the amount taken from their card. Never quietly
    // take more from their wallet because a price went up in between.
    if (cardPayment && payableTotal > cardPayment.amount + 0.0005) {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: CART_TOTAL_CHANGED_ERROR };
    }

    if (!Number.isFinite(walletBalance) || walletBalance < payableTotal) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 409,
        error: 'Insufficient wallet balance',
        details: {
          required: payableTotal,
          available: Number(walletBalance.toFixed(3)),
          withdrawable: Number(walletAvailable.toFixed(3)),
        },
      };
    }

    const newBalance = Number((walletBalance - payableTotal).toFixed(3));
    const newAvailable = Number(Math.min(walletAvailable, newBalance).toFixed(3));
    let walletTransactionId: string | null = null;

    if (payableTotal > 0) {
      const walletTxResult = await client.query(
        `INSERT INTO wallet_transactions (wallet_id, amount, type, reason, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [walletRow.id, -payableTotal, 'SHOP_PURCHASE', cardPayment ? `Order paid by card (${cardPayment.reference})` : 'Mixed checkout payment', 'COMPLETED']
      );

      walletTransactionId = String(walletTxResult.rows[0]?.id ?? '');

      await client.query(
        `UPDATE wallets
         SET balance = $1, available_balance = $2, updated_at = NOW()
         WHERE id = $3`,
        [newBalance, newAvailable, walletRow.id]
      );
    }

    if (orderItems.length > 0) {
      const orderNumber = generateOrderNumber();
      const orderInsert = await client.query(
        `INSERT INTO shop_orders (
          order_number, user_id, status, city, area, street_address, delivery_latitude, delivery_longitude, postal_code,
          recipient_full_name, recipient_phone, notes,
          subtotal, discount_amount, promo_code, shipping_fee, total_amount, currency, payment_method, wallet_transaction_id, paid_at
        ) VALUES (
          $1, $2, 'PAID', $3, $4, $5, $6, $7, $8,
          $9, $10, $11,
          $12, $13, $14, $15, $16, $17, 'WALLET', $18, NOW()
        ) RETURNING id, order_number`,
        [
          orderNumber,
          user.id,
          city,
          area,
          streetAddress,
          location?.latitude ?? null,
          location?.longitude ?? null,
          postalCode || null,
          recipientFullName,
          recipientPhone,
          notes || null,
          subtotal,
          discountAmount,
          promoCode || null,
          shippingFee,
          Number((discountedSubtotal + shippingFee).toFixed(3)),
          currency,
          walletTransactionId,
        ]
      );

      shopOrderId = String(orderInsert.rows[0].id);
      shopOrderNumber = String(orderInsert.rows[0].order_number);
      shopTotal = Number((discountedSubtotal + shippingFee).toFixed(3));

      for (const item of orderItems) {
        await client.query(
          `INSERT INTO shop_order_items (
            order_id, product_id, quantity, unit_price, line_total,
            product_name_en, product_name_ar, product_slug, product_image
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            shopOrderId,
            item.productId,
            item.quantity,
            item.unitPrice,
            item.lineTotal,
            item.nameEn,
            item.nameAr,
            item.slug,
            item.image,
          ]
        );

        await client.query(
          `UPDATE shop_products
           SET stock_quantity = stock_quantity - $1, updated_at = NOW()
           WHERE id = $2`,
          [item.quantity, item.productId]
        );
      }

      await createShopSaleFinanceEntry({
        db: client,
        orderNumber: shopOrderNumber,
        orderId: shopOrderId,
        amount: shopTotal,
        currency,
        customerName: recipientFullName,
      });
    }

    for (const authoritativeItem of authoritativeClassItems) {
      const item = authoritativeItem.cartItem;
      const classRow = authoritativeItem.classRow;

      let bookingNumber = '';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        bookingNumber = generateClassBookingNumber();
        try {
          const bookingInsert = await client.query(
            `INSERT INTO bookings (
               booking_number, user_id, class_id, participants, number_of_participants,
               total_amount, currency, status, payment_method, payment_status, paid_at,
               terms_accepted, terms_accepted_at, special_requests, created_at, updated_at
             ) VALUES (
               $1, $2, $3, $4::jsonb, $5, $6, $7, 'CONFIRMED', 'WALLET', 'PAID', NOW(),
               TRUE, NOW(), $8, NOW(), NOW()
             )
             RETURNING id, booking_number, total_amount, currency`,
            [
              bookingNumber,
              user.id,
              item.classId,
              JSON.stringify([...item.participants, ...item.freePartners]),
              item.numberOfParticipants,
              authoritativeItem.discountedTotal,
              String(classRow.currency || currency),
              item.specialRequests || null,
            ]
          );

          await client.query(
            `UPDATE classes
             SET seats_booked = seats_booked + $1, updated_at = NOW()
             WHERE id = $2`,
            [item.numberOfParticipants, item.classId]
          );

          createdClassBookings.push({
            id: String(bookingInsert.rows[0].id),
            bookingNumber: String(bookingInsert.rows[0].booking_number),
            totalAmount: Number(bookingInsert.rows[0].total_amount ?? 0),
            currency: String(bookingInsert.rows[0].currency || currency),
            classTitle: classRow.title_ar || String(classRow.title),
            classId: String(classRow.id),
          });
          break;
        } catch (error) {
          const pgError = error as { code?: string; constraint?: string };
          const isBookingNumberConflict = pgError.code === '23505' && pgError.constraint === 'bookings_booking_number_key';
          if (!isBookingNumberConflict || attempt === 4) {
            throw error;
          }
        }
      }
    }

    summary.shopOrderId = shopOrderId;
    summary.shopOrderNumber = shopOrderNumber;
    summary.shopTotal = shopTotal;
    summary.classBookingsCount = createdClassBookings.length;

    // Saved with the order itself, so a payment can never be marked as used
    // without an order, or the other way round.
    if (cardPayment) {
      await saveCardOrderResult(client, cardPayment.reference, summary);
    }

    await client.query('COMMIT');
    committed = true;

    // Generate a future 10% promo code for single Summer Camp registration
    if (shouldGenerateSummerCampPromo && createdClassBookings.length > 0) {
      try {
        const expires = new Date();
        expires.setMonth(expires.getMonth() + 6);
        const firstBookingNumber = createdClassBookings[0]?.bookingNumber ?? '';
        const promoCodeStr = `SUMMER10-${user.id.slice(0, 6)}-${firstBookingNumber.slice(-6)}`.toUpperCase();
        const created = await createPromoCode({
          code: promoCodeStr,
          discountType: 'PERCENTAGE',
          discountValue: 10,
          maxUses: 1,
          expiresAt: expires.toISOString(),
        });
        summary.summerCampPromoCode = created.code;
      } catch {
        // Non-blocking: promo code failure doesn't affect the completed booking
      }
    }

    const createdEventBookings: Array<{ id: string; bookingNumber: string }> = [];
    for (const item of eventItems) {
      const payload = item.payload;
      if (!payload) {
        continue;
      }

      try {
        const created = await createEventBooking({
          userId: user.id,
          eventType: item.eventType,
          selectedDate: new Date(`${item.selectedDate}T00:00:00`),
          selectedTime: item.selectedTime,
          packageType: payload.packageType === 'STANDARD' || payload.packageType === 'PREMIUM' ? payload.packageType : undefined,
          numberOfParticipants: Number(payload.numberOfParticipants ?? 0),
          numberOfGroups: typeof payload.numberOfGroups === 'number' ? payload.numberOfGroups : undefined,
          gifts: payload.gifts && typeof payload.gifts === 'object' ? payload.gifts as Record<string, unknown> : undefined,
          fullName: String(payload.fullName ?? user.fullName ?? ''),
          email: String(payload.email ?? user.email ?? ''),
          phoneNumber: String(payload.phoneNumber ?? user.phoneNumber ?? ''),
          companyOrGroupName: typeof payload.companyOrGroupName === 'string' ? payload.companyOrGroupName : undefined,
          preferredDish: typeof payload.preferredDish === 'string' ? payload.preferredDish : undefined,
          specialRequests: typeof payload.specialRequests === 'string' ? payload.specialRequests : undefined,
          totalAmount: item.estimatedTotal ?? undefined,
        });

        createdEventBookings.push({
          id: String(created.id),
          bookingNumber: String(created.bookingNumber),
        });
      } catch (error) {
        console.error('Failed to create event booking from cart item:', error);
      }
    }

    summary.eventRequestsCount = createdEventBookings.length;
    if (cardPayment && (summary.eventRequestsCount > 0 || summary.summerCampPromoCode)) {
      await saveCardOrderResult(client, cardPayment.reference, summary).catch((error) => {
        console.error('Failed to update the saved card order summary:', error);
      });
    }

    if (shopOrderId && shopOrderNumber) {
      void sendAdminEventWhatsApp({
        audience: 'SHOP_ORDER_TEAM',
        text: [
          'New Shop Order',
          `Order: ${shopOrderNumber}`,
          `Customer: ${recipientFullName}`,
          `Total: ${shopTotal.toFixed(3)} ${currency}`,
          `Phone: ${recipientPhone}`,
          `Area: ${area}, ${city}`,
        ].join('\n'),
      }).catch((error) => {
        console.error('Failed to send shop order team WhatsApp notification:', error);
      });

      void sendUserTransactionWhatsApp({
        userId: user.id,
        key: 'shop_purchase_paid',
        vars: {
          orderNumber: shopOrderNumber,
          amount: shopTotal,
          currency,
          balance: Number((walletBalance - payableTotal).toFixed(3)),
        },
      }).catch((error) => {
        console.error('Failed to send shop purchase WhatsApp message:', error);
      });

      void sendPaymentAdminNotifications({
        source: 'shopOrder',
        entityId: shopOrderId,
        reference: shopOrderNumber,
        amount: shopTotal,
        currency,
        customerName: recipientFullName,
        paymentMethod: cardPayment ? 'Bank card' : 'Wallet',
        adminPath: '/admin/shop/orders',
      }).catch((error) => {
        console.error('Failed to send admin shop payment alerts:', error);
      });

      void (async () => {
        try {
          const workers = await getWorkersWithOrdersPermission();
          for (const worker of workers) {
            await notifyUser(worker.id, {
              title: 'New Website Order',
              message: `Order #${shopOrderNumber} has been placed (${shopTotal.toFixed(3)} OMR)`,
              type: 'shop_order',
              data: { link: '/worker/orders' },
            });
          }
        } catch (error) {
          console.error('Failed to notify workers about new order:', error);
        }
      })();
    }

    for (const booking of createdClassBookings) {
      void addBonusPoints(user.id, booking.totalAmount).catch(() => undefined);
      void sendUserTransactionWhatsApp({
        userId: user.id,
        key: 'class_booking_paid',
        vars: {
          amount: booking.totalAmount,
          currency: booking.currency,
          balance: Number((walletBalance - payableTotal).toFixed(3)),
          classTitle: booking.classTitle,
        },
      }).catch((error) => {
        console.error('Failed to send class booking WhatsApp message:', error);
      });

      void sendClassRegistrationMessage({
        userId: user.id,
        classId: booking.classId,
      }).catch(() => { /* ignore registration auto-message failure */ });

      void sendPaymentAdminNotifications({
        source: 'classBooking',
        entityId: booking.id,
        reference: booking.bookingNumber,
        amount: booking.totalAmount,
        currency: booking.currency,
        customerName: user.fullName,
        paymentMethod: cardPayment ? 'Bank card' : 'Wallet',
        adminPath: '/admin/payments',
      }).catch((error) => {
        console.error('Failed to send admin class payment alerts:', error);
      });
    }

    return {
      ok: true,
      summary,
      wallet: { balance: newBalance, available_balance: newAvailable, currency },
    };
  } catch (error) {
    if (!committed) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw error;
  } finally {
    client.release();
  }
}
