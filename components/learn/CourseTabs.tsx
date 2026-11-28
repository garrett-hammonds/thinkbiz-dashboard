'use client';

import { useState } from 'react';

// Overview / Contents tabs on the course page. Both panels are rendered on the
// server and passed in; this only switches between them.
export function CourseTabs({
  overview,
  contents,
  initial,
}: {
  overview: React.ReactNode;
  contents: React.ReactNode;
  initial: 'overview' | 'contents';
}) {
  const [tab, setTab] = useState(initial);
  const tabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'contents' as const, label: 'Contents' },
  ];

  return (
    <div>
      <div role="tablist" aria-label="Course sections" className="flex border-b border-gray-200">
        {tabs.map((t) => {
          const selected = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`-mb-px min-h-11 flex-1 border-b-[3px] px-4 py-3 text-sm font-semibold uppercase tracking-wide transition-colors sm:flex-none sm:px-8 ${
                selected
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-gray-500 hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" hidden={tab !== 'overview'} className="pt-6">
        {overview}
      </div>
      <div role="tabpanel" id="panel-contents" aria-labelledby="tab-contents" hidden={tab !== 'contents'} className="pt-6">
        {contents}
      </div>
    </div>
  );
}
