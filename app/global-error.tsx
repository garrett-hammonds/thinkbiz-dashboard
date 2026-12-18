'use client';

import ErrorFallback from '@/components/ErrorFallback';

// Catches errors in the root layout itself, where app/error.tsx cannot reach.
// It replaces the whole document, so it renders its own <html> and <body>.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <ErrorFallback error={error} boundary="root" />
      </body>
    </html>
  );
}
