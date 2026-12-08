import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import './CampfireHome.css';
import { API_URL } from '../../api';
import type { CapsuleDetail, CapsuleSummary, Film, UpcomingTeaser } from '../../types';
import { loadJson } from '../../prefetch';
import { FilmCredit } from './FilmCredit';
import { GuidesDialog } from './GuidesDialog';
import { LgnDialog } from '../LgnDialog';
import { VideoPlayer } from '../VideoPlayer';
import { useGuideTexts } from './guide';
import { comingSoonMonths, storiesInOrder } from './campfire';
import { FILMS_EMAIL, SearchSoon } from '../forms/SearchSoon';
import { useSwipe } from '../../mobile/useSwipe';

interface Props {
  /** Published stories only (the public API never returns drafts). */
  stories: CapsuleSummary[];
  onOpenStory: (capsuleId: number) => void;
  theme: 'light' | 'dark';
  /** "For filmmakers >" in How these guides are made. */
  onOpenFilmmakers: () => void;
  /** "Read more about how it works >" (Watch. Reflect. Practice.): About,
   *  LGN Cinema. "How we choose our films >" (How LGN Presents works): About,
   *  FAQs. */
  onOpenAbout: (sub: 'lgn-cinema' | 'faqs') => void;
}

/** Per-story detail state. A missing key means the fetch is still in flight. */
type DetailState = CapsuleDetail | 'failed';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2027-01" -> "January 2027" (the label is set in caps by CSS). */
function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return y && m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : month;
}

/** "2027-02" -> "02.2027", the coming-soon card's date. */
function monthDots(month: string): string {
  const [y, m] = month.split('-');
  return y && m ? `${m}.${y}` : month;
}

/** How long the pointer rests on a side card before it slides to the centre. */
const HOVER_DWELL_MS = 220;
/** After a hover slides the row, the pointer must travel this far (px) before
 *  another hover can: otherwise the card now under a resting cursor would
 *  pull the row straight back. */
const HOVER_REARM_PX = 48;

type Slide =
  | { kind: 'story'; story: CapsuleSummary }
  | { kind: 'coming'; number: number; month?: string; teaser?: UpcomingTeaser };

/**
 * The landing page (UX, 2026-11: the old introductory home page is retired;
 * this, the Go Beyond page, is where the site opens). Figma "HOME":
 *
 * - the Life > Numbers wordmark, "Watch. Reflect. Practice." and the film
 *   search. The search itself (a page of guidance for any film) is being
 *   built separately, so for now submitting says it's on its way.
 * - "LGN Presents": the monthly films as a carousel. The centred card is
 *   full size; its neighbours sit smaller to each side. Resting the pointer
 *   on a neighbour brings it to the centre and up to full size (UX: so it's
 *   clear each card opens), as do the arrows and a click. A click on the
 *   centred card opens that film. After the newest film, a "Coming Soon"
 *   card for the next month.
 */
