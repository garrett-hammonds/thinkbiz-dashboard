-- revalidate_site_on_change
--
-- Placeholder that matches a version already recorded in production.
-- Website refresh triggers (private.notify_site_revalidate on 8 tables); see the marketing website repo, PR 74.
-- Production applied this on 2026-12-07, so supabase db push skips it.
-- Kept as a no-op so the repo and the live migration history line up.
select 1;
