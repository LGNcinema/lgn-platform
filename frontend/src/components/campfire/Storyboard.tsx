import { useEffect, useId, useMemo, useRef, useState } from 'react';
import './Storyboard.css';
import './StoryDialogs.css';
import { PhotoCropper } from './PhotoCropper';
import type { CapsuleDetail, CapsuleSummary, Dimension } from '../../types';
import { LgnDialog } from '../LgnDialog';
import type { PickedFilm } from '../forms/FilmPicker';
import { LgnFilmChooser } from '../forms/LgnFilmChooser';
import {
  DIMENSIONS,
  ENGAGEMENTS,
  cropPhoto,
  type PhotoCrop,
  loadPhoto,
  reportStory,
  type LoadedPhoto,
  type StoryReportReason,
  storiesInOrder,
  submitStory,
  type Engagement,
  type StoryStatus,
} from './campfire';
import { useClient } from '../../client';
import { SlideRow } from '../../mobile/SlideRow';
import { useSwipe } from '../../mobile/useSwipe';
import { RichInline, richLines } from '../RichText';
import { useGuideTexts } from './guide';
import { OTHER_FILMS, useStories, type BoardStory, type MyStory } from './stories';

interface Props {
  /** The film the visitor came from: the form's film to start with. */
  capsule: CapsuleDetail;
  /** Every published film. The board gathers stories from all of them. */
  films: CapsuleSummary[];
  /** "Watch with us": open a film's page. */
  onOpenFilm: (capsuleId: number) => void;
  /** The film search is open (Go Beyond is on for visitors): the form tags any film with it. */
  filmSearch?: boolean;
}

/** The form's limit ("UP TO 500 WORDS"); the server's own cap is 5,000 characters. */
const MAX_WORDS = 500;
const MAX_STORY_LENGTH = 5000;
/** One row of cards per month, paged. Figma: three cards and "1 2 3 >";
 *  on phones one card, with "< Previous" and "Next >" under it. */
const PAGE_SIZE = 3;
const MOBILE_PAGE_SIZE = 1;

/** `?modal=1` opens the form on load (QA). */
const OPEN_FORM_ON_LOAD = (() => {
  const value = new URLSearchParams(window.location.search).get('modal');
  return value === '1' || value === 'true';
})();

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** 'YYYY-MM' of a story's date (local time), or '' when it has none. */
function monthOf(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return y && m ? `${MONTHS[m - 1]} ${y}` : 'Earlier';
}

