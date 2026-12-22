import 'server-only';

import {
  defaultWhatsAppAdminSettings,
  getAdminSettingsByKey,
  type WhatsAppAdminSettings,
} from '@/lib/db/adminSettings';

export type WhatsAppSessionStatus =
  | 'not_initialized'
  | 'initializing'
  | 'qr'
  | 'authenticated'
  | 'ready'
  | 'disconnected'
  | 'auth_failure'
  | 'error';

type WhatsAppSendDiagnostics = {
  sessionId: string;
  status: WhatsAppSessionStatus;
  hasClient: boolean;
  hasWid: boolean;
  updatedAt: string;
  attempts?: number;
};

type WhatsAppSendResult = {
  ok: boolean;
  status: number;
  body: string;
  diagnostics?: WhatsAppSendDiagnostics;
};

type ExternalSession = {
  sessionId: string;
  status: WhatsAppSessionStatus;
  qrCodeDataUrl: string | null;
  previewType: 'qr' | 'screenshot' | null;
  lastError: string | null;
  updatedAt: string;
};

function sanitizeSessionId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 80);
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function toStatus(input: unknown): WhatsAppSessionStatus {
  const value = typeof input === 'string' ? input.trim().toLowerCase() : '';

  if (!value) return 'not_initialized';
  if (value.includes('qr') || value.includes('scan')) return 'qr';
  if (value.includes('ready') || value.includes('connected') || value.includes('working')) return 'ready';
  if (value.includes('auth') && value.includes('fail')) return 'auth_failure';
  if (value.includes('auth')) return 'authenticated';
  if (value.includes('init') || value.includes('start') || value.includes('boot')) return 'initializing';
  if (value.includes('disconnect') || value.includes('stop')) return 'disconnected';
  if (value.includes('error') || value.includes('fail')) return 'error';
  return 'not_initialized';
}

function toQrDataUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (raw.startsWith('data:image/')) return raw;
  return /^[-A-Za-z0-9+/=]+$/.test(raw) ? `data:image/png;base64,${raw}` : null;
}

function toIsoDate(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

async function readWhatsAppSettings(): Promise<WhatsAppAdminSettings> {
  const saved = await getAdminSettingsByKey<WhatsAppAdminSettings>('whatsapp');
  return {
    sendApiUrl: (saved?.sendApiUrl ?? defaultWhatsAppAdminSettings.sendApiUrl).trim(),
    activeSession: sanitizeSessionId(saved?.activeSession ?? defaultWhatsAppAdminSettings.activeSession),
    apiCode: (saved?.apiCode ?? defaultWhatsAppAdminSettings.apiCode).trim(),
  };
}

function buildHeaders(apiCode: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  if (apiCode) {
    headers.Authorization = `Bearer ${apiCode}`;
    headers['X-Api-Key'] = apiCode;
  }

  return headers;
}

async function requestJson(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: unknown; text: string }> {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
    text,
  };
}

function parseSessionDetails(sessionId: string, data: unknown): ExternalSession {
  const nowIso = new Date().toISOString();
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};

  return {
    sessionId,
    status: toStatus(row.status ?? row.state),
    qrCodeDataUrl: toQrDataUrl(
      row.qr ?? row.qrcode ?? row.qrCode ?? row.qr_code ?? row.qrCodeDataUrl
    ),
    previewType: toQrDataUrl(
      row.qr ?? row.qrcode ?? row.qrCode ?? row.qr_code ?? row.qrCodeDataUrl
    )
      ? 'qr'
      : null,
    lastError:
      typeof row.lastError === 'string'
        ? row.lastError
        : typeof row.error === 'string'
          ? row.error
          : typeof row.reason === 'string'
            ? row.reason
            : null,
    updatedAt: toIsoDate(row.updatedAt ?? row.updated_at ?? row.lastSeen ?? nowIso),
  };
}

