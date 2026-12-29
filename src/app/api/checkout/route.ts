import { readSessionUserId } from '@/lib/sessionToken';
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getSessionUserById } from '@/lib/db/users';
import { CART_COOKIE_NAME, emptyCart, parseCartCookie, serializeCartCookie } from '@/lib/cart';
import {
  findDeliveryProblem,
  getClassItems,
  getEventItems,
  getShopItems,
  parseCartOrderDetails,
  placeCartOrder,
} from '@/lib/cartOrder';
import { createEventBooking } from '@/lib/db/events';

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();

  try {
    const sessionId = readSessionUserId(cookieStore);
    const user = sessionId ? await getSessionUserById(sessionId) : null;

    const body = (await request.json()) as Record<string, unknown>;

    const cartCookie = cookieStore.get(CART_COOKIE_NAME)?.value;
    const cart = parseCartCookie(cartCookie);
    const shopItems = getShopItems(cart.items);
    const classItems = getClassItems(cart.items);
    const eventItems = getEventItems(cart.items);
    const requiresAuthenticatedCheckout = shopItems.length > 0 || classItems.length > 0;

    if (cart.items.length === 0) {
      return NextResponse.json({ error: 'Your cart is empty' }, { status: 400 });
    }

    if (requiresAuthenticatedCheckout && !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const details = parseCartOrderDetails(body);
    const deliveryProblem = findDeliveryProblem(cart.items, details);
    if (deliveryProblem) {
      return NextResponse.json({ error: deliveryProblem }, { status: 400 });
    }

    if (!requiresAuthenticatedCheckout && eventItems.length > 0) {
      const createdEventBookings: Array<{ id: string; bookingNumber: string }> = [];

      for (const item of eventItems) {
        const payload = item.payload;
        if (!payload) {
          continue;
        }

        try {
          const created = await createEventBooking({
            // Without the owner the request never appears in the customer's
            // account and cannot be paid from "My orders".
            userId: user?.id,
            eventType: item.eventType,
            selectedDate: new Date(`${item.selectedDate}T00:00:00`),
            selectedTime: item.selectedTime,
            packageType: payload.packageType === 'STANDARD' || payload.packageType === 'PREMIUM' ? payload.packageType : undefined,
            numberOfParticipants: Number(payload.numberOfParticipants ?? 0),
            numberOfGroups: typeof payload.numberOfGroups === 'number' ? payload.numberOfGroups : undefined,
            gifts: payload.gifts && typeof payload.gifts === 'object' ? payload.gifts as Record<string, unknown> : undefined,
            fullName: String(payload.fullName ?? ''),
            email: String(payload.email ?? ''),
            phoneNumber: String(payload.phoneNumber ?? ''),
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
          console.error('Failed to create guest event booking from cart item:', error);
        }
      }

      // Nothing was saved: say so and keep the cart, instead of reporting
      // success and silently dropping the customer's request.
      if (createdEventBookings.length === 0) {
        return NextResponse.json(
          { error: 'We could not submit your request. Please try again.' },
          { status: 500 }
        );
      }

      const response = NextResponse.json({
        success: true,
        summary: {
          shopOrderId: null,
          shopOrderNumber: null,
          shopTotal: 0,
          payableTotal: 0,
          currency: 'OMR',
          classBookingsCount: 0,
          eventRequestsCount: createdEventBookings.length,
        },
        wallet: {
          balance: 0,
          available_balance: 0,
          currency: 'OMR',
        },
      });

      response.cookies.set(CART_COOKIE_NAME, serializeCartCookie(emptyCart()), {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 30,
      });

      return response;
    }

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const outcome = await placeCartOrder({ user, items: cart.items, details });
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error, ...outcome.details }, { status: outcome.status });
    }

    const response = NextResponse.json({ success: true, summary: outcome.summary, wallet: outcome.wallet });
    response.cookies.set(CART_COOKIE_NAME, serializeCartCookie(emptyCart()), {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30,
    });

    return response;
  } catch (error) {
    console.error('Error during mixed checkout:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
