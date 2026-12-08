import 'server-only';
import { Resend } from 'resend';
import { UNSUBSCRIBE_MAILTO } from './templates';

// Lazily construct the client so a missing key during build doesn't crash the
// app — notifications are best-effort and sending is guarded by isEmailEnabled().
let cached: Resend | null = null;

function getResend(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  if (!cached) cached = new Resend(key);
  return cached;
}

export function isEmailEnabled(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

// Resend accepts at most 10 API requests per second per account. Anything over
// that is rejected with a 429 and never sent, so bulk sends must stay under it.
const SENDS_PER_SECOND = 8;
const MAX_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimited(error: unknown): boolean {
  const e = error as { name?: string; statusCode?: number } | null;
  return e?.name === 'rate_limit_exceeded' || e?.statusCode === 429;
}

// Sends a single email via Resend. Never throws: returns false on any failure
// so callers (which are themselves best-effort) can carry on. A send rejected
// by Resend's rate limit is retried after a short wait instead of dropped.
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  const resend = getResend();
  const from = process.env.EMAIL_FROM;
  if (!resend || !from) {
    console.warn('[email] RESEND_API_KEY or EMAIL_FROM not set; skipping email send.');
    return false;
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const { error } = await resend.emails.send({
        from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
        // Lets Gmail, Outlook and Apple Mail show their own Unsubscribe button.
        headers: { 'List-Unsubscribe': `<${UNSUBSCRIBE_MAILTO}>` },
      });
      if (!error) return true;
      if (isRateLimited(error) && attempt < MAX_ATTEMPTS) {
        // Wait out the 1-second window, with jitter so retries spread out.
        await sleep(1000 * attempt + Math.floor(Math.random() * 500));
        continue;
      }
      console.error('[email] Resend send failed:', error);
      return false;
    } catch (err) {
      console.error('[email] Resend send threw:', err);
      return false;
    }
  }
  return false;
}

// Sends many emails while staying under Resend's per-second limit: a group of
// SENDS_PER_SECOND at a time, starting a new group at most once per second.
// Returns how many were accepted. Never throws.
export async function sendEmailsThrottled(messages: EmailMessage[]): Promise<number> {
  let sent = 0;
  for (let i = 0; i < messages.length; i += SENDS_PER_SECOND) {
    const started = Date.now();
    const group = messages.slice(i, i + SENDS_PER_SECOND);
    const results = await Promise.all(group.map((m) => sendEmail(m)));
    sent += results.filter(Boolean).length;
    const isLast = i + SENDS_PER_SECOND >= messages.length;
    const elapsed = Date.now() - started;
    if (!isLast && elapsed < 1100) await sleep(1100 - elapsed);
  }
  return sent;
}

export interface EmailDiagnosticResult {
  ok: boolean;
  // Surfaces the reason a send didn't go out so the admin diagnostic can show
  // it (e.g. "domain is not verified", "API key is invalid"). Never throws.
  error?: string;
  from?: string;
}

// Like sendEmail but reports the failure reason instead of swallowing it. Used
// only by the admin diagnostic endpoint — not part of the normal send path.
export async function sendEmailDiagnostic(message: EmailMessage): Promise<EmailDiagnosticResult> {
  const resend = getResend();
  const from = process.env.EMAIL_FROM;
  if (!resend) return { ok: false, error: 'RESEND_API_KEY is not set on the server' };
  if (!from) return { ok: false, error: 'EMAIL_FROM is not set on the server' };

  try {
    const { error } = await resend.emails.send({
      from,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      // Lets Gmail, Outlook and Apple Mail show their own Unsubscribe button.
      headers: { 'List-Unsubscribe': `<${UNSUBSCRIBE_MAILTO}>` },
    });
    if (error) {
      return { ok: false, from, error: (error.message || String(error)).slice(0, 300) };
    }
    return { ok: true, from };
  } catch (err) {
    const e = err as { message?: string };
    return { ok: false, from, error: (e?.message || 'unknown error').toString().slice(0, 300) };
  }
}
