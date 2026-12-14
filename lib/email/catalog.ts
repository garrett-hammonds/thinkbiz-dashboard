import 'server-only';
import {
  applicationApprovedEmail,
  cardLinkEmail,
  chatBlockEmail,
  chatMentionEmail,
  chatReportEmail,
  memberAppOnboardingEmail,
  memberInviteEmail,
  inviteReminderEmail,
  signInLinkEmail,
  newApplicationEmail,
  passwordResetEmail,
  profileCompletionEmail,
  visitorWelcomeEmail,
  weeklyLogReminderEmail,
  speakerReminderEmail,
  speakerReplacementEmail,
  speakerUnscheduledEmail,
  speakerDateChangedEmail,
  speakerDirectorAlertEmail,
  type RenderedEmail,
} from './templates';
import { profileGaps } from '@/lib/profile/completeness';

// Catalog of every automated email the dashboard sends, for the admin Emails
// page (/dashboard/emails). Each entry renders its real template with sample
// data, so the preview always matches what goes out. Nothing here sends mail.
//
// Adding a new email: add its template to templates.ts, wire the send, then add
// one entry below (render it with realistic sample data, never a real member).

export type EmailAudience = 'Members' | 'Directors & admins' | 'Visitors' | 'Applicants';

export interface CatalogEmail {
  id: string;
  name: string;
  audience: EmailAudience;
  // Who receives it, in plain words.
  recipients: string;
  // What causes it to send.
  trigger: string;
  // Whether members can turn it off in notification settings.
  optOut: string;
  // Where the send happens, for whoever needs to change it.
  source: string;
  render: () => RenderedEmail;
}

const SAMPLE_SITE = 'https://app.thinkbiz.solutions';
const SAMPLE_LINK = `${SAMPLE_SITE}/auth/confirm?token=sample`;

