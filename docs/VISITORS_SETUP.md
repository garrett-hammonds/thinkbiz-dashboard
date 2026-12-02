# Visitors — setup & how it works

The visitor list lets any active club member see who pre-registered or checked
in at a meeting, so they can follow up before/after. It also replaces the old
Google Form + QR code with an in-app public check-in form.

## 1. Apply the migration

Run `supabase/migrations/20260624_club_visitors.sql` in the Supabase SQL editor
(or `supabase db push`). It creates the `visitors` table, the
`visitor_member_club()` / `visitor_is_admin()` / `visitor_can_moderate()` helper
functions, and the RLS policies.

## 2. Environment

The QR page uses the existing `NEXT_PUBLIC_SITE_URL` to build the public
check-in URL, so make sure it's set to the live site (e.g.
`https://app.thinkbiz.solutions`) in production. `NEXT_PUBLIC_SITE_URL` is also
used to build the "Learn about membership" link in the visitor welcome email
(it points at `/apply`).

One **optional** variable: `FORMSPREE_VISITOR_ENDPOINT`. The form always writes
to the Supabase `visitors` table; when this is set it *also* forwards each entry
to Formspree for an email/dashboard copy. It defaults to the live Formspree form
(`https://formspree.io/f/mgojolqz`) when unset, so set it only to repoint it.

The **visitor welcome email** (below) reuses the existing Resend setup — it
sends only when `RESEND_API_KEY` and `EMAIL_FROM` are configured (the same two
variables that power approval/invite emails). No new variable is required; if
those are unset the send is silently skipped and check-in still succeeds.

## Visitor welcome email (membership invite)

When a visitor checks in **and leaves an email address**, they're sent a
best-effort welcome email (`visitorWelcomeEmail` in `lib/email/templates.ts`,
fired from `app/visit/[clubId]/submitVisitor.ts`). It introduces ThinkBiz
membership and its benefits and invites them back to a future meeting, with a
"Learn about membership" button pointing at `/apply`.

Like the Formspree forward, this is **best-effort**: the `visitors` row is the
record of truth, so an email failure never blocks a successful check-in. It only
fires for the in-app check-in path. See §5 to also cover direct inserts (e.g.
the marketing-site pre-registration form).

## 3. How it works

- **Public check-in form:** `/visit/<clubId>` — no login required. Visitors
  submit name + email/phone (and optional company, title, notes). Rows are
  inserted into the `visitors` table with `source = 'meeting'` via the anon
  Supabase role — this is the record of truth the app reads from. Each entry is
  then forwarded to Formspree on a **best-effort** basis (an email/dashboard
  copy); a Formspree failure never blocks a successful check-in.
- **QR code for slides:** directors/admins open `/dashboard/visitors/qr` to get
  a printable/downloadable QR code that points at their club's `/visit/<clubId>`
  URL. Put it on your meeting slides.
- **Visitor list:** `/dashboard/visitors` — every active member sees their own
  club's visitors (scoped by `current_club_id` via RLS). Email/phone render as
  `mailto:`/`tel:` links. Directors/admins can remove spam/duplicates.

## 4. Re-pointing the marketing-site preregistration form (later)

The marketing site's preregistration form can write directly into this same
table so pre-registrations show up in the app. Insert with the anon key and use
`source = 'preregistration'`:

```js
await supabase.from('visitors').insert({
  club_id: '<the club uuid>',
  first_name: 'Jane',
  last_name: 'Doe',
  email: 'jane@example.com',   // email and/or phone required
  phone: '555-123-4567',
  company_name: 'Acme Co',     // optional
  title: 'Founder',            // optional
  notes: 'Found us on LinkedIn',// optional
  source: 'preregistration',
});
```

`visited_on` defaults to the current date; pass it explicitly if you want the
meeting date the visitor registered for.

## 5. Welcome email on *every* insert (database webhook)

The welcome email is sent by one dispatcher, `lib/notifications/visitor.ts`,
which is triggered from two places:

- the public check-in action (`app/visit/[clubId]/submitVisitor.ts`), right
  after it inserts the row, so check-ins work with no extra setup; and
- `POST /api/webhooks/visitor-created`, the target of a Supabase **Database
  Webhook** on `public.visitors` INSERT, so rows written any other way (such as
  the pre-registration form in section 4) are welcomed too.

The dispatcher claims each row atomically through `visitors.welcomed_at`
(migration `20261202000100_visitor_welcomed_at.sql`), so both triggers can fire
without a double send. It also skips an address that was already welcomed in
the last 24 hours, and rows with no email.

To set up the webhook (**Database -> Webhooks** in Supabase):

- Table: `public.visitors`, Events: **Insert**
- HTTP Request, **POST** to `https://app.thinkbiz.solutions/api/webhooks/visitor-created`
- HTTP header: `x-webhook-secret: <CHAT_WEBHOOK_SECRET>` (the same secret as the
  chat webhook)

Apply the migration before deploying this code: without `welcomed_at` the
dispatcher cannot claim rows and no welcome email is sent.
