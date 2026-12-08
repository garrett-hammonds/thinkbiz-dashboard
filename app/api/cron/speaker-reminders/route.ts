import { NextResponse } from 'next/server';
import { processPendingSpeakerChanges, sendDueSpeakerReminders } from '@/lib/notifications/speakers';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Scheduled daily by Vercel Cron (see vercel.json), 8 AM Central.
// 1. Reminds each club's featured presenter during their meeting week.
// 2. Sends any "member left the rotation" notices the webhook missed.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const changes = await processPendingSpeakerChanges();
    const reminders = await sendDueSpeakerReminders();
    return NextResponse.json({ ok: true, changes, ...reminders });
  } catch (err) {
    console.error('[cron/speaker-reminders] failed:', err);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
