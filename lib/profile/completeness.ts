// Which parts of a member's profile are still empty, for the profile
// completion email (lib/notifications/profileNudge.ts). Only fields a member
// can fill in on /profile are checked, so every item in the email is
// something they can actually fix. Order is the order shown in the email:
// the items that do the most for referrals come first.

export interface ProfileFields {
  member_headshot?: string | null;
  company_name?: string | null;
  title?: string | null;
  bio?: string | null;
  core_skills?: string[] | null;
  website_url?: string | null;
  linkedin_url?: string | null;
  booking_calendar_url?: string | null;
  google_review_url?: string | null;
  profile_completed_at?: string | null;
}

export interface ProfileGap {
  key: string;
  label: string;
  why: string;
}

const blank = (v: string | null | undefined) => !v || !v.trim();

const CHECKS: Array<ProfileGap & { missing: (m: ProfileFields) => boolean }> = [
  {
    key: 'headshot',
    label: 'Add a headshot',
    why: 'Members can put a face to your name at meetings and in the directory.',
    missing: (m) => blank(m.member_headshot),
  },
  {
    key: 'company_title',
    label: 'Add your company and title',
    why: 'So members know exactly what you do and who to send your way.',
    missing: (m) => blank(m.company_name) || blank(m.title),
  },
  {
    key: 'skills',
    label: 'List your core skills',
    why: 'Skills power the directory search, so the right referrals find you.',
    missing: (m) => !m.core_skills || m.core_skills.filter((s) => s && s.trim()).length === 0,
  },
  {
    key: 'bio',
    label: 'Write your bio',
    why: 'A few sentences about your business and your ideal client.',
    missing: (m) => blank(m.bio),
  },
  {
    key: 'website',
    label: 'Add your website',
    why: 'Give members one tap to learn more about your business.',
    missing: (m) => blank(m.website_url),
  },
  {
    key: 'linkedin',
    label: 'Connect your LinkedIn',
    why: 'Makes it easy for members to connect and vouch for you.',
    missing: (m) => blank(m.linkedin_url),
  },
  {
    key: 'booking',
    label: 'Add a booking link',
    why: 'Members can schedule a one-to-one with you without the back and forth.',
    missing: (m) => blank(m.booking_calendar_url),
  },
  {
    key: 'google_review',
    label: 'Add your Google review link',
    why: 'Members who have worked with you can leave a review in seconds.',
    missing: (m) => blank(m.google_review_url),
  },
];

export const ALL_PROFILE_GAPS: ProfileGap[] = CHECKS.map(({ key, label, why }) => ({ key, label, why }));

export function profileGaps(member: ProfileFields): ProfileGap[] {
  return CHECKS.filter((c) => c.missing(member)).map(({ key, label, why }) => ({ key, label, why }));
}
