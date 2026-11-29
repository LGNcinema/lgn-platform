/**
 * PreviewPanel -- the story as the public site will render it.
 *
 * The page itself is `PreviewFrame`, which mounts the *real* public components
 * (header, `StoryShell` and its sections, the immersive `WatchMode`, footer), so
 * what is on screen is the site's own markup and stylesheet -- not a second,
 * drifting copy of it.
 *
 * It runs in an iframe exactly 1920 x 1080, scaled down to fit. The public
 * layout is measured against the window (`--dp` is 100vw / 1920, columns are
 * placed from the page centre), so mounted straight into the admin column it
 * was laid out for the admin's whole window while squeezed into part of it,
 * and came out wrong. In its own 1920-wide window it lays out exactly as on a
 * 1920 x 1080 screen; the scale only shrinks the picture. Expand fills the
 * screen with it for a closer look. Below it, a second window opens on the
 * story's Behind the film page and its Cast and crew popup.
 *
 * The story is posted into the frame rather than fetched there, so it is the
 * draft this tab already holds. Nothing here is a public route: the frame shows
 * nothing unless this tab sends it a story, so an unpublished film (Vimeo id
 * and private hash) is never reachable by link.
 *
 * Pressing the film still opens the real immersive player, and it really plays
 * -- that is how the editor confirms the right film is attached.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hasBehindTheScenes } from '../../components/campfire/StoryBehind';
import { PREVIEW_READY, type PreviewMessage } from '../PreviewFrame';
import { formatLocal, localTimeLabel, parseNaiveUtc, publicationState } from '../publishing';
import { StatusPill } from '../StatusPill';
import { Note, PanelHead } from './Fields';
import type { PanelProps } from './Fields';

/** The screen the preview reproduces: the size the Figma frames are drawn at. */
const FRAME_W = 1920;
const FRAME_H = 1080;

interface WindowProps {
  /** What the frame should render (see PreviewFrame), re-sent when it changes. */
  message: PreviewMessage;
  /** The frame's URL: /admin/preview-frame, with ?section=making for Behind the film (and &popup=credits for its Cast and crew popup). */
  src: string;
  label: string;
  /** Left of the status text: e.g. the story's publication pill. */
  status?: ReactNode;
  stateLine: string;
}

/**
 * One scaled 1920 x 1080 window onto the site (see the note at the top).
 * The same element inline and expanded, so the frame is never reloaded and
 * keeps whichever section and scroll position the editor is on.
 */
export function PreviewWindow({ message, src, label, status, stateLine }: WindowProps) {
  const [expanded, setExpanded] = useState(false);
  const [scale, setScale] = useState(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Send the content to the frame. Again whenever it is saved, and whenever
  // the frame says it is (re)loaded and listening.
  const post = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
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

  // Fit the 1920 x 1080 frame to the space it has: the column's width inline,
  // the whole screen when expanded.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const fit = () => {
      const cs = getComputedStyle(el);
      const width = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const height = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setScale(expanded ? Math.min(width / FRAME_W, height / FRAME_H) : width / FRAME_W);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded]);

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
          {stateLine} Shown as on a {FRAME_W} &times; {FRAME_H} screen
          {scale > 0 ? `, at ${Math.round(scale * 100)}%` : ''}.
        </span>
        <button type="button" className="admin-btn-ghost" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Close (Esc)' : 'Expand'}
        </button>
      </figcaption>

      <div ref={viewportRef} className="apnl-preview-viewport">
        <div className="apnl-preview-scaler" style={{ width: FRAME_W * scale, height: FRAME_H * scale }}>
          <iframe
            ref={frameRef}
            className="apnl-preview-iframe"
            src={src}
            title={`Public page preview: ${label}`}
            width={FRAME_W}
            height={FRAME_H}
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
        description="How this story will look on the public site, rendered with the site's own components: the story page, then its Behind the film page and Cast and crew popup. Nothing here is visible to anyone else until the story is published."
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

      {capsule.bts_credits?.trim() ? (
        <PreviewWindow
          message={message}
          src="/admin/preview-frame?section=making&popup=credits"
          label="Cast and crew popup"
          status={<StatusPill state={state} />}
          stateLine={stateLine}
        />
      ) : (
        <Note>
          No cast and crew yet, so Behind the film shows no &ldquo;+ Cast and Crew&rdquo;. Add them on the{' '}
          <strong>Behind the film</strong> tab.
        </Note>
      )}
    </div>
  );
}
