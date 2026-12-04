import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './FilmPage.css';
import { StoryShell, type ShellFilm } from '../campfire/StoryShell';
import { ReflectSections } from '../campfire/StoryReflect';
import { PracticeSections } from '../campfire/StoryPractice';
import { storyVersion, type GuideSubject } from '../campfire/guide';
import type { StorySection } from '../campfire/campfire';
import type { GuideVersion } from '../../types';
import { BeyondSearch } from './BeyondSearch';
import { FeedbackDialog, type FeedbackMode } from './FeedbackDialog';
import { FilmWatch } from './FilmWatch';
import { HoldPanel } from './HoldPanel';
import {
  FilmApiError,
  fetchFilm,
  fetchFilmPrompts,
  filmFacts,
  startFilmAi,
  type FilmDetail,
  type FilmPrompt,
  type FilmPromptsResponse,
  type PromptKind,
} from './beyond';

interface Props {
  tmdbId: number;
  onBackToCampfire: () => void;
  /** The search above the film opens another one. */
  onOpenFilm: (tmdbId: number) => void;
  /** One of LGN's own stories turns out to be this film: go to its full page. */
  onOpenStory: (capsuleId: number) => void;
  /** "For filmmakers >" in "How these guides are made". */
  onOpenFilmmakers?: () => void;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; film: FilmDetail }
  | { kind: 'held'; film: FilmDetail }
  | { kind: 'notfound' }
  | { kind: 'error'; message: string };

const KINDS: PromptKind[] = ['reflect', 'practice'];

// Research, writing and review take a few minutes, and the page keeps the job moving while it waits.
const POLL_MS = 3000;
const POLL_MAX = 200;

/** What a section offers, and what it shows: the one place that decides how a
 *  film's guide levels relate, the same as for a monthly story. Universal is
 *  always offered. Beside it sits the most specific guide there is: LGN's own
 *  once LGN has written the kind (the AI-started one goes away then), else the
 *  AI-started one once it is ready. Universal's text itself is the site-wide
 *  guide (/api/guide), the same as on every monthly story. */
function filmSection(prompts: FilmPromptsResponse, kind: PromptKind): { rows: FilmPrompt[]; tier: GuideVersion | null; versions: GuideVersion[] } {
  if (prompts.default_sources[kind] === 'lgn') return { rows: prompts.default[kind], tier: 'lgn', versions: ['lgn', 'universal'] };
  const ai = prompts.ai?.[kind] ?? [];
  if (ai.length > 0) return { rows: ai, tier: 'ai', versions: ['ai', 'universal'] };
  return { rows: [], tier: null, versions: ['universal'] };
}

/**
 * A page of guidance for any film (Beyond the Screen): the same frame as a
 * monthly story (StoryShell), with the film's details on the left and Watch,
 * Reflect and Practice on the right. The search stays above it, as in the
 * frames. Watch has no video of ours: it shows a still (or the poster), and
 * play opens "Where to watch".
 *
 * Questions show at once, on Universal; the film's own guide, once it has
 * loaded, is one toggle away (the reader is never switched by itself). After
 * the film loads the page asks the server to write an AI-started guide if this
 * film has none yet; it appears beside Universal when ready.
 *
 * PRIVACY: as Reflect everywhere -- the visitor's writing stays on this device.
 */
