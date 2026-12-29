import type { Locale } from '@/lib/locale';

/** Readable names for the codes stored in the database, for the staff panels. */
const LABELS: Record<string, { en: string; ar: string }> = {
  // Statuses
  NEW: { en: 'New', ar: 'جديد' },
  PENDING: { en: 'Pending', ar: 'قيد الانتظار' },
  PENDING_PAYMENT: { en: 'Awaiting payment', ar: 'بانتظار الدفع' },
  PENDING_CLIENT_CONFIRMATION: { en: 'Awaiting customer', ar: 'بانتظار تأكيد العميل' },
  CLIENT_CONFIRMED: { en: 'Confirmed by customer', ar: 'أكّده العميل' },
  IN_REVIEW: { en: 'In review', ar: 'قيد المراجعة' },
  PENDING_REVIEW: { en: 'Awaiting review', ar: 'بانتظار المراجعة' },
  PUBLISHED: { en: 'Published', ar: 'منشور' },
  DRAFT: { en: 'Draft', ar: 'مسودة' },
  IN_PROGRESS: { en: 'In progress', ar: 'قيد التنفيذ' },
  REVIEWED: { en: 'Reviewed', ar: 'تمت المراجعة' },
  ACCEPTED: { en: 'Accepted', ar: 'مقبول' },
  APPROVED: { en: 'Approved', ar: 'معتمد' },
  REJECTED: { en: 'Rejected', ar: 'مرفوض' },
  CONFIRMED: { en: 'Confirmed', ar: 'مؤكد' },
  COMPLETED: { en: 'Completed', ar: 'مكتمل' },
  CANCELLED: { en: 'Cancelled', ar: 'ملغي' },
  REFUNDED: { en: 'Refunded', ar: 'مسترجع' },
  FAILED: { en: 'Failed', ar: 'فشل' },
  PAID: { en: 'Paid', ar: 'مدفوع' },
  UNPAID: { en: 'Unpaid', ar: 'غير مدفوع' },
  PROCESSING: { en: 'Processing', ar: 'قيد التجهيز' },
  READY_TO_SHIP: { en: 'Ready to ship', ar: 'جاهز للشحن' },
  SHIPPED: { en: 'Shipped', ar: 'تم الشحن' },
  DELIVERED: { en: 'Delivered', ar: 'تم التسليم' },
  ACTIVE: { en: 'Active', ar: 'نشط' },
  INACTIVE: { en: 'Inactive', ar: 'غير نشط' },
  SUSPENDED: { en: 'Suspended', ar: 'موقوف' },
  // Priorities
  LOW: { en: 'Low', ar: 'منخفضة' },
  MEDIUM: { en: 'Medium', ar: 'متوسطة' },
  HIGH: { en: 'High', ar: 'عالية' },
  URGENT: { en: 'Urgent', ar: 'عاجلة' },
  // Payment methods
  WALLET: { en: 'Wallet', ar: 'المحفظة' },
  CASH: { en: 'Cash', ar: 'نقداً' },
  CARD: { en: 'Bank card', ar: 'بطاقة بنكية' },
  ONLINE: { en: 'Online', ar: 'دفع إلكتروني' },
  BANK_TRANSFER: { en: 'Bank transfer', ar: 'تحويل بنكي' },
  PAYMENT_LINK: { en: 'Payment link', ar: 'رابط دفع' },
  INVENTORY_VALUE: { en: 'Inventory value', ar: 'قيمة المخزون' },
  // Roles
  CUSTOMER: { en: 'Customer', ar: 'عميل' },
  ADMIN: { en: 'Admin', ar: 'مدير' },
  SOCIAL_MEDIA_ADMIN: { en: 'Social media admin', ar: 'مدير السوشيال ميديا' },
  EMPLOYEE: { en: 'Employee', ar: 'موظف' },
  TRAINER: { en: 'Trainer', ar: 'مدرب' },
  WORKER: { en: 'Worker', ar: 'عامل' },
  PHOTOGRAPHER: { en: 'Photographer', ar: 'مصور' },
};

export function adminLabel(code: string | null | undefined, locale: Locale | string): string {
  if (!code) return '—';
  const label = LABELS[code.toUpperCase()];
  if (label) return locale === 'ar' ? label.ar : label.en;
  const words = code.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