export function CampfireHome({ stories, onOpenStory, theme, onOpenFilmmakers, onOpenAbout }: Props) {
  const ordered = useMemo(() => storiesInOrder(stories), [stories]);
  const [details, setDetails] = useState<Record<number, DetailState>>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [presentsOpen, setPresentsOpen] = useState(false);

  // Keyed on the id list rather than the array so a parent re-render that hands
  // us an equal-but-new array does not refetch every story.
  const idKey = ordered.map((s) => s.id).join(',');
  useEffect(() => {
    const controller = new AbortController();
    const ids = idKey ? idKey.split(',').map(Number) : [];
    for (const id of ids) {
      fetch(`${API_URL}/api/capsules/${id}`, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error(String(res.status));
          return res.json() as Promise<CapsuleDetail>;
        })
        .then((detail) => setDetails((prev) => ({ ...prev, [id]: detail })))
        .catch(() => {
          // An abort means we unmounted or the list changed -- not a failure.
          if (controller.signal.aborted) return;
          setDetails((prev) => ({ ...prev, [id]: 'failed' }));
        });
    }
    return () => controller.abort();
  }, [idKey]);

  // The next scheduled story's teaser, if the admin wrote one (only that
  // card's own text and picture are public before it goes live).
  const [teaser, setTeaser] = useState<UpcomingTeaser | null>(null);
  useEffect(() => {
    let alive = true;
    void loadJson<UpcomingTeaser>('/api/capsules/upcoming').then((t) => alive && setTeaser(t));
    return () => {
      alive = false;
    };
  }, []);

  // Every published film, then the next one: its teaser, or a "Coming Soon"
  // placeholder for the month after the newest.
  const slides = useMemo<Slide[]>(() => {
    const out: Slide[] = ordered.map((story) => ({ kind: 'story', story }));
    const latest = ordered[ordered.length - 1];
    if (latest) {
      const [month] = comingSoonMonths(latest.month, 1);
      out.push({ kind: 'coming', number: ordered.length + 1, month, teaser: teaser ?? undefined });
    }
    return out;
  }, [ordered, teaser]);

  // The newest film leads unless the visitor has moved the row.
  const newest = Math.max(0, ordered.length - 1);
  const active = selected !== null && selected < slides.length ? selected : newest;

  return (
    <div className="campfire-home">
      <section className="cf-hero" aria-label="Life is Greater than Numbers">
        {/* Every LGN logo leads home (UX); here that is the top of this page. */}
        <h1 className="cf-hero-logo">
          <button
            type="button"
            className="cf-hero-logo-link"
            onClick={() =>
              window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
            }
          >
            <img
              src={theme === 'dark' ? '/images/lgn-logo-registered-white.svg' : '/images/lgn-logo-registered.svg'}
              alt="Life is Greater than Numbers"
            />
          </button>
        </h1>
        <WatchReflectPractice onReadMore={() => onOpenAbout('lgn-cinema')} />
        {/* Film search waits on TMDB (Karson, 2026-12): the bar says so. */}
        <div className="cf-search">
          <SearchSoon className="cf-search-field">Film search is on its way. For now, reach us at {FILMS_EMAIL}.</SearchSoon>
          <button type="button" className="lgn-btn cf-search-btn" disabled>
            Search
          </button>
        </div>
        <p className="cf-hero-note cf-grey">
          Take any film beyond the screen.{' '}
          <button type="button" className="cf-text-btn cf-inline-link" onClick={() => setGuidesOpen(true)}>
            How guides work.
          </button>
        </p>
      </section>

      <section className="cf-presents" aria-labelledby="cf-presents-heading">
        <h2 id="cf-presents-heading" className="cf-heading">LGN Presents</h2>
        <p className="cf-presents-text">
          One short film a month. Guided by its filmmaker.
          <br />
          <button type="button" className="cf-text-btn cf-inline-link" onClick={() => setPresentsOpen(true)}>
            How it works.
          </button>
        </p>

        {slides.length > 0 ? (
          <FilmCarousel
            slides={slides}
            active={active}
            details={details}
            onSelect={setSelected}
            onOpen={onOpenStory}
          />
        ) : (
          <p className="cf-empty">The first film is on its way.</p>
        )}
      </section>

      <DemoVideo />
      <GuidesDialog open={guidesOpen} onClose={() => setGuidesOpen(false)} onOpenFilmmakers={onOpenFilmmakers} />
      <PresentsDialog
        open={presentsOpen}
        onClose={() => setPresentsOpen(false)}
        onChooseFilms={() => {
          setPresentsOpen(false);
          onOpenAbout('faqs');
        }}
      />
    </div>
  );
}

interface CarouselProps {
  slides: Slide[];
  active: number;
  details: Record<number, DetailState>;
  onSelect: (index: number) => void;
  onOpen: (capsuleId: number) => void;
}

