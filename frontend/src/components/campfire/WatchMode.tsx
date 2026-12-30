import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import './WatchMode.css';
import type { CapsuleDetail, Film } from '../../types';
import { VideoPlayer } from '../VideoPlayer';
import { useClient } from '../../client';
import { PRECONNECT_HOSTS, resolveVideoSource, warmConnections } from '../../videoSource';

interface Props {
  capsule: CapsuleDetail;
  film: Film;
  /** Back to the watch page underneath. */
  onExit: () => void;
  /** "Reflect >" while the film plays: the story's Reflect tab. */
  onReflect: () => void;
}

/** The frame's prompt, used when the capsule has none of its own. */
const FALLBACK_PROMPT = 'Before you press play, take a breath—';

/** "16 / 9", "1.85", "2.39:1" -> a number; anything unparseable -> 16/9. The
 *  stage letterboxes the player inside the frame, which needs the ratio as a
 *  number for CSS arithmetic rather than the string VideoPlayer accepts. */
function parseAspectRatio(raw: string | undefined): number {
  const parts = (raw ?? '').split(/[/:]/).map((p) => Number(p.trim()));
  const ratio = parts.length === 2 ? parts[0] / parts[1] : parts[0];
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 16 / 9;
}

/** How long "< Back" and "Reflect >" stay over the film in full screen. */
const LINKS_MS = 4000;

/** Where each film was left, in seconds, so stepping out of full screen doesn't
 *  start it over. Kept until the page is reloaded. */
const places = new Map<number, number>();

/** Watching the film, over the watch page (Karson, 2026-12): the pre-watch
 *  prompt's card on the blurred page, then "Ready to watch" starts the film in
 *  full screen. Leaving full screen, or the film's end, is back on the page.
 *
 *  Where the page can't go full screen, the film plays on a dark screen over
 *  the page instead. That is iPhones, which also can't be started from our
 *  button (see isIPhone): one more tap, on Vimeo's play button, opens the
 *  phone's own full-screen player, and closing that is back on the page.
 *
 *  One modal <dialog> throughout, so the page under it is out of reach and
 *  gets the focus back after. */
export function WatchMode({ capsule, film, onExit, onReflect }: Props) {
  const [watching, setWatching] = useState(false);
  const [linksShown, setLinksShown] = useState(true);
  const [startAt] = useState(() => places.get(film.id) ?? 0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const watchButtonRef = useRef<HTMLButtonElement>(null);
  const mobile = useClient() === 'mobile';

  const prompt = capsule.pre_watch_prompt?.trim() || FALLBACK_PROMPT;
  const supporting = capsule.pre_watch_supporting_text?.trim();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    // Land on the one thing the card asks of the viewer.
    watchButtonRef.current?.focus();
    return () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      screen.orientation?.unlock?.();
      dialog?.close();
    };
  }, []);

  // Vimeo's player loads behind the card, for its sound (see VideoPlayer's
  // `hold`). For the others, only the connections are made while it is read.
  const provider = resolveVideoSource(film)?.provider;
  const loadsEarly = provider === 'vimeo';
  useEffect(() => {
    if (provider && !loadsEarly) warmConnections(PRECONNECT_HOSTS[provider]);
  }, [provider, loadsEarly]);

  // Out of full screen (Escape, a phone's back gesture) is out of the film.
  // Only the page's own full screen: Vimeo's button makes the player's.
  useEffect(() => {
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement === screenRef.current) entered = true;
      else if (entered && !document.fullscreenElement) onExit();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [onExit]);

  // Full screen has to be asked for inside the click. Phones are then turned to
  // landscape where the browser allows (Android Chrome). The same click is what
  // lets the player start.
  const watch = () => {
    screenRef.current
      ?.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => {
        if (mobile) return (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
      })
      .catch(() => {
        /* Not allowed here: the film plays on the dark screen. */
      });
    setWatching(true);
  };

  // The button that had the focus is gone: keep it inside, for Tab and Escape.
  useEffect(() => {
    if (watching) stageRef.current?.focus();
  }, [watching]);

  const onTime = useCallback(
    (seconds: number, duration: number) => {
      // Barely begun, or all but over: from the start next time.
      if (seconds < 5 || seconds > duration - 10) places.delete(film.id);
      else places.set(film.id, seconds);
    },
    [film.id],
  );
  const onEnded = useCallback(() => {
    places.delete(film.id);
    onExit();
  }, [film.id, onExit]);

  // In full screen the links leave the film after a moment (WatchMode.css);
  // pointing at, or tapping, the top of the screen brings them back.
  useEffect(() => {
    if (!watching || !linksShown) return;
    const timer = window.setTimeout(() => setLinksShown(false), LINKS_MS);
    return () => window.clearTimeout(timer);
  }, [watching, linksShown]);
  const showLinks = () => setLinksShown(true);

  return (
    <dialog
      ref={dialogRef}
      className={`watch-mode${watching ? ' is-watching' : ''}`}
      aria-label={watching ? `${capsule.title} -- now playing` : undefined}
      aria-labelledby={watching ? undefined : 'watch-mode-prompt'}
      // Escape.
      onCancel={(e) => {
        e.preventDefault();
        onExit();
      }}
      onClick={(e) => {
        // The dialog itself is the page around the card.
        if (!watching && e.target === e.currentTarget) onExit();
      }}
    >
      <div className="watch-mode-screen" ref={screenRef}>
        {watching && (
          <div
            className={`watch-mode-links${linksShown ? '' : ' is-away'}`}
            onPointerMove={showLinks}
            onPointerDown={showLinks}
            onFocus={showLinks}
          >
            <button type="button" className="watch-mode-link" aria-label={`Back to ${capsule.title}`} onClick={onExit}>
              &lt; Back
            </button>
            <button type="button" className="watch-mode-link" onClick={onReflect}>
              Reflect &gt;
            </button>
          </div>
        )}
        {(watching || loadsEarly) && (
          <div
            ref={stageRef}
            className="watch-mode-stage"
            style={{ '--watch-ratio': parseAspectRatio(film.video_aspect_ratio) } as CSSProperties}
            tabIndex={-1}
          >
            <VideoPlayer
              film={film}
              className="watch-mode-player"
              autoStart
              hold={!watching}
              startAt={startAt}
              onTime={onTime}
              onEnded={onEnded}
              onLeaveFullScreen={onExit}
            />
          </div>
        )}
        {!watching && (
          <div className="watch-mode-card">
            <div className="watch-mode-bar lgn-label">
              <p>{capsule.title}</p>
              <button type="button" className="watch-mode-close" aria-label="Close" onClick={onExit}>
                [x]
              </button>
            </div>
            <h2 id="watch-mode-prompt" className="watch-mode-prompt">{prompt}</h2>
            {supporting && <p className="watch-mode-supporting">{supporting}</p>}
            <button ref={watchButtonRef} type="button" className="lgn-btn watch-mode-watch" onClick={watch}>
              Ready to watch
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
