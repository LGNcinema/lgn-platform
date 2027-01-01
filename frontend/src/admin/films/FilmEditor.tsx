/**
 * One Go Beyond film, laid out as a story is: the same head and tabs, on the
 * story panels wherever the film has the same thing. Watch, Reflect and
 * Practice (its own guide: AI-started when the pipeline writes it, then LGN
 * and Filmmaker as it is worked on), Behind the film, Details (whether its
 * guide shows, its note of care), Preview, Storyboard (the stories tagged
 * with it, to approve), Submissions, and AI (FilmAiPanel:
 * what the pipeline wrote and found, and what LGN decides). TMDB gives what a
 * story's editor types in: the title, the picture, the cast and crew.
 */
import { useCallback, useEffect, useState } from 'react';
import { filmFacts } from '../../components/beyond/beyond';
import { GUIDE_TIERS } from '../../components/campfire/GuidesDialog';
import { adminFetch } from '../adminClient';
import { filmGuide, PracticePanel, ReflectPanel } from '../panels';
import { Alert, DeleteControl, Note, PanelHead, ReadOnlyValue, SaveAllBar, Section } from '../panels/Fields';
import { errorMessage } from '../panels/formState';
import { PreviewWindow } from '../panels/PreviewPanel';
import { StoryboardPanel } from '../panels/StoryboardPanel';
import { CareNoteSection, GuideSwitch } from '../panels/SharedSettings';
import { StoryFieldsForm, type FieldsRecord } from '../panels/StoryFieldsForm';
import { SubmissionsPanel } from '../panels/SubmissionsPanel';
import type { AdminFilmDetail } from './filmsTypes';
import { FilmAiPanel, FilmConcerns, StatusPill } from './ReviewQueue';

/** The story editor's tab ids where the film has the same tab (`film` is Watch), so links work across both. */
export type FilmTab = 'film' | 'reflect' | 'practice' | 'bts' | 'details' | 'preview' | 'storyboard' | 'submissions' | 'ai';

const TABS: { id: FilmTab; label: string }[] = [
  { id: 'film', label: 'Watch' },
  { id: 'reflect', label: 'Reflect' },
  { id: 'practice', label: 'Practice' },
  { id: 'bts', label: 'Behind the film' },
  { id: 'details', label: 'Details' },
  { id: 'preview', label: 'Preview' },
  { id: 'storyboard', label: 'Storyboard' },
  { id: 'submissions', label: 'Submissions' },
  { id: 'ai', label: 'AI' },
];

/** Tabs whose sections save, so "Save all changes" is offered. */
const EDITING: FilmTab[] = ['film', 'reflect', 'practice', 'bts', 'details'];

export const isFilmTab = (value: string | undefined): value is FilmTab => TABS.some((t) => t.id === value);

interface Props {
  tmdbId: number;
  tab: FilmTab;
  /** Open another tab. The shell asks first if there is unsaved work. */
  onTab: (tab: FilmTab) => void;
  /** The film was removed, or could not be loaded: back to the list. */
  onGone: () => void;
  /** The sidebar's lists and counts should re-read. */
  onChanged: () => void;
}