/**
 * The row of film cards, laid out as the Figma draws it: the month's film
 * full size on the 660 line, the next one smaller to its right behind a ">",
 * the previous one (if any) to its left behind a "<". Each card is placed by
 * its distance from the active one (--offset), so moving the row is one CSS
 * transition: cards slide and scale together. Only the hover (a dwell brings
 * a neighbour to the centre) and that scale are new.
 */
function FilmCarousel({ slides, active, details, onSelect, onOpen }: CarouselProps) {
  const dwell = useRef<number | null>(null);
  // Where the pointer was when a hover last moved the row; null when armed.
  const lockedAt = useRef<{ x: number; y: number } | null>(null);

  const clearDwell = () => {
    if (dwell.current !== null) window.clearTimeout(dwell.current);
    dwell.current = null;
  };
  useEffect(() => clearDwell, []);

  const onCardPointer = (index: number, e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || index === active) return;
    const lock = lockedAt.current;
    if (lock) {
      if (Math.hypot(e.clientX - lock.x, e.clientY - lock.y) < HOVER_REARM_PX) return;
      lockedAt.current = null;
    }
    if (dwell.current !== null) return;
    const at = { x: e.clientX, y: e.clientY };
    dwell.current = window.setTimeout(() => {
      dwell.current = null;
      lockedAt.current = at;
      onSelect(index);
    }, HOVER_DWELL_MS);
  };

  const prev = active > 0 ? active - 1 : null;
  const next = active < slides.length - 1 ? active + 1 : null;

  // Touch: a sideways swipe moves the row (phones show one card at a time).
  const swipe = useSwipe(
    prev !== null ? () => onSelect(prev) : undefined,
    next !== null ? () => onSelect(next) : undefined,
  );

  return (
    <div
      className="cf-carousel"
      aria-roledescription="carousel"
      aria-label="Monthly films"
      onPointerLeave={clearDwell}
      {...swipe}
    >
      <div className="cf-carousel-track">
        {slides.map((slide, i) => {
          const offset = i - active;
          if (Math.abs(offset) > 2) return null;
          const hidden = Math.abs(offset) > 1;
          const isActive = offset === 0;
          return (
            <div
              key={slide.kind === 'story' ? slide.story.id : 'coming'}
              className={`cf-slide${isActive ? ' is-active' : ''}${hidden ? ' is-hidden' : ''}`}
              style={{ '--offset': offset } as CSSProperties}
              aria-hidden={isActive ? undefined : true}
              onPointerMove={(e) => onCardPointer(i, e)}
              onPointerLeave={clearDwell}
            >
              {slide.kind === 'story' ? (
                <FilmCard
                  story={slide.story}
                  detail={details[slide.story.id]}
                  interactive={isActive}
                  onClick={() => (isActive ? onOpen(slide.story.id) : onSelect(i))}
                />
              ) : slide.teaser ? (
                <TeaserCard teaser={slide.teaser} onClick={isActive ? undefined : () => onSelect(i)} />
              ) : (
                <ComingSoonCard
                  number={slide.number}
                  month={slide.month}
                  onClick={isActive ? undefined : () => onSelect(i)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* The carets between the centred card and its neighbours (Figma: a
          ">" between the month's film and the next). */}
      {prev !== null && (
        <button type="button" className="cf-caret cf-caret--prev" aria-label="Previous film" onClick={() => onSelect(prev)}>
          &lt;
        </button>
      )}
      {next !== null && (
        <button type="button" className="cf-caret cf-caret--next" aria-label="Next film" onClick={() => onSelect(next)}>
          &gt;
        </button>
      )}
    </div>
  );
}

interface FilmCardProps {
  story: CapsuleSummary;
  detail: DetailState | undefined;
  /** Only the centred card is in the tab order; the others are reached by the arrows. */
  interactive: boolean;
  onClick: () => void;
  /** The picture's address in place of the public one (the admin's preview
   *  of an unpublished story, whose photos aren't public). */
  stillSrc?: string;
}

/** A month's film: its month just above the title, then the credit line and still. The whole card is
 *  the button (the title's ::after covers it), so the heading stays a heading
 *  and screen readers hear a short name. */
export function FilmCard({ story, detail, interactive, onClick, stillSrc }: FilmCardProps) {
  const film = detail && detail !== 'failed' ? detail.film : undefined;
  // The poster uploaded in the admin, else the video's frame.
  const poster = detail && detail !== 'failed' ? detail.poster : undefined;
  const thumbnail = stillSrc ?? (poster ? `${API_URL}${poster.url}` : film?.thumbnail_url?.trim());
  // A broken thumbnail URL falls back to the same grey block as "no still yet".
  const [stillFailed, setStillFailed] = useState(false);

  return (
    <article className="cf-card cf-card--film" aria-busy={detail === undefined}>
      <p className="cf-card-month lgn-label">{monthLabel(story.month)}</p>
      <h3 className="cf-card-title">
        <button type="button" className="cf-card-link" tabIndex={interactive ? 0 : -1} onClick={onClick}>
          {story.title}
        </button>
      </h3>
      {film && <FilmCredit film={film} className="cf-card-credit lgn-label" />}
      {thumbnail && !stillFailed ? (
        <img
          className="cf-card-still"
          src={thumbnail}
          alt=""
          loading="lazy"
          onError={() => setStillFailed(true)}
        />
      ) : (
        <div className="cf-card-still" aria-hidden="true" />
      )}
    </article>
  );
}

/** The next story's card before it goes live: laid out like a film's card,
 *  with the teaser's title, line and picture (admin: Details > Before
 *  release). It doesn't open; a click on it beside the centre brings it in. */
export function TeaserCard({
  teaser,
  onClick,
  stillSrc,
}: {
  teaser: UpcomingTeaser;
  onClick?: () => void;
  /** As FilmCard's. */
  stillSrc?: string;
}) {
  const src = stillSrc ?? (teaser.image_url ? `${API_URL}${teaser.image_url}` : undefined);
  const [stillFailed, setStillFailed] = useState(false);
  return (
    <article className={`cf-card cf-card--film cf-card--teaser${onClick ? '' : ' is-still'}`} onClick={onClick}>
      <p className="cf-card-month lgn-label">{monthLabel(teaser.month)}</p>
      <h3 className="cf-card-title">{teaser.title || 'Coming soon'}</h3>
      {teaser.text && <p className="cf-card-credit lgn-label">{teaser.text}</p>}
      {src && !stillFailed ? (
        <img
          className="cf-card-still"
          src={src}
          alt=""
          loading="lazy"
          onError={() => setStillFailed(true)}
        />
      ) : (
        <div className="cf-card-still" aria-hidden="true" />
      )}
    </article>
  );
}

/** The card after the newest film when it has no teaser. Figma: centred grey caps. */
function ComingSoonCard({ number, month, onClick }: { number: number; month?: string; onClick?: () => void }) {
  const text = (
    <span className="cf-coming-text lgn-label">
      <span>Life is Greater than<br />Numbers</span>
      <span>LGN Presents</span>
      <span>
        Film No. {number}
        <br />
        Coming Soon
        {month && (
          <>
            <br />
            {monthDots(month)}
          </>
        )}
      </span>
      <span>Greater Stories for<br />Greater Living</span>
    </span>
  );
  return onClick ? (
    <button type="button" className="cf-card cf-card--coming" tabIndex={-1} onClick={onClick}>
      {text}
    </button>
  ) : (
    <div className="cf-card cf-card--coming">{text}</div>
  );
}

/**
 * "Watch. Reflect. Practice." under the wordmark. A click (or tap) opens its
 * explanation as a pop-up like the page's others (Karson, 2026-12: no hover
 * panel), with "Read more about how it works >" to About > LGN Cinema.
 */
function WatchReflectPractice({ onReadMore }: { onReadMore: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cf-wrp">
      <button
        type="button"
        className="cf-text-btn cf-hero-tagline"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        // iOS Safari shows :active (the grey press) only on elements with a
        // touch listener.
        onTouchStart={() => {}}
      >
        Watch. Reflect. Practice.
      </button>
      <LgnDialog open={open} onClose={() => setOpen(false)} className="cf-wrp-dialog" label="Watch. Reflect. Practice.">
        <div className="cf-wrp-body">
          <WatchReflectPracticeText />
          <button
            type="button"
            className="lgn-btn cf-wrp-more"
            onClick={() => {
              setOpen(false);
              onReadMore();
            }}
          >
            Read more about how it works
          </button>
        </div>
      </LgnDialog>
    </div>
  );
}

function WatchReflectPracticeText() {
  return (
    <>
      <p className="cf-wrp-lead">
        What a film sets in motion tends to stall unless it has somewhere to go. These three steps are that somewhere.
      </p>
      <ol className="cf-wrp-steps">
        <li>
          <strong>Watch.</strong> Look closer. Learn who made the film, why they made it, and how.
        </li>
        <li>
          <strong>Reflect.</strong> Look inward. Answer three questions: one about yourself, one about your neighbor,
          one about the world we share.
        </li>
        <li>
          <strong>Practice.</strong> Live it out. Find three ways to carry the film forward: for you, for a neighbor,
          for the world.
        </li>
      </ol>
    </>
  );
}

/**
 * The grey (i) at the bottom right of the home page (Karson, 2026-12): a
 * popup with the demo video, its link set in the admin (Site pages > Home
 * page). The player mounts only while the popup is open, so closing it stops
 * the video, and the click that opened it lets the video start at once.
 */
function DemoVideo() {
  const [open, setOpen] = useState(false);
  const url = useGuideTexts()?.demo_video_url.trim();
  const film = useMemo<Film | null>(
    () => (url ? { id: 0, capsule_id: 0, title: 'How LGN Cinema works', director: '', video_url: url } : null),
    [url],
  );
  return (
    <>
      <button
        type="button"
        className="cf-demo-btn"
        aria-label="How LGN Cinema works (video)"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        i
      </button>
      <LgnDialog open={open} onClose={() => setOpen(false)} className="cf-demo-dialog" label="How LGN Cinema works">
        <div className="cf-demo-body">
          {open && (film ? <VideoPlayer film={film} autoStart /> : <p>The video is on its way.</p>)}
        </div>
      </LgnDialog>
    </>
  );
}

/** "How “LGN Presents” works". Figma popup 3. */
function PresentsDialog({ open, onClose, onChooseFilms }: { open: boolean; onClose: () => void; onChooseFilms: () => void }) {
  return (
    <LgnDialog open={open} onClose={onClose} className="presents-dialog" label="How “LGN Presents” works">
      <div className="presents-dialog-body">
        <p className="presents-dialog-lead">Each month, LGN presents one short film for all of us to gather around.</p>
        <p>
          <strong>One film, together.</strong> When many of us spend the same month with the same story, we have common
          ground to stand on. A new film opens on the first Sunday of each month.
        </p>
        <p>
          <strong>Why short films.</strong> A short can be a whole encounter in under half an hour. That leaves room for
          what comes next.
        </p>
        <p>
          <strong>Shaped with the filmmaker.</strong> Every question and practice is written with the people who made the
          film. It’s the fullest kind of guide we offer (<span className="presents-dialog-dots" aria-hidden="true">●●●●</span> Filmmaker), and the
          standard we hope every film in the Library reaches.
        </p>
        <p>
          <strong>The filmmaker goes first.</strong> In our Beyond the Screen series on YouTube, each filmmaker answers
          the questions and tries the practices before anyone else does.{' '}
          <a className="rich-link" href="https://www.youtube.com/@lgncinema" target="_blank" rel="noopener noreferrer">
            Watch the series
          </a>
        </p>
        <p>Watch whenever you’re ready. Then reflect, practice, and share on the Storyboard if you’d like.</p>
        <button type="button" className="lgn-btn presents-dialog-more" onClick={onChooseFilms}>
          How we choose our films
        </button>
      </div>
    </LgnDialog>
  );
}
