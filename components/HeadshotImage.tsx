'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';

// Renders a member headshot, or `fallback` (usually initials) when there is no
// URL or the image fails to load (file moved or deleted in Storage, network
// error). Keeps a broken-image icon from ever showing in place of a face.
export default function HeadshotImage({
  src,
  alt,
  className,
  style,
  fallback,
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallback: ReactNode;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) return <>{fallback}</>;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      style={style}
      className={className}
      onError={() => setFailedSrc(src)}
    />
  );
}