export function FilmEditor({ tmdbId, tab, onTab, onGone, onChanged }: Props) {
  const [film, setFilm] = useState<AdminFilmDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setFilm(await adminFetch<AdminFilmDetail>(`/api/admin/films/${tmdbId}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [tmdbId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A save here can change the film's row in the sidebar (its version, its guide switch).
  const saved = useCallback(async () => {
    await load();
    onChanged();
  }, [load, onChanged]);

  if (error) {
    return (
      <div className="admin-card admin-inline-error" role="alert">
        {error}
        <button type="button" className="admin-btn-ghost admin-btn-sm" onClick={() => void load()}>Retry</button>
      </div>
    );
  }
  if (!film) return <p className="admin-muted">Loading film…</p>;

  const title = film.film?.title ?? film.title ?? `Film ${film.tmdb_id}`;
  const year = film.film?.year ?? film.year;
  const best = mostSpecific(film);
  const version = best ? GUIDE_TIERS.find((t) => t.key === best)?.label : null;
  const record: FieldsRecord = { values: film, path: `/api/admin/films/${film.tmdb_id}` };

  return (
    <>
      <div className="admin-capsule-head">
        <p className="admin-eyebrow">Go Beyond{year ? ` · ${year}` : ''}</p>
        <h2 className="admin-capsule-heading">{title}</h2>
        {version && <span className="fa-pill fa-pill--on">{version}</span>}
        {film.guide_off && <span className="fa-pill fa-pill--warn">Guide off</span>}
        {/* The pipeline's state when it isn't simply a live guide (the version above says that). */}
        {film.guide && !['none', 'published'].includes(film.guide.status) && (
          <StatusPill status={film.guide.status} reason={film.guide.held_reason} />
        )}
        <a className="admin-btn-ghost admin-btn-sm" href={`/?view=film&tmdb=${film.tmdb_id}`} target="_blank" rel="noreferrer">
          View on site<span aria-hidden="true"> ↗</span>
        </a>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="Film sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`fa-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="fa-tabpanel"
            className={`admin-tab${tab === t.id ? ' is-active' : ''}`}
            onClick={() => tab !== t.id && onTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {EDITING.includes(tab) && <SaveAllBar />}

      <div className="admin-panel" id="fa-tabpanel" role="tabpanel" aria-labelledby={`fa-tab-${tab}`}>
        {tab === 'film' ? (
          <div className="apnl">
            <PanelHead title="Watch" description="The film’s page opens here. It has no video of ours: TMDB’s still, and Where to watch (JustWatch’s data, through TMDB)." />
            <StoryFieldsForm
              record={record}
              onSaved={saved}
              title="Beyond the Screen"
              fields={[
                {
                  key: 'interview_url',
                  label: 'Beyond the Screen interview (YouTube link)',
                  mono: true,
                  placeholder: 'https://www.youtube.com/watch?v=...',
                  help: 'The filmmaker’s interview in LGN’s Beyond the Screen series: the “Meet the filmmaker” button at the foot of the film’s Watch tab. Leave empty to hide it.',
                },
              ]}
            />
          </div>
        ) : tab === 'reflect' ? (
          <ReflectPanel owner={filmGuide(film)} onSaved={saved} />
        ) : tab === 'practice' ? (
          <PracticePanel owner={filmGuide(film)} onSaved={saved} />
        ) : tab === 'bts' ? (
          <div className="apnl">
            <PanelHead
              title="Behind the film"
              description="The film’s Behind the film page, opened from Watch. The picture and the cast and crew come from TMDB. A section you leave empty shows as before: the director from TMDB under Filmmaker, and “in progress” for Intention and Process."
            />
            <StoryFieldsForm
              record={record}
              onSaved={saved}
              title="Filmmaker, Intention, Process"
              fields={[
                {
                  key: 'bts_filmmaker',
                  label: 'Filmmaker',
                  rows: 4,
                  help: `Empty: the director from TMDB${film.film?.director ? ` (${film.film.director})` : ''}. Two or three sentences on the filmmaker and the key people around them.`,
                },
                { key: 'bts_intention', label: 'Intention', rows: 4, help: "Why the film exists, in the filmmaker's own words where possible. A short quote with its source is ideal." },
                { key: 'bts_process', label: 'Process', rows: 6, help: 'Up to three choices, each one line about the choice and one about what it does for the film. A blank line starts a new paragraph.' },
              ]}
            />
          </div>
        ) : tab === 'details' ? (
          <FilmDetails film={film} record={record} onSaved={saved} onGone={onGone} />
        ) : tab === 'preview' ? (
          <div className="apnl apnl--wide">
            <PanelHead title="Preview" description="The film’s page as visitors see it now: every change here is live as soon as it is saved." />
            <PreviewWindow
              src={`/?view=film&tmdb=${film.tmdb_id}`}
              label="Film page"
              stateLine={film.guide_off ? 'Its own guide is off: Universal only.' : 'Live.'}
            />
          </div>
        ) : tab === 'storyboard' ? (
          <StoryboardPanel capsuleId={null} tmdbId={film.tmdb_id} onReviewed={onChanged} />
        ) : tab === 'submissions' ? (
          <SubmissionsPanel
            about={{ tmdbId: film.tmdb_id }}
            concerns={<FilmConcerns tmdbId={film.tmdb_id} onChanged={onChanged} />}
            onReviewed={onChanged}
          />
        ) : (
          <div className="apnl">
            <PanelHead
              title="AI-started guide"
              description="What the pipeline found and wrote for this film, and what LGN decides about it. Its questions and practices are edited on Reflect and Practice."
            />
            <FilmAiPanel tmdbId={film.tmdb_id} onChanged={() => void saved()} />
          </div>
        )}
      </div>
    </>
  );
}

/** The most specific version among the sections that have rows (as the film list's tag). */
function mostSpecific(film: AdminFilmDetail) {
  const rank = (t: string) => GUIDE_TIERS.findIndex((g) => g.key === t);
  const tiers = [film.reflections.length ? film.reflect_tier : null, film.practices.length ? film.practice_tier : null]
    .filter((t): t is NonNullable<typeof t> => t !== null);
  return tiers.sort((a, b) => rank(b) - rank(a))[0];
}

function FilmDetails({ film, record, onSaved, onGone }: {
  film: AdminFilmDetail;
  record: FieldsRecord;
  onSaved: () => Promise<void>;
  onGone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = `/api/admin/films/${film.tmdb_id}`;
  return (
    <div className="apnl">
      <PanelHead title="Film details" description="What TMDB says about the film, LGN’s own line on it, whether its guide shows, and its note of care." />
      <Section title="Identity">
        <div className="apnl-resolved-grid">
          <ReadOnlyValue label="Title" value={film.film?.title ?? film.title ?? ''} />
          <ReadOnlyValue label="TMDB id" value={String(film.tmdb_id)} />
          <ReadOnlyValue label="From TMDB" value={film.film ? filmFacts(film.film) : 'TMDB can’t be asked right now.'} />
          <ReadOnlyValue label="Guide" value={`${film.reflections.length} reflect / ${film.practices.length} practice`} />
        </div>
      </Section>
      <StoryFieldsForm
        record={record}
        onSaved={onSaved}
        title="Logline"
        fields={[{ key: 'logline', label: 'Logline', rows: 2, help: 'Optional, and only shown if you write one: TMDB’s own summaries can spoil the film.' }]}
      />
      <GuideSwitch off={film.guide_off} path={path} noun="film" onSaved={onSaved} />
      <CareNoteSection shown={film.care_note_shown} words={film.care_note} path={path} automatic onSaved={onSaved} />
      <Section title="Remove">
        <Note>To take the film out of the Library (search, and its page), use Exclude on the AI tab.</Note>
        {error && <Alert>{error}</Alert>}
        <DeleteControl
          label="Remove this film"
          question="Delete its settings, its guide and every question and practice for it?"
          busy={busy}
          onConfirm={async () => {
            setBusy(true);
            setError(null);
            try {
              await adminFetch(path, { method: 'DELETE' });
              onGone();
            } catch (err) {
              setError(errorMessage(err));
              setBusy(false);
            }
          }}
        />
      </Section>
    </div>
  );
}
