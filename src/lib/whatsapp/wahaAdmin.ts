/**
 * Server-side actions behind the WhatsApp admin hub.
 *
 * Every action maps to one or more WAHA endpoints (contract checked against
 * https://waha.devlike.pro/swagger/openapi.json, 2026.11.1), validates its own
 * input and returns engine-independent shapes from `adminTypes`.
 *
 * Callers must have verified the admin session already — nothing here checks
 * who is asking.
 */

import 'server-only';

import QRCode from 'qrcode';
import { upsertAdminSettings, type WhatsAppAdminSettings } from '@/lib/db/adminSettings';
import {
  buildWahaHeaders,
  normalizeBase,
  phoneToChatId,
  readWahaSettings,
  wahaRequest,
} from '@/lib/whatsapp/wahaClient';
import {
  chatIdToNumber,
  isGroupId,
  type WaChannel,
  type WaChat,
  type WaContact,
  type WaContactDetails,
  type WaFileInput,
  type WaGroup,
  type WaGroupParticipant,
  type WaLabel,
  type WaMessage,
  type WaParticipantRole,
  type WaRawResponse,
  type WaServerInfo,
  type WaSession,
  type WaSessionStatus,
  type WaSessionsOverview,
} from '@/lib/whatsapp/adminTypes';

export class WahaError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'WahaError';
    this.status = status;
  }
}

type Params = Record<string, unknown>;
type Row = Record<string, unknown>;
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

type Ctx = {
  settings: WhatsAppAdminSettings;
  adminId?: string;
};

const SESSION_NAME = /^[A-Za-z0-9_-]{1,80}$/;
const CHAT_ID = /^[A-Za-z0-9._:-]{1,64}@(c\.us|g\.us|lid|newsletter|s\.whatsapp\.net|broadcast)$/;
const MAX_FILE_BASE64_CHARS = 23_000_000; // ~16 MB of binary
const KNOWN_STATUSES: readonly WaSessionStatus[] = [
  'STOPPED',
  'STARTING',
  'SCAN_QR_CODE',
  'PASSKEY_REQUIRED',
  'PASSKEY_CONFIRMATION_REQUIRED',
  'WORKING',
  'FAILED',
];

// -----------------------------------------------------------------------------
// Input readers
// -----------------------------------------------------------------------------

function bad(message: string): never {
  throw new WahaError(400, message);
}

function reqStr(p: Params, key: string, max = 4096): string {
  const value = p[key];
  if (typeof value !== 'string' || !value.trim()) bad(`"${key}" is required.`);
  if (value.length > max) bad(`"${key}" is too long.`);
  return value.trim();
}

function optStr(p: Params, key: string, max = 4096): string | undefined {
  const value = p[key];
  if (typeof value !== 'string') return undefined;
  if (value.length > max) bad(`"${key}" is too long.`);
  return value;
}

function optBool(p: Params, key: string): boolean | undefined {
  return typeof p[key] === 'boolean' ? (p[key] as boolean) : undefined;
}

function optInt(p: Params, key: string, min: number, max: number, fallback: number): number {
  const value = Number(p[key]);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

function toChatId(raw: unknown, key = 'chatId'): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) bad(`"${key}" is required.`);
  if (CHAT_ID.test(value)) return value;
  const fromPhone = value.includes('@') ? null : phoneToChatId(value);
  if (!fromPhone) bad(`"${key}" is not a valid chat id or phone number.`);
  return fromPhone;
}

function reqChatId(p: Params, key = 'chatId'): string {
  return toChatId(p[key], key);
}

function reqChatIds(p: Params, key: string): string[] {
  const list = p[key];
  if (!Array.isArray(list) || list.length === 0) bad(`"${key}" must list at least one number.`);
  if (list.length > 256) bad(`"${key}" has too many entries.`);
  return list.map((item) => toChatId(item, key));
}

