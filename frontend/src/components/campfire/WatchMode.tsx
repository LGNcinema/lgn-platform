import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import './WatchMode.css';
import type { CapsuleDetail } from '../../types';
import { VideoPlayer } from '../VideoPlayer';
import { useClient } from '../../client';
import { posterCandidates, resolveVideoSource } from '../../videoSource';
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

/** Immersive, chrome-free viewing: a pre-watch prompt over the dimmed film
 *  still, then the player. The site header and footer are not rendered here.
 *  Figma: [CAMPFIRE]-WATCH.
 *
 *  The frame is 1920x1500 with the still at 1840x1035 (16:9, width-filled).
 *  Here the still fills the viewport minus the page margin on every side
 *  instead, so at 1920x1080 the whole composition is on screen with nothing to
 *  scroll -- a pause before a film should not start with a scrollbar. The
 *  still is cropped with object-fit: cover to whatever shape that leaves. */
export function WatchMode({ capsule, onExit, onReflect }: Props) {
  const film = capsule.film;
  const [watching, setWatching] = useState(false);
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
      if (e.key === 'Escape' && !e.defaultPrevented) onExit();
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

  // Phones (Karson, 2026-12): "Ready to watch" puts the page in full screen
  // and turns it to landscape where the browser allows (Android Chrome); it
  // must be asked for inside the tap. iPhones allow full screen only on a
  // video element, not the page, so there the player's own full-screen
  // control stays the way in. Leaving undoes both.
  const enterFullScreen = () => {
    const root = rootRef.current;
    if (!mobile || !root?.requestFullscreen || document.fullscreenElement) return;
    root
      .requestFullscreen({ navigationUI: 'hide' })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {
        /* Not allowed here: the film plays in the page as before. */
      });
  };
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      screen.orientation?.unlock?.();
    },
    [],
  );

  return (
    <div className={`watch-mode${watching && film ? ' is-watching' : ''}`} ref={rootRef}>
      {watching && film ? (
        <>
        {/* Not in the frame: once the card is gone, the page still needs a way
            out, and on to the next step. Over the film for as long as it's on
            screen, so both are there when it ends or leaves full screen. */}
        <div className="watch-mode-links">
          <button type="button" className="watch-mode-link" aria-label={`Back to ${capsule.title}`} onClick={onExit}>
            &lt; {capsule.title}
          </button>
          <button type="button" className="watch-mode-link" onClick={onReflect}>
            Reflect &gt;
          </button>
        </div>
        <div
          ref={stageRef}
          className="watch-mode-frame watch-mode-stage"
          style={stageStyle}
          tabIndex={-1}
          role="region"
          aria-label={`${capsule.title} -- now playing`}
        >
          <VideoPlayer film={film} className="watch-mode-player" autoStart />
        </div>
        </>
      ) : (
        <section className="watch-mode-frame" aria-labelledby="watch-mode-prompt">
          {still && (
            <img
              className="watch-mode-still"
              src={still}
              alt=""
              decoding="async"
              onError={() => setPosterIndex((i) => i + 1)}
            />
          )}
          <div className="watch-mode-card">
            <div className="watch-mode-bar lgn-label">
              <p>{capsule.title}</p>
              <button type="button" className="watch-mode-close" aria-label="Close" onClick={onExit}>
                [x]
              </button>
            </div>
            <h1 id="watch-mode-prompt" className="watch-mode-prompt">{prompt}</h1>
            {supporting && <p className="watch-mode-supporting">{supporting}</p>}
            {film && (
              <button
                ref={watchButtonRef}
                type="button"
                className="lgn-btn watch-mode-watch"
                onClick={() => {
                  enterFullScreen();
                  setWatching(true);
                }}
              >
                Ready to watch
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
