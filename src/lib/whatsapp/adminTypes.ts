/**
 * Shapes shared by the WhatsApp admin hub (server actions and client UI).
 *
 * WAHA answers differ per engine (WEBJS / NOWEB / GOWS); the server normalizes
 * every answer into these types so the UI never reads engine-specific fields.
 */

export type WaSessionStatus =
  | 'STOPPED'
  | 'STARTING'
  | 'SCAN_QR_CODE'
  | 'PASSKEY_REQUIRED'
  | 'PASSKEY_CONFIRMATION_REQUIRED'
  | 'WORKING'
  | 'FAILED'
  | 'UNKNOWN';

export type WaSessionAccount = {
  id: string;
  phone: string;
  pushName: string;
};

export type WaSession = {
  name: string;
  status: WaSessionStatus;
  isPrimary: boolean;
  me: WaSessionAccount | null;
  engine: string | null;
  config: Record<string, unknown> | null;
};

export type WaServerInfo = {
  configured: boolean;
  reachable: boolean;
  version: string | null;
  engine: string | null;
  tier: string | null;
  browser: string | null;
  startedAt: string | null;
  error: string | null;
};

export type WaSessionsOverview = {
  sessions: WaSession[];
  primarySession: string;
};

export type WaMessageMedia = {
  /** Same-origin URL served by the admin media proxy; null when WAHA kept no file. */
  url: string | null;
  mimetype: string;
  filename: string | null;
};

export type WaMessage = {
  id: string;
  chatId: string;
  fromMe: boolean;
  /** Sender id; in groups this is the participant, not the group. */
  author: string;
  authorName: string | null;
  body: string;
  /** Unix seconds. */
  timestamp: number;
  /** -1 error, 0 pending, 1 sent, 2 delivered, 3 read, 4 played. */
  ack: number | null;
  hasMedia: boolean;
  media: WaMessageMedia | null;
  replyTo: { id: string; body: string } | null;
  kind: string;
};

export type WaChat = {
  id: string;
  name: string;
  picture: string | null;
  isGroup: boolean;
  unreadCount: number;
  archived: boolean;
  lastMessage: Pick<WaMessage, 'body' | 'timestamp' | 'fromMe' | 'hasMedia' | 'ack'> | null;
};

export type WaContact = {
  id: string;
  name: string;
  number: string;
  isMyContact: boolean;
  isBusiness: boolean;
  isBlocked: boolean;
  picture: string | null;
};

export type WaContactDetails = WaContact & {
  about: string | null;
};

export type WaParticipantRole = 'superadmin' | 'admin' | 'member';

export type WaGroupParticipant = {
  id: string;
  role: WaParticipantRole;
};

export type WaGroup = {
  id: string;
  name: string;
  description: string;
  owner: string | null;
  /** Unix seconds, when known. */
  createdAt: number | null;
  participants: WaGroupParticipant[];
  infoAdminsOnly: boolean | null;
  messagesAdminsOnly: boolean | null;
};

export type WaLabel = {
  id: string;
  name: string;
  color: number;
  colorHex: string | null;
};

export type WaChannel = {
  id: string;
  name: string;
  description: string;
  role: string | null;
  picture: string | null;
  invite: string | null;
};

export type WaFileInput = {
  /** Base64 without the `data:` prefix. */
  data?: string;
  url?: string;
  mimetype?: string;
  filename?: string;
};

export type WaOutgoingMessage =
  | { type: 'text'; text: string; replyTo?: string; linkPreview?: boolean }
  | { type: 'image' | 'file' | 'video'; file: WaFileInput; caption?: string; replyTo?: string }
  | { type: 'voice'; file: WaFileInput; replyTo?: string }
  | { type: 'location'; latitude: number; longitude: number; title?: string; replyTo?: string }
  | { type: 'contact'; contacts: Array<{ name: string; phone: string }>; replyTo?: string }
  | { type: 'poll'; name: string; options: string[]; multipleAnswers?: boolean; replyTo?: string };

export type WaRawResponse = {
  status: number;
  ok: boolean;
  data: unknown;
  text: string;
};

export function chatIdToNumber(id: string): string {
  return id.replace(/@.+$/, '').replace(/:\d+$/, '');
}

export function isGroupId(id: string): boolean {
  return id.endsWith('@g.us');
}