function reqFile(p: Params, key = 'file'): Row {
  const raw = p[key];
  if (!raw || typeof raw !== 'object') bad(`"${key}" is required.`);
  const file = raw as WaFileInput;
  const meta = {
    ...(typeof file.mimetype === 'string' && file.mimetype ? { mimetype: file.mimetype.slice(0, 120) } : {}),
    ...(typeof file.filename === 'string' && file.filename ? { filename: file.filename.slice(0, 200) } : {}),
  };
  if (typeof file.url === 'string' && file.url.trim()) {
    if (!/^https?:\/\//i.test(file.url.trim())) bad('File URL must start with http:// or https://.');
    return { url: file.url.trim(), ...meta };
  }
  if (typeof file.data === 'string' && file.data) {
    if (file.data.length > MAX_FILE_BASE64_CHARS) bad('File is larger than 16 MB.');
    return { data: file.data, mimetype: 'application/octet-stream', ...meta };
  }
  bad(`"${key}" needs a URL or uploaded data.`);
}

function sessionOf(ctx: Ctx, p: Params): string {
  const raw = typeof p.session === 'string' && p.session.trim() ? p.session.trim() : ctx.settings.activeSession;
  if (!raw) bad('No WhatsApp session selected.');
  if (!SESSION_NAME.test(raw)) bad('Invalid session name.');
  return raw;
}

const enc = encodeURIComponent;

// -----------------------------------------------------------------------------
// Transport
// -----------------------------------------------------------------------------

function describeFailure(status: number, data: unknown, text: string): string {
  // WAHA only says "Unauthorized", which reads as if the admin were signed out.
  if (status === 401 || status === 403) return 'WAHA rejected the API key. Check the WhatsApp API settings.';
  if (data && typeof data === 'object') {
    const row = data as Row;
    const exception = row.exception && typeof row.exception === 'object' ? (row.exception as Row) : null;
    const candidates = [row.message, exception?.message, row.error];
    for (const candidate of candidates) {
      if (Array.isArray(candidate) && candidate.length > 0) return candidate.map(String).join(' · ').slice(0, 400);
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().slice(0, 400);
    }
  }
  const plain = text.trim();
  if (plain && !plain.startsWith('<')) return plain.slice(0, 400);
  if (status === 404) return 'WAHA does not know this resource (404).';
  return `WAHA answered with status ${status}.`;
}

function requireBase(ctx: Ctx): string {
  const base = normalizeBase(ctx.settings.sendApiUrl);
  if (!base) throw new WahaError(400, 'WhatsApp API URL is not configured. Set it in Settings first.');
  return base;
}

async function call(ctx: Ctx, method: Method, path: string, body?: unknown, timeoutMs = 20_000): Promise<unknown> {
  requireBase(ctx);
  let result;
  try {
    result = await wahaRequest(ctx.settings, path, {
      method,
      timeoutMs,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    throw new WahaError(
      timedOut ? 504 : 502,
      timedOut ? 'WAHA did not answer in time.' : 'Could not reach the WAHA server.'
    );
  }
  if (!result.ok) throw new WahaError(result.status, describeFailure(result.status, result.data, result.text));
  return result.data ?? (result.text || null);
}

/** Fetches an image endpoint that answers either with bytes or a Base64File JSON. */
async function callImage(ctx: Ctx, path: string): Promise<string> {
  const base = requireBase(ctx);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: 'GET',
      headers: { ...buildWahaHeaders(ctx.settings.apiCode), Accept: 'image/png,image/jpeg,application/json;q=0.8' },
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new WahaError(502, 'Could not reach the WAHA server.');
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (response.ok && contentType.startsWith('image/')) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new WahaError(502, 'WAHA returned an empty image.');
    return `data:${contentType.split(';')[0]};base64,${bytes.toString('base64')}`;
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    data = null;
  }
  if (!response.ok) throw new WahaError(response.status, describeFailure(response.status, data, text));
  const row = data && typeof data === 'object' ? (data as Row) : {};
  if (typeof row.data === 'string' && row.data) {
    const mimetype = typeof row.mimetype === 'string' && row.mimetype.startsWith('image/') ? row.mimetype : 'image/png';
    return `data:${mimetype};base64,${row.data}`;
  }
  throw new WahaError(502, 'WAHA did not return an image.');
}

// -----------------------------------------------------------------------------
// Normalizers
// -----------------------------------------------------------------------------

function asRow(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
}

function asRows(value: unknown): Row[] {
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object') as Row[];
  // NOWEB answers some lists as an id-keyed object.
  if (value && typeof value === 'object') {
    return Object.values(value as Row).filter((item) => item && typeof item === 'object') as Row[];
  }
  return [];
}

function idOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const row = value as Row;
    if (typeof row._serialized === 'string') return row._serialized;
    if (typeof row.user === 'string' && typeof row.server === 'string') return `${row.user}@${row.server}`;
  }
  return '';
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function normalizeStatus(value: unknown): WaSessionStatus {
  const upper = str(value).toUpperCase();
  return (KNOWN_STATUSES as readonly string[]).includes(upper) ? (upper as WaSessionStatus) : 'UNKNOWN';
}

function normalizeSession(raw: unknown, primary: string): WaSession | null {
  const row = asRow(raw);
  const name = str(row.name);
  if (!name) return null;
  const me = asRow(row.me);
  const meId = idOf(me.id);
  const engine = asRow(row.engine);
  return {
    name,
    status: normalizeStatus(row.status),
    isPrimary: name === primary,
    me: meId ? { id: meId, phone: chatIdToNumber(meId), pushName: str(me.pushName) } : null,
    engine: strOrNull(engine.engine),
    config: row.config && typeof row.config === 'object' ? (row.config as Record<string, unknown>) : null,
  };
}

/** Rewrites a WAHA file URL to the same-origin proxy; other hosts are dropped. */
function proxiedMediaUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.startsWith('/api/files/')) return null;
    return `/api/admin/whatsapp/media?path=${enc(`${parsed.pathname}${parsed.search}`)}`;
  } catch {
    return null;
  }
}

function vcardName(vcard: string): string {
  const match = vcard.match(/^FN[^:]*:(.+)$/m);
  return match ? match[1].trim() : '';
}

function normalizeMessage(raw: unknown, fallbackChatId: string): WaMessage | null {
  const row = asRow(raw);
  const id = idOf(row.id);
  if (!id) return null;
  const data = asRow(row._data);
  const fromMe = Boolean(row.fromMe);
  const media = row.media && typeof row.media === 'object' ? (row.media as Row) : null;
  const location = row.location && typeof row.location === 'object' ? (row.location as Row) : null;
  const vcards = Array.isArray(row.vCards) ? (row.vCards.filter((item) => typeof item === 'string') as string[]) : [];
  const reply = row.replyTo && typeof row.replyTo === 'object' ? (row.replyTo as Row) : null;

  let kind = str(data.type) || 'chat';
  let body = str(row.body);
  if (location) {
    kind = 'location';
    const label = [str(location.description), `${String(location.latitude)}, ${String(location.longitude)}`]
      .filter(Boolean)
      .join(' — ');
    body = body || label;
  } else if (vcards.length > 0) {
    kind = 'vcard';
    body = body && !body.startsWith('BEGIN:VCARD') ? body : vcards.map(vcardName).filter(Boolean).join(', ');
  } else if (row.hasMedia && kind === 'chat') {
    kind = 'media';
  }

  const info = asRow(data.Info);
  return {
    id,
    chatId: fallbackChatId || idOf(fromMe ? row.to : row.from),
    fromMe,
    author: idOf(row.participant) || idOf(row.author) || idOf(row.from),
    authorName: strOrNull(data.notifyName) ?? strOrNull(data.pushName) ?? strOrNull(info.PushName),
    body,
    timestamp: Number(row.timestamp) || 0,
    ack: typeof row.ack === 'number' ? row.ack : null,
    hasMedia: Boolean(row.hasMedia),
    media: media
      ? {
          url: proxiedMediaUrl(media.url),
          mimetype: str(media.mimetype) || 'application/octet-stream',
          filename: strOrNull(media.filename),
        }
      : null,
    replyTo: reply && idOf(reply.id) ? { id: idOf(reply.id), body: str(reply.body) } : null,
    kind,
  };
}

