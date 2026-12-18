'use client';

import ErrorFallback from '@/components/ErrorFallback';

// Catches errors in any page under the root layout.
export default function Error({ error }: { error: Error & { digest?: string } }) {
  return <ErrorFallback error={error} boundary="page" />;
}
