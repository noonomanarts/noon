'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@/lib/locale';
import type { WaSession, WaSessionsOverview } from '@/lib/whatsapp/adminTypes';

const SESSION_STORAGE_KEY = 'noon_wa_session';
const SESSIONS_POLL_MS = 8_000;

/** The server answers in English; these are the messages staff see most. */
const ERRORS_AR: Record<string, string> = {
  'WAHA rejected the API key. Check the WhatsApp API settings.': 'خادم واتساب رفض مفتاح الربط. راجع إعدادات واتساب.',
  'WAHA did not answer in time.': 'خادم واتساب لم يرد في الوقت المحدد. حاول مرة أخرى.',
  'Could not reach the WAHA server.': 'تعذّر الاتصال بخادم واتساب.',
  'Network error. Check your connection and try again.': 'لا يوجد اتصال. تحقق من الإنترنت وحاول مرة أخرى.',
  'Something went wrong.': 'حدث خطأ. حاول مرة أخرى.',
};

export function localizeError(message: string): string {
  const isArabic = typeof document !== 'undefined' && window.location.pathname.startsWith('/ar');
  return isArabic ? ERRORS_AR[message] ?? message : message;
}

/** Calls one WhatsApp hub action; rejects with a readable message. */
export async function waCall<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/admin/whatsapp/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ action, params }),
    });
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const payload = (await response.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed (${response.status}).`);
  }
  return (payload?.data ?? null) as T;
}

export function errorMessage(error: unknown): string {
  return localizeError(error instanceof Error && error.message ? error.message : 'Something went wrong.');
}

type HubValue = {
  locale: Locale;
  isArabic: boolean;
  dir: 'rtl' | 'ltr';
  /** Picks the string for the current admin language. */
  tr: (en: string, ar: string) => string;
  sessions: WaSession[];
  primarySession: string;
  sessionsLoaded: boolean;
  sessionsError: string | null;
  refreshSessions: () => void;
  applyOverview: (overview: WaSessionsOverview) => void;
  /** Name of the session the inbox, contacts, groups and tools act on. */
  session: string;
  setSession: (name: string) => void;
  activeSession: WaSession | null;
  /** Like `waCall`, with the selected session filled in. */
  call: <T>(action: string, params?: Record<string, unknown>) => Promise<T>;
};

const HubContext = createContext<HubValue | null>(null);

export function useWaHub(): HubValue {
  const value = useContext(HubContext);
  if (!value) throw new Error('useWaHub must be used inside WhatsAppHubProvider.');
  return value;
}

function pickDefaultSession(sessions: WaSession[], stored: string | null): string {
  if (stored && sessions.some((item) => item.name === stored)) return stored;
  const preferred =
    sessions.find((item) => item.isPrimary && item.status === 'WORKING') ??
    sessions.find((item) => item.status === 'WORKING') ??
    sessions.find((item) => item.isPrimary) ??
    sessions[0];
  return preferred?.name ?? '';
}

export function WhatsAppHubProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const isArabic = locale === 'ar';
  const [overview, setOverview] = useState<WaSessionsOverview | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const loadSessions = useEffectEvent(async (isCurrent: () => boolean) => {
    try {
      const next = await waCall<WaSessionsOverview>('sessions.list');
      if (!isCurrent()) return;
      setOverview(next);
      setSessionsError(null);
    } catch (error) {
      if (!isCurrent()) return;
      setSessionsError(errorMessage(error));
      setOverview((current) => current ?? { sessions: [], primarySession: '' });
    }
  });

  useEffect(() => {
    let current = true;
    const isCurrent = () => current;
    void loadSessions(isCurrent);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadSessions(isCurrent);
    }, SESSIONS_POLL_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [reloadToken]);

  useEffect(() => {
    const stored = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (stored) queueMicrotask(() => setChosen((current) => current ?? stored));
  }, []);

  const sessions = useMemo(() => overview?.sessions ?? [], [overview]);
  const session = useMemo(() => pickDefaultSession(sessions, chosen), [sessions, chosen]);
  const activeSession = useMemo(() => sessions.find((item) => item.name === session) ?? null, [sessions, session]);

  const setSession = useCallback((name: string) => {
    setChosen(name);
    window.localStorage.setItem(SESSION_STORAGE_KEY, name);
  }, []);

  const refreshSessions = useCallback(() => setReloadToken((value) => value + 1), []);
  const applyOverview = useCallback((next: WaSessionsOverview) => {
    setOverview(next);
    setSessionsError(null);
  }, []);

  const call = useCallback(
    <T,>(action: string, params: Record<string, unknown> = {}) => waCall<T>(action, { session, ...params }),
    [session]
  );

  const tr = useCallback((en: string, ar: string) => (isArabic ? ar : en), [isArabic]);

  const value = useMemo<HubValue>(
    () => ({
      locale,
      isArabic,
      dir: isArabic ? 'rtl' : 'ltr',
      tr,
      sessions,
      primarySession: overview?.primarySession ?? '',
      sessionsLoaded: overview !== null,
      sessionsError,
      refreshSessions,
      applyOverview,
      session,
      setSession,
      activeSession,
      call,
    }),
    [locale, isArabic, tr, sessions, overview, sessionsError, refreshSessions, applyOverview, session, setSession, activeSession, call]
  );

  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

type DataState<T> = { key: string | null; token: number; data: T | null; error: string | null };

/**
 * Loads data for `key` (null = nothing to load) and optionally keeps it fresh.
 * Data from a previous key is never shown for the current one.
 */
export function useWaData<T>(key: string | null, fetcher: () => Promise<T>, intervalMs?: number) {
  const [state, setState] = useState<DataState<T>>({ key: null, token: 0, data: null, error: null });
  const [token, setToken] = useState(0);
  const inFlight = useRef(false);

  const load = useEffectEvent(async (forKey: string, forToken: number, isCurrent: () => boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const data = await fetcher();
      if (isCurrent()) setState({ key: forKey, token: forToken, data, error: null });
    } catch (error) {
      if (isCurrent()) {
        setState((previous) => ({
          key: forKey,
          token: forToken,
          data: previous.key === forKey ? previous.data : null,
          error: errorMessage(error),
        }));
      }
    } finally {
      inFlight.current = false;
    }
  });

  useEffect(() => {
    if (key === null) return;
    let current = true;
    const isCurrent = () => current;
    inFlight.current = false;
    void load(key, token, isCurrent);
    const timer = intervalMs
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') void load(key, token, isCurrent);
        }, intervalMs)
      : null;
    return () => {
      current = false;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [key, token, intervalMs]);

  const matches = key !== null && state.key === key;
  const reload = useCallback(() => setToken((value) => value + 1), []);
  const mutate = useCallback(
    (updater: (current: T | null) => T | null) =>
      setState((previous) => ({ ...previous, data: updater(previous.data) })),
    []
  );

  return {
    data: matches ? state.data : null,
    error: matches ? state.error : null,
    /** First load for this key. */
    loading: key !== null && !matches,
    /** A manual reload is running while older data stays visible. */
    refreshing: matches && state.token !== token,
    reload,
    mutate,
  };
}
