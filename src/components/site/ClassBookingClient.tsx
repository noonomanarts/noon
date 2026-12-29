'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locale } from '@/lib/locale';
import { formatAmountWithCurrency } from '@/lib/formatNumber';
import { getFriendlyError } from '@/lib/friendlyErrors';
import { FiCalendar, FiCheck, FiUser, FiUserPlus, FiUsers } from 'react-icons/fi';
import {
  MobilePayBar,
  OptionalSection,
  PayAlert,
  PayPage,
  QuantityStepper,
  SecurePaymentNote,
  payCardClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/site/PaymentUi';
import { useAppFeedback } from '@/components/ui/AppFeedbackProvider';
import type { Gender } from '@/lib/db/types';
import { confirmAmwalPayment, getAmwalCheckoutErrorPayload, startAmwalCheckout } from '@/lib/amwalClient';

const DISPLAY_TIMEZONE = 'Asia/Muscat';

type Participant = {
  fullName: string;
  dateOfBirth: string;
  preferredLanguage: 'en' | 'ar';
  gender: Gender | '';
};

type ParticipantWithPartner = Participant & {
  partner: Participant | null;
};

type RegistrationType = 'self' | 'other' | 'both';
type BookingPaymentMethod = 'ONLINE' | 'WALLET';
type CurrentUserLite = {
  fullName: string;
  email: string;
  phoneNumber: string;
  dateOfBirth: string | null;
  gender: Gender | null;
  preferredLanguage: 'ENGLISH' | 'ARABIC';
};

type BookingResult = {
  success: true;
  booking: {
    id: string;
    bookingNumber: string;
    totalAmount: number;
    currency: string;
    numberOfParticipants: number;
    classTitle: string;
    paymentStatus?: 'PENDING' | 'PAID' | 'FAILED';
    promoCode?: string | null;
  };
  wallet?: {
    balance: number;
    available_balance: number;
    currency: string;
  };
};

type WalletPayload = {
  balance: number;
  available_balance: number;
  currency: string;
};

type BookingSubmitPayload = {
  success?: boolean;
  error?: string;
  booking?: BookingResult['booking'];
  wallet?: BookingResult['wallet'];
  checkout?: {
    scriptUrl: string;
    config: Record<string, unknown>;
    reference?: string;
  };
};

function emptyParticipant(language: Locale): ParticipantWithPartner {
  return {
    fullName: '',
    dateOfBirth: '',
    preferredLanguage: language,
    gender: '',
    partner: null,
  };
}

function buildSelfParticipant(user: CurrentUserLite): ParticipantWithPartner {
  return {
    fullName: user.fullName.trim(),
    dateOfBirth: user.dateOfBirth ? user.dateOfBirth.slice(0, 10) : '',
    preferredLanguage: user.preferredLanguage === 'ARABIC' ? 'ar' : 'en',
    gender: user.gender ?? '',
    partner: null,
  };
}

function emptyPartner(language: Locale): Participant {
  return {
    fullName: '',
    dateOfBirth: '',
    preferredLanguage: language,
    gender: '',
  };
}

function participantMatchesAudience(audienceGender: string | null | undefined, gender: Gender | '') {
  if (!gender) return false;
  if (!audienceGender || audienceGender === 'MIXED') return true;
  if (audienceGender === 'MALE_ONLY') return gender === 'MALE';
  if (audienceGender === 'FEMALE_ONLY') return gender === 'FEMALE';
  return true;
}

function calculateAgeFromDateString(dateOfBirth: string, today: Date): number {
  const dob = new Date(`${dateOfBirth}T00:00:00`);
  let age = today.getFullYear() - dob.getFullYear();
  const monthDiff = today.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
    age -= 1;
  }
  return age;
}

