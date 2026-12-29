'use client';

import { useCallback, useEffect, useState } from 'react';
import AvatarImage from '@/components/admin/AvatarImage';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import MarkdownEditor from '@/components/admin/MarkdownEditor';

import { adminLabel } from '@/lib/adminLabels';

interface TrainerProfile {
  displayNameEn: string | null;
  displayNameAr: string | null;
  displayOrder: number | null;
  bio: string;
  bioEn: string | null;
  bioAr: string | null;
  expertise: string[];
  experience: number | null;
  socialLinks: {
    instagram?: string;
    facebook?: string;
    twitter?: string;
    linkedin?: string;
  };
  shareTiers: Array<{
    minParticipants: number;
    maxParticipants: number | null;
    percent: number;
  }>;
  featuredMediaType: 'IMAGE' | 'VIDEO' | 'YOUTUBE';
  featuredMediaUrl: string | null;
  manualUpcomingCourses: Array<{
    id: string;
    title: string;
    titleAr: string | null;
    dateTime: string | null;
    price: number | null;
    currency: string;
    mediaType?: 'IMAGE' | 'VIDEO' | 'YOUTUBE';
    mediaUrl?: string | null;
    imageUrl: string | null;
    bookingUrl: string | null;
    description: string | null;
  }>;
  featuredPreviousClassIds?: string[];
  isActive: boolean;
}

interface TrainerClassOption {
  id: string;
  slug: string;
  title: string;
  titleAr: string | null;
  image: string | null;
  startDateTime: string | null;
  status: string;
}

interface Trainer {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  profileImage: string | null;
  status: string;
  profile: TrainerProfile | null;
  classes?: TrainerClassOption[];
}

function toYoutubeEmbedUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname.includes('youtu.be')) {
      const id = parsed.pathname.replace('/', '').split('/')[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}`;
      const shorts = parsed.pathname.match(/\/shorts\/([^/?]+)/);
      if (shorts?.[1]) return `https://www.youtube.com/embed/${shorts[1]}`;
      const embed = parsed.pathname.match(/\/embed\/([^/?]+)/);
      if (embed?.[1]) return `https://www.youtube.com/embed/${embed[1]}`;
    }
    return null;
  } catch {
    return null;
  }
}