export const EMAIL_CATALOG: CatalogEmail[] = [
  {
    id: 'visitor-welcome',
    name: 'Visitor thank-you',
    audience: 'Visitors',
    recipients: 'The visitor who checked in',
    trigger:
      'A new visitor row is created, from the /visit check-in form or any other insert (Supabase webhook). Sent once per row, and skipped if the same email was welcomed recently.',
    optOut: 'Always sent (visitors have no account)',
    source: 'lib/notifications/visitor.ts',
    render: () =>
      visitorWelcomeEmail({ firstName: 'Jordan', clubName: 'ThinkBiz Tulsa', applyUrl: `${SAMPLE_SITE}/apply` }),
  },
  {
    id: 'new-application',
    name: 'New membership application',
    audience: 'Directors & admins',
    recipients: 'Directors of the chosen club, plus all admins',
    trigger: 'Someone submits the membership application at /apply.',
    optOut: 'Recipients can turn off "Application updates" emails',
    source: 'app/apply/submitApplication.ts',
    render: () =>
      newApplicationEmail({
        applicantName: 'Jordan Ellis',
        clubName: 'ThinkBiz Tulsa',
        url: `${SAMPLE_SITE}/dashboard/applications`,
      }),
  },
  {
    id: 'application-card-link',
    name: 'Save your card (applicants)',
    audience: 'Applicants',
    recipients: 'An applicant with no card on file',
    trigger:
      'Someone applies inside the phone app (the app never asks for a card), or a director presses "Send card link" on the Applications page. The button opens Stripe to save a card; nothing is charged until approval.',
    optOut: 'Always sent (applicants have no account)',
    source: 'app/apply/submitApplication.ts, app/actions/sendCardLink.ts',
    render: () =>
      cardLinkEmail({
        firstName: 'Jordan',
        clubName: 'ThinkBiz Tulsa',
        priceLabel: '$40 per month',
        url: `${SAMPLE_SITE}/apply/card?app=sample&t=sample`,
      }),
  },
  {
    id: 'application-approved',
    name: 'Application approved',
    audience: 'Applicants',
    recipients: 'The approved applicant',
    trigger: 'A director or admin approves an application. The button is their sign-in link to set a password.',
    optOut: 'Always sent (it is how the new member gets in)',
    source: 'app/actions/approveApplication.ts',
    render: () => applicationApprovedEmail({ firstName: 'Jordan', url: SAMPLE_LINK }),
  },
  {
    id: 'member-app-onboarding',
    name: 'Mobile app onboarding',
    audience: 'Members',
    recipients: 'The new member',
    trigger:
      'A new member sets their first password. Sent once per member (members.app_email_sent_at), so later password resets never re-send it.',
    optOut: 'Always sent, once',
    source: 'lib/notifications/memberApp.ts (called from app/update-password/actions.ts)',
    render: () =>
      memberAppOnboardingEmail({ firstName: 'Jordan', dashboardUrl: `${SAMPLE_SITE}/dashboard`, webUrl: SAMPLE_SITE }),
  },
  {
    id: 'profile-completion',
    name: 'Finish your profile',
    audience: 'Members',
    recipients: 'A new member whose profile has gaps or who has not opened the app',
    trigger:
      'Daily at 9 AM Central, 3 days after a new member sets their password. Sent once per member (members.profile_email_sent_at). Lists only the profile fields still empty, and adds the app store links only if the member has not opened the app (members.app_last_seen_at or a push token). Skipped when nothing is missing.',
    optOut: 'Always sent, once',
    source: 'lib/notifications/profileNudge.ts (app/api/cron/profile-nudge)',
    render: () =>
      profileCompletionEmail({
        firstName: 'Jordan',
        gaps: profileGaps({
          company_name: 'Ellis Roofing',
          title: 'Owner',
          bio: 'Residential roofing in Tulsa.',
          core_skills: ['Roofing'],
          website_url: 'https://example.com',
        }),
        hasApp: false,
        profileUrl: `${SAMPLE_SITE}/profile`,
      }),
  },
  {
    id: 'member-invite',
    name: 'Member invitation',
    audience: 'Members',
    recipients: 'The invited member or director',
    trigger:
      'A director or admin clicks "Resend invite" on the roster, a director accepts a director invite, or a member with no login uses Forgot password.',
    optOut: 'Always sent',
    source: 'app/actions/resendInvite.ts, app/director-invite/acceptDirectorInvite.ts, app/forgot-password/actions.ts',
    render: () => memberInviteEmail({ firstName: 'Jordan', url: SAMPLE_LINK }),
  },
  {
    id: 'invite-reminder',
    name: 'Sign-in reminder (never signed in)',
    audience: 'Members',
    recipients: 'Approved or invited members who have not set a password',
    trigger:
      'Daily at 8:30 AM Central, once per member, 2 days after they were added (members added in the last 30 days only). Skipped if a director already pressed "Resend invite". Carries a fresh sign-in link.',
    optOut: 'Always sent (one time)',
    source: 'lib/notifications/inviteReminder.ts',
    render: () => inviteReminderEmail({ firstName: 'Jordan', clubName: 'Norman - Wednesday 9:00am', url: SAMPLE_LINK }),
  },
  {
    id: 'sign-in-link',
    name: 'New sign-in link',
    audience: 'Members',
    recipients: 'Whoever asks on the expired-link page',
    trigger:
      'Someone opens an expired or already-used sign-in link and presses "Send me a new link".',
    optOut: 'Always sent',
    source: 'lib/auth/signInLink.ts, app/auth/link-expired/actions.ts',
    render: () => signInLinkEmail({ firstName: 'Jordan', url: SAMPLE_LINK, firstTime: true }),
  },
  {
    id: 'password-reset',
    name: 'Password reset',
    audience: 'Members',
    recipients: 'The member who asked',
    trigger: 'A member with a login submits the Forgot password form.',
    optOut: 'Always sent',
    source: 'app/forgot-password/actions.ts',
    render: () => passwordResetEmail({ url: SAMPLE_LINK }),
  },
  {
    id: 'weekly-log-reminder',
    name: 'Weekly log reminder',
    audience: 'Members',
    recipients: 'Active members with no weekly log in the last 7 days',
    trigger: 'Scheduled every Friday at 14:00 UTC (8 AM Central in winter, 9 AM in summer).',
    optOut: 'Members can turn off "Weekly log reminders" emails',
    source: 'app/api/cron/weekly-log-reminder/route.ts',
    render: () => weeklyLogReminderEmail({ firstName: 'Jordan', url: `${SAMPLE_SITE}/log` }),
  },
  {
    id: 'speaker-reminder',
    name: 'Featured presenter reminder',
    audience: 'Members',
    recipients: "The member scheduled to present at their club's next meeting",
    trigger:
      'Daily at 14:00 UTC (8 AM Central in winter). Sent once per club meeting, on the Monday of the meeting week (the Friday before for clubs that meet on Mondays), or the first run after that.',
    optOut: 'Members can turn off "Featured presenter reminders"',
    source: 'lib/notifications/speakers.ts (app/api/cron/speaker-reminders)',
    render: () =>
      speakerReminderEmail({
        firstName: 'Jordan',
        clubName: 'ThinkBiz Tulsa',
        dateLabel: 'Tuesday, December 15',
        url: `${SAMPLE_SITE}/speakers`,
      }),
  },
  {
    id: 'speaker-replacement',
    name: 'Presenter date moved up',
    audience: 'Members',
    recipients: "The member who moves into a departing member's presenter date",
    trigger:
      'Right away when a member leaves the rotation (removed, deactivated, canceled, moved club, or taken out by a director). Database webhook to /api/webhooks/speaker-rotation, with the daily cron as a backstop.',
    optOut: 'Members can turn off "Featured presenter reminders"',
    source: 'lib/notifications/speakers.ts',
    render: () =>
      speakerReplacementEmail({
        firstName: 'Jordan',
        clubName: 'ThinkBiz Tulsa',
        dateLabel: 'Tuesday, December 15',
        url: `${SAMPLE_SITE}/speakers`,
      }),
  },
  {
    id: 'speaker-unscheduled',
    name: 'No longer presenting this week',
    audience: 'Members',
    recipients: "The member who got this week's presenter reminder but no longer presents",
    trigger:
      "Right away when a director reorders the rotation (or marks a date as no meeting) after this week's reminder went out. The new presenter gets the regular presenter reminder at the same time.",
    optOut: 'Members can turn off "Featured presenter reminders"',
    source: 'lib/notifications/speakers.ts',
    render: () =>
      speakerUnscheduledEmail({
        firstName: 'Jordan',
        clubName: 'ThinkBiz Tulsa',
        dateLabel: 'Tuesday, December 15',
        url: `${SAMPLE_SITE}/speakers`,
      }),
  },
  {
    id: 'speaker-date-changed',
    name: 'Presenter date changed',
    audience: 'Members',
    recipients: 'Both members when a director trades their presenter dates',
    trigger:
      'Right away when a director picks who presents on a date from the presenter schedule. The picked member and the member who had that date each get their new date.',
    optOut: 'Members can turn off "Featured presenter reminders"',
    source: 'app/actions/speakers.ts (lib/notifications/speakers.ts)',
    render: () =>
      speakerDateChangedEmail({
        firstName: 'Jordan',
        clubName: 'ThinkBiz Tulsa',
        oldDateLabel: 'Tuesday, January 12',
        newDateLabel: 'Tuesday, December 15',
        url: `${SAMPLE_SITE}/speakers`,
      }),
  },
  {
    id: 'speaker-director-alert',
    name: 'Presenter change (directors)',
    audience: 'Directors & admins',
    recipients: 'Directors of the club',
    trigger:
      'Right away when a member leaves the rotation for any reason other than a director taking them out. Names who now presents and how to reach them.',
    optOut: 'Directors can turn off "Featured presenter reminders"',
    source: 'lib/notifications/speakers.ts',
    render: () =>
      speakerDirectorAlertEmail({
        clubName: 'ThinkBiz Tulsa',
        leavingName: 'Sam Rivera',
        reasonLabel: 'membership canceled',
        dateLabel: 'Tuesday, December 15',
        replacementName: 'Jordan Ellis',
        replacementEmail: 'jordan@example.com',
        replacementPhone: '(405) 555-0100',
        url: `${SAMPLE_SITE}/speakers`,
      }),
  },
  {
    id: 'chat-mention',
    name: 'Chat mention',
    audience: 'Members',
    recipients: 'Each member @mentioned in the message',
    trigger: 'A chat message mentions a member. Members who are not mentioned get a push notification only.',
    optOut: 'Members can turn off "Chat messages & mentions" emails',
    source: 'lib/notifications/chat.ts',
    render: () =>
      chatMentionEmail({
        authorName: 'Sam Rivera',
        channelName: 'general',
        snippet: '@Jordan can you share the referral list from Tuesday?',
        url: `${SAMPLE_SITE}/chat`,
      }),
  },
  {
    id: 'chat-report',
    name: 'Chat message reported',
    audience: 'Directors & admins',
    recipients: "The reported member's club directors, plus all admins",
    trigger: 'A member reports a chat message.',
    optOut: 'Always sent (App Store moderation rules)',
    source: 'app/actions/chatSafety.ts',
    render: () =>
      chatReportEmail({
        reportedName: 'Sam Rivera',
        reason: 'Spam',
        where: '#general',
        snippet: 'Check out this limited offer at example.com',
        url: `${SAMPLE_SITE}/dashboard/chat-reports`,
      }),
  },
  {
    id: 'chat-block',
    name: 'Member blocked in chat',
    audience: 'Directors & admins',
    recipients: "The blocked member's club directors, plus all admins (never the blocked member)",
    trigger: 'A member blocks another member in chat.',
    optOut: 'Always sent (App Store moderation rules)',
    source: 'app/actions/chatSafety.ts',
    render: () =>
      chatBlockEmail({
        blockerName: 'Jordan Ellis',
        blockedName: 'Sam Rivera',
        at: new Date('2026-12-01T15:30:00Z'),
        profileUrl: `${SAMPLE_SITE}/directory/sample`,
        reportsUrl: `${SAMPLE_SITE}/dashboard/chat-reports`,
      }),
  },
];

export function findCatalogEmail(id: string | undefined): CatalogEmail {
  return EMAIL_CATALOG.find((e) => e.id === id) ?? EMAIL_CATALOG[0];
}
