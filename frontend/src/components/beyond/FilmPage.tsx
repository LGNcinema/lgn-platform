import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './FilmPage.css';
import { StoryFoot, StoryShell, type ShellFilm } from '../campfire/StoryShell';
import { ReflectSections } from '../campfire/StoryReflect';
import { PracticeSections } from '../campfire/StoryPractice';
import { storyVersion, type GuideSubject } from '../campfire/guide';
import type { StorySection } from '../campfire/campfire';
import type { GuideVersion } from '../../types';
import { BeyondSearch } from './BeyondSearch';
import { FeedbackDialog } from './FeedbackDialog';
import { FilmBehind } from './FilmBehind';
import { FilmWatch } from './FilmWatch';
import { GuideProgress } from './GuideProgress';
import { HoldPanel } from './HoldPanel';
import { CareNote } from '../campfire/CareNote';
import type { PickedFilm } from '../forms/FilmPicker';
import { StoryboardStrip, type StoryTags } from '../campfire/StoryboardStrip';
import type { CapsuleSummary } from '../../types';
import {
  FilmApiError,
  fetchFilm,
  fetchFilmPrompts,
  filmCredits,
  filmFactLines,
  guideComing,
  isExcluded,
  startFilmAi,
  type FilmDetail,
  type FilmPromptsResponse,
} from './beyond';

interface Props {
  tmdbId: number;
  /** Every published story, for the Storyboard form's film tags. */
  films: CapsuleSummary[];
  onBackToCampfire: () => void;
  /** The search above the film opens another one. */
  onOpenFilm: (tmdbId: number) => void;
  /** One of LGN's own stories turns out to be this film: go to its full page. */
  onOpenStory: (capsuleId: number) => void;
  /** "For filmmakers >" in "How these guides are made". */
  onOpenFilmmakers?: () => void;
  /** "Claim its guide >" on Behind the film: For filmmakers, with this film chosen. */
  onClaimGuide?: (film: PickedFilm) => void;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; film: FilmDetail }
  | { kind: 'excluded' }
  | { kind: 'notfound' }
  | { kind: 'error'; message: string };

// Research, writing and review take a few minutes, and the page keeps the job moving while it waits.
const POLL_MS = 3000;
const POLL_MAX = 200;
// How long a guide usually takes, until the server says (it works it out from the last ones built).
const USUAL_SECONDS = 120;

