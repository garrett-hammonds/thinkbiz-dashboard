import { NextResponse } from 'next/server';
import { sendDueProfileNudges } from '@/lib/notifications/profileNudge';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Scheduled daily by Vercel Cron (see vercel.json). Sends the one-time profile
// completion email to members who set their password 3 or more days ago.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await sendDueProfileNudges();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[cron/profile-nudge] failed:', err);
    return NextResponse.json({ error: 'Query failed' }, { status: 500 });
  }
}
