'use server';

import { createAdminClient } from '@/utils/supabase/admin';
import { createClient } from '@/utils/supabase/server';
import { getMemberForUser } from '@/utils/supabase/getMember';

// Records that the signed-in member opened the iOS / Android app. Called by
// NativeBridge on launch and on return to the foreground, so it is throttled
// to one write an hour per member. Used by the profile completion email to
// decide whether to remind the member to download the app.
export async function markAppSeen(): Promise<void> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const member = await getMemberForUser(supabase, user);
    if (!member) return;

    const now = new Date();
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    await createAdminClient()
      .from('members')
      .update({ app_last_seen_at: now.toISOString() })
      .eq('id', member.id)
      .or(`app_last_seen_at.is.null,app_last_seen_at.lt.${hourAgo}`);
  } catch (err) {
    console.error('[appSeen] failed:', err);
  }
}