export function FilmPage({ tmdbId, onBackToCampfire, onOpenFilm, onOpenStory, onOpenFilmmakers }: Props) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [prompts, setPrompts] = useState<FilmPromptsResponse | null>(null);
  const [section, setSection] = useState<StorySection>('watch');
  const [aiRunning, setAiRunning] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackMode | null>(null);
  // The parent hands in a new function every render; loading must not restart for that.
  const openStoryRef = useRef(onOpenStory);
  openStoryRef.current = onOpenStory;

  // Film details + prompts.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoad({ kind: 'loading' });
    setPrompts(null);
    setSection('watch');
    setAiRunning(false);

    (async () => {
      try {
        const film = await fetchFilm(tmdbId, signal);
        if (film.lgn_capsule_id) {
          openStoryRef.current(film.lgn_capsule_id);
          return;
        }
        if (film.handling === 'held') {
          setLoad({ kind: 'held', film });
          return;
        }
        setLoad({ kind: 'ready', film });
        const first = await fetchFilmPrompts(tmdbId, signal);
        setPrompts(first);

        // Ask for an AI-started guide once the page is up, unless LGN has
        // already written both Reflect and Practice (its own are then the only
        // ones shown). The server decides the rest (switch, cap, film
        // settings); a plain answer means no.
        const lgnCoversBoth = KINDS.every((k) => first.default_sources[k] === 'lgn');
        if (first.handling === 'normal' && first.ai_status !== 'ready' && !lgnCoversBoth) {
          setAiRunning(true);
          startFilmAi(tmdbId)
            .catch(() => undefined)
            .then(() => fetchFilmPrompts(tmdbId, signal))
            .then(setPrompts)
            .catch(() => undefined)
            .finally(() => {
              if (!signal.aborted) setAiRunning(false);
            });
        }
      } catch (err) {
        if (signal.aborted) return;
        if (err instanceof FilmApiError && err.status === 404) setLoad({ kind: 'notfound' });
        else setLoad({ kind: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
      }
    })();

    return () => controller.abort();
  }, [tmdbId, attempt]);

  // While the server is writing the guide (here or for someone else), look again.
  const lgnOwns = (k: PromptKind) => prompts?.default_sources[k] === 'lgn';
  const anyOpenKind = KINDS.some((k) => !lgnOwns(k));
  const preparing = (prompts?.ai_status === 'pending' || aiRunning) && anyOpenKind && !prompts?.guide.hold;
  // Each look is also a nudge: asking the server to start the guide is safe to repeat, and carries on a
  // job that stopped part-way (a timeout, a lapsed lease) instead of waiting for the next visitor.
  const refresh = useCallback(
    () => startFilmAi(tmdbId).catch(() => undefined).then(() => fetchFilmPrompts(tmdbId)).then(setPrompts).catch(() => undefined),
    [tmdbId],
  );
  useEffect(() => {
    if (!preparing) return;
    let ticks = 0;
    const id = window.setInterval(() => {
      ticks += 1;
      if (ticks > POLL_MAX) window.clearInterval(id);
      else void refresh();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [preparing, refresh]);

  const film = load.kind === 'ready' ? load.film : null;

  // What Reflect and Practice read: this film's own guide (when it has one),
  // and which versions each section offers.
  const subject: GuideSubject | null = useMemo(() => {
    if (!film || !prompts) return null;
    const reflect = filmSection(prompts, 'reflect');
    const practice = filmSection(prompts, 'practice');
    return {
      id: film.tmdb_id,
      title: film.title,
      label: `LGN · Go Beyond${film.year ? ` · ${film.year}` : ''}`,
      reflections: reflect.rows,
      practices: practice.rows,
      reflect_tier: reflect.tier,
      practice_tier: practice.tier,
      versions: { reflect: reflect.versions, practice: practice.versions },
      // The doc: "the universal guide shows first, and the higher level is one toggle away."
      opensOn: 'universal',
      tmdbId: film.tmdb_id,
      pending: preparing ? 'We’re starting a guide for this film.' : undefined,
      experimental: prompts.guide.experimental,
    };
  }, [film, prompts, preparing]);

  // The shell's description of the film: its facts, our own line about it (if
  // LGN wrote one), and the cast for "+ Cast and Crew".
  const shellFilm: ShellFilm | undefined = useMemo(() => {
    if (!film) return undefined;
    const credits = [
      film.director ? `Director: ${film.director}` : '',
      film.cast.length > 0 ? `Cast: ${film.cast.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return {
      title: film.title,
      version: subject ? storyVersion(subject) : 'universal',
      hideTier: Boolean(prompts?.guide.hold),
      facts: [filmFacts(film)].filter(Boolean),
      description: film.logline,
      credits,
    };
  }, [film, subject, prompts]);

  if (load.kind === 'notfound' || load.kind === 'error' || load.kind === 'held') {
    return (
      <div className="film-message">
        <button type="button" className="story-shell-back" onClick={onBackToCampfire}>&lt; Go Beyond</button>
        {load.kind === 'held' ? (
          <>
            <h1 className="film-message-title">{load.film.title}</h1>
            <p>
              We don’t offer a guide for this film. Some films call for more care than a set of questions can give.
            </p>
          </>
        ) : load.kind === 'notfound' ? (
          <p>We couldn’t find that film.</p>
        ) : (
          <>
            <p>{load.message}</p>
            <button type="button" className="lgn-btn" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </>
        )}
      </div>
    );
  }

  // "Not the right film?": the search is right above, so take them to it.
  const focusSearch = () => {
    const field = document.getElementById('film-search-field') as HTMLInputElement | null;
    field?.focus();
    field?.select();
  };

  return (
    <div className="film-page">
      {/* As in the frames, the search stays above the film so another one is a
          step away. It shows this film's title until the visitor types. */}
      <div className="campfire-home film-page-head">
        <BeyondSearch
          key={film?.title ?? 'loading'}
          filmTitle={film?.title}
          onOpenFilm={onOpenFilm}
          onOpenStory={onOpenStory}
        />
      </div>

      <StoryShell
        embedded
        film={shellFilm ?? { title: 'One moment…', version: 'universal' }}
        section={section}
        onSelectSection={setSection}
        onBackToCampfire={onBackToCampfire}
        onOpenFilmmakers={onOpenFilmmakers}
        gemeTuning={null}
        gemeTuningVersion={0}
        eyebrow={
          film && (
            <button type="button" className="film-eyebrow" onClick={focusSearch}>
              Not the right film?
            </button>
          )
        }
        labelExtra={
          film && (
            <button type="button" className="story-shell-label-btn" onClick={() => setFeedback('something_off')}>
              Report this page
            </button>
          )
        }
        elevateSupport={prompts?.guide.elevate_support}
        notice={
          // LGN's own note of care if it wrote one, else the content note the writing step made and the
          // review checked (for significant or heavy films, and for dated portrayals).
          film?.care_note || prompts?.guide.content_note ? (
            <aside className="film-care" role="note">
              <p className="lgn-label">{film?.care_note ? 'A note of care' : 'Content note'}</p>
              <p>{film?.care_note || prompts?.guide.content_note}</p>
            </aside>
          ) : undefined
        }
      >
        {section === 'watch' ? (
          film ? (
            <FilmWatch film={film} watchNote={prompts?.guide.watch_note} />
          ) : (
            <p className="film-loading" role="status">One moment…</p>
          )
        ) : film && prompts?.guide.hold && prompts.guide.hold_note ? (
          <HoldPanel note={prompts.guide.hold_note} title={film.title} />
        ) : subject ? (
          section === 'reflect' ? (
            <ReflectSections subject={subject} />
          ) : (
            <PracticeSections subject={subject} />
          )
        ) : (
          <p className="film-loading" role="status">Loading questions…</p>
        )}

        {film && (
          <FeedbackDialog
            open={feedback !== null}
            onClose={() => setFeedback(null)}
            mode={feedback ?? 'something_off'}
            film={{ tmdb_id: film.tmdb_id, title: film.title }}
            kind={section === 'practice' ? 'practice' : 'reflect'}
          />
        )}
      </StoryShell>
    </div>
  );
}
