// Notification email templates.
//
// Plain template-literal HTML keeps v1 dependency-free and matches the codebase's
// no-extra-frameworks style. Each function returns { subject, html, text } ready to
// hand to sendEmail(). Switch to @react-email/components later if richer templates
// are wanted.

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = 'ThinkBiz Solutions';

// Brand palette, from the marketing site's tailwind.config.ts. Email clients
// ignore CSS variables and most <style> rules, so every colour is inlined.
const INK = '#04283a'; // headings, footer band
const SECONDARY = '#086788'; // buttons and links (the site's primary button)
const TEAL = '#21bdc8'; // top bar, bullets, quote rule
const YELLOW = '#f0c808'; // heading accent, footer link
const CREAM = '#f8f3e8'; // page background, quote fill
const CREAM_LINE = '#efe7d6';
const BODY_TEXT = '#22323c';
const MUTED_TEXT = '#5b6b75';
// Kept for existing callers: inline links use the brand link colour.
const PRIMARY = SECONDARY;

const FONT = "Lato,'Helvetica Neue',Helvetica,Arial,sans-serif";

// Absolute, hosted logo. Email clients block relative URLs and most strip SVG,
// so this is a PNG (3x for sharp retina rendering) served from the dashboard's
// public/ folder. Always the production host so mail sent from any environment
// still shows the logo.
const ASSET_BASE = 'https://app.thinkbiz.solutions';
const LOGO_URL = `${ASSET_BASE}/email/thinkbiz-logo.png`;
const WEBSITE_URL = 'https://www.thinkbiz.solutions';
const TAGLINE = 'Business Networking That Works for You';

// CAN-SPAM: every email carries the sender's valid postal address and a way to
// opt out that needs no login (a reply email counts). Requests sent to the
// unsubscribe address must be honoured within 10 business days. The address
// matches SITE_CONFIG.address on the marketing site.
const POSTAL_ADDRESS = '3810 N Tulsa Ave, Oklahoma City, OK 73112';
const SUPPORT_EMAIL = 'team@thinkbiz.solutions';
export const UNSUBSCRIBE_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=Unsubscribe`;
const PREFERENCES_URL = `${ASSET_BASE}/profile`;

// Appends the compliance footer to a plain-text body. `preferences` adds the
// notification-settings link for emails members can switch off there.
function textFooter(text: string, preferences: boolean): string {
  return (
    `${text}\n\n--\n${BRAND}, ${POSTAL_ADDRESS}\n` +
    (preferences ? `Manage email preferences: ${PREFERENCES_URL}\n` : '') +
    `Unsubscribe: email ${SUPPORT_EMAIL} with the subject "Unsubscribe".`
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// A brand-coloured bullet for the hand-built lists in the paragraphs below.
const BULLET = `<span style="color:${TEAL};font-weight:900;">&bull;</span>`;

// A quoted chat message (or other user text), shown as a cream callout with a
// teal rule. Pass already-escaped HTML. Returned as a block, not a paragraph.
function quote(html: string): Block {
  return {
    block: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;">
          <tr><td style="background:${CREAM};border-left:4px solid ${TEAL};border-radius:0 8px 8px 0;padding:14px 18px;font-family:${FONT};font-size:15px;line-height:1.6;color:${BODY_TEXT};font-style:italic;">${html}</td></tr>
        </table>`,
  };
}

// A paragraph is HTML text wrapped in <p>; a Block is raw HTML placed as is.
type Block = { block: string };
type Paragraph = string | Block;

