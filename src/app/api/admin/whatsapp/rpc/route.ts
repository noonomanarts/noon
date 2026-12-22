/**
 * Single entry point for the WhatsApp admin hub.
 *
 * Body: `{ action: string, params?: object }`. The action names and their
 * inputs live in `@/lib/whatsapp/wahaAdmin`. Answers `{ data }` on success and
 * `{ error }` with the upstream status on failure.
 */

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/app/api/admin/whatsapp/_lib';
import { runWahaAction, WahaError } from '@/lib/whatsapp/wahaAdmin';

export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(request: Request) {
  // A JSON content type cannot be sent cross-site without a CORS preflight,
  // so requiring it keeps other origins from driving these actions.
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ error: 'Expected application/json.' }, { status: 415 });
  }

  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { action?: unknown; params?: unknown } | null;
  const action = typeof body?.action === 'string' ? body.action : '';
  const params =
    body?.params && typeof body.params === 'object' && !Array.isArray(body.params)
      ? (body.params as Record<string, unknown>)
      : {};

  if (!action) {
    return NextResponse.json({ error: 'Missing action.' }, { status: 400 });
  }

  try {
    const data = await runWahaAction(action, params, admin.id);
    return NextResponse.json({ data: data ?? null });
  } catch (error) {
    if (error instanceof WahaError) {
      // Never forward an upstream 401: the browser would read it as "signed out".
      const status = error.status === 401 || error.status === 403 ? 502 : error.status;
      return NextResponse.json({ error: error.message }, { status: status >= 400 && status < 600 ? status : 502 });
    }
    console.error(`[admin/whatsapp/rpc] ${action} failed:`, error);
    return NextResponse.json({ error: 'Unexpected error while talking to WhatsApp.' }, { status: 500 });
  }
}
