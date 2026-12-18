import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp } from '@/utils/requestIp';

export const dynamic = 'force-dynamic';

// Receives crashes from the error pages (lib/reportClientError.ts) and writes
// them to the server log, where they show up in Vercel's runtime errors with
// the member's browser and device. Unauthenticated because a crash can happen
// before sign-in (the login page). It only logs: nothing is stored or sent on,
// fields are trimmed, and each IP is rate limited.
function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  return value.slice(0, max);
}

export async function POST(request: Request) {
  const ip = clientIp(request.headers);
  if (!(await checkRateLimit(`client-error:ip:${ip}`, 20, '10 m')).ok) {
    return new NextResponse(null, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 8000) return new NextResponse(null, { status: 413 });
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  console.error(
    '[client-error]',
    JSON.stringify({
      boundary: text(body.boundary, 20),
      message: text(body.message, 500),
      name: text(body.name, 100),
      digest: text(body.digest, 100),
      path: text(body.path, 300),
      native: body.native === true,
      userAgent: text(body.userAgent, 400) ?? text(request.headers.get('user-agent'), 400),
      stack: text(body.stack, 2000),
    }),
  );

  return new NextResponse(null, { status: 204 });
}