/** The film's own guide has both Reflect and Practice, so no AI-started guide is coming. */
const coversBoth = (prompts: FilmPromptsResponse) => prompts.reflections.length > 0 && prompts.practices.length > 0;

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
 * film has none yet. While it is being built, a popup over the still on Watch
 * says so ("New film guide loading…": the step, and how long it usually takes);
 * when it arrives the same popup says "Your guide is ready", and the visitor
 * opens it. What else the page can be (the doc's states): Universal alone
 * (ai_off, or no guide of its own with a line saying so), a heavy film's note,
 * a held film's note with a text box and a Report link, or the excluded message.
 *
 * PRIVACY: as Reflect everywhere -- the visitor's writing stays on this device.
 */
export function FilmPage({ tmdbId, films, onBackToCampfire, onOpenFilm, onOpenStory, onOpenFilmmakers, onClaimGuide }: Props) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [prompts, setPrompts] = useState<FilmPromptsResponse | null>(null);
  const [section, setSection] = useState<StorySection>('watch');
  const [aiRunning, setAiRunning] = useState(false);
  // When the guide's job started (epoch ms, by the server's clock once it says), and the polling
  // that gave up waiting for it.
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  // The guide arrived while this page was open and has not been opened yet; and the visitor's
  // choice to read it (the one way the page opens on the AI-started version).
  const [justBuilt, setJustBuilt] = useState(false);
  const [readOwn, setReadOwn] = useState(false);
  // The visitor closed the "loading" popup. "Your guide is ready" still pops up when the guide arrives.
  const [progressClosed, setProgressClosed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The Report window ("reporting a problem" in the AI preface; a Report link on a held page).
  const [reporting, setReporting] = useState(false);
  // The Storyboard form, and what it opens tagged with ("Add your story", or Share on Reflect and Practice).
  const [addingStory, setAddingStory] = useState<StoryTags | null>(null);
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
    setStartedAt(null);
    setGaveUp(false);
    setJustBuilt(false);
    setReadOwn(false);
    setProgressClosed(false);

    (async () => {
      try {
        const film = await fetchFilm(tmdbId, signal);
        if (film.lgn_capsule_id) {
          openStoryRef.current(film.lgn_capsule_id);
          return;
        }
        setLoad({ kind: 'ready', film });
        const first = await fetchFilmPrompts(tmdbId, signal);
        setPrompts(first);

        // Ask for an AI-started guide once the page is up, unless the film's
        // own guide already has both Reflect and Practice. The server decides
        // the rest (switch, cap, film settings); a plain answer means no.
        if (!first.guide_off && !first.ai_off && first.guide.status !== 'published' && !coversBoth(first)) {
          setAiRunning(true);
          startFilmAi(tmdbId)
            .catch(() => undefined)
            .then(() => fetchFilmPrompts(tmdbId, signal))
            .then(setPrompts)
            // The research can find a film is beyond R while this page is open: its page becomes the excluded message.
            .catch((err) => {
              if (!signal.aborted && isExcluded(err)) setLoad({ kind: 'excluded' });
            })
            .finally(() => {
              if (!signal.aborted) setAiRunning(false);
            });
        }
      } catch (err) {
        if (signal.aborted) return;
        if (isExcluded(err)) setLoad({ kind: 'excluded' });
        else if (err instanceof FilmApiError && err.status === 404) setLoad({ kind: 'notfound' });
        else setLoad({ kind: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
      }
    })();

    return () => controller.abort();
  }, [tmdbId, attempt]);

  // While the server is writing the guide (here or for someone else), look again.
  const preparing =
    load.kind === 'ready' && (guideComing(prompts?.guide.status) || aiRunning) && !(prompts && coversBoth(prompts)) &&
    !prompts?.guide.hold && !prompts?.ai_off && !gaveUp;
  // Each look is also a nudge: asking the server to start the guide is safe to repeat, and carries on a
  // job that stopped part-way (a timeout, a lapsed lease) instead of waiting for the next visitor.
  const refresh = useCallback(
    () =>
      startFilmAi(tmdbId)
        .catch(() => undefined)
        .then(() => fetchFilmPrompts(tmdbId))
        .then(setPrompts)
        .catch((err) => {
          if (isExcluded(err)) setLoad({ kind: 'excluded' });
        }),
    [tmdbId],
  );
  useEffect(() => {
    if (!preparing) return;
    let ticks = 0;
    const id = window.setInterval(() => {
      ticks += 1;
      if (ticks > POLL_MAX) {
        window.clearInterval(id);
        setGaveUp(true); // no longer waiting, so no longer promising a guide
      } else void refresh();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [preparing, refresh]);

  // How long the guide has been going: the server's clock whenever it gives one, and from now until then.
  const building = prompts?.guide.building ?? null;
  useEffect(() => {
    if (building) setStartedAt(Date.now() - building.elapsed_seconds * 1000);
    else setStartedAt((t) => (preparing ? (t ?? Date.now()) : null));
  }, [building, preparing]);

  // The guide arrived while the page was open: say so. It is never switched on by itself.
  const wasPreparing = useRef(false);
  useEffect(() => {
    if (preparing) {
      wasPreparing.current = true;
    } else if (wasPreparing.current) {
      wasPreparing.current = false;
      if (prompts?.guide.status === 'published') setJustBuilt(true);
    }
  }, [preparing, prompts?.guide.status]);

  // "Read it >" opens the guide (on Reflect, if they were on Watch); picking AI-started by the toggle is reading it too.
  const readGuide = useCallback(() => {
    setJustBuilt(false);
    setReadOwn(true);
    setSection((s) => (s === 'watch' ? 'reflect' : s));
  }, []);
  const onShowVersion = useCallback((version: GuideVersion) => {
    if (version !== 'universal') setJustBuilt(false);
  }, []);

  const film = load.kind === 'ready' ? load.film : null;
  const openReport = useCallback(() => setReporting(true), []);

  // What Reflect and Practice read: this film's own guide, read as a story's.
  const subject: GuideSubject | null = useMemo(() => {
    if (!film || !prompts) return null;
    return {
      id: film.tmdb_id,
      title: film.title,
      label: `LGN · Go Beyond${film.year ? ` · ${film.year}` : ''}`,
      reflections: prompts.reflections,
      practices: prompts.practices,
      reflect_tier: prompts.reflect_tier,
      practice_tier: prompts.practice_tier,
      // The doc: "the universal guide shows first, and the higher level is one toggle away."
      // Only the visitor's own "Read it" opens the AI-started one.
      universalFirst: !readOwn,
      tmdbId: film.tmdb_id,
      onShowVersion,
      experimental: prompts.guide.experimental,
      notEnoughInfo: prompts.guide.not_enough_info,
      onReport: openReport,
    };
  }, [film, prompts, readOwn, onShowVersion, openReport]);

  // The shell's description of the film: its facts, our own line about it (if
  // LGN wrote one), and the cast for "+ Cast and Crew".
  const shellFilm: ShellFilm | undefined = useMemo(() => {
    if (!film) return undefined;
    const credits = filmCredits(film);
    return {
      title: film.title,
      version: subject ? storyVersion(subject) : 'universal',
      hideTier: Boolean(prompts?.guide.hold),
      facts: filmFactLines(film),
      description: film.logline,
      credits,
    };
  }, [film, subject, prompts]);

  if (load.kind === 'notfound' || load.kind === 'error' || load.kind === 'excluded') {
    return (
      <div className="film-message">
        {/* The same back control as a story's page: "<", and "< Back" on phones. */}
        <button type="button" className="story-shell-back" aria-label="Back to Go Beyond" onClick={onBackToCampfire}>
          &lt;
        </button>
        {load.kind === 'excluded' ? (
          // A film never shows in search if it is outside the Library; this is for someone who reaches the page anyway.
          <p>This film isn’t in our Library. LGN guides cover films rated up to R.</p>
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

  // "Behind the film" is a page of its own, as for a story: back goes to the film.
  if (section === 'making' && film) {
    return (
      <FilmBehind
        film={film}
        onBack={() => setSection('watch')}
        onClaimGuide={onClaimGuide && (() => onClaimGuide({ title: film.title, year: film.year ? String(film.year) : '', tmdbId: film.tmdb_id }))}
      />
    );
  }

  // Over the still on Watch: "New film guide loading…", then "Your guide is ready". Nothing once it is read,
  // closed, or when no guide is coming. Closing the first doesn't stop the second.
  const progress =
    film && !prompts?.guide.hold ? (
      justBuilt ? (
        <GuideProgress state="ready" onRead={readGuide} onClose={() => setJustBuilt(false)} />
      ) : preparing && startedAt !== null && !progressClosed ? (
        <GuideProgress
          state="building"
          stage={building?.stage ?? null}
          startedAt={startedAt}
          estimateSeconds={building?.estimate_seconds ?? USUAL_SECONDS}
          onClose={() => setProgressClosed(true)}
        />
      ) : null
    ) : null;

  // The note of care under the film's details: as LGN set it for this film, else automatic (a heavy film: research
  // rated its weight significant or heavy).
  const showCare = film ? (film.care_note_shown ?? Boolean(prompts?.guide.heavy)) : false;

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
        factsExtra={
          film && (
            <button type="button" className="story-shell-cast" onClick={focusSearch}>
              Not the right film?
            </button>
          )
        }
        leftFoot={
          // Behind the film and Beyond the Screen, on every tab, as on a story.
          film ? <StoryFoot onOpenMaking={() => setSection('making')} interviewUrl={film.interview_url} /> : undefined
        }
        careNote={showCare ? <CareNote words={film?.care_note} /> : undefined}
        storyboard={
          // Every film's, as every story's (Karson, 2026-12-28); not on a held film's page.
          film && prompts && !prompts.guide.hold ? (
            <StoryboardStrip
              key={film.tmdb_id}
              film={{ tmdbId: film.tmdb_id, title: film.title, year: film.year ? String(film.year) : undefined, description: film.logline }}
              films={films}
              filmSearch
              section={section === 'making' ? 'watch' : section}
              adding={addingStory}
              onAdding={setAddingStory}
              onWatch={() => setSection('watch')}
            />
          ) : undefined
        }
      >
        {section === 'watch' ? (
          film ? (
            <FilmWatch film={film} watchNote={prompts?.guide.watch_note} overlay={progress} />
          ) : (
            <p className="film-loading" role="status">One moment…</p>
          )
        ) : film && prompts?.guide.hold && prompts.guide.hold_note ? (
          <HoldPanel note={prompts.guide.hold_note} title={film.title} onReport={openReport} />
        ) : subject ? (
          section === 'reflect' ? (
            <ReflectSections subject={subject} onShare={(dimension, text) => setAddingStory({ engagement: 'reflect', dimension, text })} />
          ) : (
            <PracticeSections subject={subject} onShare={(dimension) => setAddingStory({ engagement: 'practice', dimension })} />
          )
        ) : (
          <p className="film-loading" role="status">Loading questions…</p>
        )}

        {film && (
          <FeedbackDialog
            open={reporting}
            onClose={() => setReporting(false)}
            mode="something_off"
            film={{ tmdb_id: film.tmdb_id, title: film.title }}
          />
        )}
      </StoryShell>
    </div>
  );
}