function ParticipantFields({
  locale,
  value,
  onChange,
  showErrors,
  hideName = false,
  hideDateOfBirth = false,
}: {
  locale: Locale;
  value: Participant | null;
  onChange: (key: keyof Participant, value: string) => void;
  showErrors: boolean;
  hideName?: boolean;
  hideDateOfBirth?: boolean;
}) {
  const isArabic = locale === 'ar';
  const genderOptions: Array<{ value: Gender; label: string }> = [
    { value: 'FEMALE', label: isArabic ? 'أنثى' : 'Female' },
    { value: 'MALE', label: isArabic ? 'ذكر' : 'Male' },
  ];
  const labelClass = 'mb-2 block text-base font-semibold text-[color:var(--text)]';

  return (
    <div className="space-y-5">
      {!hideName ? (
        <label className="block">
          <span className={labelClass}>{isArabic ? 'الاسم الكامل' : 'Full name'}</span>
          <input
            value={value?.fullName ?? ''}
            onChange={(event) => onChange('fullName', event.target.value)}
            autoComplete="off"
            aria-invalid={(showErrors && !value?.fullName.trim()) || undefined}
            className="w-full"
          />
        </label>
      ) : null}
      {!hideDateOfBirth ? (
        <label className="block">
          <span className={labelClass}>{isArabic ? 'تاريخ الميلاد' : 'Date of birth'}</span>
          <input
            type="date"
            value={value?.dateOfBirth ?? ''}
            onChange={(event) => onChange('dateOfBirth', event.target.value)}
            max={new Date().toISOString().split('T')[0]}
            aria-invalid={(showErrors && !value?.dateOfBirth) || undefined}
            className="w-full"
          />
        </label>
      ) : null}
      <fieldset>
        <legend className={labelClass}>{isArabic ? 'الجنس' : 'Gender'}</legend>
        <div className="grid grid-cols-2 gap-3">
          {genderOptions.map((option) => {
            const selected = value?.gender === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange('gender', option.value)}
                className={`inline-flex min-h-12 items-center justify-center gap-2 border text-base font-semibold transition ${
                  selected
                    ? 'border-[color:var(--primary)] bg-[color:var(--primary)] text-[color:var(--primary-foreground)]'
                    : showErrors && !value?.gender
                      ? 'border-rose-700 bg-[color:var(--surface)] text-[color:var(--text)]'
                      : 'border-[color:var(--input-border)] bg-[color:var(--surface)] text-[color:var(--text)] hover:bg-[color:var(--muted)]'
                }`}
              >
                {selected ? <FiCheck className="size-5" aria-hidden="true" /> : null}
                {option.label}
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

export default function ClassBookingClient({
  locale,
  slug,
  classData,
  currentUser,
  scheduleConflict = null,
}: {
  locale: Locale;
  slug: string;
  classData: {
    id: string;
    title: string;
    titleAr: string | null;
    price: number;
    currency: string;
    subCategory: string | null;
    audienceGender?: 'MALE_ONLY' | 'FEMALE_ONLY' | 'MIXED' | null;
    minimumAge?: number | null;
    maximumAge?: number | null;
    startDateTime: string | null;
    endDateTime: string | null;
    registrationCloseAt?: string | null;
    scheduleSessions?: Array<{ startDateTime: string; endDateTime: string }>;
    summerCampHasPriorBooking?: boolean;
    seatsTotal: number;
    seatsBooked: number;
  };
  currentUser: CurrentUserLite;
  scheduleConflict?: {
    title: string;
    titleAr: string | null;
    startDateTime: string;
    endDateTime: string | null;
  } | null;
}) {
  const isArabic = locale === 'ar';
  const isSummerCamp = classData.subCategory === 'SUMMER_CAMP';
  const { confirm } = useAppFeedback();
  const [selfParticipant, setSelfParticipant] = useState<ParticipantWithPartner>(() => buildSelfParticipant(currentUser));
  const [bookingFor, setBookingFor] = useState<RegistrationType>(isSummerCamp ? 'other' : 'self');
  const [otherCount, setOtherCount] = useState(1);
  const [otherParticipants, setOtherParticipants] = useState<ParticipantWithPartner[]>([emptyParticipant(locale)]);
  const [specialRequests, setSpecialRequests] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Errors render far from the submit button; bring them into view so a failed
  // tap never looks like "nothing happened".
  const errorRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [error]);
  const [message, setMessage] = useState<string | null>(null);
  const [result, setResult] = useState<BookingResult | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<BookingPaymentMethod>('ONLINE');
  const [wallet, setWallet] = useState<WalletPayload | null>(null);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountType: 'PERCENTAGE' | 'FIXED';
    discountValue: number;
  } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);

  const seatsAvailable = Math.max(0, classData.seatsTotal - classData.seatsBooked);
  const hasBookableSeats = seatsAvailable > 0;

  const selfIncluded = bookingFor === 'self' || bookingFor === 'both';
  const othersIncluded = bookingFor === 'other' || bookingFor === 'both';
  const paidParticipants = (selfIncluded ? 1 : 0) + (othersIncluded ? otherCount : 0);
  const allParticipants: ParticipantWithPartner[] = useMemo(() => {
    const list: ParticipantWithPartner[] = [];
    if (selfIncluded) list.push(selfParticipant);
    if (othersIncluded) list.push(...otherParticipants.slice(0, otherCount));
    return list;
  }, [selfIncluded, othersIncluded, selfParticipant, otherParticipants, otherCount]);
  const payableParticipants = allParticipants.map(({ fullName, dateOfBirth, preferredLanguage, gender }) => ({
    fullName,
    dateOfBirth,
    preferredLanguage,
    gender,
  }));
  const freePartners = allParticipants
    .map((participant) => participant.partner)
    .filter((partner): partner is Participant => Boolean(partner));

  const maxOthersAllowed = Math.max(0, Math.min(10, seatsAvailable) - (selfIncluded ? 1 : 0));
  const otherOptionMax = Math.max(1, maxOthersAllowed);
  const totalAmount = Number((classData.price * paidParticipants).toFixed(3));
  const isMomKid = classData.subCategory === 'MOM_AND_KID';
  const summerCampDiscountAmount = isSummerCamp && (paidParticipants >= 2 || classData.summerCampHasPriorBooking) ? Number((totalAmount * 0.1).toFixed(3)) : 0;
  const baseTotalAmount = Number(Math.max(0, totalAmount - summerCampDiscountAmount).toFixed(3));
  const promoDiscountAmount = appliedPromo
    ? appliedPromo.discountType === 'PERCENTAGE'
      ? Number(Math.min(baseTotalAmount, (baseTotalAmount * appliedPromo.discountValue) / 100).toFixed(3))
      : Number(Math.min(appliedPromo.discountValue, baseTotalAmount).toFixed(3))
    : 0;
  const payableTotalAmount = Number(Math.max(0, baseTotalAmount - promoDiscountAmount).toFixed(3));
  const walletBalance = wallet?.balance ?? 0;
  const walletHasEnoughBalance = walletBalance >= payableTotalAmount;
  const formatBookingDateTime = (value: string) =>
    new Date(value).toLocaleString(isArabic ? 'ar-OM-u-nu-latn' : 'en-OM', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: DISPLAY_TIMEZONE,
    });
  const formatBookingDate = (value: string) =>
    new Date(value).toLocaleDateString(isArabic ? 'ar-OM-u-nu-latn' : 'en-OM', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: DISPLAY_TIMEZONE,
    });
  const isSameDisplayDay = (a: string, b: string) =>
    new Date(a).toLocaleDateString('en-CA', { timeZone: DISPLAY_TIMEZONE }) ===
    new Date(b).toLocaleDateString('en-CA', { timeZone: DISPLAY_TIMEZONE });
  const scheduleSessionList = classData.scheduleSessions ?? [];
  const classEndForLabel = scheduleSessionList.length > 0
    ? scheduleSessionList[scheduleSessionList.length - 1]?.endDateTime ?? null
    : classData.endDateTime;
  const classDateLabel = classData.startDateTime
    ? classEndForLabel && !isSameDisplayDay(classData.startDateTime, classEndForLabel)
      ? `${formatBookingDateTime(classData.startDateTime)} - ${formatBookingDate(classEndForLabel)}`
      : formatBookingDateTime(classData.startDateTime)
    : null;

  const conflictTitle = scheduleConflict
    ? (isArabic && scheduleConflict.titleAr ? scheduleConflict.titleAr : scheduleConflict.title)
    : null;
  const conflictDateLabel = scheduleConflict
    ? new Date(scheduleConflict.startDateTime).toLocaleString(isArabic ? 'ar-OM-u-nu-latn' : 'en-OM', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: DISPLAY_TIMEZONE,
      })
    : null;

  const calculateAge = useCallback((dateOfBirth: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return calculateAgeFromDateString(dateOfBirth, today);
  }, []);

  const needsFreePartner = useCallback(
    (dateOfBirth: string) => {
      if (isSummerCamp) return false;
      if (!dateOfBirth) return false;
      const dob = new Date(`${dateOfBirth}T00:00:00`);
      if (Number.isNaN(dob.getTime())) return false;
      const age = calculateAge(dateOfBirth);
      return age >= 5 && age <= 9;
    },
    [calculateAge, isSummerCamp]
  );

  const t = {
    title: isArabic ? 'احجز مقعدك' : 'Book your seat',
    bookingFor: isArabic ? 'من سيحضر؟' : 'Who is coming?',
    audience: isArabic ? 'الفئة المناسبة' : 'Audience',
    audienceMixed: isArabic ? 'مشترك' : 'Mixed',
    audienceWomen: isArabic ? 'للنساء فقط' : 'Women only',
    audienceMen: isArabic ? 'للرجال فقط' : 'Men only',
    self: isArabic ? 'أنا' : 'Me',
    other: isArabic ? 'شخص آخر' : 'Someone else',
    both: isArabic ? 'أنا وآخرون' : 'Me and others',
    momKidOther: isArabic ? 'أطفالي' : 'My kids',
    participantsCount: isArabic ? 'كم شخصاً آخر؟' : 'How many other people?',
    participantsCountMomKid: isArabic ? 'كم طفلاً؟' : 'How many children?',
    participant: isArabic ? 'مشارك' : 'Participant',
    partnerDetails: isArabic ? 'المرافق (مجاناً)' : 'Partner (free)',
    specialRequests: isArabic ? 'ملاحظة (اختياري)' : 'Add a note (optional)',
    total: isArabic ? 'المجموع' : 'Total',
    subtotal: isArabic ? 'الإجمالي قبل الخصم' : 'Subtotal',
    promoCode: isArabic ? 'لديك كود خصم؟' : 'Have a promo code?',
    applyPromo: isArabic ? 'تطبيق' : 'Apply',
    removePromo: isArabic ? 'إزالة' : 'Remove',
    promoApplied: isArabic ? 'تم تطبيق الكود' : 'Promo applied',
    promoDiscount: isArabic ? 'خصم كود الخصم' : 'Promo discount',
    promoInvalid: isArabic ? 'كود الخصم غير صالح.' : 'Invalid promo code.',
    summerCampDiscount: isArabic ? 'خصم المخيم الصيفي' : 'Summer Camp discount',
    summerCampFuturePromo: isArabic
      ? 'حجز طفل واحد يحصل على كود خصم 10% للاستخدام القادم بعد إتمام الدفع.'
      : 'One-child bookings receive a 10% promo code for future use after payment.',
    paymentMethod: isArabic ? 'كيف تريد أن تدفع؟' : 'How do you want to pay?',
    payNow: isArabic ? 'بطاقة بنكية' : 'Bank card',
    walletCredit: isArabic ? 'محفظتي' : 'My wallet',
    walletBalance: isArabic ? 'الرصيد' : 'Balance',
    walletInsufficient: isArabic ? 'رصيد المحفظة غير كافٍ لهذا الحجز.' : 'Wallet balance is not enough for this booking.',
    processing: isArabic ? 'لحظة من فضلك...' : 'One moment...',
    successTitle: isArabic ? 'تم حجز مقعدك' : 'Your seat is booked',
    bookingNumber: isArabic ? 'رقم الحجز' : 'Booking number',
    goOrders: isArabic ? 'شاهد حجوزاتي' : 'See my bookings',
    goClass: isArabic ? 'العودة إلى الورشة' : 'Back to the class',
    required: isArabic ? 'أكمل الاسم وتاريخ الميلاد لكل شخص.' : 'Fill in the name and date of birth for each person.',
    genderRequired: isArabic ? 'اختر ذكر أو أنثى لكل شخص.' : 'Choose male or female for each person.',
    audienceMismatch: isArabic ? 'هذه الورشة غير مخصصة لأحد الأشخاص (نساء فقط أو رجال فقط).' : 'This class is not open to one of the people you added (women only or men only).',
    invalidDob: isArabic ? 'تاريخ الميلاد غير صالح.' : 'Invalid date of birth.',
    termsRequired: isArabic ? 'ضع علامة على الموافقة على الشروط قبل الدفع.' : 'Tick the box to accept the terms before you pay.',
    seatsError: isArabic ? 'عدد المشاركين أكبر من المقاعد المتاحة.' : 'Participants exceed available seats.',
    noSeats: isArabic ? 'المقاعد ممتلئة حالياً.' : 'This class is currently full.',
    ageTooYoung: isArabic
      ? `عمر أحد المشاركين أقل من الحد الأدنى المطلوب (${classData.minimumAge ?? 0} سنة).`
      : `A participant is below the minimum age requirement (${classData.minimumAge ?? 0} years).`,
    ageTooOld: isArabic
      ? `عمر أحد المشاركين أكبر من الحد الأقصى المسموح (${classData.maximumAge ?? 0} سنة).`
      : `A participant is above the maximum age limit (${classData.maximumAge ?? 0} years).`,
    momKidPolicy: isArabic
      ? 'من عمر 10 سنوات فأكثر يمكنه العمل بمفرده. الأطفال من 5 إلى 9 سنوات يحتاجون شريكاً مجانياً، ويجب تسجيل الاسمين. الأطفال أقل من 5 سنوات غير مقبولين.'
      : 'Anyone aged 10+ can work alone. Children aged 5-9 need one free partner, and both names must be registered. Children under 5 are not accepted.',
    momKidUnderFive: isArabic
      ? 'لا نقبل الأطفال أقل من 5 سنوات في هذه الورشة.'
      : 'Children under 5 are not accepted in this workshop.',
    momKidPartnerRequired: isArabic
      ? 'الأطفال بعمر 5-9 سنوات يحتاجون شريكاً بعمر 10+ مع تسجيل الاسمين.'
      : 'Children aged 5-9 must be registered with a 10+ partner, and both names must be provided.',
    momKidPartnerDuplicate: isArabic
      ? 'لا يمكن ربط الشريك بأكثر من طفل واحد. كل طفل يحتاج شريكاً خاصاً به.'
      : 'A partner cannot be linked to more than one child. Each child needs their own partner.',
  };

  useEffect(() => {
    setSelfParticipant(buildSelfParticipant(currentUser));
  }, [currentUser]);

  useEffect(() => {
    let active = true;

    void fetch('/api/wallet/balance', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as WalletPayload;
      })
      .then((payload) => {
        if (active && payload) {
          setWallet(payload);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (paymentMethod === 'WALLET' && !walletHasEnoughBalance) {
      setPaymentMethod('ONLINE');
    }
  }, [paymentMethod, walletHasEnoughBalance]);

  useEffect(() => {
    if (!isMomKid && !isSummerCamp && bookingFor === 'both' && seatsAvailable < 2) {
      setBookingFor('self');
    }
  }, [isMomKid, isSummerCamp, bookingFor, seatsAvailable]);

  useEffect(() => {
    // Summer camp: only 'other' is valid
    if (isSummerCamp && bookingFor !== 'other') {
      setBookingFor('other');
    }
    // MomKid: 'both' is not a valid option, fall back to 'other'
    if (isMomKid && bookingFor === 'both') {
      setBookingFor('other');
    }
  }, [bookingFor, isMomKid, isSummerCamp]);

  useEffect(() => {
    if (!selfIncluded || !isMomKid || !needsFreePartner(selfParticipant.dateOfBirth)) {
      setSelfParticipant((current) => ({ ...current, partner: null }));
    }
  }, [isMomKid, needsFreePartner, selfParticipant.dateOfBirth, selfIncluded]);

  /* Keep otherParticipants array in sync with otherCount */
  useEffect(() => {
    setOtherParticipants((prev) => {
      const next: ParticipantWithPartner[] = Array.from({ length: otherCount }, (_, i) => {
        const current = prev[i] ?? emptyParticipant(locale);
        return needsFreePartner(current.dateOfBirth)
          ? current
          : {
              ...current,
              partner: null,
            };
      });
      return next;
    });
  }, [locale, needsFreePartner, otherCount]);

  /* Clamp otherCount when seats change */
  useEffect(() => {
    if (maxOthersAllowed === 0 && otherCount !== 1) {
      setOtherCount(1);
      return;
    }
    if (otherCount > maxOthersAllowed) {
      setOtherCount(Math.max(1, maxOthersAllowed));
    }
  }, [maxOthersAllowed, otherCount]);

  const audienceLabel =
    classData.audienceGender === 'FEMALE_ONLY'
      ? t.audienceWomen
      : classData.audienceGender === 'MALE_ONLY'
        ? t.audienceMen
        : t.audienceMixed;

  const updateOtherParticipant = (index: number, key: keyof Participant, value: string) => {
    setOtherParticipants((prev) => {
      const next = [...prev];
      const current = next[index] ?? emptyParticipant(locale);
      const updated = {
        ...current,
        [key]: value,
      };
      next[index] =
        key === 'dateOfBirth' && !needsFreePartner(String(value))
          ? {
              ...updated,
              partner: null,
            }
          : updated;
      return next;
    });
  };

  const updateOtherPartner = (index: number, key: keyof Participant, value: string) => {
    setOtherParticipants((prev) => {
      const next = [...prev];
      const current = next[index] ?? emptyParticipant(locale);
      next[index] = {
        ...current,
        partner: {
          ...(current.partner ?? emptyPartner(locale)),
          [key]: value,
        },
      };
      return next;
    });
  };

  const setSelfPartnerValue = (key: keyof Participant, value: string) => {
    setSelfParticipant((prev) => ({
      ...prev,
      partner: {
        ...(prev.partner ?? emptyPartner(locale)),
        [key]: value,
      },
    }));
  };

  const updateSelfParticipant = (key: keyof Participant, value: string) => {
    setSelfParticipant((prev) => {
      const next = { ...prev, [key]: value };
      return key === 'dateOfBirth' && !needsFreePartner(String(value))
        ? { ...next, partner: null }
        : next;
    });
  };

  const validateParticipants = (): boolean => {
    if (seatsAvailable <= 0) {
      setError(t.noSeats);
      return false;
    }
    if (paidParticipants > seatsAvailable) {
      setError(t.seatsError);
      return false;
    }

    for (const participant of allParticipants) {
      if (participant.fullName.trim().length === 0 || participant.dateOfBirth.trim().length === 0) {
        setError(t.required);
        return false;
      }

      if (!participant.gender) {
        setError(t.genderRequired);
        return false;
      }

      if (!participantMatchesAudience(classData.audienceGender, participant.gender)) {
        setError(t.audienceMismatch);
        return false;
      }

      const dob = new Date(participant.dateOfBirth);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (Number.isNaN(dob.getTime()) || dob.getTime() > today.getTime()) {
        setError(t.invalidDob);
        return false;
      }

      if (classData.minimumAge != null && classData.minimumAge > 0) {
        const age = calculateAgeFromDateString(participant.dateOfBirth, today);
        if (age < classData.minimumAge) {
          setError(t.ageTooYoung);
          return false;
        }
        if (classData.maximumAge != null && classData.maximumAge > 0 && age > classData.maximumAge) {
          setError(t.ageTooOld);
          return false;
        }
      } else if (classData.maximumAge != null && classData.maximumAge > 0) {
        const age = calculateAgeFromDateString(participant.dateOfBirth, today);
        if (age > classData.maximumAge) {
          setError(t.ageTooOld);
          return false;
        }
      }
    }

    if (isMomKid) {
      for (const participant of allParticipants) {
        const age = calculateAge(participant.dateOfBirth);
        if (age < 5) {
          setError(t.momKidUnderFive);
          return false;
        }
        if (age >= 5 && age <= 9) {
          const partner = participant.partner;
          if (
            !partner
            || partner.fullName.trim().length === 0
            || partner.dateOfBirth.trim().length === 0
          ) {
            setError(t.momKidPartnerRequired);
            return false;
          }

          if (!partner.gender) {
            setError(t.genderRequired);
            return false;
          }

          if (!participantMatchesAudience(classData.audienceGender, partner.gender)) {
            setError(t.audienceMismatch);
            return false;
          }

          const partnerDob = new Date(`${partner.dateOfBirth}T00:00:00`);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          if (Number.isNaN(partnerDob.getTime()) || partnerDob.getTime() > today.getTime()) {
            setError(t.invalidDob);
            return false;
          }

          if (calculateAge(partner.dateOfBirth) < 10) {
            setError(t.momKidPartnerRequired);
            return false;
          }
        }
      }

      const partnerKeys = freePartners.map((partner) => `${partner.fullName.trim().toLowerCase()}|${partner.dateOfBirth.trim()}`);
      if (new Set(partnerKeys).size !== partnerKeys.length) {
        setError(t.momKidPartnerDuplicate);
        return false;
      }
    }

    if (!termsAccepted) {
      setError(t.termsRequired);
      return false;
    }

    return true;
  };

  const saveSelfGender = useCallback(() => {
    if (selfIncluded && selfParticipant.gender && !currentUser.gender) {
      void fetch('/api/account/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gender: selfParticipant.gender }),
      }).catch(() => {});
    }
  }, [selfIncluded, selfParticipant.gender, currentUser.gender]);

  const saveOtherParticipants = useCallback(() => {
    if (!othersIncluded) {
      return;
    }

    for (const participant of otherParticipants.slice(0, otherCount)) {
      if (participant.fullName.trim()) {
        void fetch('/api/public/saved-participants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: participant.fullName.trim(),
            dateOfBirth: participant.dateOfBirth,
            preferredLanguage: participant.preferredLanguage,
            gender: participant.gender,
          }),
        }).catch(() => {});
      }
    }
  }, [otherCount, otherParticipants, othersIncluded]);

  const applyPromoCode = async () => {
    const code = promoCodeInput.trim();
    if (!code) return;

    setPromoLoading(true);
    setPromoError(null);
    try {
      const response = await fetch('/api/shop/promo-codes/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal: baseTotalAmount }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        valid?: boolean;
        promoCode?: string;
        discountType?: 'PERCENTAGE' | 'FIXED';
        discountValue?: number;
        error?: string;
      };

      if (!response.ok || payload.valid !== true || !payload.promoCode || !payload.discountType) {
        throw new Error(payload.error || t.promoInvalid);
      }

      setAppliedPromo({
        code: payload.promoCode,
        discountType: payload.discountType,
        discountValue: Number(payload.discountValue ?? 0),
      });
      setPromoCodeInput('');
    } catch (promoApplyError) {
      setAppliedPromo(null);
      setPromoError(getFriendlyError(promoApplyError, locale));
    } finally {
      setPromoLoading(false);
    }
  };

  const removePromoCode = () => {
    setAppliedPromo(null);
    setPromoError(null);
  };

  const submitBooking = async () => {
    setError(null);
    setMessage(null);

    if (!validateParticipants()) {
      setShowErrors(true);
      return;
    }

    // Warn about a schedule conflict with an existing booking before completing registration
    if (scheduleConflict) {
      const confirmed = await confirm({
        title: isArabic ? 'تعارض في المواعيد' : 'Schedule conflict',
        message: isArabic
          ? `لديك بالفعل حجز في ورشة “${conflictTitle}” في نفس التوقيت (${conflictDateLabel}). هل تريد المتابعة وإتمام هذا الحجز رغم ذلك؟`
          : `You already have a booking for “${conflictTitle}” at the same time (${conflictDateLabel}). Do you still want to complete this registration?`,
        confirmLabel: isArabic ? 'متابعة الحجز' : 'Book anyway',
        cancelLabel: isArabic ? 'إلغاء' : 'Cancel',
        tone: 'danger',
      });
      if (!confirmed) {
        return;
      }
    }

    setProcessing(true);
    try {
      if (paymentMethod === 'WALLET' && !walletHasEnoughBalance) {
        setError(t.walletInsufficient);
        return;
      }

      const response = await fetch('/api/public/class-bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: classData.id,
          locale,
          paymentMethod,
          numberOfParticipants: paidParticipants,
          participants: payableParticipants,
          freePartners,
          specialRequests,
          termsAccepted,
          promoCode: appliedPromo?.code ?? null,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as BookingSubmitPayload;
      if (!response.ok || payload?.success !== true) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Booking failed.');
      }

      if (payload.checkout && payload.booking) {
        const reference = payload.checkout.reference || payload.booking.bookingNumber;
        setMessage(isArabic ? 'جاري فتح نافذة الدفع...' : 'Opening payment window...');

        await startAmwalCheckout({
          checkout: payload.checkout,
          onComplete: async (gatewayPayload) => {
            const { ok, payload: callbackPayload } = await confirmAmwalPayment<BookingSubmitPayload & {
              paymentStatus?: string;
              needsReview?: boolean;
            }>('/api/public/class-bookings/payment/callback', { reference, gatewayPayload });

            setMessage(null);

            if (callbackPayload.needsReview) {
              setError(
                isArabic
                  ? 'تم استلام دفعتك، لكن تعذّر تأكيد الحجز تلقائياً. سيتواصل معك فريقنا قريباً.'
                  : callbackPayload.error || 'Your payment was received, but the booking could not be confirmed automatically. Our team will contact you shortly.'
              );
              return;
            }

            if (!ok || callbackPayload.paymentStatus !== 'PAID' || !callbackPayload.booking) {
              setError(
                callbackPayload.paymentStatus === 'PENDING'
                  ? (isArabic
                      ? 'الدفع قيد المعالجة. سنؤكد حجزك فور وصول تأكيد البنك.'
                      : 'Your payment is still being processed. We will confirm your booking as soon as the bank confirms it.')
                  : (isArabic ? 'فشل تأكيد الدفع.' : 'Payment was not completed.')
              );
              return;
            }

            setResult({
              success: true,
              booking: callbackPayload.booking,
            });
          },
          onConfirmError: () => {
            setMessage(null);
            setError(
              isArabic
                ? `تعذّر تسجيل الدفع بسبب مشكلة في الاتصال. إذا تم الخصم من بطاقتك فلا تدفع مرة أخرى؛ افتح «طلباتي» بعد قليل أو تواصل معنا واذكر المرجع ${reference}.`
                : `We could not record your payment because of a connection problem. If your card was charged, do not pay again — check “My orders” in a moment or contact us with reference ${reference}.`
            );
          },
          onCancel: () => {
            setMessage(null);
            setError(isArabic ? 'تم إلغاء الدفع. يمكنك المحاولة مرة أخرى.' : 'You cancelled the payment. You can try again.');
          },
          onError: async (gatewayPayload) => {
            setMessage(null);
            await fetch('/api/public/class-bookings/payment/callback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ reference, gatewayPayload: getAmwalCheckoutErrorPayload(gatewayPayload) }),
            }).catch(() => undefined);

            setError(isArabic ? 'فشل الدفع. يرجى المحاولة مرة أخرى.' : 'Payment failed. Please try again.');
          },
        });

        saveSelfGender();
        saveOtherParticipants();
        return;
      }

      if (!payload.booking) {
        throw new Error(isArabic ? 'بيانات الحجز غير مكتملة.' : 'Booking response is incomplete.');
      }

      setResult({
        success: true,
        booking: payload.booking,
        wallet: payload.wallet,
      });
      if (payload.wallet) {
        setWallet(payload.wallet);
      }
      saveSelfGender();
      saveOtherParticipants();
    } catch (submitError) {
      setError(getFriendlyError(submitError, locale));
    } finally {
      setProcessing(false);
    }
  };

  const money = (value: number) => formatAmountWithCurrency(value, classData.currency, { locale });
  const classTitle = isArabic && classData.titleAr ? classData.titleAr : classData.title;

  if (result) {
    return (
      <PayPage narrow>
        <div className="py-6 text-center">
          <span className="mx-auto inline-flex size-20 items-center justify-center bg-emerald-600 text-white">
            <FiCheck className="size-12" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-3xl font-bold text-[color:var(--text)]">{t.successTitle}</h1>
          <p className="mt-3 text-xl font-semibold text-[color:var(--text)]">{classTitle}</p>
          {classDateLabel ? <p className="mt-1 text-lg text-[color:var(--text-muted)]">{classDateLabel}</p> : null}
          <dl className={`${payCardClass} mt-6 space-y-3 text-base`}>
            <div className="flex justify-between gap-4">
              <dt>{t.total}</dt>
              <dd className="text-xl font-bold">{formatAmountWithCurrency(result.booking.totalAmount, result.booking.currency, { locale })}</dd>
            </div>
            {result.booking.bookingNumber ? (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0">{t.bookingNumber}</dt>
                <dd className="font-bold" dir="ltr">{result.booking.bookingNumber}</dd>
              </div>
            ) : null}
            {result.booking.promoCode ? (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0">{isArabic ? 'كود خصم لحجزك القادم' : 'Promo code for your next booking'}</dt>
                <dd className="font-bold" dir="ltr">{result.booking.promoCode}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-6 grid gap-3">
            <Link href={`/${locale}/account/orders`} className={primaryButtonClass}>{t.goOrders}</Link>
            <Link href={`/${locale}/classes/${slug}`} className={secondaryButtonClass}>{t.goClass}</Link>
          </div>
        </div>
      </PayPage>
    );
  }

  const whoOptions = (
    isSummerCamp
      ? []
      : isMomKid
        ? [
            { value: 'self' as RegistrationType, label: t.self, icon: FiUser, disabled: !hasBookableSeats },
            { value: 'other' as RegistrationType, label: t.momKidOther, icon: FiUsers, disabled: !hasBookableSeats },
          ]
        : [
            { value: 'self' as RegistrationType, label: t.self, icon: FiUser, disabled: !hasBookableSeats },
            { value: 'other' as RegistrationType, label: t.other, icon: FiUserPlus, disabled: !hasBookableSeats },
            { value: 'both' as RegistrationType, label: t.both, icon: FiUsers, disabled: seatsAvailable < 2 },
          ]
  );
  const payButton = (
    <button
      type="button"
      onClick={() => void submitBooking()}
      disabled={processing || !hasBookableSeats}
      className={primaryButtonClass}
    >
      {processing ? t.processing : isArabic ? `ادفع ${money(payableTotalAmount)}` : `Pay ${money(payableTotalAmount)}`}
    </button>
  );
  const choiceClass = (selected: boolean) =>
    `border transition ${
      selected
        ? 'border-[color:var(--primary)] bg-[color:var(--primary)]/10 text-[color:var(--text)] shadow-[inset_0_0_0_1px_var(--primary)]'
        : 'border-[color:var(--input-border)] bg-[color:var(--surface)] text-[color:var(--text)] hover:bg-[color:var(--muted)]'
    }`;

  return (
    <PayPage>
      <h1 className="text-2xl font-bold text-[color:var(--text)] sm:text-3xl">{t.title}</h1>
      <div className="mt-4 bg-[color:var(--muted)] p-4">
        <p className="text-lg font-bold text-[color:var(--text)]">{classTitle}</p>
        {classDateLabel ? (
          <p className="mt-1 flex items-center gap-2 text-base text-[color:var(--text)]">
            <FiCalendar className="size-5 shrink-0" aria-hidden="true" />
            {classDateLabel}
          </p>
        ) : null}
        {classData.audienceGender && classData.audienceGender !== 'MIXED' ? (
          <p className="mt-1 text-base font-semibold text-[color:var(--text)]">{audienceLabel}</p>
        ) : null}
      </div>

      {scheduleConflict ? (
        <div className="mt-4">
          <PayAlert tone="warning" title={isArabic ? 'لديك ورشة أخرى في نفس الوقت' : 'You have another class at this time'}>
            {conflictTitle} · {conflictDateLabel}
          </PayAlert>
        </div>
      ) : null}
      {error ? (
        <div ref={errorRef} className="mt-4 scroll-mt-28">
          <PayAlert tone="error">{error}</PayAlert>
        </div>
      ) : null}
      {message ? <div className="mt-4"><PayAlert tone="success">{message}</PayAlert></div> : null}
      {!hasBookableSeats ? <div className="mt-4"><PayAlert tone="warning">{t.noSeats}</PayAlert></div> : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_380px] lg:gap-6">
        <section className="space-y-4">
          <div className={payCardClass}>
            <h2 className="text-xl font-bold text-[color:var(--text)]">{isSummerCamp ? t.participantsCountMomKid : t.bookingFor}</h2>
            {whoOptions.length > 0 ? (
              <div className={`mt-4 grid gap-2 sm:gap-3 ${whoOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {whoOptions.map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={bookingFor === option.value}
                      disabled={option.disabled}
                      onClick={() => setBookingFor(option.value)}
                      className={`flex min-h-24 flex-col items-center justify-center gap-2 px-2 py-3 text-center text-base font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-40 ${choiceClass(bookingFor === option.value)}`}
                    >
                      <Icon className="size-7 shrink-0" aria-hidden="true" />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {othersIncluded ? (
              <div className="mt-4 flex items-center justify-between gap-4">
                <span className="text-base font-semibold text-[color:var(--text)]">
                  {isSummerCamp || isMomKid ? t.participantsCountMomKid : t.participantsCount}
                </span>
                <QuantityStepper
                  value={otherCount}
                  min={1}
                  max={otherOptionMax}
                  disabled={!hasBookableSeats}
                  onChange={setOtherCount}
                  decreaseLabel={isArabic ? 'تقليل العدد' : 'One less person'}
                  increaseLabel={isArabic ? 'زيادة العدد' : 'One more person'}
                />
              </div>
            ) : null}
          </div>

          {isMomKid && !isSummerCamp ? <PayAlert tone="warning">{t.momKidPolicy}</PayAlert> : null}

          {selfIncluded ? (
            <div className={payCardClass}>
              <p className="flex items-center gap-2 text-lg font-bold text-[color:var(--text)]">
                <FiUser className="size-5 shrink-0" aria-hidden="true" />
                {selfParticipant.fullName}
              </p>
              {/* The account already knows these; ask only for what is missing. */}
              {!currentUser.dateOfBirth || !currentUser.gender ? (
                <div className="mt-4">
                  <ParticipantFields locale={locale} value={selfParticipant} onChange={updateSelfParticipant} showErrors={showErrors} hideName hideDateOfBirth={Boolean(currentUser.dateOfBirth)} />
                </div>
              ) : null}
              {isMomKid && needsFreePartner(selfParticipant.dateOfBirth) ? (
                <div className="mt-5 bg-[color:var(--muted)] p-4">
                  <p className="mb-4 text-lg font-bold text-[color:var(--text)]">{t.partnerDetails}</p>
                  <ParticipantFields locale={locale} value={selfParticipant.partner} onChange={setSelfPartnerValue} showErrors={showErrors} />
                </div>
              ) : null}
            </div>
          ) : null}

          {othersIncluded
            ? otherParticipants.slice(0, otherCount).map((participant, index) => (
                <div key={`other-${index}`} className={payCardClass}>
                  <p className="mb-4 text-lg font-bold text-[color:var(--text)]">
                    {t.participant} {selfIncluded ? index + 2 : index + 1}
                  </p>
                  <ParticipantFields
                    locale={locale}
                    value={participant}
                    onChange={(key, value) => updateOtherParticipant(index, key, value)}
                    showErrors={showErrors}
                  />
                  {isMomKid && needsFreePartner(participant.dateOfBirth) ? (
                    <div className="mt-5 bg-[color:var(--muted)] p-4">
                      <p className="mb-4 text-lg font-bold text-[color:var(--text)]">{t.partnerDetails}</p>
                      <ParticipantFields
                        locale={locale}
                        value={participant.partner}
                        onChange={(key, value) => updateOtherPartner(index, key, value)}
                        showErrors={showErrors}
                      />
                    </div>
                  ) : null}
                </div>
              ))
            : null}
        </section>

        <aside className={`${payCardClass} h-fit`}>
          {/* The choice only appears when there really is one. */}
          {walletHasEnoughBalance && walletBalance > 0 ? (
            <fieldset className="mb-4">
              <legend className="mb-3 text-xl font-bold text-[color:var(--text)]">{t.paymentMethod}</legend>
              <div className="grid grid-cols-2 gap-3">
                {([
                  { value: 'ONLINE' as BookingPaymentMethod, label: t.payNow, note: null },
                  { value: 'WALLET' as BookingPaymentMethod, label: t.walletCredit, note: `${t.walletBalance}: ${money(walletBalance)}` },
                ]).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={paymentMethod === option.value}
                    onClick={() => setPaymentMethod(option.value)}
                    className={`flex min-h-20 flex-col items-center justify-center gap-1 px-2 py-3 text-center text-base font-semibold ${choiceClass(paymentMethod === option.value)}`}
                  >
                    {option.label}
                    {option.note ? <span className="text-sm font-normal text-[color:var(--text-muted)]">{option.note}</span> : null}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}

          <dl className="space-y-2 text-base text-[color:var(--text)]">
            {paidParticipants > 1 || summerCampDiscountAmount > 0 || promoDiscountAmount > 0 ? (
              <div className="flex justify-between gap-4">
                <dt>{paidParticipants} × {money(classData.price)}</dt>
                <dd>{money(totalAmount)}</dd>
              </div>
            ) : null}
            {summerCampDiscountAmount > 0 ? (
              <div className="flex justify-between gap-4 font-semibold text-emerald-700 dark:text-emerald-300">
                <dt>{t.summerCampDiscount}</dt>
                <dd>{money(summerCampDiscountAmount)}</dd>
              </div>
            ) : null}
            {promoDiscountAmount > 0 ? (
              <div className="flex justify-between gap-4 font-semibold text-emerald-700 dark:text-emerald-300">
                <dt>{t.promoDiscount}</dt>
                <dd>{money(promoDiscountAmount)}</dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-lg font-bold">{t.total}</dt>
              <dd className="text-2xl font-bold">{money(payableTotalAmount)}</dd>
            </div>
          </dl>
          {isSummerCamp && summerCampDiscountAmount === 0 ? (
            <p className="mt-2 text-base leading-7 text-[color:var(--text-muted)]">{t.summerCampFuturePromo}</p>
          ) : null}

          <div className="mt-4 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {appliedPromo ? (
              <div className="flex items-center justify-between gap-3 py-1 text-base">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">{t.promoApplied}: <bdi dir="ltr">{appliedPromo.code}</bdi></span>
                <button type="button" onClick={removePromoCode} className="min-h-12 shrink-0 px-2 font-semibold text-rose-700 dark:text-rose-300">{t.removePromo}</button>
              </div>
            ) : (
              <OptionalSection label={t.promoCode}>
                <div className="flex gap-2">
                  <input
                    value={promoCodeInput}
                    onChange={(event) => {
                      setPromoCodeInput(event.target.value.toUpperCase());
                      if (promoError) setPromoError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void applyPromoCode();
                      }
                    }}
                    aria-label={t.promoCode}
                    aria-invalid={promoError ? true : undefined}
                    dir="ltr"
                    autoComplete="off"
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => void applyPromoCode()}
                    disabled={promoLoading || !promoCodeInput.trim()}
                    className="min-h-12 shrink-0 border border-[color:var(--input-border)] px-4 text-base font-semibold text-[color:var(--text)] hover:bg-[color:var(--muted)] disabled:opacity-60"
                  >
                    {t.applyPromo}
                  </button>
                </div>
                {promoError ? <p role="alert" className="mt-2 text-base font-medium text-rose-700 dark:text-rose-300">{promoError}</p> : null}
              </OptionalSection>
            )}
            <OptionalSection label={t.specialRequests}>
              <textarea
                rows={3}
                aria-label={t.specialRequests}
                value={specialRequests}
                onChange={(event) => setSpecialRequests(event.target.value)}
                className="w-full"
              />
            </OptionalSection>
          </div>

          <label className={`mt-4 flex min-h-14 cursor-pointer items-center gap-3 border p-3 text-base text-[color:var(--text)] ${showErrors && !termsAccepted ? 'border-rose-700' : 'border-[color:var(--input-border)]'}`}>
            <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} />
            <span>
              {isArabic ? 'أوافق على ' : 'I agree to the '}
              <Link href={`/${locale}/terms`} target="_blank" className="font-semibold underline underline-offset-4">
                {isArabic ? 'الشروط والأحكام' : 'terms and conditions'}
              </Link>
            </span>
          </label>
          <div className="mt-4 hidden lg:block">{payButton}</div>
          <SecurePaymentNote locale={locale} />
        </aside>
      </div>

      <MobilePayBar label={t.total} amount={money(payableTotalAmount)}>{payButton}</MobilePayBar>
    </PayPage>
  );
}
