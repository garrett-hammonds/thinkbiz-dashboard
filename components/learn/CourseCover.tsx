import { GraduationCap } from 'lucide-react';

// A course's cover image, or a branded placeholder when the admin has not
// uploaded one — so a course without artwork still looks finished.
export function CourseCover({
  src,
  className = '',
}: {
  src: string | null;
  className?: string;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        loading="lazy"
        className={`aspect-video w-full object-cover ${className}`}
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`flex aspect-video w-full items-center justify-center bg-gradient-to-br from-secondary to-primary ${className}`}
    >
      <GraduationCap className="h-12 w-12 text-white/80" />
    </div>
  );
}