// Shared branded shell: logo header, heading, body, call-to-action button and
// footer band. Table layout with inline styles so it holds up in Gmail,
// Outlook and Apple Mail. `footer` overrides the default account-settings
// footnote, used by emails to non-members (e.g. visitors), for whom
// "notifications on your account" is wrong.
function layout(opts: { heading: string; paragraphs: Paragraph[]; ctaLabel: string; ctaUrl: string; footer?: string }): string {
  const body = opts.paragraphs
    .map((p) =>
      typeof p === 'string'
        ? `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.65;color:${BODY_TEXT};">${p}</p>`
        : p.block,
    )
    .join('\n        ');
  const footer = opts.footer
    ?? `You're receiving this because notifications are enabled on your ${BRAND} account. You can change this anytime in your profile settings.`;
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <link href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap" rel="stylesheet" />
    <style>
      @media only screen and (max-width: 600px) {
        .tb-pad { padding-left: 24px !important; padding-right: 24px !important; }
        .tb-h1 { font-size: 22px !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background:${CREAM};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CREAM};">
      <tr><td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid ${CREAM_LINE};border-radius:14px;overflow:hidden;">
          <tr><td style="height:6px;line-height:6px;font-size:0;background:${TEAL};">&nbsp;</td></tr>
          <tr><td class="tb-pad" style="padding:28px 40px 22px;border-bottom:1px solid ${CREAM_LINE};">
            <a href="${WEBSITE_URL}" style="text-decoration:none;"><img src="${LOGO_URL}" width="180" height="50" alt="${BRAND}" style="display:block;border:0;outline:none;width:180px;height:auto;max-width:180px;font-family:${FONT};font-size:20px;font-weight:900;color:${SECONDARY};" /></a>
          </td></tr>
          <tr><td class="tb-pad" style="padding:36px 40px 36px;">
            <h1 class="tb-h1" style="margin:0 0 14px;font-family:${FONT};font-size:26px;line-height:1.25;font-weight:900;color:${INK};">${escapeHtml(opts.heading)}</h1>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr><td style="width:48px;height:4px;line-height:4px;font-size:0;background:${YELLOW};border-radius:2px;">&nbsp;</td></tr></table>
        ${body}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 4px;">
              <tr><td align="center" bgcolor="${SECONDARY}" style="background:${SECONDARY};border-radius:8px;">
                <!-- escapeHtml (not encodeURI): ctaUrl is already a fully-formed,
                     percent-encoded URL from URLSearchParams. encodeURI would re-escape
                     its '%' characters (e.g. next=%2F... → next=%252F...), corrupting
                     query params — that double-encoding once sent password-reset links
                     to /dashboard instead of /update-password. escapeHtml only makes the
                     URL safe inside the href attribute and leaves the encoding intact. -->
                <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(opts.ctaLabel)}&nbsp;&rarr;</a>
              </td></tr>
            </table>
          </td></tr>
          <tr><td class="tb-pad" style="padding:26px 40px 28px;background:${INK};">
            <p style="margin:0 0 2px;font-family:${FONT};font-size:15px;font-weight:900;color:#ffffff;">${BRAND}</p>
            <p style="margin:0 0 14px;font-family:${FONT};font-size:13px;color:#a5e6ea;">${TAGLINE} &middot; <a href="${WEBSITE_URL}" style="color:${YELLOW};text-decoration:none;font-weight:700;">thinkbiz.solutions</a></p>
            <p style="margin:0 0 14px;font-family:${FONT};font-size:12px;line-height:1.55;color:#9db4c0;">${escapeHtml(footer)}</p>
            <p style="margin:0;padding-top:14px;border-top:1px solid #12425a;font-family:${FONT};font-size:12px;line-height:1.6;color:#9db4c0;">
              ${BRAND} &middot; ${POSTAL_ADDRESS}<br />
              ${opts.footer ? '' : `<a href="${PREFERENCES_URL}" style="color:#ffffff;text-decoration:underline;">Manage email preferences</a> &middot; `}<a href="${UNSUBSCRIBE_MAILTO}" style="color:#ffffff;text-decoration:underline;">Unsubscribe</a>
            </p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export function applicationApprovedEmail(opts: { firstName?: string; url: string }): RenderedEmail {
  const name = opts.firstName ? `, ${opts.firstName}` : '';
  return {
    subject: `You're approved — welcome to ${BRAND}`,
    html: layout({
      heading: `Welcome to ${BRAND}!`,
      paragraphs: [
        `Great news${escapeHtml(name)} — your application has been approved.`,
        `Click below to set your password and finish setting up your account. The button signs you in, then walks you through choosing a password and completing your profile.`,
      ],
      ctaLabel: 'Set your password & get started',
      ctaUrl: opts.url,
    }),
    text: textFooter(`Welcome to ${BRAND}! Your application has been approved. Set your password and finish setting up your account here: ${opts.url}`, true),
  };
}

export function passwordResetEmail(opts: { firstName?: string; url: string }): RenderedEmail {
  const name = opts.firstName ? `, ${opts.firstName}` : '';
  return {
    subject: `Reset your ${BRAND} password`,
    html: layout({
      heading: 'Reset your password',
      paragraphs: [
        `Hi${escapeHtml(name)} — we got a request to reset your ${BRAND} password.`,
        `Click below to choose a new password and sign back in. If you didn't request this, you can safely ignore this email.`,
      ],
      ctaLabel: 'Reset your password',
      ctaUrl: opts.url,
    }),
    text: textFooter(`Reset your ${BRAND} password here: ${opts.url}\n\nIf you didn't request this, you can ignore this email.`, true),
  };
}

export function memberInviteEmail(opts: { firstName?: string; url: string }): RenderedEmail {
  const name = opts.firstName ? `, ${opts.firstName}` : '';
  return {
    subject: `Your invitation to ${BRAND}`,
    html: layout({
      heading: `You're invited to ${BRAND}`,
      paragraphs: [
        `Hi${escapeHtml(name)} — your club director invited you to join ${BRAND}.`,
        `Click below to set up your account, complete your profile, and start connecting with your club. This link will sign you in.`,
      ],
      ctaLabel: 'Accept your invitation',
      ctaUrl: opts.url,
    }),
    text: textFooter(`You're invited to ${BRAND}! Accept your invitation and set up your account here: ${opts.url}`, true),
  };
}

// A fresh sign-in link, sent when a member asks for one on /auth/link-expired
// because their earlier link expired or was already used. `firstTime` is true
// for members who have not set a password yet.
export function signInLinkEmail(opts: { firstName?: string; url: string; firstTime: boolean }): RenderedEmail {
  const greeting = opts.firstName ? `Hi ${opts.firstName},` : 'Hi there,';
  const body = opts.firstTime
    ? 'Here is your new link to finish setting up your account. Press the button below to choose your password and sign in.'
    : 'Here is your new link to sign in to your account. Press the button below to continue.';
  return {
    subject: `Your new ${BRAND} sign-in link`,
    html: layout({
      heading: 'Your new sign-in link',
      paragraphs: [
        escapeHtml(greeting),
        body,
        'For your security, this link works once and expires after 24 hours. If it expires, open it anyway and you can request another one.',
      ],
      ctaLabel: opts.firstTime ? 'Set up my account' : 'Sign in',
      ctaUrl: opts.url,
      footer: `You are receiving this because someone asked for a new ${BRAND} sign-in link for this email address. If that was not you, you can ignore this email.`,
    }),
    text: textFooter(
      `${greeting}\n\n${body}\n\n${opts.url}\n\nThis link works once and expires after 24 hours.`,
      false,
    ),
  };
}

// One automatic reminder for an approved member who has not signed in yet, two
// days after they were added. Their first link has likely expired, so this one
// carries a fresh link. Sent once (members.invite_reminder_sent_at).
export function inviteReminderEmail(opts: { firstName?: string; clubName?: string; url: string }): RenderedEmail {
  const greeting = opts.firstName ? `Hi ${opts.firstName},` : 'Hi there,';
  const club = opts.clubName ? ` in ${opts.clubName}` : '';
  const intro = `Your ${BRAND} membership${club} is ready, but you have not signed in yet. Your seat is being held for you.`;
  const steps = 'Press the button below to choose your password. Then complete your profile and set up your membership dues to make it official.';
  return {
    subject: `Finish setting up your ${BRAND} membership`,
    html: layout({
      heading: 'Finish setting up your membership',
      paragraphs: [
        escapeHtml(greeting),
        escapeHtml(intro),
        steps,
        'This is a new link, so it works even if the first one expired. It works once and expires after 24 hours.',
      ],
      ctaLabel: 'Set up my account',
      ctaUrl: opts.url,
      footer: `You are receiving this because your ${BRAND} membership was approved. This is a one-time reminder. Questions? Reply to this email or ask your club director.`,
    }),
    text: textFooter(`${greeting}\n\n${intro}\n\n${steps}\n\n${opts.url}\n\nThis link works once and expires after 24 hours.`, false),
  };
}

// Sent to an applicant who has not saved a card yet: everyone who applied in
// the phone app (the app never asks for a card), and anyone a director sends
// the link to from the Applications page.
export function cardLinkEmail(opts: { firstName?: string; clubName?: string; priceLabel?: string; url: string }): RenderedEmail {
  const greeting = opts.firstName ? `Hi ${opts.firstName},` : 'Hi there,';
  const club = opts.clubName ? ` to join ${opts.clubName}` : '';
  const intro = `Thank you for applying${club}. The last step is to save the card for your membership dues.`;
  const dues = opts.priceLabel ? `your ${opts.priceLabel} membership` : 'your membership';
  const terms = `You will not be charged now. If your application is approved, ${dues} starts that day. If it is not approved, your card is removed and never charged.`;
  return {
    subject: `Save your card to finish your ${BRAND} application`,
    html: layout({
      heading: 'Finish your application',
      paragraphs: [escapeHtml(greeting), escapeHtml(intro), escapeHtml(terms)],
      ctaLabel: 'Save my card',
      ctaUrl: opts.url,
      footer: `You are receiving this because you applied to ${BRAND}. Questions? Reply to this email.`,
    }),
    text: textFooter(`${greeting}\n\n${intro}\n\n${terms}\n\nSave your card here: ${opts.url}`, false),
  };
}

export function newApplicationEmail(opts: { applicantName: string; clubName?: string; url: string }): RenderedEmail {
  const club = opts.clubName ? ` to ${escapeHtml(opts.clubName)}` : '';
  return {
    subject: `New ThinkBiz application: ${opts.applicantName}`,
    html: layout({
      heading: 'New membership application',
      paragraphs: [
        `<strong>${escapeHtml(opts.applicantName)}</strong> just applied to join${club}.`,
        `Review their details and approve or deny the application.`,
      ],
      ctaLabel: 'Review application',
      ctaUrl: opts.url,
    }),
    text: textFooter(`${opts.applicantName} just applied to join${opts.clubName ? ` ${opts.clubName}` : ''}. Review it here: ${opts.url}`, true),
  };
}

export function weeklyLogReminderEmail(opts: { firstName?: string; url: string }): RenderedEmail {
  const name = opts.firstName ? ` ${opts.firstName}` : '';
  return {
    subject: 'Reminder: submit your weekly log',
    html: layout({
      heading: 'Your weekly log is due',
      paragraphs: [
        `Hi${escapeHtml(name)}, this is a friendly reminder to submit your weekly activity log.`,
        `It only takes a minute and keeps your club's numbers up to date.`,
      ],
      ctaLabel: 'Submit your log',
      ctaUrl: opts.url,
    }),
    text: textFooter(`Reminder: submit your weekly activity log here: ${opts.url}`, true),
  };
}

export function chatMentionEmail(opts: {
  authorName: string;
  channelName: string;
  snippet: string;
  url: string;
}): RenderedEmail {
  return {
    subject: `${opts.authorName} mentioned you in #${opts.channelName}`,
    html: layout({
      heading: `${opts.authorName} mentioned you`,
      paragraphs: [
        `In <strong>#${escapeHtml(opts.channelName)}</strong>:`,
        quote(escapeHtml(opts.snippet)),
      ],
      ctaLabel: 'Open chat',
      ctaUrl: opts.url,
    }),
    text: textFooter(`${opts.authorName} mentioned you in #${opts.channelName}: ${opts.snippet}\n\nOpen chat: ${opts.url}`, true),
  };
}

// Sent to club directors and admins when a member reports a chat message.
// Always sent (not subject to notification preferences): acting on reports
// within 24 hours is part of the App Store user-generated-content rules.
export function chatReportEmail(opts: {
  reportedName: string;
  reason: string;
  where: string;
  snippet: string;
  url: string;
}): RenderedEmail {
  return {
    subject: `Chat report: ${opts.reportedName} (${opts.reason})`,
    html: layout({
      heading: 'A chat message was reported',
      paragraphs: [
        `A member reported a message from <strong>${escapeHtml(opts.reportedName)}</strong> in ${escapeHtml(opts.where)} for <strong>${escapeHtml(opts.reason)}</strong>.`,
        opts.snippet ? quote(escapeHtml(opts.snippet)) : '',
        `Please review it within 24 hours: remove the message, suspend the member from chat, or dismiss the report.`,
      ].filter(Boolean),
      ctaLabel: 'Review report',
      ctaUrl: opts.url,
      footer: `You're receiving this because you moderate chat as a ${BRAND} director or admin.`,
    }),
    text: textFooter(`A member reported a message from ${opts.reportedName} in ${opts.where} for ${opts.reason}.\n\n${opts.snippet}\n\nReview it within 24 hours: ${opts.url}`, false),
  };
}

// Sent to the blocked member's club directors and all admins when a member
// blocks someone in chat (App Store Guideline 1.2: blocking notifies the
// developer). Never sent to the blocked member.
export function chatBlockEmail(opts: {
  blockerName: string;
  blockedName: string;
  at: Date;
  profileUrl: string;
  reportsUrl: string;
}): RenderedEmail {
  // dateStyle/timeStyle can't be combined with timeZoneName (it throws
  // "Invalid option"), so spell the date and time parts out.
  const when = opts.at.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Chicago',
    timeZoneName: 'short',
  });
  return {
    subject: `Chat block: ${opts.blockerName} blocked ${opts.blockedName}`,
    html: layout({
      heading: 'A member was blocked in chat',
      paragraphs: [
        `<strong>${escapeHtml(opts.blockerName)}</strong> blocked <strong>${escapeHtml(opts.blockedName)}</strong> on ${escapeHtml(when)}. ${escapeHtml(opts.blockedName)}'s messages are now hidden from ${escapeHtml(opts.blockerName)} and neither can direct message the other.`,
        `Blocking can signal abusive behaviour. Check for related reports at <a href="${escapeHtml(opts.reportsUrl)}" style="color:${PRIMARY};">Chat Reports</a>, and suspend the member from chat from their profile if needed.`,
      ],
      ctaLabel: `View ${opts.blockedName}'s profile`,
      ctaUrl: opts.profileUrl,
      footer: `You're receiving this because you moderate chat as a ${BRAND} director or admin.`,
    }),
    text: textFooter(`${opts.blockerName} blocked ${opts.blockedName} on ${when}.\n\nProfile: ${opts.profileUrl}\nChat reports: ${opts.reportsUrl}`, false),
  };
}

