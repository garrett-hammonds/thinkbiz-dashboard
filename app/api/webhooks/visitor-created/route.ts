import { NextResponse } from 'next/server';
import { dispatchVisitorWelcome } from '@/lib/notifications/visitor';

export const dynamic = 'force-dynamic';

interface WebhookBody {
  type?: string;
  table?: string;
  record?: { id?: string } | null;
}

// Supabase Database Webhook target for visitors INSERT. Sends the visitor
// welcome email for any new visitor row, whichever form or script wrote it.
// The public check-in action also triggers the same dispatcher; the dispatcher
// claims each row atomically (visitors.welcomed_at), so both firing is safe.
//
// Authenticated with the same shared secret header as the chat webhook
// (x-webhook-secret: CHAT_WEBHOOK_SECRET).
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

  if (body.table && body.table !== 'visitors') {
    return NextResponse.json({ error: 'Unexpected table' }, { status: 400 });
  }

  const visitorId = body.record?.id;
  if (!visitorId) {
    return NextResponse.json({ error: 'Missing record id' }, { status: 400 });
  }

  await dispatchVisitorWelcome(visitorId);
  return NextResponse.json({ ok: true });
}
