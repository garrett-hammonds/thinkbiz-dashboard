'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/reportClientError';

// Shared body of app/error.tsx and app/global-error.tsx. Replaces Next's bare
// "This page couldn't load" screen with steps a member can act on, and reports
// the error (with browser and device) so we can see what broke.
//
// Plain markup and inline styles only: global-error renders without the root
// layout, so the app's CSS may not be loaded.
export default function ErrorFallback({
  error,
  boundary,
}: {
  error: Error & { digest?: string };
  boundary: string;
}) {
  useEffect(() => {
    reportClientError(error, boundary);
  }, [error, boundary]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: '#f5f6f8',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        color: '#1f2937',
      }}
    >
      <div
        style={{
          maxWidth: '380px',
          width: '100%',
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e5e7eb',
          padding: '28px 24px',
          textAlign: 'center',
        }}
      >
        <h1 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 12px' }}>
          Something went wrong
        </h1>
        <p style={{ fontSize: '15px', lineHeight: 1.5, margin: '0 0 12px' }}>
          This page did not load on your device. We have been notified.
        </p>
        <p style={{ fontSize: '14px', lineHeight: 1.5, margin: '0 0 20px', color: '#4b5563' }}>
          If it keeps happening, update your phone or browser to the latest version, or sign in
          from a computer. You can also email{' '}
          <a href="mailto:team@thinkbiz.solutions" style={{ color: '#086788' }}>
            team@thinkbiz.solutions
          </a>
          .
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            width: '100%',
            padding: '12px',
            borderRadius: '8px',
            border: 'none',
            background: '#086788',
            color: '#ffffff',
            fontSize: '15px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
