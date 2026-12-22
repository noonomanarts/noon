import InboxView from '@/components/admin/whatsapp/InboxView';

const CHAT_ID = /^[A-Za-z0-9._:-]{1,64}@(c\.us|g\.us|lid|newsletter)$/;

export default async function AdminWhatsAppChatsPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[] }>;
}) {
  const { chat } = await searchParams;
  const initialChatId = typeof chat === 'string' && CHAT_ID.test(chat) ? chat : null;

  return <InboxView initialChatId={initialChatId} />;
}