// Sent to a visitor right after they check in / pre-register. Introduces
// membership + its benefits and invites them back to a future meeting. The CTA
// points at the public application page. Non-transactional and best-effort:
// callers must never let a failure block the check-in (see submitVisitor.ts).
export function visitorWelcomeEmail(opts: { firstName?: string; clubName?: string; applyUrl: string }): RenderedEmail {
  const name = opts.firstName ? `, ${opts.firstName}` : '';
  const club = opts.clubName ? escapeHtml(opts.clubName) : 'our club';
  return {
    subject: `Thanks for visiting ${BRAND}`,
    html: layout({
      heading: 'Thanks for visiting!',
      paragraphs: [
        `It was great having you${escapeHtml(name)} at ${club}. We'd love to see you again at a future meeting.`,
        `<strong>${BRAND}</strong> is a community of business owners who help each other grow through trusted referrals, weekly accountability, and a supportive network. As a member you get:`,
        `${BULLET} A dedicated seat in your club's referral network<br/>` +
          `${BULLET} Weekly meetings to build relationships and pass business<br/>` +
          `${BULLET} Member directory, group chat, and your activity dashboard<br/>` +
          `${BULLET} The accountability and connections to grow your business`,
        `If that sounds like a fit, you can apply for membership below — and either way, come join us at the next meeting.`,
      ],
      ctaLabel: 'Learn about membership',
      ctaUrl: opts.applyUrl,
      footer: `You're receiving this because you checked in as a visitor at ${club}. No account is created from this email.`,
    }),
    text: textFooter(`It was great having you${name} at ${opts.clubName || 'our club'}. We'd love to see you again at a future meeting.\n\n` +
      `${BRAND} is a community of business owners who help each other grow through trusted referrals, weekly accountability, and a supportive network. As a member you get a seat in your club's referral network, weekly meetings, the member directory and chat, and your activity dashboard.\n\n` +
      `Learn about membership and apply here: ${opts.applyUrl}\n\n` +
      `Either way, come join us at the next meeting!`, false),
  };
}