function normalizeChat(raw: unknown): WaChat | null {
  const row = asRow(raw);
  const id = idOf(row.id);
  if (!id) return null;
  const inner = asRow(row._chat);
  const unreadRaw = Number(inner.unreadCount ?? row.unreadCount ?? 0);
  const last = normalizeMessage(row.lastMessage, id);
  return {
    id,
    name: str(row.name) || str(inner.name) || str(inner.subject) || `+${chatIdToNumber(id)}`,
    picture: strOrNull(row.picture),
    isGroup: isGroupId(id),
    // WhatsApp stores "marked as unread" as -1.
    unreadCount: Number.isFinite(unreadRaw) ? (unreadRaw < 0 ? 1 : unreadRaw) : 0,
    archived: Boolean(inner.archived ?? inner.archive ?? row.archived ?? false),
    lastMessage: last
      ? { body: last.body, timestamp: last.timestamp, fromMe: last.fromMe, hasMedia: last.hasMedia, ack: last.ack }
      : null,
  };
}

function normalizeContact(raw: unknown): WaContact | null {
  const row = asRow(raw);
  const rawId = idOf(row.id);
  if (!rawId || !rawId.endsWith('@c.us')) return null;
  const number = chatIdToNumber(rawId).replace(/\D/g, '');
  if (!number) return null;
  const name = str(row.name) || str(row.pushname) || str(row.pushName) || str(row.shortName) || str(row.verifiedName);
  return {
    id: rawId,
    name: name.trim() || `+${number}`,
    number,
    isMyContact: Boolean(row.isMyContact ?? row.isContact ?? false),
    isBusiness: Boolean(row.isBusiness ?? row.verifiedName ?? false),
    isBlocked: Boolean(row.isBlocked ?? false),
    picture: strOrNull(row.profilePictureURL) ?? strOrNull(row.profilePicUrl) ?? strOrNull(row.picture),
  };
}

function participantRole(row: Row): WaParticipantRole {
  const role = str(row.role) || str(row.admin);
  if (role === 'superadmin' || row.isSuperAdmin === true || row.IsSuperAdmin === true) return 'superadmin';
  if (role === 'admin' || row.isAdmin === true || row.IsAdmin === true) return 'admin';
  return 'member';
}

function normalizeParticipants(list: unknown): WaGroupParticipant[] {
  const out: WaGroupParticipant[] = [];
  for (const row of asRows(list)) {
    if (str(row.role) === 'left') continue;
    // Prefer the phone-number id so the UI can show a number instead of a LID.
    const id = str(row.pn) || str(row.PhoneNumber) || idOf(row.id) || idOf(row.JID) || str(row.jid);
    if (id) out.push({ id, role: participantRole(row) });
  }
  return out;
}

function toUnixSeconds(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value > 1e12 ? Math.round(value / 1000) : value;
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return Math.round(parsed / 1000);
  }
  return null;
}

function boolOrNull(...values: unknown[]): boolean | null {
  for (const value of values) if (typeof value === 'boolean') return value;
  return null;
}

function normalizeGroup(raw: unknown): WaGroup | null {
  const row = asRow(raw);
  const meta = asRow(row.groupMetadata);
  const id = idOf(row.id) || idOf(row.JID) || idOf(meta.id);
  if (!id) return null;
  const canSend = boolOrNull(row.membersCanSendMessages);
  return {
    id,
    name: str(row.subject) || str(row.name) || str(row.Name) || str(meta.subject) || id,
    description: str(row.description) || str(row.desc) || str(row.Topic) || str(meta.desc),
    owner: idOf(row.owner) || idOf(row.OwnerJID) || idOf(meta.owner) || null,
    createdAt: toUnixSeconds(row.creation ?? meta.creation ?? row.GroupCreated),
    participants: normalizeParticipants(row.participants ?? row.Participants ?? meta.participants),
    infoAdminsOnly: boolOrNull(row.restrict, row.IsLocked, meta.restrict),
    messagesAdminsOnly: canSend === null ? boolOrNull(row.announce, row.IsAnnounce, meta.announce) : !canSend,
  };
}

function normalizeLabel(raw: unknown): WaLabel | null {
  const row = asRow(raw);
  const id = str(row.id) || (typeof row.id === 'number' ? String(row.id) : '');
  if (!id) return null;
  return { id, name: str(row.name), color: Number(row.color) || 0, colorHex: strOrNull(row.colorHex) };
}

function normalizeChannel(raw: unknown): WaChannel | null {
  const row = asRow(raw);
  const id = idOf(row.id);
  if (!id) return null;
  return {
    id,
    name: str(row.name) || id,
    description: str(row.description),
    role: strOrNull(row.role),
    picture: strOrNull(row.picture) ?? strOrNull(row.preview),
    invite: strOrNull(row.invite),
  };
}

function compact<T>(items: Array<T | null>): T[] {
  return items.filter((item): item is T => item !== null);
}

