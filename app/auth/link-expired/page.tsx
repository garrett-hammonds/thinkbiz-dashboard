import Link from 'next/link';
import SubmitButton from '@/components/SubmitButton';
import { requestNewLink } from './actions';

// Where every expired or already-used sign-in link lands (see
// app/auth/confirm/actions.ts). Instead of sending people to "Forgot password",
// which reads wrong for a brand-new member who never had a password, it offers
// a fresh link with one press. Links we send carry the recipient's email, so it
// is usually filled in already.
export default async function LinkExpiredPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; error?: string; sent?: string }>;
}) {
  const { email, error, sent } = await searchParams;

  return (
    <div className="page-shell bg-background flex flex-col">
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-xl border border-gray-100 shadow-card p-8">
          {sent ? (
            <>
              <h1 className="text-3xl font-bold leading-snug text-foreground text-center mb-2">Check your email</h1>
              <p className="text-sm text-gray-500 text-center">
                If that email belongs to a ThinkBiz member, a new sign-in link is on its way. It can take a minute
                to arrive, so check your spam or junk folder too.
              </p>
            </>
          ) : (
            <>
              <h1 className="text-3xl font-bold leading-snug text-foreground text-center mb-2">
                That link has expired
              </h1>
              <p className="text-sm text-gray-500 text-center mb-6">
                Sign-in links work once and expire after a day. No problem: we will email you a new one.
              </p>

              <form action={requestNewLink}>
                <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                  Your email
                </label>
                <input
                  id="email"
                  type="email"
                  name="email"
                  required
                  defaultValue={email ?? ''}
                  autoComplete="email"
                  className="w-full rounded-lg border border-gray-300 p-3 text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-colors mb-4"
                />
                <SubmitButton
                  pendingLabel="Sending link…"
                  className="w-full bg-primary text-white hover:bg-secondary rounded-lg px-6 py-3 font-semibold transition-colors duration-200 focus-visible:outline-primary"
                >
                  Send me a new link
                </SubmitButton>
              </form>
            </>
          )}

          {error && <div className="mt-4 text-center text-sm font-medium text-destructive">{error}</div>}

          <Link href="/login" className="text-sm text-gray-500 hover:text-primary transition-colors block text-center mt-6">
            Back to login
          </Link>
        </div>
      </main>
    </div>
  );
}
