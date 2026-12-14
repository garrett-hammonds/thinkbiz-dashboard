-- Repair five member headshot URLs that broke on 2026-12-10, when their
-- Storage folders in the "Member Images" bucket were renamed from the
-- member's auth user id to their name (e.g. "Larry Garner/headshot.webp").
-- The files still exist; only the saved URLs point at the old id folder.
-- Each update is keyed on the member id AND the exact old URL path, so it is
-- a no-op if the member has since uploaded a new photo.
-- Preview branches are built from migrations alone and have no members table
-- (it predates the migrations directory), so skip there, as other migrations do.

do $$
begin
  if to_regclass('public.members') is null then
    return;
  end if;

    update public.members
    set member_headshot = 'https://basrdqwpynzaepmhdbze.supabase.co/storage/v1/object/public/Member%20Images/Larry%20Garner/headshot.webp?t=20261214'
    where id = 'c29060a8-edbb-4a22-91a8-d126abe0d37d'
      and member_headshot like '%/Member%20Images/1e8caba3-8faa-4c78-8bc6-52c9f847d91d/headshot.webp%';

    update public.members
    set member_headshot = 'https://basrdqwpynzaepmhdbze.supabase.co/storage/v1/object/public/Member%20Images/Denise%20Maples/headshot.webp?t=20261214'
    where id = '18e08a7e-5664-4422-a32b-efbbf327fba8'
      and member_headshot like '%/Member%20Images/ff38209d-e90e-4dff-8997-3e0efb570950/headshot.webp%';

    update public.members
    set member_headshot = 'https://basrdqwpynzaepmhdbze.supabase.co/storage/v1/object/public/Member%20Images/Todd%20Hildabrant/headshot.webp?t=20261214'
    where auth_user_id = '935e57b1-ca87-4fa7-8af3-481c2d8b1417'
      and member_headshot like '%/Member%20Images/935e57b1-ca87-4fa7-8af3-481c2d8b1417/headshot.webp%';

    update public.members
    set member_headshot = 'https://basrdqwpynzaepmhdbze.supabase.co/storage/v1/object/public/Member%20Images/Lauren%20Hill/headshot.webp?t=20261214'
    where auth_user_id = '9c01e203-3597-47d3-b9e4-b4b623f6a56a'
      and member_headshot like '%/Member%20Images/9c01e203-3597-47d3-b9e4-b4b623f6a56a/headshot.webp%';

    update public.members
    set member_headshot = 'https://basrdqwpynzaepmhdbze.supabase.co/storage/v1/object/public/Member%20Images/Jane%20Steffanos/headshot.webp?t=20261214'
    where auth_user_id = 'ef570f77-3bc6-4d7f-bcc3-f18795239eb9'
      and member_headshot like '%/Member%20Images/ef570f77-3bc6-4d7f-bcc3-f18795239eb9/headshot.webp%';
end
$$;