// -----------------------------------------------------------------------------
// Actions
// -----------------------------------------------------------------------------

type Handler = (ctx: Ctx, p: Params) => Promise<unknown>;

const participantsBody = (ids: string[]) => ({ participants: ids.map((id) => ({ id })) });

const groupPath = (ctx: Ctx, p: Params, suffix = '') => {
  const id = reqChatId(p, 'groupId');
  if (!isGroupId(id)) bad('"groupId" must be a group id.');
  return `/api/${enc(sessionOf(ctx, p))}/groups/${enc(id)}${suffix}`;
};

const chatPath = (ctx: Ctx, p: Params, suffix = '') =>
  `/api/${enc(sessionOf(ctx, p))}/chats/${enc(reqChatId(p))}${suffix}`;

const messagePath = (ctx: Ctx, p: Params, suffix = '') =>
  chatPath(ctx, p, `/messages/${enc(reqStr(p, 'messageId', 300))}${suffix}`);

function buildSend(session: string, chatId: string, raw: unknown): { path: string; body: Row; timeoutMs: number } {
  const message = asRow(raw);
  const replyTo = optStr(message, 'replyTo', 300);
  const base: Row = { session, chatId, ...(replyTo ? { reply_to: replyTo } : {}) };
  const caption = optStr(message, 'caption', 4096);

  switch (message.type) {
    case 'text': {
      const linkPreview = optBool(message, 'linkPreview');
      return {
        path: '/api/sendText',
        body: { ...base, text: reqStr(message, 'text', 65_000), ...(linkPreview === undefined ? {} : { linkPreview }) },
        timeoutMs: 20_000,
      };
    }
    case 'image':
      return { path: '/api/sendImage', body: { ...base, file: reqFile(message), ...(caption ? { caption } : {}) }, timeoutMs: 60_000 };
    case 'file':
      return { path: '/api/sendFile', body: { ...base, file: reqFile(message), ...(caption ? { caption } : {}) }, timeoutMs: 60_000 };
    case 'video':
      return {
        path: '/api/sendVideo',
        body: { ...base, file: reqFile(message), ...(caption ? { caption } : {}), convert: true },
        timeoutMs: 90_000,
      };
    case 'voice':
      return { path: '/api/sendVoice', body: { ...base, file: reqFile(message), convert: true }, timeoutMs: 60_000 };
    case 'location': {
      const latitude = Number(message.latitude);
      const longitude = Number(message.longitude);
      if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) bad('Latitude must be between -90 and 90.');
      if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) bad('Longitude must be between -180 and 180.');
      const title = optStr(message, 'title', 200);
      return { path: '/api/sendLocation', body: { ...base, latitude, longitude, ...(title ? { title } : {}) }, timeoutMs: 20_000 };
    }
    case 'contact': {
      const contacts = asRows(message.contacts)
        .map((contact) => ({ name: str(contact.name).trim(), phone: str(contact.phone).replace(/[^\d+]/g, '') }))
        .filter((contact) => contact.name && contact.phone);
      if (contacts.length === 0) bad('Add at least one contact with a name and phone number.');
      return {
        path: '/api/sendContactVcard',
        body: {
          ...base,
          contacts: contacts.map((contact) => ({
            vcard: ['BEGIN:VCARD', 'VERSION:3.0', `FN:${contact.name.replace(/[\r\n]/g, ' ')}`, `TEL;TYPE=CELL:${contact.phone}`, 'END:VCARD'].join('\n'),
          })),
        },
        timeoutMs: 20_000,
      };
    }
    case 'poll': {
      const options = Array.isArray(message.options)
        ? message.options.map((option) => (typeof option === 'string' ? option.trim() : '')).filter(Boolean)
        : [];
      if (options.length < 2 || options.length > 12) bad('A poll needs between 2 and 12 options.');
      return {
        path: '/api/sendPoll',
        body: { ...base, poll: { name: reqStr(message, 'name', 255), options, multipleAnswers: Boolean(message.multipleAnswers) } },
        timeoutMs: 20_000,
      };
    }
    default:
      bad('Unknown message type.');
  }
}

async function loadSessions(ctx: Ctx): Promise<WaSessionsOverview> {
  const data = await call(ctx, 'GET', '/api/sessions?all=true');
  const primary = ctx.settings.activeSession;
  const sessions = compact(asRows(data).map((row) => normalizeSession(row, primary)));
  sessions.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.name.localeCompare(b.name));
  return { sessions, primarySession: primary };
}

const sessionCommand =
  (command: 'start' | 'stop' | 'restart' | 'logout'): Handler =>
  async (ctx, p) => {
    await call(ctx, 'POST', `/api/sessions/${enc(sessionOf(ctx, p))}/${command}`, {}, 45_000);
    return loadSessions(ctx);
  };

/** True when the path could climb out of its prefix once the URL is normalized. */
function hasDotSegment(path: string): boolean {
  return path.includes('..') || /%2e/i.test(path) || path.includes('\\');
}

const RAW_PATH = /^\/(?:api\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/?]*|ping|health)$/;
const RAW_BLOCKED = /^\/api\/(keys|server\/debug)(\/|$|\?)/i;

