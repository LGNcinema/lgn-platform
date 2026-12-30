import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Film } from '../types';
import {
  PRECONNECT_HOSTS,
  PROVIDER_LABEL,
  externalWatchUrl,
  formatRuntime,
  isIPhone,
  posterCandidates,
  resolveVideoSource,
  vimeoEmbedUrl,
  warmConnections,
  youtubeEmbedUrl,
} from '../videoSource';

const DEFAULT_ASPECT_RATIO = '16 / 9';
/** If the embed document has not fired `load` by now, assume it was blocked. */
const EMBED_LOAD_TIMEOUT_MS = 10000;

type Phase = 'idle' | 'active' | 'error';

interface Props {
  film: Film;
  className?: string;
  /**
   * Mount the real player straight away instead of waiting for a click on the
   * facade. Only for places where the viewer has ALREADY asked to play (the
   * Campfire's immersive Watch mode): that earlier click is this document's
   * user activation, which is what the browser's autoplay policy honours for
   * the embed. Everywhere else the facade stays, so nothing is fetched from
   * the provider until someone chooses to watch.
   */
  autoStart?: boolean;
  /** Vimeo, with `autoStart`: loaded, but not playing until this turns false.
   *  Chrome lets the player start with sound when it was already on the page at
   *  the viewer's click; loaded by that click, it was refused (Justin, 2026-12). */
  hold?: boolean;
  /** Seconds in to start from. */
  startAt?: number;
  /** Where the film has got to, its end, and (iPhones) the phone's own
   *  full-screen player closing. Vimeo only: YouTube's embed doesn't say. */
  onTime?: (seconds: number, duration: number) => void;
  onEnded?: () => void;
  onLeaveFullScreen?: () => void;
}

const VIMEO_ORIGIN = 'https://player.vimeo.com';

/** A film paused this soon after its sound was turned on was paused by the
 *  browser, not the viewer. */
const SOUND_REFUSED_MS = 600;

/** The longest a film told to play stays black before Vimeo's player shows. */
const START_MS = 4000;

/**
 * Facade-loaded, provider-agnostic player.
 *
 * Nothing from the video provider is fetched on page load: we paint a poster and
 * an accessible play button, warm the provider's connections on hover/focus, and
 * only mount the real player (with autoplay) once the viewer clicks. One click
 * both mounts and starts playback.
 */
