'use client';

import { useState } from 'react';
import { sendCardLink } from '@/app/actions/sendCardLink';

// Emails the applicant their "save your card" link again.
export function SendCardLinkButton({ applicationId }: { applicationId: string }) {
  const [isLoading, setIsLoading] = useState(false);

  const handleClick = async () => {
    setIsLoading(true);
    try {
      const res = await sendCardLink(applicationId);
      alert(res.message || (res.success ? 'Card link sent.' : 'Could not send the card link.'));
    } catch {
      alert('An unexpected error occurred.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isLoading}
      className="text-sm font-semibold text-primary underline hover:text-secondary disabled:opacity-50"
    >
      {isLoading ? 'Sending…' : 'Send card link'}
    </button>
  );
}