const actions: Record<string, Handler> = {
  // --- Server ---------------------------------------------------------------
  'server.info': async (ctx): Promise<WaServerInfo> => {
    const empty: WaServerInfo = {
      configured: Boolean(normalizeBase(ctx.settings.sendApiUrl)),
      reachable: false,
      version: null,
      engine: null,
      tier: null,
      browser: null,
      startedAt: null,
      error: null,
    };
    if (!empty.configured) return { ...empty, error: 'WhatsApp API URL is not configured.' };
    try {
      const [version, status] = await Promise.all([
        call(ctx, 'GET', '/api/server/version', undefined, 8_000).catch(() => call(ctx, 'GET', '/api/version', undefined, 8_000)),
        call(ctx, 'GET', '/api/server/status', undefined, 8_000).catch(() => null),
      ]);
      const v = asRow(version);
      const started = Number(asRow(status).startTimestamp);
      return {
        ...empty,
        reachable: true,
        version: strOrNull(v.version),
        engine: strOrNull(v.engine),
        tier: strOrNull(v.tier),
        browser: strOrNull(v.browser),
        startedAt: Number.isFinite(started) && started > 0 ? new Date(started).toISOString() : null,
      };
    } catch (error) {
      return { ...empty, error: error instanceof Error ? error.message : 'Could not reach the WAHA server.' };
    }
  },

  // --- Sessions -------------------------------------------------------------
  'sessions.list': (ctx) => loadSessions(ctx),
  'sessions.get': async (ctx, p) => {
    const name = sessionOf(ctx, p);
    const session = normalizeSession(await call(ctx, 'GET', `/api/sessions/${enc(name)}`), ctx.settings.activeSession);
    if (!session) throw new WahaError(404, 'Session not found.');
    return session;
  },
  'sessions.create': async (ctx, p) => {
    const name = reqStr(p, 'name', 80);
    if (!/^[a-z0-9_-]{1,80}$/.test(name)) bad('Use lowercase letters, digits, "-" or "_" for the session name.');
    const config = p.config && typeof p.config === 'object' ? p.config : undefined;
    await call(ctx, 'POST', '/api/sessions', { name, start: optBool(p, 'start') ?? true, ...(config ? { config } : {}) }, 45_000);
    return loadSessions(ctx);
  },
  'sessions.updateConfig': async (ctx, p) => {
    const name = sessionOf(ctx, p);
    if (!p.config || typeof p.config !== 'object' || Array.isArray(p.config)) bad('"config" must be an object.');
    await call(ctx, 'PUT', `/api/sessions/${enc(name)}`, { config: p.config }, 45_000);
    return loadSessions(ctx);
  },
  'sessions.start': sessionCommand('start'),
  'sessions.stop': sessionCommand('stop'),
  'sessions.restart': sessionCommand('restart'),
  'sessions.logout': sessionCommand('logout'),
  'sessions.delete': async (ctx, p) => {
    await call(ctx, 'DELETE', `/api/sessions/${enc(sessionOf(ctx, p))}`, undefined, 45_000);
    return loadSessions(ctx);
  },
  'sessions.setPrimary': async (ctx, p) => {
    const name = sessionOf(ctx, p);
    // Stored settings are read back lower-cased, so only such names can be primary.
    if (!/^[a-z0-9_-]{1,80}$/.test(name)) bad('Only sessions with a lowercase name can be the primary sender.');
    await upsertAdminSettings({
      key: 'whatsapp',
      value: { ...ctx.settings, activeSession: name },
      updatedByUserId: ctx.adminId,
    });
    return loadSessions({ ...ctx, settings: { ...ctx.settings, activeSession: name } });
  },
  'sessions.qr': async (ctx, p) => {
    const name = enc(sessionOf(ctx, p));
    try {
      const raw = asRow(await call(ctx, 'GET', `/api/${name}/auth/qr?format=raw`, undefined, 15_000));
      if (typeof raw.value === 'string' && raw.value) {
        return { dataUrl: await QRCode.toDataURL(raw.value, { width: 560, margin: 2, errorCorrectionLevel: 'M' }) };
      }
    } catch (error) {
      // 4xx other than 404 means "not waiting for a scan" — report it as is.
      if (error instanceof WahaError && error.status !== 404 && error.status < 500) throw error;
    }
    return { dataUrl: await callImage(ctx, `/api/${name}/auth/qr?format=image`) };
  },
  'sessions.requestCode': async (ctx, p) => {
    const phoneNumber = reqStr(p, 'phoneNumber', 32).replace(/\D/g, '');
    if (phoneNumber.length < 8) bad('Enter the full phone number with country code.');
    const data = asRow(await call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/auth/request-code`, { phoneNumber }, 30_000));
    return { code: str(data.code) };
  },
  'sessions.screenshot': async (ctx, p) => ({
    dataUrl: await callImage(ctx, `/api/screenshot?session=${enc(sessionOf(ctx, p))}`),
  }),

  // --- Profile --------------------------------------------------------------
  'profile.get': async (ctx, p) => {
    const row = asRow(await call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/profile`));
    const id = idOf(row.id);
    let about: string | null = null;
    if (id) {
      const aboutRow = await call(ctx, 'GET', `/api/contacts/about?contactId=${enc(id)}&session=${enc(sessionOf(ctx, p))}`, undefined, 8_000).catch(() => null);
      about = strOrNull(asRow(aboutRow).about);
    }
    return { id, name: str(row.name), picture: strOrNull(row.picture), about };
  },
  'profile.setName': (ctx, p) =>
    call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/profile/name`, { name: reqStr(p, 'name', 25) }),
  'profile.setStatus': (ctx, p) =>
    call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/profile/status`, { status: optStr(p, 'status', 139) ?? '' }),
  'profile.setPicture': (ctx, p) =>
    call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/profile/picture`, { file: reqFile(p) }, 45_000),
  'profile.deletePicture': (ctx, p) => call(ctx, 'DELETE', `/api/${enc(sessionOf(ctx, p))}/profile/picture`),

  // --- Chats ----------------------------------------------------------------
  'chats.list': async (ctx, p): Promise<WaChat[]> => {
    const session = enc(sessionOf(ctx, p));
    const limit = optInt(p, 'limit', 1, 500, 100);
    const offset = optInt(p, 'offset', 0, 100_000, 0);
    const data = await call(ctx, 'GET', `/api/${session}/chats/overview?limit=${limit}&offset=${offset}`, undefined, 45_000);
    return compact(asRows(data).map(normalizeChat));
  },
  'chats.messages': async (ctx, p): Promise<WaMessage[]> => {
    const chatId = reqChatId(p);
    const limit = optInt(p, 'limit', 1, 200, 50);
    const offset = optInt(p, 'offset', 0, 100_000, 0);
    const data = await call(
      ctx,
      'GET',
      `/api/${enc(sessionOf(ctx, p))}/chats/${enc(chatId)}/messages?limit=${limit}&offset=${offset}&downloadMedia=${optBool(p, 'downloadMedia') === false ? 'false' : 'true'}&sortBy=timestamp&sortOrder=desc`,
      undefined,
      45_000
    );
    const messages = compact(asRows(data).map((row) => normalizeMessage(row, chatId)));
    return messages.sort((a, b) => a.timestamp - b.timestamp);
  },
  'chats.markRead': async (ctx, p) => {
    try {
      return await call(ctx, 'POST', chatPath(ctx, p, '/messages/read'), {});
    } catch (error) {
      if (!(error instanceof WahaError) || (error.status !== 404 && error.status !== 501)) throw error;
      return call(ctx, 'POST', '/api/sendSeen', { session: sessionOf(ctx, p), chatId: reqChatId(p) });
    }
  },
  'chats.markUnread': (ctx, p) => call(ctx, 'POST', chatPath(ctx, p, '/unread'), {}),
  'chats.archive': (ctx, p) => call(ctx, 'POST', chatPath(ctx, p, '/archive'), {}),
  'chats.unarchive': (ctx, p) => call(ctx, 'POST', chatPath(ctx, p, '/unarchive'), {}),
  'chats.clear': (ctx, p) => call(ctx, 'DELETE', chatPath(ctx, p, '/messages')),
  'chats.delete': (ctx, p) => call(ctx, 'DELETE', chatPath(ctx, p)),
  'chats.picture': async (ctx, p) => {
    const row = asRow(await call(ctx, 'GET', chatPath(ctx, p, '/picture'), undefined, 10_000));
    return { url: strOrNull(row.url) };
  },

  // --- Messages -------------------------------------------------------------
  'messages.send': async (ctx, p) => {
    const chatId = reqChatId(p);
    const request = buildSend(sessionOf(ctx, p), chatId, p.message);
    const sent = await call(ctx, 'POST', request.path, request.body, request.timeoutMs);
    return { message: normalizeMessage(sent, chatId) };
  },
  'messages.react': (ctx, p) =>
    call(ctx, 'PUT', '/api/reaction', {
      session: sessionOf(ctx, p),
      messageId: reqStr(p, 'messageId', 300),
      reaction: optStr(p, 'reaction', 16) ?? '',
    }),
  'messages.star': (ctx, p) =>
    call(ctx, 'PUT', '/api/star', {
      session: sessionOf(ctx, p),
      chatId: reqChatId(p),
      messageId: reqStr(p, 'messageId', 300),
      star: optBool(p, 'star') ?? true,
    }),
  'messages.forward': (ctx, p) =>
    call(ctx, 'POST', '/api/forwardMessage', {
      session: sessionOf(ctx, p),
      chatId: reqChatId(p, 'toChatId'),
      messageId: reqStr(p, 'messageId', 300),
    }),
  'messages.edit': (ctx, p) => call(ctx, 'PUT', messagePath(ctx, p), { text: reqStr(p, 'text', 65_000) }),
  'messages.delete': (ctx, p) => call(ctx, 'DELETE', messagePath(ctx, p)),
  'messages.pin': (ctx, p) =>
    call(ctx, 'POST', messagePath(ctx, p, '/pin'), { duration: optInt(p, 'duration', 60, 2_592_000, 604_800) }),
  'messages.unpin': (ctx, p) => call(ctx, 'POST', messagePath(ctx, p, '/unpin'), {}),

  // --- Presence -------------------------------------------------------------
  'presence.typing': (ctx, p) =>
    call(ctx, 'POST', optBool(p, 'on') === false ? '/api/stopTyping' : '/api/startTyping', {
      session: sessionOf(ctx, p),
      chatId: reqChatId(p),
    }, 6_000),
  'presence.set': (ctx, p) => {
    const presence = reqStr(p, 'presence', 16);
    if (presence !== 'online' && presence !== 'offline') bad('Presence must be "online" or "offline".');
    return call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/presence`, { presence });
  },
  'presence.get': (ctx, p) =>
    call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/presence/${enc(reqChatId(p))}`, undefined, 10_000),

  // --- Contacts -------------------------------------------------------------
  'contacts.list': async (ctx, p): Promise<WaContact[]> => {
    const data = await call(ctx, 'GET', `/api/contacts/all?session=${enc(sessionOf(ctx, p))}`, undefined, 60_000);
    const contacts = compact(asRows(data).map(normalizeContact));
    return contacts.sort((a, b) => a.name.localeCompare(b.name));
  },
  'contacts.details': async (ctx, p): Promise<WaContactDetails> => {
    const session = enc(sessionOf(ctx, p));
    const contactId = reqChatId(p, 'contactId');
    const query = `contactId=${enc(contactId)}&session=${session}`;
    const [info, about, picture] = await Promise.all([
      call(ctx, 'GET', `/api/contacts?${query}`, undefined, 10_000).catch(() => null),
      call(ctx, 'GET', `/api/contacts/about?${query}`, undefined, 10_000).catch(() => null),
      call(ctx, 'GET', `/api/contacts/profile-picture?${query}`, undefined, 10_000).catch(() => null),
    ]);
    const number = chatIdToNumber(contactId);
    const base: WaContact = normalizeContact({ ...asRow(info), id: contactId }) ?? {
      id: contactId,
      name: `+${number}`,
      number,
      isMyContact: false,
      isBusiness: false,
      isBlocked: false,
      picture: null,
    };
    const pictureRow = asRow(picture);
    return {
      ...base,
      picture: strOrNull(pictureRow.profilePictureURL) ?? strOrNull(pictureRow.url) ?? base.picture,
      about: strOrNull(asRow(about).about),
    };
  },
  'contacts.check': async (ctx, p) => {
    const chatId = phoneToChatId(reqStr(p, 'phone', 32));
    if (!chatId) bad('Enter a valid phone number with country code.');
    const phone = chatIdToNumber(chatId);
    const row = asRow(
      await call(ctx, 'GET', `/api/contacts/check-exists?phone=${enc(phone)}&session=${enc(sessionOf(ctx, p))}`, undefined, 15_000)
    );
    return { phone, numberExists: Boolean(row.numberExists), chatId: strOrNull(row.chatId) ?? chatId };
  },
  'contacts.save': (ctx, p) =>
    call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/contacts/${enc(reqChatId(p, 'contactId'))}`, {
      firstName: reqStr(p, 'firstName', 80),
      lastName: optStr(p, 'lastName', 80) ?? '',
    }),
  'contacts.block': (ctx, p) =>
    call(ctx, 'POST', '/api/contacts/block', { contactId: reqChatId(p, 'contactId'), session: sessionOf(ctx, p) }),
  'contacts.unblock': (ctx, p) =>
    call(ctx, 'POST', '/api/contacts/unblock', { contactId: reqChatId(p, 'contactId'), session: sessionOf(ctx, p) }),

  // --- Groups ---------------------------------------------------------------
  'groups.list': async (ctx, p): Promise<WaGroup[]> => {
    const data = await call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/groups`, undefined, 60_000);
    const groups = compact(asRows(data).map(normalizeGroup));
    return groups.sort((a, b) => a.name.localeCompare(b.name));
  },
  'groups.get': async (ctx, p): Promise<WaGroup> => {
    const group = normalizeGroup(await call(ctx, 'GET', groupPath(ctx, p), undefined, 30_000));
    if (!group) throw new WahaError(404, 'Group not found.');
    return group;
  },
  'groups.create': async (ctx, p) => {
    const created = await call(
      ctx,
      'POST',
      `/api/${enc(sessionOf(ctx, p))}/groups`,
      { name: reqStr(p, 'name', 100), ...participantsBody(reqChatIds(p, 'participants')) },
      45_000
    );
    return { group: normalizeGroup(created) };
  },
  'groups.refresh': (ctx, p) => call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/groups/refresh`, {}, 60_000),
  'groups.join': (ctx, p) => {
    const code = reqStr(p, 'code', 300).replace(/^https?:\/\/chat\.whatsapp\.com\//i, '').split(/[?#]/)[0];
    return call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/groups/join`, { code }, 30_000);
  },
  'groups.leave': (ctx, p) => call(ctx, 'POST', groupPath(ctx, p, '/leave'), {}),
  'groups.delete': (ctx, p) => call(ctx, 'DELETE', groupPath(ctx, p)),
  'groups.setSubject': (ctx, p) => call(ctx, 'PUT', groupPath(ctx, p, '/subject'), { subject: reqStr(p, 'subject', 100) }),
  'groups.setDescription': (ctx, p) =>
    call(ctx, 'PUT', groupPath(ctx, p, '/description'), { description: optStr(p, 'description', 2048) ?? '' }),
  'groups.setSecurity': async (ctx, p) => {
    const info = optBool(p, 'infoAdminsOnly');
    const messages = optBool(p, 'messagesAdminsOnly');
    if (info !== undefined) await call(ctx, 'PUT', groupPath(ctx, p, '/settings/security/info-admin-only'), { adminsOnly: info });
    if (messages !== undefined) await call(ctx, 'PUT', groupPath(ctx, p, '/settings/security/messages-admin-only'), { adminsOnly: messages });
    return { ok: true };
  },
  'groups.inviteCode': async (ctx, p) => {
    const data = await call(ctx, 'GET', groupPath(ctx, p, '/invite-code'));
    const code = typeof data === 'string' ? data.replace(/^"|"$/g, '') : str(asRow(data).code) || str(asRow(data).inviteCode);
    return { code, link: code ? (code.startsWith('http') ? code : `https://chat.whatsapp.com/${code}`) : '' };
  },
  'groups.revokeInvite': (ctx, p) => call(ctx, 'POST', groupPath(ctx, p, '/invite-code/revoke'), {}),
  'groups.addParticipants': (ctx, p) =>
    call(ctx, 'POST', groupPath(ctx, p, '/participants/add'), participantsBody(reqChatIds(p, 'participants')), 30_000),
  'groups.removeParticipants': (ctx, p) =>
    call(ctx, 'POST', groupPath(ctx, p, '/participants/remove'), participantsBody(reqChatIds(p, 'participants')), 30_000),
  'groups.promote': (ctx, p) =>
    call(ctx, 'POST', groupPath(ctx, p, '/admin/promote'), participantsBody(reqChatIds(p, 'participants'))),
  'groups.demote': (ctx, p) =>
    call(ctx, 'POST', groupPath(ctx, p, '/admin/demote'), participantsBody(reqChatIds(p, 'participants'))),

  // --- Labels (WhatsApp Business) --------------------------------------------
  'labels.list': async (ctx, p): Promise<WaLabel[]> =>
    compact(asRows(await call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/labels`)).map(normalizeLabel)),
  'labels.create': (ctx, p) =>
    call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/labels`, { name: reqStr(p, 'name', 100), color: optInt(p, 'color', 0, 19, 0) }),
  'labels.update': (ctx, p) =>
    call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/labels/${enc(reqStr(p, 'labelId', 64))}`, {
      name: reqStr(p, 'name', 100),
      color: optInt(p, 'color', 0, 19, 0),
    }),
  'labels.delete': (ctx, p) =>
    call(ctx, 'DELETE', `/api/${enc(sessionOf(ctx, p))}/labels/${enc(reqStr(p, 'labelId', 64))}`),
  'labels.forChat': async (ctx, p): Promise<WaLabel[]> =>
    compact(asRows(await call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/labels/chats/${enc(reqChatId(p))}`)).map(normalizeLabel)),
  'labels.setForChat': (ctx, p) => {
    const ids = Array.isArray(p.labelIds) ? p.labelIds.filter((id) => typeof id === 'string' && id).slice(0, 50) : [];
    return call(ctx, 'PUT', `/api/${enc(sessionOf(ctx, p))}/labels/chats/${enc(reqChatId(p))}`, {
      labels: ids.map((id) => ({ id })),
    });
  },

  // --- Status (stories) -------------------------------------------------------
  'status.sendText': (ctx, p) => {
    const backgroundColor = optStr(p, 'backgroundColor', 9) ?? '#128C7E';
    if (!/^#[0-9a-fA-F]{6}$/.test(backgroundColor)) bad('Background colour must look like #128C7E.');
    return call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/status/text`, {
      text: reqStr(p, 'text', 700),
      backgroundColor,
      font: optInt(p, 'font', 0, 5, 0),
    }, 30_000);
  },
  'status.sendMedia': (ctx, p) => {
    const kind = reqStr(p, 'kind', 8);
    if (kind !== 'image' && kind !== 'video' && kind !== 'voice') bad('Status media must be an image, video or voice note.');
    const caption = optStr(p, 'caption', 700);
    return call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/status/${kind}`, {
      file: reqFile(p),
      ...(caption && kind !== 'voice' ? { caption } : {}),
      ...(kind === 'image' ? {} : { convert: true }),
    }, 90_000);
  },

  // --- Channels ---------------------------------------------------------------
  'channels.list': async (ctx, p): Promise<WaChannel[]> =>
    compact(asRows(await call(ctx, 'GET', `/api/${enc(sessionOf(ctx, p))}/channels`, undefined, 30_000)).map(normalizeChannel)),
  'channels.create': (ctx, p) => {
    const description = optStr(p, 'description', 2048);
    return call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/channels`, {
      name: reqStr(p, 'name', 100),
      ...(description ? { description } : {}),
    }, 30_000);
  },
  'channels.delete': (ctx, p) =>
    call(ctx, 'DELETE', `/api/${enc(sessionOf(ctx, p))}/channels/${enc(reqStr(p, 'channelId', 120))}`),
  'channels.unfollow': (ctx, p) =>
    call(ctx, 'POST', `/api/${enc(sessionOf(ctx, p))}/channels/${enc(reqStr(p, 'channelId', 120))}/unfollow`, {}),

  // --- Raw console ------------------------------------------------------------
  raw: async (ctx, p): Promise<WaRawResponse> => {
    const method = reqStr(p, 'method', 6).toUpperCase() as Method;
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) bad('Method must be GET, POST, PUT or DELETE.');
    const template = reqStr(p, 'path', 2000);
    const path = template.includes('{session}') ? template.replaceAll('{session}', enc(sessionOf(ctx, p))) : template;
    if (!RAW_PATH.test(path) || hasDotSegment(path) || path.includes('//')) bad('Path must be a WAHA path such as /api/sessions.');
    if (RAW_BLOCKED.test(path)) bad('This path is not available from the console.');
    requireBase(ctx);
    const hasBody = method !== 'GET' && p.body !== undefined && p.body !== null;
    try {
      const result = await wahaRequest(ctx.settings, path, {
        method,
        timeoutMs: 45_000,
        ...(hasBody ? { body: JSON.stringify(p.body) } : {}),
      });
      return { status: result.status, ok: result.ok, data: result.data, text: result.data === null ? result.text.slice(0, 20_000) : '' };
    } catch {
      throw new WahaError(502, 'Could not reach the WAHA server.');
    }
  },
};

export function isWahaAction(action: string): boolean {
  return Object.prototype.hasOwnProperty.call(actions, action);
}

export async function runWahaAction(action: string, params: Params, adminId: string): Promise<unknown> {
  if (!isWahaAction(action)) throw new WahaError(400, 'Unknown action.');
  const settings = await readWahaSettings();
  return actions[action]({ settings, adminId }, params);
}

const MEDIA_PATH = /^\/api\/files\/[A-Za-z0-9\-._~%@/]+(\?[A-Za-z0-9\-._~%=&]*)?$/;

/** Opens a WAHA-stored media file. `path` is the `/api/files/...` path WAHA reported. */
export async function fetchWahaMedia(path: string): Promise<Response> {
  if (!MEDIA_PATH.test(path) || hasDotSegment(path) || path.includes('//')) {
    throw new WahaError(400, 'Invalid media path.');
  }
  const settings = await readWahaSettings();
  const base = requireBase({ settings });
  try {
    return await fetch(`${base}${path}`, {
      method: 'GET',
      headers: { ...buildWahaHeaders(settings.apiCode), Accept: '*/*' },
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new WahaError(502, 'Could not reach the WAHA server.');
  }
}
