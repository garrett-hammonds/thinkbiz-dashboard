import { redirect } from 'next/navigation';
import Link from 'next/link';
import { Mail, CheckCircle2, AlertTriangle } from 'lucide-react';
import { createClient } from '@/utils/supabase/server';
import { getMemberForUser } from '@/utils/supabase/getMember';
import { EMAIL_CATALOG, findCatalogEmail, type CatalogEmail, type EmailAudience } from '@/lib/email/catalog';
import type { RenderedEmail } from '@/lib/email/templates';

export const dynamic = 'force-dynamic';

const AUDIENCE_STYLES: Record<EmailAudience, string> = {
  Members: 'bg-blue-50 text-blue-700',
  'Directors & admins': 'bg-amber-50 text-amber-700',
  Visitors: 'bg-emerald-50 text-emerald-700',
  Applicants: 'bg-violet-50 text-violet-700',
};

// A template that throws would otherwise take the whole page down. Catch it
// and show the error instead, since a template that can't render can't send.
function safeRender(e: CatalogEmail): { email: RenderedEmail | null; error?: string } {
  try {
    return { email: e.render() };
  } catch (err) {
    return { email: null, error: err instanceof Error ? err.message : String(err) };
  }
}

type View = 'html' | 'text';
type Width = 'desktop' | 'mobile';

function hrefFor(id: string, view: View, width: Width): string {
  const params = new URLSearchParams({ email: id });
  if (view !== 'html') params.set('view', view);
  if (width !== 'desktop') params.set('width', width);
  return `/dashboard/emails?${params.toString()}`;
}

// Admin-only catalog of every automated email, with a live render of each
// template using sample data. Read-only: nothing on this page sends email.
export default async function EmailsPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; view?: string; width?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const viewer = await getMemberForUser(supabase, user);
  if (!viewer || !viewer.is_admin) redirect('/access-denied');
  if (!viewer.profile_completed_at) redirect('/onboarding');

  const params = await searchParams;
  const view: View = params.view === 'text' ? 'text' : 'html';
  const width: Width = params.width === 'mobile' ? 'mobile' : 'desktop';
  const selected = findCatalogEmail(params.email);
  const { email: rendered, error: renderError } = safeRender(selected);

  const from = process.env.EMAIL_FROM;
  const sendingOn = !!process.env.RESEND_API_KEY && !!from;

  const tab = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
      active ? 'bg-white text-foreground shadow-sm' : 'text-gray-500 hover:text-foreground'
    }`;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="mb-1 text-4xl font-black leading-tight tracking-tight text-foreground">Emails</h1>
      <p className="mb-6 text-sm font-medium text-muted-foreground">
        Every automated email the dashboard sends, previewed with sample data. Nothing on this page sends an email.
      </p>

      <div
        className={`mb-8 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
          sendingOn ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : 'border-amber-100 bg-amber-50 text-amber-800'
        }`}
      >
        {sendingOn ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        )}
        <p>
          {sendingOn ? (
            <>
              Sending is on. Emails go out from <strong className="break-all">{from}</strong> via Resend.
            </>
          ) : (
            <>Sending is off on this server: RESEND_API_KEY or EMAIL_FROM is not set, so no emails go out.</>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <nav aria-label="Emails">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            {EMAIL_CATALOG.length} emails
          </p>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-100 bg-white shadow-card">
            {EMAIL_CATALOG.map((e) => {
              const active = e.id === selected.id;
              return (
                <li key={e.id}>
                  <Link
                    href={hrefFor(e.id, view, width)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex items-start gap-3 px-4 py-3 transition-colors first:rounded-t-xl last:rounded-b-xl ${
                      active ? 'bg-primary/5' : 'hover:bg-slate-50'
                    }`}
                  >
                    <Mail
                      className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-primary' : 'text-gray-400'}`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-semibold ${active ? 'text-primary' : 'text-foreground'}`}>
                        {e.name}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-gray-500">
                        {safeRender(e).email?.subject ?? 'Template failed to render'}
                      </span>
                      <span
                        className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${AUDIENCE_STYLES[e.audience]}`}
                      >
                        {e.audience}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section className="min-w-0 rounded-xl border border-gray-100 bg-white p-6 shadow-card">
          <h2 className="text-2xl font-bold leading-snug text-foreground">{selected.name}</h2>

          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[140px_minmax(0,1fr)]">
            <dt className="font-medium text-gray-500">Subject</dt>
            <dd className="font-semibold text-foreground">{rendered?.subject ?? '(failed to render)'}</dd>
            <dt className="font-medium text-gray-500">Sent to</dt>
            <dd className="text-gray-900">{selected.recipients}</dd>
            <dt className="font-medium text-gray-500">When it sends</dt>
            <dd className="text-gray-900">{selected.trigger}</dd>
            <dt className="font-medium text-gray-500">Opt out</dt>
            <dd className="text-gray-900">{selected.optOut}</dd>
            <dt className="font-medium text-gray-500">Code</dt>
            <dd className="break-words font-mono text-xs text-gray-600">{selected.source}</dd>
          </dl>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-6">
            <div className="inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Format">
              <Link href={hrefFor(selected.id, 'html', width)} className={tab(view === 'html')} aria-current={view === 'html' ? 'true' : undefined}>
                Email
              </Link>
              <Link href={hrefFor(selected.id, 'text', width)} className={tab(view === 'text')} aria-current={view === 'text' ? 'true' : undefined}>
                Plain text
              </Link>
            </div>
            {view === 'html' && (
              <div className="inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Screen size">
                <Link href={hrefFor(selected.id, view, 'desktop')} className={tab(width === 'desktop')} aria-current={width === 'desktop' ? 'true' : undefined}>
                  Desktop
                </Link>
                <Link href={hrefFor(selected.id, view, 'mobile')} className={tab(width === 'mobile')} aria-current={width === 'mobile' ? 'true' : undefined}>
                  Phone
                </Link>
              </div>
            )}
          </div>

          <div className="mt-4 rounded-lg border border-gray-100 bg-slate-50 p-3 sm:p-4">
            {!rendered ? (
              <p className="rounded-md border border-red-100 bg-red-50 p-4 text-sm text-red-800">
                This template failed to render, so it would fail to send too: {renderError}
              </p>
            ) : view === 'html' ? (
              <iframe
                // Empty sandbox: the template HTML gets no scripts, forms or
                // navigation. Sample links in the preview do not go anywhere.
                sandbox=""
                title={`Preview of ${selected.name}`}
                srcDoc={rendered.html}
                className={`mx-auto block h-[640px] w-full rounded-md border border-gray-200 bg-white ${
                  width === 'mobile' ? 'max-w-[375px]' : ''
                }`}
              />
            ) : (
              <pre className="whitespace-pre-wrap break-words rounded-md border border-gray-200 bg-white p-4 font-mono text-sm text-gray-900">
                {rendered.text}
              </pre>
            )}
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Names, clubs and links are sample data. Real emails use the recipient&apos;s details.
          </p>
        </section>
      </div>
    </main>
  );
}