export default function EditTrainerPage() {
  const router = useRouter();
  const params = useParams<{ locale: string; id: string }>();
  const locale = params?.locale ?? 'en';
  const L = useCallback((en: string, ar: string) => (locale === 'ar' ? ar : en), [locale]);
  const trainerId = params?.id;
  const [trainer, setTrainer] = useState<Trainer | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingFeaturedMedia, setUploadingFeaturedMedia] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  
  // Form state
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [profileImage, setProfileImage] = useState('');
  const [userStatus, setUserStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [displayNameEn, setDisplayNameEn] = useState('');
  const [displayNameAr, setDisplayNameAr] = useState('');
  const [displayOrder, setDisplayOrder] = useState<number | ''>('');
  const [bio, setBio] = useState('');
  const [bioEn, setBioEn] = useState('');
  const [bioAr, setBioAr] = useState('');
  const [expertise, setExpertise] = useState<string[]>([]);
  const [newExpertise, setNewExpertise] = useState('');
  const [experience, setExperience] = useState<number>(0);
  const [instagram, setInstagram] = useState('');
  const [facebook, setFacebook] = useState('');
  const [twitter, setTwitter] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [shareTiers, setShareTiers] = useState<Array<{ minParticipants: number; maxParticipants: number | null; percent: number }>>([
    { minParticipants: 0, maxParticipants: 11, percent: 25 },
    { minParticipants: 12, maxParticipants: null, percent: 30 },
  ]);
  const [featuredMediaType, setFeaturedMediaType] = useState<'IMAGE' | 'VIDEO' | 'YOUTUBE'>('IMAGE');
  const [featuredMediaUrl, setFeaturedMediaUrl] = useState('');
  const [trainerClasses, setTrainerClasses] = useState<TrainerClassOption[]>([]);
  const [featuredPreviousClassIds, setFeaturedPreviousClassIds] = useState<string[]>([]);
  const [isActive, setIsActive] = useState(true);

  const fetchTrainer = useCallback(async () => {
    if (!trainerId) return;

    try {
      setLoading(true);
      setFeedback(null);

      const response = await fetch(`/api/admin/trainers/${trainerId}`);
      if (!response.ok) throw new Error('Failed to fetch trainer');
      
      const data = (await response.json()) as Trainer;
      setTrainer(data);
      setTrainerClasses(Array.isArray(data.classes) ? data.classes : []);
      setFullName(data.fullName || '');
      setPhoneNumber(data.phoneNumber || '');
      setProfileImage(data.profileImage || '');
      setUserStatus((data.status || 'ACTIVE') as 'ACTIVE' | 'INACTIVE' | 'SUSPENDED');
      
      // Set form values
      if (data.profile) {
        setDisplayNameEn(data.profile.displayNameEn || '');
        setDisplayNameAr(data.profile.displayNameAr || '');
        setDisplayOrder(typeof data.profile.displayOrder === 'number' ? data.profile.displayOrder : '');
        setBio(data.profile.bio || '');
        setBioEn(data.profile.bioEn || '');
        setBioAr(data.profile.bioAr || '');
        setExpertise(data.profile.expertise || []);
        setExperience(data.profile.experience || 0);
        setInstagram(data.profile.socialLinks?.instagram || '');
        setFacebook(data.profile.socialLinks?.facebook || '');
        setTwitter(data.profile.socialLinks?.twitter || '');
        setLinkedin(data.profile.socialLinks?.linkedin || '');
        setShareTiers(
          Array.isArray(data.profile.shareTiers) && data.profile.shareTiers.length > 0
            ? data.profile.shareTiers
            : [
                { minParticipants: 0, maxParticipants: 11, percent: 25 },
                { minParticipants: 12, maxParticipants: null, percent: 30 },
              ]
        );
        setFeaturedMediaType(
          data.profile.featuredMediaType === 'YOUTUBE'
            ? 'YOUTUBE'
            : data.profile.featuredMediaType === 'VIDEO'
              ? 'VIDEO'
              : 'IMAGE'
        );
        setFeaturedMediaUrl(data.profile.featuredMediaUrl || '');
        setFeaturedPreviousClassIds(
          Array.isArray(data.profile.featuredPreviousClassIds)
            ? data.profile.featuredPreviousClassIds.filter((item): item is string => typeof item === 'string')
            : []
        );
        setIsActive(data.profile.isActive ?? true);
      } else {
        setDisplayNameEn('');
        setDisplayNameAr('');
        setDisplayOrder('');
        setBio('');
        setBioEn('');
        setBioAr('');
        setExpertise([]);
        setExperience(0);
        setInstagram('');
        setFacebook('');
        setTwitter('');
        setLinkedin('');
        setShareTiers([
          { minParticipants: 0, maxParticipants: 11, percent: 25 },
          { minParticipants: 12, maxParticipants: null, percent: 30 },
        ]);
        setFeaturedMediaType('IMAGE');
        setFeaturedMediaUrl('');
        setFeaturedPreviousClassIds([]);
        setIsActive(true);
      }
    } catch (error) {
      console.error('Error fetching trainer:', error);
      setFeedback({ type: 'error', message: L('Failed to load trainer details.', 'تعذّر تحميل بيانات المدرب.') });
    } finally {
      setLoading(false);
    }
  }, [trainerId, L]);

  useEffect(() => {
    if (trainerId) {
      void fetchTrainer();
    }
  }, [trainerId, fetchTrainer]);

  const handleAddExpertise = () => {
    if (newExpertise.trim() && !expertise.includes(newExpertise.trim())) {
      setExpertise([...expertise, newExpertise.trim()]);
      setNewExpertise('');
    }
  };

  const handleRemoveExpertise = (item: string) => {
    setExpertise(expertise.filter(e => e !== item));
  };

  const uploadMedia = async (file: File, folder = 'profiles'): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('folder', folder);

    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    const data = await res.json();
    if (!res.ok || !data?.url) {
      throw new Error(typeof data?.error === 'string' ? data.error : L('Failed to upload media', 'تعذّر رفع الملف'));
    }

    return data.url as string;
  };

  const handleProfileImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingImage(true);
      setFeedback(null);
      const imageUrl = await uploadMedia(file, 'profiles');
      setProfileImage(imageUrl);
      setFeedback({ type: 'success', message: L('Profile image uploaded successfully.', 'تم رفع صورة الملف الشخصي.') });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : L('Failed to upload profile image.', 'تعذّر رفع صورة الملف الشخصي.'),
      });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleFeaturedMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadingFeaturedMedia(true);
      setFeedback(null);
      const mediaUrl = await uploadMedia(file, 'trainer-media');
      setFeaturedMediaUrl(mediaUrl);
      setFeedback({ type: 'success', message: L('Featured media uploaded successfully.', 'تم رفع الوسائط المميزة.') });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : L('Failed to upload featured media.', 'تعذّر رفع الوسائط المميزة.'),
      });
    } finally {
      setUploadingFeaturedMedia(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trainerId) return;

    try {
      setSaving(true);
      setFeedback(null);

      const response = await fetch(`/api/admin/trainers/${trainerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phoneNumber,
          profileImage,
          status: userStatus,
          displayNameEn,
          displayNameAr,
          displayOrder: displayOrder === '' ? null : displayOrder,
          bio,
          bioEn,
          bioAr,
          expertise,
          experience: experience || null,
          socialLinks: {
            instagram: instagram || undefined,
            facebook: facebook || undefined,
            twitter: twitter || undefined,
            linkedin: linkedin || undefined,
          },
          shareTiers,
          featuredMediaType,
          featuredMediaUrl: featuredMediaUrl || null,
          featuredPreviousClassIds,
          isActive,
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload?.error === 'string' ? payload.error : L('Failed to update trainer', 'تعذّر تحديث المدرب'));
      }

      setFeedback({ type: 'success', message: L('Trainer profile updated successfully.', 'تم تحديث ملف المدرب.') });
      router.push(`/${locale}/admin/trainers`);
      router.refresh();
    } catch (error) {
      console.error('Error updating trainer:', error);
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : L('Failed to update trainer profile.', 'تعذّر تحديث ملف المدرب.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const youtubePreviewUrl = featuredMediaType === 'YOUTUBE' ? toYoutubeEmbedUrl(featuredMediaUrl) : null;
  const featuredVideoPreviewUrl = featuredMediaType === 'VIDEO' ? featuredMediaUrl.trim() : null;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-zinc-200 border-t-blue-600 dark:border-zinc-700 dark:border-t-blue-500"></div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{L('Loading trainer...', 'جارٍ تحميل بيانات المدرب...')}</p>
        </div>
      </div>
    );
  }

  if (!trainer) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{L('Trainer not found', 'لم يتم العثور على المدرب')}</p>
          <Link
            href={`/${locale}/admin/trainers`}
            className="mt-4 inline-block text-sm font-medium text-blue-600 hover:text-blue-700"
          >
            {L('Back to Trainers', 'العودة إلى المدربين')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-zinc-900 dark:text-white">
            {L('Edit Trainer Profile', 'تعديل ملف المدرب')}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/${locale}/admin/trainers/${trainerId}/dashboard`}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
          >
            {L('View Dashboard', 'عرض لوحة المدرب')}</Link>
          <Link
            href={`/${locale}/admin/trainers`}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            {L('Back', 'رجوع')}</Link>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-900/50 dark:bg-green-900/20 dark:text-green-300'
              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic Info */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Basic Information', 'المعلومات الأساسية')}</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('Full Name', 'الاسم الكامل')}</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('Public Name (EN)', 'الاسم المعروض (إنجليزي)')}</label>
                <input
                  type="text"
                  value={displayNameEn}
                  onChange={(e) => setDisplayNameEn(e.target.value)}
                  placeholder={L('Shown on the English trainer page', 'يظهر في صفحة المدرب الإنجليزية')}
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('Public Name (AR)', 'الاسم المعروض (عربي)')}</label>
                <input
                  type="text"
                  value={displayNameAr}
                  onChange={(e) => setDisplayNameAr(e.target.value)}
                  placeholder="يظهر في صفحة المدرب العربية"
                  dir="rtl"
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('About Page Order', 'الترتيب في صفحة «من نحن»')}</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value === '' ? '' : Math.max(0, Number.parseInt(e.target.value, 10) || 0))}
                  placeholder="0"
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
                {L('Smaller numbers appear first on the About page and trainer listings. Leave empty to place this trainer after ordered profiles.', 'تظهر الأرقام الأصغر أولاً في صفحة «من نحن» وقائمة المدربين. اترك الحقل فارغاً ليظهر المدرب بعد المرتّبين.')}</div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('Email', 'البريد الإلكتروني')}</label>
                <input
                  type="email"
                  value={trainer.email}
                  disabled
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('Phone', 'الهاتف')}</label>
                <input
                  type="text"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder={L('Phone number', 'رقم الهاتف')}
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('Profile Image URL', 'رابط صورة الملف الشخصي')}</label>
                <input
                  type="text"
                  value={profileImage}
                  onChange={(e) => setProfileImage(e.target.value)}
                  placeholder="/uploads/profiles/... or https://..."
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
                <div className="mt-3 flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700">
                    {uploadingImage ? L('Uploading...', 'جارٍ الرفع...') : L('Upload Image', 'رفع صورة')}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleProfileImageUpload}
                      disabled={uploadingImage}
                    />
                  </label>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">PNG, JPG, WEBP</span>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  {L('User Status', 'حالة المستخدم')}</label>
                <select
                  value={userStatus}
                  onChange={(e) => setUserStatus(e.target.value as 'ACTIVE' | 'INACTIVE' | 'SUSPENDED')}
                  className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                >
                  <option value="ACTIVE">{adminLabel('ACTIVE', locale)}</option>
                  <option value="INACTIVE">{adminLabel('INACTIVE', locale)}</option>
                  <option value="SUSPENDED">{adminLabel('SUSPENDED', locale)}</option>
                </select>
              </div>
            </div>
            {profileImage && (
              <div>
                <p className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">{L('Image Preview', 'معاينة الصورة')}</p>
                <div className="relative h-24 w-24 overflow-hidden rounded-full border border-zinc-200 dark:border-zinc-700">
                  <AvatarImage
                    src={profileImage}
                    name={fullName || L('Trainer profile image', 'صورة المدرب')}
                    fill
                    sizes="96px"
                    className="object-cover"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bio */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Biography', 'النبذة التعريفية')}</h2>
          <div className="mb-6 space-y-4">
            <MarkdownEditor
              label={L('Biography (EN)', 'النبذة (إنجليزي)')}
              value={bioEn}
              onChange={setBioEn}
              rows={10}
              placeholder={L('Write the English biography in Markdown...', 'اكتب النبذة الإنجليزية...')}
            />
            <MarkdownEditor
              label={L('Biography (AR)', 'النبذة (عربي)')}
              value={bioAr}
              onChange={setBioAr}
              rows={10}
              placeholder="اكتب النبذة العربية بصيغة Markdown..."
            />
          </div>
          <MarkdownEditor
            label={L('Legacy Biography', 'النبذة القديمة')}
            value={bio}
            onChange={setBio}
            rows={12}
            placeholder={L('Optional fallback biography used when localized copy is not available...', 'نبذة احتياطية تُستخدم عند عدم توفر ترجمة...')}
          />
        </div>

        {/* Expertise */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Areas of Expertise', 'مجالات الخبرة')}</h2>
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={newExpertise}
                onChange={(e) => setNewExpertise(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddExpertise())}
                placeholder={L('e.g., Italian Cuisine, Baking, Pastry...', 'مثال: المطبخ الإيطالي، الخبز، الحلويات...')}
                className="flex-1 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddExpertise}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {L('Add', 'إضافة')}</button>
            </div>
            {expertise.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {expertise.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-3 py-1 text-sm font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                  >
                    {item}
                    <button
                      type="button"
                      onClick={() => handleRemoveExpertise(item)}
                      className="ml-1 hover:text-blue-900 dark:hover:text-blue-200"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Experience */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Years of Experience', 'سنوات الخبرة')}</h2>
          <input
            type="number"
            value={experience}
            onChange={(e) => setExperience(parseInt(e.target.value) || 0)}
            min="0"
            max="50"
            className="w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white sm:w-48"
          />
        </div>

        {/* Social Links */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Social Media Links', 'روابط التواصل الاجتماعي')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('Instagram', 'إنستغرام')}</label>
              <input
                type="url"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                placeholder="https://instagram.com/username"
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('Facebook', 'فيسبوك')}</label>
              <input
                type="url"
                value={facebook}
                onChange={(e) => setFacebook(e.target.value)}
                placeholder="https://facebook.com/username"
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('Twitter', 'تويتر')}</label>
              <input
                type="url"
                value={twitter}
                onChange={(e) => setTwitter(e.target.value)}
                placeholder="https://twitter.com/username"
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('LinkedIn', 'لينكدإن')}</label>
              <input
                type="url"
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
                placeholder="https://linkedin.com/in/username"
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Trainer Featured Media', 'الوسائط المميزة للمدرب')}</h2>
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            {L('Choose whether the public trainer page shows an uploaded image, uploaded video, or embedded YouTube video.', 'اختر ما يظهر في صفحة المدرب العامة: صورة مرفوعة، أو فيديو مرفوع، أو فيديو من يوتيوب.')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {L('Media Type', 'نوع الوسائط')}</label>
              <select
                value={featuredMediaType}
                onChange={(e) => setFeaturedMediaType(e.target.value as 'IMAGE' | 'VIDEO' | 'YOUTUBE')}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              >
                <option value="IMAGE">{L('Image', 'صورة')}</option>
                <option value="VIDEO">{L('Video (Upload)', 'فيديو (رفع)')}</option>
                <option value="YOUTUBE">{L('YouTube Video', 'فيديو يوتيوب')}</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {featuredMediaType === 'YOUTUBE'
                  ? 'YouTube URL'
                  : featuredMediaType === 'VIDEO'
                    ? 'Video URL'
                    : 'Image URL'}
              </label>
              <input
                type="url"
                value={featuredMediaUrl}
                onChange={(e) => setFeaturedMediaUrl(e.target.value)}
                placeholder={featuredMediaType === 'YOUTUBE' ? 'https://youtu.be/...' : '/uploads/... or https://...'}
                className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
              {featuredMediaType !== 'YOUTUBE' ? (
                <div className="mt-3 flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-blue-900 bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-800 dark:border-blue-800 dark:text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200">
                    {uploadingFeaturedMedia ? L('Uploading...', 'جارٍ الرفع...') : featuredMediaType === 'VIDEO' ? L('Upload Video', 'رفع فيديو') : L('Upload Image', 'رفع صورة')}
                    <input
                      type="file"
                      accept={featuredMediaType === 'VIDEO' ? 'video/*' : 'image/*'}
                      className="hidden"
                      onChange={handleFeaturedMediaUpload}
                      disabled={uploadingFeaturedMedia}
                    />
                  </label>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {featuredMediaType === 'VIDEO' ? L('MP4, MOV, WEBM (max 50MB)', 'MP4, MOV, WEBM (حتى 50 ميغابايت)') : L('PNG, JPG, WEBP (max 5MB)', 'PNG, JPG, WEBP (حتى 5 ميغابايت)')}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
          {featuredMediaUrl ? (
            <div className="mt-4">
              <p className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">{L('Preview', 'معاينة')}</p>
              {featuredMediaType === 'YOUTUBE' ? (
                youtubePreviewUrl ? (
                  <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700">
                    <iframe
                      src={youtubePreviewUrl}
                      title={L('Trainer featured video preview', 'معاينة فيديو المدرب')}
                      className="aspect-video w-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <p className="text-xs text-rose-600 dark:text-rose-400">
                    {L('Enter a valid YouTube URL to preview.', 'أدخل رابط يوتيوب صحيحاً لعرض المعاينة.')}</p>
                )
              ) : featuredMediaType === 'VIDEO' ? (
                <div className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700">
                  <video
                    src={featuredVideoPreviewUrl || undefined}
                    controls
                    className="aspect-video w-full bg-black"
                  />
                </div>
              ) : (
                <div className="relative h-44 w-full max-w-md overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700">
                  <Image
                    src={featuredMediaUrl}
                    alt={L('Trainer featured media', 'وسائط المدرب المميزة')}
                    fill
                    sizes="(max-width: 768px) 100vw, 512px"
                    className="object-cover"
                  />
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-2 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Previous Classes on Public Page', 'الورش السابقة في الصفحة العامة')}</h2>
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            Select which past workshops should appear in the &quot;Previous Classes&quot; section of this trainer&apos;s public profile. Only selected workshops are shown publicly; clear the selection to show none.
          </p>
          {trainerClasses.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 px-4 py-6 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
              {L('This trainer has no previous published or completed workshops yet.', 'لا توجد ورش سابقة لهذا المدرب بعد.')}</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFeaturedPreviousClassIds(trainerClasses.map((c) => c.id))}
                  className="rounded-lg border border-slate-900 bg-slate-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:border-slate-800 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600"
                >
                  {L('Select all', 'تحديد الكل')}</button>
                <button
                  type="button"
                  onClick={() => setFeaturedPreviousClassIds([])}
                  className="rounded-lg border border-slate-900 bg-slate-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:border-slate-800 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600"
                >
                  {L('Clear', 'مسح')}</button>
                <span className="ml-auto self-center text-xs text-zinc-500 dark:text-zinc-400">
                  {featuredPreviousClassIds.length} selected
                </span>
              </div>
              <div className="max-h-96 space-y-2 overflow-y-auto rounded-lg border border-zinc-200 p-2 dark:border-zinc-700">
                {trainerClasses.map((cls) => {
                  const checked = featuredPreviousClassIds.includes(cls.id);
                  const date = cls.startDateTime ? new Date(cls.startDateTime) : null;
                  const dateLabel = date && !Number.isNaN(date.getTime())
                    ? date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Muscat' })
                    : '—';
                  return (
                    <label
                      key={cls.id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border border-transparent px-3 py-2 hover:border-zinc-200 hover:bg-zinc-50 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setFeaturedPreviousClassIds((prev) =>
                            e.target.checked
                              ? prev.includes(cls.id)
                                ? prev
                                : [...prev, cls.id]
                              : prev.filter((id) => id !== cls.id)
                          );
                        }}
                        className="h-4 w-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 dark:border-zinc-600"
                      />
                      {cls.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={cls.image}
                          alt=""
                          className="h-10 w-14 flex-shrink-0 rounded object-cover"
                        />
                      ) : (
                        <div className="h-10 w-14 flex-shrink-0 rounded bg-zinc-100 dark:bg-zinc-800" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-zinc-900 dark:text-white">
                          {cls.title}
                        </div>
                        {cls.titleAr ? (
                          <div className="truncate text-xs text-zinc-500 dark:text-zinc-400" dir="rtl">
                            {cls.titleAr}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex-shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
                        {dateLabel}
                      </div>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-semibold text-zinc-900 dark:text-white">
            {L('Trainer Share Tiers', 'شرائح نسبة المدرب')}</h2>
          <p className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            {L('Configure the trainer percentage by participant count. These percentages are used in class settlement after fixed and material costs.', 'حدد نسبة المدرب حسب عدد المشاركين. تُستخدم هذه النسب عند تسوية الورشة بعد خصم التكاليف الثابتة والمواد.')}</p>
          <div className="space-y-3">
            {shareTiers.map((tier, index) => (
              <div key={`tier-${index}`} className="grid gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-700 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <label className="text-sm">
                  <span className="block text-zinc-700 dark:text-zinc-300">{L('Min Participants', 'الحد الأدنى للمشاركين')}</span>
                  <input
                    type="number"
                    min="0"
                    value={tier.minParticipants}
                    onChange={(e) =>
                      setShareTiers((prev) =>
                        prev.map((item, rowIndex) =>
                          rowIndex === index ? { ...item, minParticipants: Math.max(0, Number(e.target.value || 0)) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  />
                </label>
                <label className="text-sm">
                  <span className="block text-zinc-700 dark:text-zinc-300">{L('Max Participants', 'الحد الأقصى للمشاركين')}</span>
                  <input
                    type="number"
                    min={tier.minParticipants}
                    value={tier.maxParticipants ?? ''}
                    onChange={(e) =>
                      setShareTiers((prev) =>
                        prev.map((item, rowIndex) =>
                          rowIndex === index
                            ? {
                                ...item,
                                maxParticipants: e.target.value === '' ? null : Math.max(item.minParticipants, Number(e.target.value || item.minParticipants)),
                              }
                            : item
                        )
                      )
                    }
                    placeholder={L('Leave empty for no upper limit', 'اتركه فارغاً إذا لم يوجد حد أقصى')}
                    className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  />
                </label>
                <label className="text-sm">
                  <span className="block text-zinc-700 dark:text-zinc-300">{L('Percent', 'النسبة')}</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={tier.percent}
                    onChange={(e) =>
                      setShareTiers((prev) =>
                        prev.map((item, rowIndex) =>
                          rowIndex === index ? { ...item, percent: Math.min(100, Math.max(0, Number(e.target.value || 0))) } : item
                        )
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => setShareTiers((prev) => (prev.length > 1 ? prev.filter((_, rowIndex) => rowIndex !== index) : prev))}
                    className="rounded-lg border border-rose-900 bg-rose-600 px-3 py-2 text-sm font-medium text-white hover:bg-rose-700 dark:border-rose-800 dark:bg-rose-700 dark:text-white dark:hover:bg-rose-600"
                  >
                    {L('Remove', 'إزالة')}</button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setShareTiers((prev) => [
                  ...prev,
                  {
                    minParticipants: prev.length > 0 ? (prev[prev.length - 1].maxParticipants ?? prev[prev.length - 1].minParticipants) + 1 : 0,
                    maxParticipants: null,
                    percent: 0,
                  },
                ])
              }
              className="rounded-lg border border-slate-900 bg-slate-700 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:border-slate-800 dark:bg-slate-700 dark:text-white dark:hover:bg-slate-600"
            >
              {L('Add Tier', 'إضافة شريحة')}</button>
          </div>
        </div>

        {/* Status */}
        <div className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-600"
            />
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              {L('Active Trainer (appears in trainer listings)', 'مدرب نشط (يظهر في قائمة المدربين)')}</span>
          </label>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-lg border border-blue-900 bg-zinc-900 px-6 py-3 font-semibold text-white shadow-md shadow-blue-900/20 transition-all hover:bg-zinc-800 hover:shadow-lg hover:shadow-blue-900/30 focus:outline-none focus:ring-2 focus:ring-zinc-400/30 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {saving ? L('Saving...', 'جارٍ الحفظ...') : L('Save Profile', 'حفظ الملف')}
          </button>
        </div>
      </form>
    </div>
  );
}
