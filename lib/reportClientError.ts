// Sends a crash that reached an error page to /api/client-error, so it shows
// up in the Vercel logs with the member's browser and device. Without this a
// crash inside the member's browser leaves no trace on our side.
//
// Written for old browsers on purpose: it runs exactly when something in the
// page failed, possibly because the browser is missing a newer feature, so it
// sticks to plain XMLHttpRequest and never throws.
export function reportClientError(error: Error & { digest?: string }, boundary: string): void {
  try {
    if (typeof window === 'undefined') return;
    const body = JSON.stringify({
      boundary: boundary,
      message: String((error && error.message) || error),
      name: error && error.name,
      digest: error && error.digest,
      stack: error && error.stack ? String(error.stack).slice(0, 2000) : undefined,
      // Path only: query strings can carry one-time tokens (e.g. token_hash
      // on /auth/confirm) that must never reach the logs.
      path: window.location.pathname,
      userAgent: navigator.userAgent,
      native: !!(window as { Capacitor?: unknown }).Capacitor,
    });
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/client-error', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.send(body);
  } catch {
    // Reporting must never make the error page itself fail.
  }
}
