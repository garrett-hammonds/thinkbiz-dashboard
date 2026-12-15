'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { getMemberForUser } from '@/utils/supabase/getMember';

// Resolves the signed-in, active member or null. Directory actions are
// member-to-member, so an inactive (removed) member gets nothing.
async function requireActiveMember() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const member = await getMemberForUser(supabase, user);
  if (!member || !member.is_active) return null;
  return member;
}

// Star / unstar a directory profile. Writes go through the service role but
// are scoped in code to the caller's own member row (mirroring how the rest of
// the directory reads work); the member_stars RLS policies enforce the same
// owner-only rule for any direct client access.
export async function toggleMemberStar(
  targetMemberId: string,
  starred: boolean,
): Promise<{ success: boolean }> {
  const target = (targetMemberId || '').trim();
  const member = await requireActiveMember();
  if (!member || !target || target === member.id) return { success: false };

  const admin = createAdminClient();

  const { error } = starred
    ? await admin.from('member_stars').upsert(
        { member_id: member.id, starred_member_id: target },
        { onConflict: 'member_id,starred_member_id', ignoreDuplicates: true },
      )
    : await admin
        .from('member_stars')
        .delete()
        .eq('member_id', member.id)
        .eq('starred_member_id', target);

  if (error) {
    console.error('[toggleMemberStar] write failed:', error);
    return { success: false };
  }

  revalidatePath('/directory');
  revalidatePath(`/directory/${target}`);
  return { success: true };
}

type DmResult =
  | { ok: true; channelId: string }
  | { ok: false; reason: 'auth' | 'invalid' | 'blocked' | 'error' };

// Opens (or creates) the 1:1 DM channel between the caller and another
// member. DM channels are ordinary chat channels with is_dm=true and exactly
// two membership rows; dm_key (sorted id pair) makes the conversation unique
// per pair, so a concurrent create from the other side resolves to the same
// channel. A DM block in either direction means no conversation.
async function openDmChannel(targetMemberId: string): Promise<DmResult> {
  const target = (targetMemberId || '').trim();
  const member = await requireActiveMember();
  if (!member) return { ok: false, reason: 'auth' };
  if (!target || target === member.id) return { ok: false, reason: 'invalid' };

  const admin = createAdminClient();

  const { data: targetMember } = await admin
    .from('members')
    .select('id, first_name, last_name, is_active')
    .eq('id', target)
    .eq('is_active', true)
    .maybeSingle();
  if (!targetMember) return { ok: false, reason: 'invalid' };

  // Server-side backstop: the profile and chat hide the Message option when
  // either member has blocked the other.
  const { data: block } = await admin
    .from('member_dm_blocks')
    .select('blocker_id')
    .or(
      `and(blocker_id.eq.${member.id},blocked_id.eq.${target}),and(blocker_id.eq.${target},blocked_id.eq.${member.id})`,
    )
    .limit(1)
    .maybeSingle();
  if (block) return { ok: false, reason: 'blocked' };

  const dmKey = [member.id, target].sort().join(':');

  let channelId: string | null = null;
  const { data: existing } = await admin
    .from('chat_channels')
    .select('id')
    .eq('dm_key', dmKey)
    .maybeSingle();

  if (existing) {
    channelId = existing.id as string;
  } else {
    const { data: created, error: createError } = await admin
      .from('chat_channels')
      .insert({
        name: 'Direct message',
        description: null,
        is_dm: true,
        dm_key: dmKey,
        created_by: member.id,
      })
      .select('id')
      .single();

    if (createError) {
      // Unique violation on dm_key: the other member created it first. Fall
      // through to the re-select; anything else is a real failure.
      if (createError.code !== '23505') {
        console.error('[openDmChannel] channel insert failed:', createError);
        return { ok: false, reason: 'error' };
      }
      const { data: raced } = await admin
        .from('chat_channels')
        .select('id')
        .eq('dm_key', dmKey)
        .maybeSingle();
      channelId = (raced?.id as string) ?? null;
    } else {
      channelId = created.id as string;
    }
  }

  if (!channelId) return { ok: false, reason: 'error' };

  // Both participants get membership rows (read-state). Idempotent, and the
  // upsert repairs a half-created pair from an interrupted earlier attempt.
  const now = new Date().toISOString();
  const { error: memberError } = await admin.from('chat_channel_members').upsert(
    [
      { channel_id: channelId, member_id: member.id, last_read_at: now },
      { channel_id: channelId, member_id: target, last_read_at: now },
    ],
    { onConflict: 'channel_id,member_id', ignoreDuplicates: true },
  );
  if (memberError) {
    console.error('[openDmChannel] membership upsert failed:', memberError);
    return { ok: false, reason: 'error' };
  }

  return { ok: true, channelId };
}

// Directory profile "Message" button: opens the DM, then lands the caller in
// that conversation.
export async function startDirectMessage(targetMemberId: string): Promise<void> {
  const result = await openDmChannel(targetMemberId);
  if (result.ok) redirect(`/chat?channel=${result.channelId}`);
  if (result.reason === 'auth') redirect('/access-denied');
  if (result.reason === 'blocked') redirect(`/directory/${(targetMemberId || '').trim()}`);
  redirect('/directory');
}

// Chat "Send direct message" option (tapping a name in a channel): opens the
// DM and returns its id so the chat screen can switch to it in place.
export async function openDirectMessage(
  targetMemberId: string,
): Promise<{ success: true; channelId: string } | { success: false; message: string }> {
  const result = await openDmChannel(targetMemberId);
  if (result.ok) return { success: true, channelId: result.channelId };
  const message =
    result.reason === 'blocked'
      ? 'You cannot send direct messages to this member.'
      : result.reason === 'auth'
        ? 'Your membership does not allow direct messages right now.'
        : 'Could not open the conversation. Please try again.';
  return { success: false, message };
}

// Members the caller can start a DM with (chat "+" > New direct message):
// every active member except themselves and anyone on either side of a DM
// block. Directory visibility is platform-wide, so this spans all clubs.
export async function getDirectMessageCandidates(): Promise<
  | {
      success: true;
      members: {
        id: string;
        first_name: string;
        last_name: string;
        member_headshot: string | null;
        club_label: string | null;
      }[];
    }
  | { success: false; message: string }
> {
  const member = await requireActiveMember();
  if (!member) return { success: false, message: 'Not authenticated' };

  const admin = createAdminClient();
  const [{ data: active }, { data: clubs }, { data: blocks }] = await Promise.all([
    admin
      .from('members')
      .select('id, first_name, last_name, member_headshot, current_club_id')
      .eq('is_active', true),
    admin.from('clubs').select('id, name, display_name'),
    admin
      .from('member_dm_blocks')
      .select('blocker_id, blocked_id')
      .or(`blocker_id.eq.${member.id},blocked_id.eq.${member.id}`),
  ]);

  const excluded = new Set<string>([member.id]);
  for (const b of blocks ?? []) {
    excluded.add(b.blocker_id as string);
    excluded.add(b.blocked_id as string);
  }
  const clubLabel = new Map(
    (clubs ?? []).map((c) => [c.id as string, (c.display_name || c.name || null) as string | null]),
  );

  const members = (active ?? [])
    .filter((m) => !excluded.has(m.id as string))
    .map((m) => ({
      id: m.id as string,
      first_name: (m.first_name as string) ?? '',
      last_name: (m.last_name as string) ?? '',
      member_headshot: (m.member_headshot as string | null) ?? null,
      club_label: m.current_club_id ? clubLabel.get(m.current_club_id as string) ?? null : null,
    }))
    .sort((a, b) =>
      `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`),
    );

  return { success: true, members };
}
