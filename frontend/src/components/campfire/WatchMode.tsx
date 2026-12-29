import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import './WatchMode.css';
import type { CapsuleDetail } from '../../types';
import { VideoPlayer } from '../VideoPlayer';
import { useClient } from '../../client';
import { isIPhone, posterCandidates, PRECONNECT_HOSTS, resolveVideoSource, warmConnections } from '../../videoSource';
import { API_URL } from '../../api';

interface Props {
  capsule: CapsuleDetail;
  /** Leave the immersive view and return to the story page. */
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

/** Watching the film, with no site header or footer: one dark screen (Justin,
 *  2026-12), the film's box in it holding the blurred still, the pre-watch
 *  prompt's card over that. "Ready to watch" starts the film in the same box
 *  and fills the screen, in that one click.
 *
 *  iPhones allow neither from our button (see isIPhone), so there Vimeo's
 *  player waits under the card from the start and its own play button is the
 *  one tap: the film opens in the phone's full-screen player. */
export function WatchMode({ capsule, onExit, onReflect }: Props) {
  const film = capsule.film;
  const [watching, setWatching] = useState(false);
  const [iphone] = useState(isIPhone);
  const [linksShown, setLinksShown] = useState(true);
  const [posterIndex, setPosterIndex] = useState(0);
  const watchButtonRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const mobile = useClient() === 'mobile';

  // The video still uploaded in the admin first, then the video's own frames.
  const upload = capsule.still?.url;
  const posters = useMemo(
    () => [
      ...(upload ? [`${API_URL}${upload}`] : []),
      ...(film ? posterCandidates(film, resolveVideoSource(film)) : []),
    ],
    [film, upload],
  );
  const still = posters[posterIndex] ?? null;
  const prompt = capsule.pre_watch_prompt?.trim() || FALLBACK_PROMPT;
  const supporting = capsule.pre_watch_supporting_text?.trim();

  // A different story resets to its own pre-watch pause.
  useEffect(() => {
    setWatching(false);
    setPosterIndex(0);
  }, [capsule.id]);

  // Land on the one thing this screen asks of the viewer.
  useEffect(() => {
    if (!watching) watchButtonRef.current?.focus();
  }, [watching, capsule.id]);

  // The player's connections, made while the prompt is read.
  useEffect(() => {
    const source = film && resolveVideoSource(film);
    if (source) warmConnections(PRECONNECT_HOSTS[source.provider]);
  }, [film]);

  // The viewer has already said "Watch", so VideoPlayer is told to start
  // (autoStart) rather than showing its own play button for a second click.
  // That Watch click is still this document's user activation, which the
  // browser's autoplay policy honours for the embed (allow="autoplay").
  // Move focus into the stage so Escape and Tab keep working even though the
  // Watch button that held focus has just unmounted.
  useEffect(() => {
    if (watching) stageRef.current?.focus();
  }, [watching]);

  // Escape leaves. Keystrokes inside a cross-origin player iframe never reach
  // this document, so the visible Back control is the guaranteed way out.
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // In full screen, Escape leaves that alone.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.fullscreenElement) onExit();
    },
    [onExit],
  );
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  const stageStyle = {
    '--watch-ratio': parseAspectRatio(film?.video_aspect_ratio),
  } as CSSProperties;

  // "Ready to watch" puts the page in full screen (Karson, for phones; Justin,
  // for all, 2026-12) and turns phones to landscape where the browser allows
  // (Android Chrome); it must be asked for inside the click. Leaving, or the
  // film's end, undoes both.
  const enterFullScreen = () => {
    const root = rootRef.current;
    if (!root?.requestFullscreen || document.fullscreenElement) return;
    root
      .requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        if (mobile) return (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
      })
      .catch(() => {
        /* Not allowed here: the film plays in the page. */
      });
  };
  const leaveFullScreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    screen.orientation?.unlock?.();
  }, []);
  useEffect(() => leaveFullScreen, [leaveFullScreen]);
  const onPlay = useCallback(() => setWatching(true), []);

  // In full screen the links leave the film after a moment (WatchMode.css);
  // pointing at, or tapping, the top of the screen brings them back.
  useEffect(() => {
    if (!watching || !linksShown) return;
    const timer = window.setTimeout(() => setLinksShown(false), LINKS_MS);
    return () => window.clearTimeout(timer);
  }, [watching, linksShown]);
  const showLinks = () => setLinksShown(true);

  return (
    <div className={`watch-mode${watching ? ' is-watching' : ''}${iphone ? ' is-iphone' : ''}`} ref={rootRef}>
      {/* Not in the frame: the page needs a way out, and on to the next step,
          for as long as the film is on screen. */}
      <div
        className={`watch-mode-links${linksShown ? '' : ' is-away'}`}
        onPointerMove={showLinks}
        onPointerDown={showLinks}
        onFocus={showLinks}
      >
        <button type="button" className="watch-mode-link" aria-label={`Back to ${capsule.title}`} onClick={onExit}>
          &lt; Back
        </button>
        {watching && (
          <button type="button" className="watch-mode-link" onClick={onReflect}>
            Reflect &gt;
          </button>
        )}
      </div>
      <div
        ref={stageRef}
        className="watch-mode-stage"
        style={stageStyle}
        tabIndex={-1}
        role="region"
        aria-label={watching ? `${capsule.title} -- now playing` : capsule.title}
      >
        <div className="watch-mode-film">
          {still && !iphone && (
            <img
              className="watch-mode-still"
              src={still}
              alt=""
              decoding="async"
              onError={() => setPosterIndex((i) => i + 1)}
            />
          )}
          {film && (watching || iphone) && (
            <VideoPlayer film={film} className="watch-mode-player" autoStart onPlay={onPlay} onEnded={leaveFullScreen} />
          )}
        </div>
        {!watching && (
          <section className="watch-mode-card" aria-labelledby="watch-mode-prompt">
            <div className="watch-mode-bar lgn-label">
              <p>{capsule.title}</p>
              <button type="button" className="watch-mode-close" aria-label="Close" onClick={onExit}>
                [x]
              </button>
            </div>
            <h1 id="watch-mode-prompt" className="watch-mode-prompt">{prompt}</h1>
            {supporting && <p className="watch-mode-supporting">{supporting}</p>}
            {film && !iphone && (
              <button
                ref={watchButtonRef}
                type="button"
                className="lgn-btn watch-mode-watch"
                onClick={() => {
                  enterFullScreen();
                  setLinksShown(true);
                  setWatching(true);
                }}
              >
                Ready to watch
              </button>
            )}
            {film && iphone && <p className="watch-mode-watch">Ready to watch? Press play below.</p>}
          </section>
        )}
      </div>
    </div>
  );
}
