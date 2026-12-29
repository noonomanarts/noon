import { readSessionUserId } from '@/lib/sessionToken';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSessionUserById } from '@/lib/db/users';
import { CART_COOKIE_NAME, parseCartCookie, serializeCartCookie } from '@/lib/cart';
import { CART_TOTAL_CHANGED_ERROR, findDeliveryProblem, parseCartOrderDetails, placeCartOrder } from '@/lib/cartOrder';
import { describeCardOrder, takeOrderedItemsOutOfCart, tryCompleteCardOrder } from '@/lib/cardOrderPayment';
import {
  createWallet,
  createWalletTopupPayment,
  getWalletByUserId,
  getWalletTopupPaymentForUser,
  reprocessWalletTopupPaymentFromStoredPayload,
  updateWalletTopupPaymentGatewayData,
} from '@/lib/db/wallet';
import { prepareAmwalPayment } from '@/lib/amwal';

async function getCurrentUser() {
  const sessionId = readSessionUserId(await cookies());
  return sessionId ? getSessionUserById(sessionId) : null;
}

/** Starts a card payment for the whole cart. The amount is always worked out here. */
export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const locale = body.locale === 'en' ? 'en' : 'ar';
    const { items } = parseCartCookie((await cookies()).get(CART_COOKIE_NAME)?.value);
    if (items.length === 0) {
      return NextResponse.json({ error: 'Your cart is empty' }, { status: 400 });
    }

    const details = parseCartOrderDetails(body);
    const deliveryProblem = findDeliveryProblem(items, details);
    if (deliveryProblem) {
      return NextResponse.json({ error: deliveryProblem }, { status: 400 });
    }

    // Find out about sold-out products and full classes before taking money.
    const quote = await placeCartOrder({ user, items, details, mode: 'quote' });
    if (!quote.ok) {
      return NextResponse.json({ error: quote.error }, { status: quote.status });
    }

    const { payableTotal: amount, currency } = quote.summary;
    if (amount <= 0) {
      return NextResponse.json({ error: 'There is nothing to pay for this cart' }, { status: 400 });
    }

    // Never charge more than the amount on the button the customer pressed.
    const expectedTotal = Number(body.expectedTotal);
    if (!Number.isFinite(expectedTotal) || amount > expectedTotal + 0.0005) {
      return NextResponse.json({ error: CART_TOTAL_CHANGED_ERROR }, { status: 409 });
    }

    if (!(await getWalletByUserId(user.id))) {
      await createWallet(user.id, currency);
    }

    const payment = await createWalletTopupPayment({
      userId: user.id,
      amount,
      currency,
      gateway: 'AMWAL',
      metadata: {
        locale,
        returnUrl: `/${locale}/checkout`,
        cartOrder: {
          items,
          details: {
            ...details,
            location: details.location ? { lat: details.location.latitude, lng: details.location.longitude } : null,
          },
        },
      },
    });

    const amwalPayment = prepareAmwalPayment({
      amount,
      currency,
      reference: payment.reference,
      locale,
      purpose: 'CART_ORDER',
      contact: { fullName: user.fullName, email: user.email, phoneNumber: user.phoneNumber },
    });
    await updateWalletTopupPaymentGatewayData({
      reference: payment.reference,
      gateway: 'AMWAL',
      metadata: amwalPayment.metadata,
    });

    return NextResponse.json(
      {
        reference: payment.reference,
        amount,
        currency,
        checkout: { scriptUrl: amwalPayment.scriptUrl, config: amwalPayment.config },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error starting a card payment for the cart:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** What happened to a card payment. Also finishes an order that is still waiting. */
export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const reference = request.nextUrl.searchParams.get('reference')?.trim() ?? '';
    let payment = reference ? await getWalletTopupPaymentForUser(reference, user.id) : null;
    if (!payment || !describeCardOrder(payment)) {
      return NextResponse.json({ error: 'Payment not found' }, { status: 404 });
    }

    if (payment.status === 'PENDING') {
      await reprocessWalletTopupPaymentFromStoredPayload(reference);
    }
    await tryCompleteCardOrder(reference);
    payment = (await getWalletTopupPaymentForUser(reference, user.id)) ?? payment;

    const response = NextResponse.json(describeCardOrder(payment));
    const cart = parseCartCookie((await cookies()).get(CART_COOKIE_NAME)?.value);
    const remaining = await takeOrderedItemsOutOfCart(payment, cart);
    if (remaining) {
      response.cookies.set(CART_COOKIE_NAME, serializeCartCookie(remaining), {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    return response;
  } catch (error) {
    console.error('Error loading a card payment for the cart:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
