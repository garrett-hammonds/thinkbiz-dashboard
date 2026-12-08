import { NextResponse } from 'next/server';
import { sendDueInviteReminders } from '@/lib/notifications/inviteReminder';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Scheduled daily by Vercel Cron (see vercel.json). Sends one reminder, with a
// fresh sign-in link, to members who have not set a password 2 or more days
// after they were approved or invited.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  if (!secret || authHeader !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await sendDueInviteReminders();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error('[cron/invite-reminder] failed:', err);
    return NextResponse.json({ error: 'Query failed' }, { status: 500 });
  }
}