// Mobile app onboarding email. Sent once, right after a new member sets their
// first password (lib/notifications/memberApp.ts). Copy follows the marketing
// site's brand voice: no contractions, no em dashes. Store links match the
// website's src/lib/mobile-app.ts.
const APP_STORE_URL = 'https://apps.apple.com/us/app/thinkbiz/id6814689852';
const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=solutions.thinkbiz.app';

// Feature screenshots for the app email, in a two-column grid. Images are
// 480x720 JPEGs (the top of the website's src/lib/mobile-app.ts screenshots)
// served from public/email/app, shown at 240px wide for retina sharpness.
type AppShot = { file: string; title: string; caption: string; alt: string };
const APP_SCREENSHOTS: AppShot[] = [
  { file: 'dashboard', title: 'Success Tracking', caption: 'See what your membership has produced.', alt: 'ThinkBiz app dashboard showing total revenue, visitors brought, one-to-ones and members thanked' },
  { file: 'weekly-log', title: 'Weekly Activity Log', caption: 'Log your week in about a minute.', alt: 'ThinkBiz app form for logging weekly visitors, one-to-ones, referrals given and closed business' },
  { file: 'directory', title: 'Member Directory', caption: 'Find the right person to refer.', alt: 'ThinkBiz app member directory with search and filters for club, area and job type' },
  { file: 'learn', title: 'Learn', caption: 'Courses included with your membership.', alt: 'ThinkBiz app Learn screen listing the course How to Run and Grow Your Club' },
];