export const VideoPlayer: React.FC<Props> = ({ film, className, autoStart = false, hold = false, startAt = 0, onTime, onEnded, onLeaveFullScreen }) => {
  const source = useMemo(() => resolveVideoSource(film), [film]);
  const posters = useMemo(() => posterCandidates(film, source), [film, source]);
  // iPhones: Vimeo plays full screen (see vimeoEmbedUrl). YouTube already does
  // there, its embed not asking to play inline.
  const [iphone] = useState(isIPhone);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [held] = useState(hold);
  // iPhones wait for Vimeo's own play button either way.
  const mayPlay = held && !hold && !iphone;
  const mayPlayRef = useRef(mayPlay);
  const readyRef = useRef(false);
  // Black until the film plays, not a flash of Vimeo's still (Justin, 2026-12).
  // Vimeo takes the still away just after `playing`, so that alone is too soon:
  // it's the first `timeupdate` after it. If neither comes, the player shows, for
  // its own play button.
  const [covered, setCovered] = useState(hold && !iphone);
  useEffect(() => {
    if (!mayPlay) return;
    const timer = window.setTimeout(() => setCovered(false), START_MS);
    return () => window.clearTimeout(timer);
  }, [mayPlay]);

  const [phase, setPhase] = useState<Phase>(autoStart ? 'active' : 'idle');
  const [embedLoaded, setEmbedLoaded] = useState(false);
  const [posterIndex, setPosterIndex] = useState(0);
  const warmedRef = useRef(false);

  // Reset transient state whenever the film itself changes. This also runs on
  // mount, so it has to reset to the STARTING phase rather than always to idle
  // -- resetting to idle is what used to force autoStart callers to wait a frame
  // and click the facade themselves.
  useEffect(() => {
    setPhase(autoStart ? 'active' : 'idle');
    setEmbedLoaded(false);
    setPosterIndex(0);
    warmedRef.current = false;
  }, [film.id, autoStart]);

  const warm = useCallback(() => {
    if (warmedRef.current || !source) return;
    warmedRef.current = true;
    warmConnections(PRECONNECT_HOSTS[source.provider]);
  }, [source]);

  const activate = useCallback(() => {
    warm();
    setEmbedLoaded(false);
    setPhase('active');
  }, [warm]);

  const retry = useCallback(() => {
    setEmbedLoaded(false);
    setPhase('idle');
  }, []);

  const isEmbed = source?.provider === 'vimeo' || source?.provider === 'youtube';

  // A blocked iframe (extension, CSP, embed disabled) never fires `load`; treat
  // a long silence as failure rather than leaving a dead black box on screen.
  useEffect(() => {
    if (phase !== 'active' || embedLoaded || !isEmbed) return;
    const timer = window.setTimeout(() => setPhase('error'), EMBED_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [phase, embedLoaded, isEmbed]);

  // Vimeo's player speaks postMessage (what its own player.js wraps): it is
  // asked for its events once it says it is ready.
  useEffect(() => {
    if (phase !== 'active' || source?.provider !== 'vimeo') return;
    // Sound on from the start (Justin, 2026-12). Vimeo's player mutes itself when
    // its first try at playing is refused or only interrupted, and stays so: the
    // sound is turned back on once the film moves (`play` is sent before that
    // first try is settled). A browser that doesn't allow it (Safari can be one)
    // pauses the film, which then plays on muted.
    let started = false;
    let playing = false;
    let soundOnAt = 0;
    const onMessage = (e: MessageEvent) => {
      const player = frameRef.current?.contentWindow;
      if (e.origin !== VIMEO_ORIGIN || !player || e.source !== player) return;
      const send = (method: string, value?: unknown) => player.postMessage({ method, value }, VIMEO_ORIGIN);
      let message: { event?: string; method?: string; value?: unknown; data?: { seconds: number; duration: number; fullscreen: boolean } } | null;
      try {
        message = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      const { event, method, value: answer, data } = message ?? {};
      if (event === 'ready') {
        for (const name of ['playing', 'pause', 'timeupdate', 'ended', 'fullscreenchange']) send('addEventListener', name);
        readyRef.current = true;
        if (mayPlayRef.current) send('play');
      } else if (event === 'playing') playing = true;
      else if (method === 'getMuted' && answer === true) {
        soundOnAt = Date.now();
        send('setMuted', false);
      } else if (event === 'pause' && Date.now() - soundOnAt < SOUND_REFUSED_MS) {
        soundOnAt = 0;
        send('setMuted', true);
        send('play');
      } else if (event === 'timeupdate' && data) {
        if (playing) setCovered(false);
        if (!started) {
          started = true;
          send('getMuted');
        }
        onTime?.(data.seconds, data.duration);
      } else if (event === 'ended') onEnded?.();
      else if (event === 'fullscreenchange' && data?.fullscreen === false && iphone) onLeaveFullScreen?.();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [phase, source, iphone, onTime, onEnded, onLeaveFullScreen]);

  useEffect(() => {
    mayPlayRef.current = mayPlay;
    if (mayPlay && readyRef.current) frameRef.current?.contentWindow?.postMessage({ method: 'play' }, VIMEO_ORIGIN);
  }, [mayPlay]);

  // The facade click is the user gesture, so this play() is allowed to start.
  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    const started = el.play();
    if (started && typeof started.catch === 'function') {
      // An autoplay rejection just leaves the native controls waiting for a tap.
      started.catch(() => undefined);
    }
  }, []);

  const aspectRatio = film.video_aspect_ratio?.trim() || DEFAULT_ASPECT_RATIO;
  const frameStyle: React.CSSProperties = { aspectRatio };
  const rootClass = ['video-player', 'video-wrapper', className].filter(Boolean).join(' ');
  const runtime = formatRuntime(film.video_duration_seconds);
  const poster = posters[posterIndex] ?? null;
  const watchUrl = source ? externalWatchUrl(source) : null;

  /* ---- No resolvable source -------------------------------------- */
  if (!source) {
    return (
      <div className={`${rootClass} video-player--empty`} style={frameStyle}>
        <div className="video-status">
          <p className="video-status-title">No film loaded yet</p>
          <p className="video-status-text">
            This capsule&rsquo;s screening hasn&rsquo;t been published. Check back shortly.
          </p>
        </div>
      </div>
    );
  }

  /* ---- Embed blocked / failed ------------------------------------ */
  if (phase === 'error') {
    return (
      <div className={`${rootClass} video-player--empty`} style={frameStyle}>
        <div className="video-status">
          <p className="video-status-title">The player couldn&rsquo;t load</p>
          {/* Two different failures reach this state and they need different
              copy. An embed that never fires `load` is usually blocked by an
              extension or a network policy. A `file` source, by contrast, fails
              through <video onError> -- the server answered with 403/404 or the
              codec is unsupported -- and blaming an extension there sends people
              hunting for a CORS problem that doesn't exist. */}
          <p className="video-status-text">
            {source.provider === 'file' ? (
              <>The video file couldn&rsquo;t be loaded. The link may have moved, or the
              file may no longer be available at that address.</>
            ) : (
              <>A browser extension or network policy may be blocking{' '}
              {PROVIDER_LABEL[source.provider]}.</>
            )}
          </p>
          <div className="video-status-actions">
            <button type="button" className="video-status-btn" onClick={retry}>
              Try again
            </button>
            {watchUrl && (
              <a
                className="video-status-link"
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Watch on {PROVIDER_LABEL[source.provider]} &gt;
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ---- Mux: intentionally unimplemented -------------------------- */
  if (source.provider === 'mux') {
    // A real Mux branch needs either `@mux/mux-player-react` or an `hls.js`
    // <video> source pointed at https://stream.mux.com/{playbackId}.m3u8.
    // Both are dependencies this project does not carry, so rather than ship
    // something that silently fails we say so plainly.
    return (
      <div className={`${rootClass} video-player--empty`} style={frameStyle}>
        <div className="video-status">
          <p className="video-status-title">Playback not yet configured</p>
          <p className="video-status-text">
            This film is hosted on Mux, which this player doesn&rsquo;t support yet.
          </p>
        </div>
      </div>
    );
  }

  /* ---- Playing --------------------------------------------------- */
  if (phase === 'active') {
    if (source.provider === 'file') {
      return (
        <div className={rootClass} style={frameStyle}>
          <video
            ref={attachVideo}
            className="screen-video"
            src={source.url}
            poster={poster ?? undefined}
            controls
            playsInline
            preload="none"
            onError={() => setPhase('error')}
          >
            {film.captions_url && (
              <track kind="captions" src={film.captions_url} srcLang="en" label="Captions" default />
            )}
          </video>
        </div>
      );
    }

    const embedUrl =
      source.provider === 'vimeo' ? vimeoEmbedUrl(source, !held, iphone, startAt) : youtubeEmbedUrl(source, true);

    return (
      <div className={rootClass} style={frameStyle}>
        {!embedLoaded && (
          <div className="video-status video-status--loading" aria-hidden="true">
            <span className="video-spinner" />
          </div>
        )}
        <iframe
          ref={frameRef}
          className={`video-embed-frame${covered ? ' is-covered' : ''}`}
          src={embedUrl}
          title={film.title}
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setEmbedLoaded(true)}
          onError={() => setPhase('error')}
        />
      </div>
    );
  }

  /* ---- Idle facade ----------------------------------------------- */
  return (
    <div className={rootClass} style={frameStyle}>
      <button
        type="button"
        className="video-facade"
        aria-label={`Play ${film.title}`}
        onClick={activate}
        onPointerEnter={warm}
        onFocus={warm}
        onTouchStart={warm}
      >
        <span className="video-facade-media">
          {poster ? (
            <img
              className="video-facade-poster"
              src={poster}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setPosterIndex((i) => i + 1)}
            />
          ) : (
            <span className="video-facade-fallback">
              <span className="video-facade-fallback-title">{film.title}</span>
            </span>
          )}
        </span>
        <span className="play-trigger-btn" aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
        {runtime && <span className="video-runtime-badge">{runtime}</span>}
      </button>
    </div>
  );
};

export default VideoPlayer;