function wahaUrl(base: string, path: string): string {
  const normalizedBase = normalizeBaseUrl(base);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

async function fetchWahaSessionDetails(
  settings: WhatsAppAdminSettings,
  sessionId: string,
): Promise<ExternalSession> {
  const base = normalizeBaseUrl(settings.sendApiUrl);
  const result = await requestJson(
    wahaUrl(base, `/api/sessions/${encodeURIComponent(sessionId)}`),
    {
      method: 'GET',
      headers: buildHeaders(settings.apiCode),
    }
  );

  if (!result.ok) {
    throw new Error(`Failed to load WAHA session details (${result.status})`);
  }

  return parseSessionDetails(sessionId, result.data);
}

function phoneToChatId(phone: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (digits.length === 8) {
    digits = `968${digits}`;
  }

  if (digits.length < 8) return null;
  return `${digits}@c.us`;
}

export async function restartWhatsAppSession(rawId: string): Promise<void> {
  const sessionId = sanitizeSessionId(rawId);
  if (!sessionId) throw new Error('Invalid session ID.');

  const settings = await readWhatsAppSettings();
  const base = normalizeBaseUrl(settings.sendApiUrl);
  if (!base) throw new Error('WhatsApp API URL is not configured.');

  const result = await requestJson(
    wahaUrl(base, `/api/sessions/${encodeURIComponent(sessionId)}/restart`),
    {
      method: 'POST',
      headers: buildHeaders(settings.apiCode),
      body: JSON.stringify({}),
    }
  );

  if (!result.ok) {
    throw new Error((result.text || `Failed to restart WAHA session (${result.status})`).slice(0, 300));
  }
}

/**
 * Sends a WhatsApp text via the managed WAHA session.
 *
 * Fast-path: a single POST to `/api/sendText` with the canonical payload
 * WAHA documents. No preflight is performed — the session status is only
 * probed when the send fails with an ambiguous 4xx/5xx, at which point we
 * attempt one auto-restart + retry.
 */
export async function sendWhatsAppTextViaManagedSession(input: {
  phoneNumber: string;
  text: string;
  sessionId?: string;
}): Promise<WhatsAppSendResult> {
  const text = input.text.trim();
  if (!text) {
    return { ok: false, status: 400, body: 'Message text is required.' };
  }

  const chatId = phoneToChatId(input.phoneNumber);
  if (!chatId) {
    return { ok: false, status: 400, body: 'Invalid phone number.' };
  }

  const settings = await readWhatsAppSettings();
  const activeSession = sanitizeSessionId(input.sessionId ?? settings.activeSession);
  if (!activeSession) {
    return { ok: false, status: 400, body: 'No active WhatsApp session configured.' };
  }

  const base = normalizeBaseUrl(settings.sendApiUrl).replace(
    /\/(api\/)?(send[A-Za-z]+|messages\/[A-Za-z]+)$/i,
    ''
  );
  if (!base) {
    return { ok: false, status: 400, body: 'WhatsApp send API URL is not configured.' };
  }

  const url = `${base}/api/sendText`;
  const payload = JSON.stringify({ session: activeSession, chatId, text });

  const attempt = async (): Promise<{
    ok: boolean;
    status: number;
    text: string;
  }> => {
    const response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(settings.apiCode),
      body: payload,
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    const responseText = await response.text();
    return { ok: response.ok, status: response.status, text: responseText };
  };

  // First attempt.
  let result = await attempt().catch((error) => ({
    ok: false,
    status: 0,
    text: error instanceof Error ? error.message : 'Network error',
  }));

  if (result.ok) {
    return {
      ok: true,
      status: 200,
      body: 'Message sent.',
      diagnostics: {
        sessionId: activeSession,
        status: 'ready',
        hasClient: false,
        hasWid: false,
        updatedAt: new Date().toISOString(),
        attempts: 1,
      },
    };
  }

  // 422 from WAHA means "session is not WORKING" or validation. 5xx/0 are
  // transient. For 4xx other than 422 the request is most likely bad input
  // (e.g. invalid chatId) — do not restart.
  const recoverable =
    result.status === 0 ||
    result.status === 408 ||
    result.status === 409 ||
    result.status === 422 ||
    result.status === 429 ||
    result.status >= 500;

  if (!recoverable) {
    return {
      ok: false,
      status: result.status || 502,
      body: (result.text || 'Failed to send WhatsApp message.').slice(0, 500),
      diagnostics: {
        sessionId: activeSession,
        status: 'error',
        hasClient: false,
        hasWid: false,
        updatedAt: new Date().toISOString(),
        attempts: 1,
      },
    };
  }

  // Lazy preflight: check session status and, if recoverable, restart + poll
  // briefly before retrying the send once.
  const preflight = await fetchWahaSessionDetails(settings, activeSession).catch(() => null);
  const upperStatus = String(preflight?.status || '').toUpperCase();
  const needsRestart =
    !preflight ||
    ['STOPPED', 'FAILED', 'STARTING', 'ERROR', 'DISCONNECTED'].some((state) => upperStatus.includes(state));

  if (needsRestart) {
    try {
      await restartWhatsAppSession(activeSession);
      for (let i = 0; i < 6; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const recheck = await fetchWahaSessionDetails(settings, activeSession).catch(() => null);
        if (recheck && (recheck.status === 'ready' || recheck.status === 'authenticated')) {
          break;
        }
      }
    } catch (restartError) {
      console.warn('[whatsapp] auto-restart failed:', restartError);
    }
  }

  result = await attempt().catch((error) => ({
    ok: false,
    status: 0,
    text: error instanceof Error ? error.message : 'Network error',
  }));

  if (result.ok) {
    return {
      ok: true,
      status: 200,
      body: 'Message sent.',
      diagnostics: {
        sessionId: activeSession,
        status: 'ready',
        hasClient: false,
        hasWid: false,
        updatedAt: new Date().toISOString(),
        attempts: 2,
      },
    };
  }

  return {
    ok: false,
    status: result.status || 502,
    body: (result.text || 'Failed to send WhatsApp message.').slice(0, 500),
    diagnostics: {
      sessionId: activeSession,
      status: 'error',
      hasClient: false,
      hasWid: false,
      updatedAt: new Date().toISOString(),
      attempts: 2,
    },
  };
}

/**
 * Sends a document/file to a WhatsApp chat via the managed WAHA session.
 */
export async function sendWhatsAppFileViaManagedSession(input: {
  phoneNumber: string;
  data: string; // base64-encoded file content
  filename: string;
  mimetype: string;
  caption?: string;
  sessionId?: string;
}): Promise<WhatsAppSendResult> {
  const chatId = phoneToChatId(input.phoneNumber);
  if (!chatId) {
    return { ok: false, status: 400, body: 'Invalid phone number.' };
  }

  if (!input.data) {
    return { ok: false, status: 400, body: 'File content is required.' };
  }

  const settings = await readWhatsAppSettings();
  const activeSession = sanitizeSessionId(input.sessionId ?? settings.activeSession);
  if (!activeSession) {
    return { ok: false, status: 400, body: 'No active WhatsApp session configured.' };
  }

  const base = normalizeBaseUrl(settings.sendApiUrl).replace(
    /\/(api\/)?(send[A-Za-z]+|messages\/[A-Za-z]+)$/i,
    ''
  );
  if (!base) {
    return { ok: false, status: 400, body: 'WhatsApp send API URL is not configured.' };
  }

  const url = `${base}/api/sendFile`;
  const payload = JSON.stringify({
    session: activeSession,
    chatId,
    file: { mimetype: input.mimetype, filename: input.filename, data: input.data },
    caption: input.caption ?? '',
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(settings.apiCode),
      body: payload,
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    const responseText = await response.text();
    if (response.ok) {
      return {
        ok: true,
        status: 200,
        body: 'File sent.',
        diagnostics: { sessionId: activeSession, status: 'ready', hasClient: false, hasWid: false, updatedAt: new Date().toISOString(), attempts: 1 },
      };
    }
    return { ok: false, status: response.status || 502, body: (responseText || 'Failed to send WhatsApp file.').slice(0, 500) };
  } catch (error) {
    return { ok: false, status: 0, body: (error instanceof Error ? error.message : 'Network error').slice(0, 500) };
  }
}
