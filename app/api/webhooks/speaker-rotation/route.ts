import { NextResponse } from 'next/server';
import { processSpeakerChange } from '@/lib/notifications/speakers';

export const dynamic = 'force-dynamic';

interface WebhookBody {
  table?: string;
  record?: { id?: string } | null;
}

// Called by the database (trigger speaker_rotation_notify_change, via pg_net)
// the moment a member leaves a club's featured presenter rotation. Sends the
// "you now present on ..." notice to the member who took the slot and alerts
// the club's directors. processSpeakerChange claims each row, so a retry or
// the daily cron backstop never sends twice.
//
// Authenticated with the same shared secret as the other database webhooks
// (x-webhook-secret: CHAT_WEBHOOK_SECRET; stored in Supabase Vault as
// dashboard_webhook_secret).
export async function POST(request: Request) {
  const secret = process.env.CHAT_WEBHOOK_SECRET;
  if (!secret || request.headers.get('x-webhook-secret') !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: WebhookBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (body.table && body.table !== 'speaker_rotation_changes') {
    return NextResponse.json({ error: 'Unexpected table' }, { status: 400 });
  }
  const changeId = body.record?.id;
  if (!changeId) {
    return NextResponse.json({ error: 'Missing record id' }, { status: 400 });
  }

  try {
    const sent = await processSpeakerChange(changeId);
    return NextResponse.json({ ok: true, sent });
  } catch (err) {
    console.error('[webhooks/speaker-rotation] failed:', err);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
