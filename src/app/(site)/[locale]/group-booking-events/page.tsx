import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import Link from "next/link";
import { isLocale, type Locale } from "@/lib/locale";
import { FiArrowRight } from "react-icons/fi";
import { IoTrophy } from "react-icons/io5";
import { GiChefToque, GiPartyPopper } from "react-icons/gi";

export default async function GroupBookingEventsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: Locale = isLocale(rawLocale) ? rawLocale : "en";
  const isArabic = locale === "ar";

  const cards = [
    {
      href: `/${locale}/group-booking-events/cooking-competition`,
      title: isArabic ? "مسابقة الطبخ" : "Cooking Competition",
      description: isArabic
        ? "فرق تطبخ وتتنافس على الفوز."
        : "Teams cook and compete to win.",
      Icon: IoTrophy,
    },
    {
      href: `/${locale}/group-booking-events/private-classes`,
      title: isArabic ? "ورش خاصة" : "Private Classes",
      description: isArabic
        ? "ورشة طبخ أو فنون لمجموعتك فقط."
        : "A cooking or arts class just for your group.",
      Icon: GiChefToque,
    },
    {
      href: `/${locale}/group-booking-events/birthday-parties`,
      title: isArabic ? "حفلات أعياد الميلاد" : "Birthday Parties",
      description: isArabic
        ? "حفلة طبخ ممتعة للبنات."
        : "A fun cooking party for girls.",
      Icon: GiPartyPopper,
    },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-12">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold text-[color:var(--text)] sm:text-4xl">
          {isArabic ? "الحفلات والفعاليات" : "Parties & events"}
        </h1>
        <p className="mt-3 text-lg text-[color:var(--text-muted)]">
          {isArabic ? "ماذا تريد أن تحجز لمجموعتك؟" : "What would you like to book for your group?"}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="flex items-center gap-4 border border-[color:var(--border)] bg-[color:var(--surface)] p-5 transition hover:bg-[color:var(--muted)] lg:flex-col lg:p-8 lg:text-center"
          >
            <card.Icon className="size-12 shrink-0 text-[color:var(--primary)]" aria-hidden="true" />
            <span className="flex-1">
              <span className="block text-xl font-bold text-[color:var(--text)]">{card.title}</span>
              <span className="mt-1 block text-base leading-7 text-[color:var(--text-muted)]">{card.description}</span>
            </span>
            <FiArrowRight className="size-6 shrink-0 text-[color:var(--text-muted)] rtl:rotate-180 lg:hidden" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildPageMetadata(locale, {
    path: "/group-booking-events",
    title: { ar: "الفعاليات الجماعية", en: "Group Events" },
    description: {
      ar: "احجز فعالية لمجموعتك في نون: مسابقات طبخ، ورش خاصة وحفلات أعياد ميلاد في مسقط.",
      en: "Book a group event at Noon: cooking competitions, private workshops and birthday parties in Muscat.",
    },
  });
}
