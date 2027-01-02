/**
 * PreviewPanel -- the story as the public site will render it.
 *
 * The page itself is `PreviewFrame`, which mounts the *real* public components
 * (header, `StoryShell` and its sections, the immersive `WatchMode`, footer), so
 * what is on screen is the site's own markup and stylesheet -- not a second,
 * drifting copy of it.
 *
 * It runs in an iframe the size of a real screen, scaled down to fit. The
 * public layout is measured against the window (`--dp` is 100vw / 1920, columns
 * are placed from the page centre, phones get their own layout), so in a window
 * of its own it lays out exactly as on that screen; the scale only shrinks the
 * picture. The editor picks the screen: their own, 1920 x 1080 or a phone.
 * Expand fills the screen with it for a closer look. Below it, a second window
 * opens on the story's Behind the film page.
 *
 * The story is posted into the frame rather than fetched there, so it is the
 * draft this tab already holds. Nothing here is a public route: the frame shows
 * nothing unless this tab sends it a story, so an unpublished film (Vimeo id
 * and private hash) is never reachable by link.
 *
 * Pressing the film still opens the real immersive player, and it really plays
 * -- that is how the editor confirms the right film is attached.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { hasBehindTheScenes } from '../../components/campfire/StoryBehind';
import { PREVIEW_READY, type PreviewMessage } from '../PreviewFrame';
import { formatLocal, localTimeLabel, parseNaiveUtc, publicationState } from '../publishing';
import { StatusPill } from '../StatusPill';
import { Note, PanelHead } from './Fields';
import type { PanelProps } from './Fields';

/** The screens the preview can reproduce: the editor's own window, the sizes
 *  the Figma frames are drawn at, and a phone. */
type Screen = 'own' | 'large' | 'phone';
const SCREENS: { key: Screen; label: string; name: string }[] = [
  { key: 'own', label: 'Your screen', name: 'Your window' },
  { key: 'large', label: 'Large screen', name: 'Large monitor' },
  { key: 'phone', label: 'Phone', name: 'Phone' },
];

// One choice for every preview, kept in this browser.
const SCREEN_KEY = 'lgn_preview_screen';
const screenListeners = new Set<() => void>();
let screen: Screen = SCREENS.find((s) => s.key === localStorage.getItem(SCREEN_KEY))?.key ?? 'own';

function chooseScreen(next: Screen) {
  screen = next;
  localStorage.setItem(SCREEN_KEY, next);
  screenListeners.forEach((l) => l());
}

function onScreen(listener: () => void) {
  screenListeners.add(listener);
  return () => screenListeners.delete(listener);
}

