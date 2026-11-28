'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { embedUrl, type ParsedVideo } from '@/lib/lms/video';

// An embedded YouTube / Vimeo video that reports back to the page.
//
// The <iframe> is a plain embed, so the video always plays even if the
// provider's player script is blocked or slow. The script is an enhancement:
// it tells us the playback position (to resume next time) and when the video
// ends (to complete the unit). If it never arrives we call `onUnavailable`
// so the page can offer a manual "Mark complete" instead of leaving a member
// stuck on a course that must be taken in order.

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    YT?: any;
    Vimeo?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApi: Promise<any> | null = null;
function loadYouTubeApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  youtubeApi ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      youtubeApi = null;
      reject(new Error('YouTube player API failed to load'));
    };
    document.head.appendChild(script);
  });
  return youtubeApi;
}

let vimeoApi: Promise<any> | null = null;
function loadVimeoApi(): Promise<any> {
  if (window.Vimeo?.Player) return Promise.resolve(window.Vimeo);
  vimeoApi ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://player.vimeo.com/api/player.js';
    script.async = true;
    script.onload = () => resolve(window.Vimeo);
    script.onerror = () => {
      vimeoApi = null;
      reject(new Error('Vimeo player API failed to load'));
    };
    document.head.appendChild(script);
  });
  return vimeoApi;
}

const subscribeToNothing = () => () => {};

const API_TIMEOUT_MS = 8000;
const POLL_MS = 5000;

export function VideoPlayer({
  video,
  title,
  startSeconds,
  onTime,
  onEnded,
  onUnavailable,
}: {
  video: ParsedVideo;
  title: string;
  startSeconds: number;
  // Called every few seconds while the video is playing.
  onTime: (seconds: number) => void;
  onEnded: () => void;
  onUnavailable: () => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // The embed URL carries the page origin (YouTube's API requires it), which
  // only exists in the browser — so the iframe is added once we are on the
  // client. `start` is frozen at the first render: it is only the resume point.
  const origin = useSyncExternalStore(subscribeToNothing, () => window.location.origin, () => null);
  const [start] = useState(startSeconds);
  const src = origin ? embedUrl(video, start, origin) : null;

  // Latest callbacks, read through a ref so the player is set up once.
  const handlers = useRef({ onTime, onEnded, onUnavailable });
  useEffect(() => {
    handlers.current = { onTime, onEnded, onUnavailable };
  });

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!src || !iframe) return;

    let cancelled = false;
    let ready = false;
    let poll: ReturnType<typeof setInterval> | undefined;

    const timeout = setTimeout(() => {
      if (!ready && !cancelled) handlers.current.onUnavailable();
    }, API_TIMEOUT_MS);
    const fail = () => {
      if (!cancelled) handlers.current.onUnavailable();
    };

    if (video.provider === 'youtube') {
      loadYouTubeApi()
        .then((YT) => {
          if (cancelled) return;
          const player = new YT.Player(iframe, {
            events: {
              onReady: () => {
                ready = true;
              },
              onStateChange: (event: { data: number }) => {
                if (event.data === YT.PlayerState.ENDED) handlers.current.onEnded();
                if (event.data === YT.PlayerState.PAUSED) report();
              },
            },
          });
          const report = () => {
            try {
              const seconds = player.getCurrentTime?.();
              if (typeof seconds === 'number') handlers.current.onTime(seconds);
            } catch {
              /* player not ready yet */
            }
          };
          poll = setInterval(() => {
            try {
              if (player.getPlayerState?.() === YT.PlayerState.PLAYING) report();
            } catch {
              /* player not ready yet */
            }
          }, POLL_MS);
        })
        .catch(fail);
    } else {
      loadVimeoApi()
        .then((Vimeo) => {
          if (cancelled) return;
          const player = new Vimeo.Player(iframe);
          let last = 0;
          player
            .ready()
            .then(() => {
              ready = true;
            })
            .catch(fail);
          player.on('timeupdate', (data: { seconds: number }) => {
            if (cancelled) return;
            const now = Date.now();
            if (now - last < POLL_MS) return;
            last = now;
            handlers.current.onTime(data.seconds);
          });
          player.on('pause', (data: { seconds: number }) => {
            if (!cancelled) handlers.current.onTime(data.seconds);
          });
          player.on('ended', () => {
            if (!cancelled) handlers.current.onEnded();
          });
        })
        .catch(fail);
    }

    // The providers' own destroy() removes the iframe from under React, so
    // cleanup only stops our timers and silences the callbacks.
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      if (poll) clearInterval(poll);
    };
  }, [src, video.provider]);

  return (
    <div className="aspect-video w-full overflow-hidden bg-black sm:rounded-xl">
      {src && (
        <iframe
          ref={iframeRef}
          src={src}
          title={title}
          className="h-full w-full"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </div>
  );
}
