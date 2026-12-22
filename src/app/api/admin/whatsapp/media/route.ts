/**
 * Streams a media file stored by WAHA to the signed-in admin.
 *
 * WAHA reports media as URLs on its own (often internal) host that need the
 * API key, so the browser cannot load them directly. Only `/api/files/...`
 * paths on the configured WAHA server are reachable through here.
 */

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/app/api/admin/whatsapp/_lib';
import { fetchWahaMedia, WahaError } from '@/lib/whatsapp/wahaAdmin';

export const runtime = 'nodejs';

/** Types a browser may render inline; anything else is offered as a download. */
const INLINE_TYPES = /^(image\/(png|jpe?g|gif|webp|avif)|video\/(mp4|webm|ogg|quicktime|3gpp)|audio\/[a-z0-9.+-]+|application\/pdf)$/;

export async function GET(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const path = new URL(request.url).searchParams.get('path') ?? '';

  try {
    const upstream = await fetchWahaMedia(path);
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: 'Media is not available.' }, { status: upstream.status === 404 ? 404 : 502 });
    }

    const type = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    const inline = INLINE_TYPES.test(type);
    const headers = new Headers({
      'Content-Type': inline ? type : 'application/octet-stream',
      'Content-Disposition': inline ? 'inline' : 'attachment',
      'Cache-Control': 'private, max-age=3600',
      // The file comes from a chat partner: never let it run as a document.
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    });
    const length = upstream.headers.get('content-length');
    if (length) headers.set('Content-Length', length);

    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    if (error instanceof WahaError) {
      return NextResponse.json({ error: error.message }, { status: error.status === 400 ? 400 : 502 });
    }
    console.error('[admin/whatsapp/media] failed:', error);
    return NextResponse.json({ error: 'Failed to load media.' }, { status: 500 });
  }
}
