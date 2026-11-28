// Turns the YouTube / Vimeo link an admin pastes into something we can embed.
//
// Videos are hosted on those services (unlisted), never uploaded to us. We
// keep the link exactly as pasted and parse it on the way out, so a link we
// could not parse yesterday starts working when this file learns its shape.

export type VideoProvider = 'youtube' | 'vimeo';

export interface ParsedVideo {
  provider: VideoProvider;
  id: string;
  // Vimeo's privacy hash for unlisted videos (vimeo.com/<id>/<hash>).
  hash: string | null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;
const VIMEO_HASH = /^[A-Za-z0-9]{6,20}$/;

export function parseVideoUrl(input: string | null | undefined): ParsedVideo | null {
  const raw = (input || '').trim();
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    return youtube(parts[0]);
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'music.youtube.com') {
    if (parts[0] === 'watch') return youtube(url.searchParams.get('v'));
    if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) return youtube(parts[1]);
    return null;
  }

  if (host === 'vimeo.com') {
    // vimeo.com/<id>, vimeo.com/<id>/<hash>, vimeo.com/channels/x/<id>,
    // vimeo.com/showcase/<n>/video/<id>
    // In a showcase link the first number is the showcase, not the video.
    const from = parts[0] === 'showcase' ? parts.indexOf('video') + 1 : 0;
    const idIndex = parts.findIndex((p, i) => i >= from && VIMEO_ID.test(p));
    if (parts[0] === 'showcase' && from === 0) return null;
    if (idIndex === -1) return null;
    const next = parts[idIndex + 1];
    const hash = url.searchParams.get('h') || (next && VIMEO_HASH.test(next) && !VIMEO_ID.test(next) ? next : null);
    return { provider: 'vimeo', id: parts[idIndex], hash: hash && VIMEO_HASH.test(hash) ? hash : null };
  }

  if (host === 'player.vimeo.com' && parts[0] === 'video' && VIMEO_ID.test(parts[1] || '')) {
    const hash = url.searchParams.get('h');
    return { provider: 'vimeo', id: parts[1], hash: hash && VIMEO_HASH.test(hash) ? hash : null };
  }

  return null;
}

function youtube(id: string | null | undefined): ParsedVideo | null {
  return id && YOUTUBE_ID.test(id) ? { provider: 'youtube', id, hash: null } : null;
}

// The iframe src. `playsinline` keeps iOS from forcing fullscreen the moment a
// member presses play; `start` resumes where they left off.
export function embedUrl(video: ParsedVideo, startSeconds = 0, origin?: string): string {
  const start = Math.max(0, Math.floor(startSeconds));
  if (video.provider === 'youtube') {
    const params = new URLSearchParams({
      enablejsapi: '1',
      playsinline: '1',
      rel: '0',
      modestbranding: '1',
    });
    if (start > 0) params.set('start', String(start));
    if (origin) params.set('origin', origin);
    return `https://www.youtube-nocookie.com/embed/${video.id}?${params}`;
  }
  const params = new URLSearchParams({ playsinline: '1', dnt: '1', title: '0', byline: '0', portrait: '0' });
  if (video.hash) params.set('h', video.hash);
  return `https://player.vimeo.com/video/${video.id}?${params}${start > 0 ? `#t=${start}s` : ''}`;
}