/** "02.15.2027" */
function dotDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.${d.getFullYear()}`;
}

/** "HANA, IRVINE" / "ANONYMOUS" (set in caps by CSS). */
function byline(s: Pick<BoardStory, 'author_name' | 'author_location'>): string {
  if (!s.author_name) return 'A neighbor';
  return s.author_location ? `${s.author_name}, ${s.author_location}` : s.author_name;
}

/** "LIGHTPOLES, PAST LIVES, PRACTICE, NEIGHBOR": the films, then the tags. */
function tagLine(s: BoardStory, namesFilm = true): string {
  const engagement = ENGAGEMENTS.find((e) => e.key === s.engagement)?.label;
  const dim = DIMENSIONS.find((d) => d.key === s.dimension)?.label;
  return [namesFilm ? s.filmTitle : null, ...s.extra, engagement, dim].filter(Boolean).join(', ');
}

const STATUS_LABEL: Record<StoryStatus, string> = {
  pending: 'Yours · waiting for review',
  approved: 'Yours · on the storyboard',
  declined: 'Yours · not added to the storyboard',
};

const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);


/* ----------------------------------------------------------------- page */

/**
 * The Storyboard. Figma v3: "Storyboard", "Storyboard—add",
 * "Storyboard—read".
 *
 * Everyone's approved stories, from every film, newest month first, a row
 * of three per month. Filters: a film search, Self / Neighbor / World, and
 * the sort. A card opens the story in a side panel; "Add to the storyboard"
 * opens the form. Every story waits for the LGN team's approval before it
 * appears; the visitor's own show in the meantime, marked with where they
 * stand.
 */
export function Storyboard({ capsule, films, onOpenFilm, filmSearch = false }: Props) {
  const ordered = useMemo(() => storiesInOrder(films), [films]);
  // Every LGN film's stories, and those about any other film.
  const { load, all, addMine, removeMine } = useStories(ordered, true);

  const [query, setQuery] = useState('');
  const [dimension, setDimension] = useState<Dimension | 'all'>('all');
  const [newestFirst, setNewestFirst] = useState(true);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [reading, setReading] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(OPEN_FORM_ON_LOAD);
  // The film the form opens on; OTHER_FILMS opens it with none.
  const [formFilm, setFormFilm] = useState(capsule.id);
  const [thanks, setThanks] = useState(false);
  const mobile = useClient() === 'mobile';
  const pageSize = mobile ? MOBILE_PAGE_SIZE : PAGE_SIZE;
  // The tagline, edited on the admin's Storyboard page.
  const texts = useGuideTexts();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter((s) => (dimension === 'all' ? true : s.dimension === dimension))
      .filter((s) => (q ? s.filmTitle.toLowerCase().includes(q) : true))
      .sort((a, b) => {
        const ta = a.created_at ?? '';
        const tb = b.created_at ?? '';
        return newestFirst ? tb.localeCompare(ta) : ta.localeCompare(tb);
      });
  }, [all, query, dimension, newestFirst]);

  // Grouped by month, in the sorted order.
  const groups = useMemo(() => {
    const out: { month: string; stories: BoardStory[] }[] = [];
    for (const s of visible) {
      const month = monthOf(s.created_at);
      const last = out[out.length - 1];
      if (last && last.month === month) last.stories.push(s);
      else out.push({ month, stories: [s] });
    }
    return out;
  }, [visible]);

  const readingIndex = reading ? visible.findIndex((s) => s.key === reading) : -1;
  const readingStory = readingIndex >= 0 ? visible[readingIndex] : null;

  const openForm = (filmId: number) => {
    setFormFilm(filmId);
    setThanks(false);
    setReading(null);
    setFormOpen(true);
  };

  return (
    <div className="storyboard">
      <h1 className="storyboard-heading">Storyboard</h1>

      <div className="storyboard-bar">
        <p className="storyboard-tagline">
          <RichInline text={texts?.storyboard_tagline} />
        </p>
        <input
          className="lgn-field storyboard-search"
          type="search"
          placeholder="What film did you just watch?"
          aria-label="Search by film"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" className="lgn-btn storyboard-add" onClick={() => openForm(capsule.id)}>
          Add to the storyboard
        </button>

        <div className="storyboard-filters" role="group" aria-label="Show">
          {[{ key: 'all' as const, label: 'All' }, ...DIMENSIONS].map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className={`lgn-link${dimension === key ? ' active' : ''}`}
              aria-pressed={dimension === key}
              onClick={() => setDimension(key)}
            >
              {label}
            </button>
          ))}
          <button type="button" className="lgn-link storyboard-sort" onClick={() => setNewestFirst((v) => !v)}>
            {newestFirst ? 'Newest First' : 'Oldest First'}
          </button>
        </div>

        <p className="storyboard-thanks" role="status">
          {thanks && 'Thank you. Your story is with our team for review. It will join the storyboard once approved.'}
        </p>
      </div>

      {load === 'loading' && all.length === 0 && <p className="storyboard-note">Loading stories&hellip;</p>}
      {load === 'error' && all.length === 0 && (
        <p className="storyboard-note">The stories could not be loaded. Please try again later.</p>
      )}
      {load === 'ready' && visible.length === 0 && (
        <p className="storyboard-note">
          {all.length === 0 ? 'No stories yet. Be the first to add one.' : 'No stories match. Try another film or filter.'}
        </p>
      )}

      {groups.map(({ month, stories }) => {
        const pageCount = Math.ceil(stories.length / pageSize);
        const page = Math.min(pages[month] ?? 0, pageCount - 1);
        // Phones render the whole month in one row and slide it to the page
        // (see CardRow); desktop shows just the page's three.
        const shown = mobile ? stories : stories.slice(page * pageSize, page * pageSize + pageSize);
        const setPage = (p: number) => setPages((prev) => ({ ...prev, [month]: p }));
        const card = (s: BoardStory) => (
          <StoryCard
            story={s}
            onOpen={() => setReading(s.key)}
            onRemove={s.status === 'declined' ? () => removeMine(s.capsuleId, s.id) : undefined}
          />
        );
        return (
          <section key={month || 'undated'} className="storyboard-month" aria-label={monthName(month)}>
            <div className="storyboard-month-bar">
              <h2 className="storyboard-month-name">{monthName(month)}</h2>
              {pageCount > 1 && !mobile && (
                <nav className="storyboard-pager" aria-label={`${monthName(month)} pages`}>
                  {Array.from({ length: pageCount }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`lgn-link${i === page ? ' active' : ''}`}
                      aria-current={i === page ? 'page' : undefined}
                      onClick={() => setPage(i)}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="lgn-link"
                    aria-label="Next page"
                    disabled={page >= pageCount - 1}
                    onClick={() => setPage(page + 1)}
                  >
                    &gt;
                  </button>
                </nav>
              )}
            </div>
            {mobile ? (
              <SlideRow page={page} count={pageCount} onPage={setPage} label={`${monthName(month)} posts`} className="storyboard-cards">
                {shown.map((s, i) => (
                  <li key={s.key} inert={i !== page}>
                    {card(s)}
                  </li>
                ))}
              </SlideRow>
            ) : (
              <ul className="storyboard-cards">
                {shown.map((s) => (
                  <li key={s.key}>{card(s)}</li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      <StoryReader
        story={readingStory}
        filmDescription={readingStory ? films.find((f) => f.id === readingStory.capsuleId)?.description : null}
        onClose={() => setReading(null)}
        onNext={readingIndex >= 0 && readingIndex < visible.length - 1 ? () => setReading(visible[readingIndex + 1].key) : undefined}
        onPrevious={readingIndex > 0 ? () => setReading(visible[readingIndex - 1].key) : undefined}
        onOpenFilm={onOpenFilm}
        onAdd={(filmId) => openForm(filmId)}
      />

      <AddStoryDialog
        open={formOpen}
        films={ordered}
        initialFilm={formFilm}
        filmSearch={filmSearch}
        onClose={() => setFormOpen(false)}
        onShared={(filmId, entry) => {
          addMine(filmId, entry);
          setFormOpen(false);
          setThanks(true);
        }}
      />
    </div>
  );
}

/* ----------------------------------------------------------------- card */

/** One story. Figma: a 600x309 #EDEDED card -- the story in 36px (clipped
 *  to four lines), the byline and date, then "READ MORE >" and the film. */
export function StoryCard({
  story,
  onOpen,
  onRemove,
  namesFilm = true,
}: {
  story: BoardStory;
  onOpen: () => void;
  onRemove?: () => void;
  /** The tag line starts with the story's film; off on that film's own page. */
  namesFilm?: boolean;
}) {
  return (
    <article className={`storyboard-card${story.status ? ' storyboard-card--mine' : ''}${story.photo ? ' storyboard-card--photo' : ''}`}>
      {/* A small copy of the story's photo, in the reader's frame (Karson,
          2026-12: photos in the list, not only in the story). */}
      {story.photo && <img className="storyboard-card-photo" src={story.photo} alt="" loading="lazy" />}
      <p className="storyboard-card-text">{story.content}</p>
      <p className="storyboard-card-byline lgn-label">
        {byline(story)}
        <br />
        {dotDate(story.created_at)}
        {story.status && (
          <>
            <br />
            <span className="storyboard-card-status">{STATUS_LABEL[story.status]}</span>
            {onRemove && (
              <>
                {' · '}
                <button type="button" className="storyboard-card-remove" onClick={onRemove}>
                  Remove
                </button>
              </>
            )}
          </>
        )}
      </p>
      <div className="storyboard-card-foot lgn-label">
        <button type="button" className="storyboard-card-more" onClick={onOpen}>
          Read more &gt;
        </button>
        <span className="storyboard-card-tag">{tagLine(story, namesFilm)}</span>
      </div>
    </article>
  );
}

/* --------------------------------------------------------------- reader */

/** A story in full, in a panel from the right. Figma: "Storyboard—read". */
export function StoryReader({
  story,
  filmDescription,
  onClose,
  onNext,
  onPrevious,
  onOpenFilm,
  onAdd,
}: {
  story: BoardStory | null;
  onClose: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  onOpenFilm: (capsuleId: number) => void;
  onAdd: (capsuleId: number) => void;
  /** The story's film's one-line description, under its title. */
  filmDescription?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = Boolean(story);
  const [reporting, setReporting] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  // Phones: swipe between stories (Karson, 2026-12), the way the arrows
  // point -- right for "< Next", left for "Previous >".
  const mobile = useClient() === 'mobile';
  const swipe = useSwipe(onNext, onPrevious);
  useEffect(() => setReporting(false), [story?.key]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="storyboard-reader"
      aria-label="Story"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {story && (
        <div className="storyboard-reader-inner" {...(mobile ? swipe : {})}>
          {/* The story itself. On phones it fills at least the first screen,
              so "Want to contribute?" waits below the fold (UX). */}
          <div className="storyboard-reader-story">
            <div className="storyboard-reader-nav">
              <button type="button" className="lgn-link" disabled={!onNext} onClick={onNext}>
                &lt; Next
              </button>
              <button type="button" className="lgn-link" disabled={!onPrevious} onClick={onPrevious}>
                Previous &gt;
              </button>
              <button type="button" className="lgn-link storyboard-reader-close" aria-label="Close" onClick={onClose}>
                [x]
              </button>
            </div>

            {story.photo && (
              <button
                type="button"
                className="storyboard-reader-photo-btn"
                aria-label="See the photo larger"
                aria-haspopup="dialog"
                onClick={() => setPhotoOpen(true)}
              >
                <img className="storyboard-reader-photo" src={story.photo} alt="" />
              </button>
            )}
            {/* To the admin's Story reports, not an email (Karson, 2026-12).
                The visitor's own pending story isn't public, so can't be reported. */}
            {!story.status && (
              <button type="button" className="storyboard-reader-report lgn-label" onClick={() => setReporting(true)}>
                Report this story
              </button>
            )}

            <p className="storyboard-reader-text">{story.content}</p>
            <p className="storyboard-reader-byline lgn-label">
              {byline(story)}
              <br />
              {dotDate(story.created_at)}
              {story.status && (
                <>
                  <br />
                  {STATUS_LABEL[story.status]}
                </>
              )}
            </p>
            <p className="storyboard-reader-tag lgn-label">{tagLine(story)}</p>
          </div>

          <section className="storyboard-reader-block">
            <p className="form-section-label lgn-label">Want to contribute?</p>
            <div className="storyboard-reader-row">
              <p>Share your experience with others. How did you take it beyond the screen?</p>
              <button type="button" className="lgn-btn" onClick={() => onAdd(story.capsuleId)}>
                Add your story
              </button>
            </div>
          </section>

          <section className="storyboard-reader-block">
            <p className="form-section-label lgn-label">The film behind this story</p>
            <div className="storyboard-reader-row">
              <p className="storyboard-reader-film-title">
                {story.filmTitle}
                {story.filmYear ? ` (${story.filmYear})` : ''}
              </p>
              {/* An LGN film can be watched here; any other film is just named. */}
              {story.capsuleId !== OTHER_FILMS && (
                <button type="button" className="lgn-btn" onClick={() => onOpenFilm(story.capsuleId)}>
                  Watch with us
                </button>
              )}
            </div>
            {filmDescription && <p className="storyboard-reader-film-text">{filmDescription}</p>}
          </section>
        </div>
      )}
      {story && <ReportStoryDialog open={reporting} storyId={story.id} onClose={() => setReporting(false)} />}
      {story?.photo && (
        <LgnDialog open={photoOpen} onClose={() => setPhotoOpen(false)} className="storyboard-photo-dialog" label="Photo">
          <img className="storyboard-photo-full" src={story.photo} alt="" />
        </LgnDialog>
      )}
    </dialog>
  );
}

const REPORT_REASONS: { key: StoryReportReason; label: string }[] = [
  { key: 'spam', label: 'Spam or advertising' },
  { key: 'offensive', label: 'Hateful or harmful' },
  { key: 'private', label: 'Shares private details' },
  { key: 'other', label: 'Something else' },
];

/** "Report this story": why, and an optional note, to the admin's Story
 *  reports (Feedback and requests). Opens over the reader. */
function ReportStoryDialog({ open, storyId, onClose }: { open: boolean; storyId: number; onClose: () => void }) {
  const [reasons, setReasons] = useState<StoryReportReason[]>([]);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();

  useEffect(() => {
    if (open) {
      setReasons([]);
      setNote('');
      setState('idle');
      setError(null);
    }
  }, [open, storyId]);

  const send = async () => {
    if (reasons.length === 0 && !note.trim()) return setError('Choose what’s wrong, or add a note.');
    setState('sending');
    setError(null);
    try {
      await reportStory({ submission_id: storyId, reasons, note: note.trim() || undefined });
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(err instanceof Error ? err.message : 'Your report couldn’t be sent. Please try again.');
    }
  };

  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog storyboard-report-dialog" label="Report this story">
      <div className="story-dialog-body">
        {state === 'sent' ? (
          <p role="status">Thank you. Our team will take a look.</p>
        ) : (
          <>
            <p className="form-prompt">What’s wrong with this story?</p>
            <div className="form-chips">
              {REPORT_REASONS.map(({ key, label }) => {
                const on = reasons.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    className={`lgn-chip${on ? ' is-on' : ''}`}
                    aria-pressed={on}
                    onClick={() => {
                      setError(null);
                      setReasons((prev) => (on ? prev.filter((r) => r !== key) : [...prev, key]));
                    }}
                  >
                    {on ? `${label} [x]` : `+ ${label}`}
                  </button>
                );
              })}
            </div>
            <label htmlFor={noteId} className="form-prompt">
              Anything else we should know? (optional)
            </label>
            <textarea
              id={noteId}
              className="lgn-field lgn-field--quiet storyboard-report-note"
              maxLength={2000}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError(null);
              }}
            />
            <button type="button" className="lgn-btn storyboard-report-send" disabled={state === 'sending'} onClick={() => void send()}>
              {state === 'sending' ? 'Sending…' : 'Send report'}
            </button>
            {error && (
              <p className="storyboard-form-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </LgnDialog>
  );
}

/* ----------------------------------------------------------------- form */

/** The film the form opens on: one of LGN's published films by id (or none, OTHER_FILMS), or a Go Beyond
 *  film as it is (from its page). */
function startFilm(films: CapsuleSummary[], film: number | PickedFilm): PickedFilm | null {
  if (typeof film !== 'number') return film;
  const f = films.find((x) => x.id === film);
  return f ? { title: f.title, year: '', capsuleId: f.id } : null;
}

interface AddProps {
  open: boolean;
  films: CapsuleSummary[];
  /** An LGN film's id (OTHER_FILMS: none), or a Go Beyond film. Keep it stable across renders. */
  initialFilm: number | PickedFilm;
  /** The film search (LGN's stories, then any TMDB film) is open: tag films with it. */
  filmSearch?: boolean;
  /** Opened from a film's guide: the tab and the circle already tagged. */
  initialEngagement?: Engagement | null;
  initialFocus?: Dimension | null;
  /** The story to start from (a reflection being shared). In this form only,
   *  like anything typed here, until they add the story. */
  initialText?: string;
  onClose: () => void;
  onShared: (filmId: number, entry: MyStory) => void;
}

/**
 * "Add to the storyboard". Figma "STORYBOARD—ADD": a drawer on the right,
 * in sections -- the film tag (the story's LGN film, plus any others), the
 * optional engagement and focus tags, the entry itself, and the author's info.
 */
export function AddStoryDialog({ open, films, initialFilm, filmSearch = false, initialEngagement = null, initialFocus = null, initialText = '', onClose, onShared }: AddProps) {
  // The story's own film -- one of LGN's or any other (Karson, 2026-12) --
  // and any more films tagged.
  const [film, setFilm] = useState<PickedFilm | null>(() => startFilm(films, initialFilm));
  const [others, setOthers] = useState<PickedFilm[]>([]);
  const [picking, setPicking] = useState(false);
  const [engagement, setEngagement] = useState<Engagement | null>(null);
  const [focus, setFocus] = useState<Dimension | null>(null);
  const [draft, setDraft] = useState('');
  const [name, setName] = useState('');
  const [lastName, setLastName] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [city, setCity] = useState('');
  const [email, setEmail] = useState('');
  const [monthly, setMonthly] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // The chosen photo, and where its crop sits (see PhotoCropper).
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  const [crop, setCrop] = useState<PhotoCrop>({ x: 0.5, y: 0.5, zoom: 1 });
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const texts = useGuideTexts();
  const fileRef = useRef<HTMLInputElement>(null);
  const ids = useId();

  // Each opening starts on the film it was opened for, and from the text it was
  // opened with, unless they have written something of their own here.
  const carried = useRef('');
  useEffect(() => {
    if (open) {
      const last = carried.current;
      carried.current = initialText;
      setDraft((prev) => (!prev.trim() || prev === last ? initialText : prev));
      setFilm(startFilm(films, initialFilm));
      setOthers([]);
      setPicking(false);
      setEngagement(initialEngagement);
      setFocus(initialFocus);
      setHint(null);
    }
  }, [open, initialFilm, initialEngagement, initialFocus, initialText, films]);

  const words = wordCount(draft);

  const pick = (picked: PickedFilm) => {
    setPicking(false);
    // The first film picked, LGN's or not, is the story's own; the rest are tags.
    if (!film) return setFilm(picked);
    const same = (a: PickedFilm, b: PickedFilm) => a.title === b.title && a.capsuleId === b.capsuleId && a.tmdbId === b.tmdbId;
    if (same(picked, film)) return;
    setOthers((prev) => (prev.some((o) => same(o, picked)) ? prev : [...prev, picked].slice(0, 4)));
  };

  const handlePhoto = async (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return;
    try {
      setPhoto(await loadPhoto(file));
      setCrop({ x: 0.5, y: 0.5, zoom: 1 });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'That photo couldn’t be used.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    const content = draft.trim();
    if (!film) return setHint('Tag the film this story is about.');
    if (!content) return setHint('Write a sentence or two first.');
    if (words > MAX_WORDS) return setHint(`Please keep it to ${MAX_WORDS} words.`);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
      return setHint(email.trim() ? 'That email address doesn’t look right.' : 'Add your email, so we can ask about edits.');
    if (!(name.trim() && lastName.trim())) return setHint('Add your first and last name.');
    if (!agreed) return setHint('Please confirm the last box to add your story.');
    if (submitting) return;
    setSubmitting(true);
    setHint(null);
    try {
      const author = name.trim();
      const place = city.trim() || undefined;
      const cropped = photo ? await cropPhoto(photo, crop) : null;
      const receipt = await submitStory({
        ...(film.capsuleId
          ? { capsule_id: film.capsuleId }
          : { film_title: film.title, film_year: film.year || undefined, tmdb_id: film.tmdbId }),
        content,
        author_name: author,
        author_last_name: lastName.trim(),
        author_location: place,
        anonymous,
        author_email: email.trim(),
        monthly_email: monthly,
        consent_to_share: true,
        photo: cropped ?? undefined,
        engagement: engagement ?? undefined,
        dimension: focus ?? undefined,
        extra_films: others.map((o) => ({ title: o.title, year: o.year || undefined, capsule_id: o.capsuleId })),
      });
      onShared(film.capsuleId ?? OTHER_FILMS, {
        id: receipt.id,
        token: receipt.token,
        content,
        // As the Storyboard will show it: "A neighbor" without name or city.
        author_name: anonymous ? null : author,
        author_location: anonymous ? null : place ?? null,
        photo: cropped,
        created_at: receipt.created_at,
        status: receipt.status,
        ...(film.capsuleId ? {} : { film_title: film.title, film_year: film.year || null, tmdb_id: film.tmdbId ?? null }),
      });
      setDraft('');
      setPhoto(null);
      setAgreed(false);
      setEngagement(null);
      setFocus(null);
      setOthers([]);
    } catch (err) {
      setHint(`${err instanceof Error ? err.message : 'Could not add your story.'} Your words are still here. Please try again.`);
    } finally {
      setSubmitting(false);
    }
  };

  const chipToggle = <K extends string>(key: K, label: string, value: K | null, set: (v: K | null) => void) => (
    <button
      key={key}
      type="button"
      className={`lgn-chip${value === key ? ' is-on' : ''}`}
      aria-pressed={value === key}
      onClick={() => set(value === key ? null : key)}
    >
      {value === key ? `${label} [x]` : `+ ${label}`}
    </button>
  );

  return (
    <>
      <LgnDialog
        open={open}
        onClose={onClose}
        className="storyboard-form-dialog lgn-dialog--drawer"
        label={<span className="storyboard-form-title">Add to the storyboard</span>}
      >
        <form
          className="storyboard-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
        >
          <section className="form-section">
            <p className="form-section-label lgn-label">Film tag</p>
            <p className="form-prompt">*Find and tag the film you’d like to reference in your post.</p>
            {(!film || picking) && (
              <LgnFilmChooser
                search={filmSearch}
                note="Tagging any film is on its way."
                films={films}
                exclude={[film?.capsuleId, ...others.map((o) => o.capsuleId)].filter((id): id is number => id !== undefined)}
                onPick={pick}
              />
            )}
            {(film || others.length > 0) && (
              <>
                <p className="form-prompt">Your selected films</p>
                <div className="form-chips">
                  {film && (
                    <button type="button" className="lgn-chip is-on" onClick={() => setFilm(null)} aria-label={`Remove ${film.title}`}>
                      {film.title}
                      {film.year ? ` (${film.year})` : ''} [x]
                    </button>
                  )}
                  {others.map((o, i) => (
                    <button
                      key={`${o.title}-${i}`}
                      type="button"
                      className="lgn-chip is-on"
                      onClick={() => setOthers((prev) => prev.filter((_, j) => j !== i))}
                      aria-label={`Remove ${o.title}`}
                    >
                      {o.title}
                      {o.year ? ` (${o.year})` : ''} [x]
                    </button>
                  ))}
                  {film && !picking && others.length < 4 && (
                    <button type="button" className="lgn-chip" onClick={() => setPicking(true)}>
                      + Tag another film
                    </button>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="form-section">
            <p className="form-section-label lgn-label">Engagement tag (optional)</p>
            <p className="form-prompt">Is there a specific level of engagement that impacted you?</p>
            <div className="form-chips">
              {ENGAGEMENTS.map((e) => chipToggle(e.key, e.label, engagement, setEngagement))}
            </div>
          </section>

          <section className="form-section">
            <p className="form-section-label lgn-label">Focus tag (optional)</p>
            <p className="form-prompt">Was there a specific focus for this engagement?</p>
            <div className="form-chips">{DIMENSIONS.map((d) => chipToggle(d.key, d.label, focus, setFocus))}</div>
          </section>

          <section className="form-section">
            <p className="form-section-label lgn-label">Storyboard entry</p>
            <label htmlFor={`${ids}-story`} className="form-prompt storyboard-form-prompt">
              *How did you take it beyond the screen?
            </label>
            <div className="storyboard-form-story">
              <textarea
                id={`${ids}-story`}
                className="lgn-field lgn-field--quiet"
                placeholder="A thought, a conversation, a first step. A sentence is enough."
                maxLength={MAX_STORY_LENGTH}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (hint) setHint(null);
                }}
              />
              <span className={`storyboard-form-count lgn-label${words > MAX_WORDS ? ' over' : ''}`}>
                {words > 0 ? `${words} / ${MAX_WORDS} words` : `Up to ${MAX_WORDS} words`}
              </span>
            </div>
            <div className="storyboard-form-extras lgn-label">
              <button type="button" className="storyboard-quiet" onClick={() => fileRef.current?.click()}>
                {photo ? 'Change photo' : '+ Add a photo (only photos you took, with permission from anyone in them)'}
              </button>
              {photo && (
                <button type="button" className="storyboard-quiet" onClick={() => setPhoto(null)}>
                  Remove photo
                </button>
              )}

              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="storyboard-file"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => void handlePhoto(e.target.files?.[0])}
              />
            </div>
            {photo && <PhotoCropper photo={photo} crop={crop} onChange={setCrop} />}
            {photoError && (
              <p className="storyboard-form-error" role="alert">
                {photoError}
              </p>
            )}
          </section>

          <section className="form-section">
            <p className="form-section-label lgn-label">Your info</p>
            <p className="form-prompt">*Name, and city if you&rsquo;d like</p>
            {/* Both names are required (Givebutter needs them for the monthly
                email); the last name is never shown with the story, and
                "Share without my name" hides the first name and city too. */}
            <div className="form-row">
              <input
                className="lgn-field lgn-field--quiet"
                type="text"
                placeholder="First name"
                aria-label="First name"
                aria-required="true"
                autoComplete="given-name"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className="lgn-field lgn-field--quiet"
                type="text"
                placeholder="Last name (only seen by LGN)"
                aria-label="Last name, only seen by LGN"
                aria-required="true"
                autoComplete="family-name"
                maxLength={60}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
            </div>
            <div className="form-row">
              <input
                className="lgn-field lgn-field--quiet"
                type="text"
                placeholder="City"
                aria-label="City (optional)"
                autoComplete="off"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <p className="form-prompt">*Email, only to ask about edits</p>
            <input
              className="lgn-field lgn-field--quiet"
              type="email"
              placeholder="Email"
              aria-label="Email"
              autoComplete="email"
              aria-required="true"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label className="storyboard-check lgn-label">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              <span>
                Share without my name. Your story will appear as &ldquo;A neighbor.&rdquo;
              </span>
            </label>

            <label className="storyboard-check lgn-label">
              <input type="checkbox" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} />
              <span>Email me when each month&rsquo;s film arrives</span>
            </label>
            <label className="storyboard-check lgn-label">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>
                *I&rsquo;m 13 or older, this story is mine to share, and I agree to the{' '}
                <button type="button" className="storyboard-terms-link" onClick={() => setTermsOpen(true)}>
                  Storyboard terms.
                </button>
              </span>
            </label>
          </section>

          <p className="storyboard-form-note">
            Your story will appear publicly on the Storyboard. We review every story before it’s posted.
          </p>
          <div className="storyboard-form-actions">
            <button type="submit" className="lgn-btn" disabled={submitting} aria-busy={submitting || undefined}>
              {submitting ? 'Adding…' : 'Add your story'}
            </button>
            <p className="storyboard-form-hint" role="status">
              {hint}
            </p>
          </div>
          <p className="lgn-label form-required">*Required field</p>
        </form>
      </LgnDialog>

      <LgnDialog open={termsOpen} onClose={() => setTermsOpen(false)} className="storyboard-terms-dialog" label="Storyboard terms">
        <ul className="storyboard-terms">
          {richLines(texts?.popup_storyboard_terms).map((term, i) => (
            <li key={i}>
              <RichInline text={term} />
            </li>
          ))}
        </ul>
      </LgnDialog>
    </>
  );
}
