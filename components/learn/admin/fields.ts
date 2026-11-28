// Shared form classes for the course builder, so every field looks the same.
// Inputs are text-base (16px+) so iOS does not zoom the page on focus, and
// every button is at least 44px tall so it is easy to hit on a phone.
export const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-base text-gray-900 placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30';
export const labelClass = 'mb-1 block text-sm font-semibold text-foreground';
export const hintClass = 'mt-1 text-sm text-muted-foreground';
export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 font-semibold text-white transition-colors hover:bg-secondary focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60';
export const outlineButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border-2 border-primary px-5 py-2 font-semibold text-primary transition-colors hover:bg-primary hover:text-white disabled:cursor-not-allowed disabled:opacity-60';
export const iconButton =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30';
export const cardClass = 'rounded-xl border border-gray-100 bg-white p-5 shadow-card sm:p-6';
