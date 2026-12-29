import type { Locale } from '@/lib/locale';

/**
 * The payment and cart APIs answer with short English sentences. Shoppers see
 * them word for word, so translate the ones they can act on into plain
 * language that says what to do next. Order matters: first match wins.
 */
const FRIENDLY_ERRORS: Array<{ match: RegExp; ar: string; en: string }> = [
  {
    match: /cart total changed/i,
    ar: 'تغيّر سعر طلبك. راجع المجموع الجديد ثم ادفع.',
    en: 'The price of your order has changed. Check the new total, then pay.',
  },
  {
    match: /another order was placed/i,
    ar: 'لديك طلب آخر بعد هذا الدفع، فلم نكرر الطلب.',
    en: 'You placed another order after this payment, so we did not order twice.',
  },
  {
    match: /insufficient wallet balance/i,
    ar: 'رصيد محفظتك لا يكفي. أضف رصيداً ثم أكمل الطلب.',
    en: 'You do not have enough money in your wallet. Add money, then finish your order.',
  },
  {
    match: /unauthorized/i,
    ar: 'سجّل الدخول أولاً ثم حاول مرة أخرى.',
    en: 'Please sign in first, then try again.',
  },
  {
    match: /insufficient stock|out of stock/i,
    ar: 'الكمية المطلوبة غير متوفرة. قلّل الكمية في السلة وحاول مرة أخرى.',
    en: 'We do not have that many left. Lower the quantity in your cart and try again.',
  },
  {
    match: /no longer available/i,
    ar: 'أحد العناصر لم يعد متوفراً. احذفه من السلة وحاول مرة أخرى.',
    en: 'One of your items is no longer available. Remove it from your cart and try again.',
  },
  {
    match: /not enough seats|seats? (are )?(not )?available|exceed/i,
    ar: 'لا توجد مقاعد كافية. اختر عدداً أقل أو ورشة أخرى.',
    en: 'There are not enough seats. Choose fewer people or another class.',
  },
  {
    match: /already started|registration .*closed/i,
    ar: 'انتهى التسجيل في هذه الورشة. اختر ورشة أخرى.',
    en: 'Booking for this class has closed. Please choose another class.',
  },
  {
    match: /below the minimum age/i,
    ar: 'عمر أحد المشاركين أصغر من المسموح لهذه الورشة.',
    en: 'One person is too young for this class.',
  },
  {
    match: /above the maximum age/i,
    ar: 'عمر أحد المشاركين أكبر من المسموح لهذه الورشة.',
    en: 'One person is over the age limit for this class.',
  },
  {
    match: /promo code (not found|is no longer active|is not yet active)|invalid promo/i,
    ar: 'كود الخصم غير صحيح. تأكد من كتابته.',
    en: 'This promo code is not valid. Please check the spelling.',
  },
  {
    match: /promo code (has expired|usage limit)/i,
    ar: 'انتهت صلاحية كود الخصم.',
    en: 'This promo code can no longer be used.',
  },
  {
    match: /delivery location/i,
    ar: 'حدد مكان التوصيل على الخريطة.',
    en: 'Please choose your delivery place on the map.',
  },
  {
    match: /address fields/i,
    ar: 'أكمل بيانات التوصيل.',
    en: 'Please complete your delivery details.',
  },
  {
    match: /already been paid/i,
    ar: 'هذا الحجز مدفوع. لا تدفع مرة أخرى.',
    en: 'This booking is already paid. Do not pay again.',
  },
  {
    match: /not ready for payment|final amount is not available/i,
    ar: 'الحجز غير جاهز للدفع بعد. سنتواصل معك عندما يصبح جاهزاً.',
    en: 'This booking is not ready to pay yet. We will contact you when it is.',
  },
  {
    match: /gender eligibility/i,
    ar: 'هذه الورشة غير مخصصة لأحد المشاركين (نساء فقط أو رجال فقط).',
    en: 'This class is not open to one of the people you added (women only or men only).',
  },
  {
    match: /children under 5/i,
    ar: 'هذه الورشة للأطفال من عمر 5 سنوات فأكثر.',
    en: 'This class is for children aged 5 and over.',
  },
  {
    match: /10\+ partner|each partner can only/i,
    ar: 'كل طفل عمره من 5 إلى 9 سنوات يحتاج مرافقاً خاصاً به عمره 10 سنوات أو أكثر.',
    en: 'Each child aged 5 to 9 needs their own partner aged 10 or over.',
  },
  {
    match: /cannot be booked|not available for booking|class not found|cancelled bookings/i,
    ar: 'هذا الحجز غير متاح الآن. تواصل معنا لنساعدك.',
    en: 'This booking is not available now. Please contact us for help.',
  },
];

const FALLBACK = {
  ar: 'حدثت مشكلة. حاول مرة أخرى، أو تواصل معنا لنساعدك.',
  en: 'Something went wrong. Please try again, or contact us for help.',
} as const;

const ARABIC_TEXT = /[\u0600-\u06FF]/;

export function getFriendlyError(raw: unknown, locale: Locale): string {
  const message = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const minimumOrder = message.match(/minimum order amount is ([\d.]+)/i);
  if (minimumOrder) {
    return locale === 'ar'
      ? `كود الخصم يعمل للطلبات من ${minimumOrder[1]} ريال فأكثر.`
      : `This promo code works for orders of ${minimumOrder[1]} OMR or more.`;
  }

  const known = FRIENDLY_ERRORS.find((entry) => entry.match.test(message));
  if (known) return known[locale];

  // Already written for the shopper in their own language.
  if (locale === 'ar' && ARABIC_TEXT.test(message)) return message;
  if (locale === 'en' && message && !/internal server error|failed to|fetch|unexpected|json|not configured|[a-z]+_[a-z]+/i.test(message)) {
    return message;
  }

  return FALLBACK[locale];
}