function screenshotGrid(shots: AppShot[]): Block {
  const cell = (s: AppShot, i: number) => `<td width="50%" valign="top" style="width:50%;padding:${i % 2 ? '0 0 20px 8px' : '0 8px 20px 0'};">
              <img src="${ASSET_BASE}/email/app/${s.file}.jpg" width="240" alt="${escapeHtml(s.alt)}" style="display:block;width:100%;max-width:240px;height:auto;border:1px solid ${CREAM_LINE};border-radius:12px;background:${CREAM};" />
              <p style="margin:10px 0 0;font-family:${FONT};font-size:14px;font-weight:900;color:${INK};">${escapeHtml(s.title)}</p>
              <p style="margin:2px 0 0;font-family:${FONT};font-size:13px;line-height:1.45;color:${MUTED_TEXT};">${escapeHtml(s.caption)}</p>
            </td>`;
  const rows: string[] = [];
  for (let i = 0; i < shots.length; i += 2) rows.push(`<tr>${shots.slice(i, i + 2).map((s, j) => cell(s, j)).join('')}</tr>`);
  return {
    block: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0;">
          ${rows.join('\n          ')}
        </table>`,
  };
}

export function memberAppOnboardingEmail(opts: { firstName?: string; dashboardUrl: string; webUrl: string }): RenderedEmail {
  const name = opts.firstName ? `, ${opts.firstName}` : '';
  const webHost = opts.webUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const storeButton = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;background:#000000;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;margin:0 8px 8px 0;">${label}</a>`;
  const steps: [string, string][] = [
    ['Log your week.', 'It takes about a minute: visitors brought, one-to-ones, referrals given, and a thank-you for business you closed.'],
    ['Choose your notifications.', 'Get chat messages and weekly log reminders by push, email, both, or not at all. Set this in your profile.'],
    ['Find your check-in code.', 'Open My Check-In Code from the menu before your next meeting.'],
    ['Search the member directory.', 'Find the right person to refer in any ThinkBiz club across Oklahoma and beyond, by club, area, or profession.'],
    ['Say hello in chat.', 'Message your club channel or one member directly. Referrals do not wait for the next meeting.'],
    ['Start a course.', 'How to Run and Grow Your Club is waiting in Learn, included with your membership.'],
  ];
  return {
    subject: 'Get the ThinkBiz app on your phone',
    html: layout({
      heading: 'Your membership, on your phone',
      paragraphs: [
        `Welcome to ${BRAND}${escapeHtml(name)}. Every member gets the ThinkBiz app for iPhone and Android. It keeps your referrals, your club, and your results in one place between meetings.`,
        `Download it, then sign in with the same email and password you use for your membership.`,
        storeButton(APP_STORE_URL, 'Download on the App Store') + storeButton(GOOGLE_PLAY_URL, 'Get it on Google Play'),
        screenshotGrid(APP_SCREENSHOTS),
        `<strong>A good first week in the app:</strong><br/>` +
          steps.map(([title, body]) => `${BULLET} <strong>${title}</strong> ${body}`).join('<br/>'),
        `As you log each week, Success Tracking adds up what your membership has produced: revenue closed from member referrals, visitors, one-to-ones, and members thanked, with trends for the last 12 months.`,
        `Prefer a computer? The same tools are at <a href="${escapeHtml(opts.webUrl)}" style="color:${PRIMARY};">${escapeHtml(webHost)}</a>.`,
      ],
      ctaLabel: 'Open your dashboard',
      ctaUrl: opts.dashboardUrl,
      footer: `You are receiving this because you are a member of ${BRAND}. Questions about the app? Ask your club director.`,
    }),
    text: textFooter(`Welcome to ${BRAND}${name}. Every member gets the ThinkBiz app for iPhone and Android. It keeps your referrals, your club, and your results in one place between meetings.\n\n` +
      `Download it, then sign in with the same email and password you use for your membership.\n` +
      `App Store: ${APP_STORE_URL}\nGoogle Play: ${GOOGLE_PLAY_URL}\n\n` +
      `A good first week in the app:\n` +
      steps.map(([title, body]) => `- ${title} ${body}`).join('\n') +
      `\n\nPrefer a computer? The same tools are at ${opts.webUrl}.\n\nOpen your dashboard: ${opts.dashboardUrl}`, false),
  };
}

// Profile completion email. Sent once, 3 days after a new member sets their
// password (app/api/cron/profile-nudge -> lib/notifications/profileNudge.ts),
// and only when their profile still has gaps or the app has not been seen on
// their phone. It follows the app welcome email above, so it lists only what
// is still missing and repeats the store links only when the app is missing.
// Brand voice: no contractions, no em dashes.
export interface ProfileGapItem {
  label: string;
  why: string;
}

function checklist(items: ProfileGapItem[]): Block {
  const rows = items
    .map(
      (g) => `<tr>
            <td width="34" valign="top" style="width:34px;padding:0 0 14px;">
              <div style="width:22px;height:22px;border:2px solid ${TEAL};border-radius:6px;background:#ffffff;font-size:0;line-height:0;">&nbsp;</div>
            </td>
            <td valign="top" style="padding:0 0 14px;font-family:${FONT};">
              <p style="margin:0;font-size:16px;font-weight:900;line-height:1.4;color:${INK};">${escapeHtml(g.label)}</p>
              <p style="margin:2px 0 0;font-size:14px;line-height:1.5;color:${MUTED_TEXT};">${escapeHtml(g.why)}</p>
            </td>
          </tr>`,
    )
    .join('\n          ');
  return {
    block: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 12px;background:${CREAM};border-radius:12px;">
          <tr><td style="padding:20px 20px 6px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${rows}
            </table>
          </td></tr>
        </table>`,
  };
}

export function profileCompletionEmail(opts: {
  firstName?: string;
  gaps: ProfileGapItem[];
  hasApp: boolean;
  profileUrl: string;
}): RenderedEmail {
  const greeting = opts.firstName ? `Hi ${opts.firstName},` : 'Hi there,';
  const gaps = opts.gaps;
  const count = gaps.length;
  const storeButton = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;background:#000000;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;margin:0 8px 8px 0;">${label}</a>`;

  const subject = count
    ? `Your ThinkBiz profile is almost ready`
    : `One more step: get the ThinkBiz app`;
  const heading = count ? 'Finish your member profile' : 'Get the app on your phone';
  const intro = count
    ? `Your profile is how members across ThinkBiz decide who to refer. Members with a full profile are easier to find in the directory and easier to recommend. Here ${count === 1 ? 'is the one thing' : `are the ${count} things`} still missing from yours:`
    : `Your profile looks great. The last step is putting ThinkBiz on your phone so referrals, chat, and your weekly log are always with you.`;
  const appBlock = opts.hasApp
    ? []
    : [
        count
          ? `<strong>Do not have the app yet?</strong> It is the fastest way to finish. Download it, sign in with your membership email and password, and tap My Account in the menu.`
          : `Download it, then sign in with the same email and password you use for your membership.`,
        storeButton(APP_STORE_URL, 'Download on the App Store') + storeButton(GOOGLE_PLAY_URL, 'Get it on Google Play'),
      ];
  const paragraphs: Paragraph[] = [
    escapeHtml(greeting),
    intro,
    ...(count ? [checklist(gaps)] : []),
    ...(count ? [`It takes about five minutes.${opts.hasApp ? ' Open the app and tap My Account in the menu, or use the button below.' : ''}`] : []),
    ...appBlock,
  ];

  const textGaps = gaps.map((g) => `[ ] ${g.label}: ${g.why}`).join('\n');
  const textApp = opts.hasApp
    ? ''
    : `\n\n${count ? 'Do not have the app yet? It is the fastest way to finish. Download it, sign in with your membership email and password, and tap My Account in the menu.' : 'Download it, then sign in with the same email and password you use for your membership.'}\nApp Store: ${APP_STORE_URL}\nGoogle Play: ${GOOGLE_PLAY_URL}`;

  return {
    subject,
    html: layout({
      heading,
      paragraphs,
      ctaLabel: count ? 'Finish my profile' : 'Open your dashboard',
      ctaUrl: opts.profileUrl,
      footer: `You are receiving this because you recently joined ${BRAND}. This is a one-time reminder. Questions? Ask your club director.`,
    }),
    text: textFooter(
      `${greeting}\n\n${intro}` +
        (count ? `\n\n${textGaps}\n\nIt takes about five minutes.` : '') +
        textApp +
        `\n\n${count ? 'Finish my profile' : 'Open your dashboard'}: ${opts.profileUrl}`,
      false,
    ),
  };
}

// ─── Featured presenter rotation ─────────────────────────────────────────────

// Weekly reminder to the member presenting at this week's meeting.
export function speakerReminderEmail(opts: {
  firstName?: string;
  clubName: string;
  dateLabel: string;
  url: string;
}): RenderedEmail {
  const name = opts.firstName ? ` ${opts.firstName}` : '';
  return {
    subject: `You are this week's featured presenter (${opts.dateLabel})`,
    html: layout({
      heading: 'You are presenting this week',
      paragraphs: [
        `Hi${escapeHtml(name)}, you are the featured presenter at <strong>${escapeHtml(opts.clubName)}</strong> on <strong>${escapeHtml(opts.dateLabel)}</strong>.`,
        'Take a few minutes to plan what you will share so your club knows exactly how to refer business to you.',
        'If you cannot make it, let your club director know as soon as you can so they can arrange a swap.',
      ],
      ctaLabel: 'View the presenter schedule',
      ctaUrl: opts.url,
    }),
    text: textFooter(
      `Hi${name}, you are the featured presenter at ${opts.clubName} on ${opts.dateLabel}.\n\nIf you cannot make it, let your club director know as soon as you can.\n\nPresenter schedule: ${opts.url}`,
      true,
    ),
  };
}

// Sent right away to the member who moves into a leaving member's slot.
export function speakerReplacementEmail(opts: {
  firstName?: string;
  clubName: string;
  dateLabel: string;
  url: string;
}): RenderedEmail {
  const name = opts.firstName ? ` ${opts.firstName}` : '';
  return {
    subject: `Schedule change: you now present on ${opts.dateLabel}`,
    html: layout({
      heading: 'Your presenter date moved up',
      paragraphs: [
        `Hi${escapeHtml(name)}, a member left the featured presenter rotation at <strong>${escapeHtml(opts.clubName)}</strong>, so the schedule moved up one week.`,
        `You are now the featured presenter on <strong>${escapeHtml(opts.dateLabel)}</strong>.`,
        'If that date does not work for you, reach out to your club director so they can arrange a swap.',
      ],
      ctaLabel: 'View the presenter schedule',
      ctaUrl: opts.url,
    }),
    text: textFooter(
      `Hi${name}, a member left the featured presenter rotation at ${opts.clubName}, so the schedule moved up one week.\n\nYou are now the featured presenter on ${opts.dateLabel}.\n\nIf that date does not work for you, reach out to your club director.\n\nPresenter schedule: ${opts.url}`,
      true,
    ),
  };
}

// Sent when a director changes the order after this week's reminder went
// out, to the member who was reminded but no longer presents that day.
export function speakerUnscheduledEmail(opts: {
  firstName?: string;
  clubName: string;
  dateLabel: string;
  url: string;
}): RenderedEmail {
  const name = opts.firstName ? ` ${opts.firstName}` : '';
  return {
    subject: `Schedule change: you are not presenting on ${opts.dateLabel}`,
    html: layout({
      heading: 'Your presenter date changed',
      paragraphs: [
        `Hi${escapeHtml(name)}, your club director updated the featured presenter order at <strong>${escapeHtml(opts.clubName)}</strong>.`,
        `You are no longer the featured presenter on <strong>${escapeHtml(opts.dateLabel)}</strong>. Your next date is on the presenter schedule.`,
      ],
      ctaLabel: 'View the presenter schedule',
      ctaUrl: opts.url,
    }),
    text: textFooter(
      `Hi${name}, your club director updated the featured presenter order at ${opts.clubName}.\n\nYou are no longer the featured presenter on ${opts.dateLabel}. Your next date is on the presenter schedule.\n\nPresenter schedule: ${opts.url}`,
      true,
    ),
  };
}

// Sent to both members when a director trades their presenter dates.
export function speakerDateChangedEmail(opts: {
  firstName?: string;
  clubName: string;
  oldDateLabel: string | null;
  newDateLabel: string;
  url: string;
}): RenderedEmail {
  const name = opts.firstName ? ` ${opts.firstName}` : '';
  const was = opts.oldDateLabel ? ` instead of ${opts.oldDateLabel}` : '';
  return {
    subject: `Schedule change: you now present on ${opts.newDateLabel}`,
    html: layout({
      heading: 'Your presenter date changed',
      paragraphs: [
        `Hi${escapeHtml(name)}, your club director updated the featured presenter schedule at <strong>${escapeHtml(opts.clubName)}</strong>.`,
        `You are now the featured presenter on <strong>${escapeHtml(opts.newDateLabel)}</strong>${escapeHtml(was)}.`,
        'If that date does not work for you, reach out to your club director so they can arrange a swap.',
      ],
      ctaLabel: 'View the presenter schedule',
      ctaUrl: opts.url,
    }),
    text: textFooter(
      `Hi${name}, your club director updated the featured presenter schedule at ${opts.clubName}.\n\nYou are now the featured presenter on ${opts.newDateLabel}${was}.\n\nIf that date does not work for you, reach out to your club director.\n\nPresenter schedule: ${opts.url}`,
      true,
    ),
  };
}

// Sent to the club's directors when a member leaves the rotation.
export function speakerDirectorAlertEmail(opts: {
  clubName: string;
  leavingName: string;
  reasonLabel: string;
  dateLabel: string | null;
  replacementName: string | null;
  replacementEmail: string | null;
  replacementPhone: string | null;
  url: string;
}): RenderedEmail {
  const contact = [opts.replacementEmail, opts.replacementPhone].filter(Boolean).join(' · ');
  const paragraphs: Paragraph[] = [
    `<strong>${escapeHtml(opts.leavingName)}</strong> left the featured presenter rotation at <strong>${escapeHtml(opts.clubName)}</strong> (${escapeHtml(opts.reasonLabel)}). Everyone after them moved up one week.`,
  ];
  let text = `${opts.leavingName} left the featured presenter rotation at ${opts.clubName} (${opts.reasonLabel}). Everyone after them moved up one week.`;
  if (opts.replacementName && opts.dateLabel) {
    paragraphs.push(
      `<strong>${escapeHtml(opts.replacementName)}</strong> now presents on <strong>${escapeHtml(opts.dateLabel)}</strong>. Please reach out to confirm they are ready.`,
    );
    text += `\n\n${opts.replacementName} now presents on ${opts.dateLabel}. Please reach out to confirm they are ready.`;
    if (contact) {
      paragraphs.push(quote(escapeHtml(contact)));
      text += `\nContact: ${contact}`;
    }
  } else {
    paragraphs.push('The rotation is now empty. Add members from the presenter schedule page.');
    text += '\n\nThe rotation is now empty.';
  }
  return {
    subject: `Presenter change at ${opts.clubName}${opts.dateLabel ? ` for ${opts.dateLabel}` : ''}`,
    html: layout({
      heading: 'Featured presenter change',
      paragraphs,
      ctaLabel: 'Open the presenter schedule',
      ctaUrl: opts.url,
    }),
    text: textFooter(`${text}\n\nPresenter schedule: ${opts.url}`, true),
  };
}