/** The chosen screen and its size; "own" follows the window as it is resized. */
function useScreen(): { screen: Screen; width: number; height: number } {
  const chosen = useSyncExternalStore(onScreen, () => screen);
  const [own, setOwn] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const update = () => setOwn({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const size = chosen === 'own' ? own : chosen === 'phone' ? { width: 402, height: 874 } : { width: 1920, height: 1080 };
  return { screen: chosen, ...size };
}

interface WindowProps {
  /** What the frame should render (see PreviewFrame), re-sent when it changes. None: `src` is a live page
   *  of the site (a Go Beyond film's, which has no draft to show). */
  message?: PreviewMessage;
  /** The frame's URL: /admin/preview-frame, with ?section=making for Behind the film; or a page of the site. */
  src: string;
  label: string;
  /** Left of the status text: e.g. the story's publication pill. */
  status?: ReactNode;
  stateLine: string;
}

/**
 * One scaled window onto the site (see the note at the top).
 * The same element inline and expanded, so the frame is never reloaded and
 * keeps whichever section and scroll position the editor is on.
 */
export function PreviewWindow({ message, src, label, status, stateLine }: WindowProps) {
  const [expanded, setExpanded] = useState(false);
  const [scale, setScale] = useState(0);
  const { screen: chosen, width: frameW, height: frameH } = useScreen();
  const viewportRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Send the content to the frame. Again whenever it is saved, and whenever
  // the frame says it is (re)loaded and listening.
  const post = useCallback(() => {
    if (message) frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, [message]);

  useEffect(post, [post]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      if ((event.data as { type?: string } | undefined)?.type === PREVIEW_READY) post();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [post]);

  // Fit the frame to the space it has: the column's width inline, the whole
  // screen when expanded. Never larger than life.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const fit = () => {
      const cs = getComputedStyle(el);
      const width = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const height = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setScale(Math.min(1, width / frameW, expanded ? height / frameH : 1));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, frameW, frameH]);

  // A phone's scrollbar takes no width.
  const hideScrollbar = useCallback(() => {
    const root = frameRef.current?.contentDocument?.documentElement;
    if (root) root.style.scrollbarWidth = chosen === 'phone' ? 'none' : '';
  }, [chosen]);
  useEffect(hideScrollbar, [hideScrollbar]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  return (
    <figure className={`apnl-preview-frame${expanded ? ' is-expanded' : ''}`} aria-label={`Preview: ${label}`}>
      <figcaption className="apnl-preview-chrome">
        <span className="apnl-preview-badge">{label}</span>
        {status}
        <span className="apnl-preview-chrome-text">
          {stateLine} {SCREENS.find((s) => s.key === chosen)?.name}, {frameW} wide layout
          {scale > 0 ? `, shown at ${Math.round(scale * 100)}%` : ''}.
        </span>
        <span className="apnl-preview-actions">
          <span className="apnl-preview-screens" role="group" aria-label="Screen size">
            {SCREENS.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`apnl-sb-filter${chosen === s.key ? ' is-active' : ''}`}
                aria-pressed={chosen === s.key}
                onClick={() => chooseScreen(s.key)}
              >
                {s.label}
              </button>
            ))}
          </span>
          <button type="button" className="admin-btn-ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Close (Esc)' : 'Expand'}
          </button>
        </span>
      </figcaption>

      <div ref={viewportRef} className="apnl-preview-viewport">
        <div className="apnl-preview-scaler" style={{ width: frameW * scale, height: frameH * scale }}>
          <iframe
            ref={frameRef}
            className="apnl-preview-iframe"
            src={src}
            title={`Public page preview: ${label}`}
            width={frameW}
            height={frameH}
            onLoad={hideScrollbar}
            style={{ transform: `scale(${scale})` }}
          />
        </div>
      </div>
    </figure>
  );
}

export function PreviewPanel({ capsule }: PanelProps) {
  const state = publicationState(capsule);
  // One message object per saved story, so the frames re-render only on a save.
  const message = useMemo<PreviewMessage>(() => ({ type: 'lgn-preview', capsule }), [capsule]);
  const scheduledAt = parseNaiveUtc(capsule.publish_at);

  const stateLine = (() => {
    switch (state) {
      case 'published':
        return 'Published -- this is what visitors see now.';
      case 'scheduled':
        return scheduledAt
          ? `Scheduled -- not visible on the site until ${formatLocal(scheduledAt)} (${localTimeLabel()}).`
          : 'Scheduled -- not visible on the site yet.';
      case 'due':
        return scheduledAt
          ? `Its scheduled time (${formatLocal(scheduledAt)}) has passed -- the site is already serving this.`
          : 'Its scheduled time has passed -- the site is already serving this.';
      case 'draft':
      default:
        return 'Draft -- not visible on the site.';
    }
  })();

  return (
    <div className="apnl apnl--wide">
      <PanelHead
        title="Preview"
        description="How this story will look on the public site, rendered with the site's own components: the story page, its Behind the film page (its “+ Cast and Crew” opens the popup), and its cards on the home page. Nothing here is visible to anyone else until the story is published."
      />

      <Note>
        The preview shows the <strong>last saved version</strong> of this story. Save your edits on
        the other tabs first, then come back to see them here.
      </Note>

      {!capsule.film ? (
        <Note>
          No film is attached yet, so the Watch section shows the site's own placeholder. Add one on
          the <strong>Watch</strong> tab.
        </Note>
      ) : null}

      <PreviewWindow
        message={message}
        src="/admin/preview-frame"
        label="Story page"
        status={<StatusPill state={state} />}
        stateLine={stateLine}
      />

      {hasBehindTheScenes(capsule) ? (
        <PreviewWindow
          message={message}
          src="/admin/preview-frame?section=making"
          label="Behind the film"
          status={<StatusPill state={state} />}
          stateLine={stateLine}
        />
      ) : (
        <Note>
          This story has no Behind the film page yet, so Watch shows no &ldquo;Behind the film&rdquo; button.
          Add content on the <strong>Behind the film</strong> tab.
        </Note>
      )}

      <PreviewWindow
        message={message}
        src="/admin/preview-frame?section=cards"
        label="Home page cards"
        status={<StatusPill state={state} />}
        stateLine="Its card in LGN Presents once live, and before release when Details has a teaser."
      />

    </div>
  );
}
