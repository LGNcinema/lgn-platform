/**
 * One film, laid out as a story is: tabs for its Reflect and Practice (the
 * story panels, on the film's own guide: AI-started when the pipeline writes
 * it, then LGN and Filmmaker as it is worked on), its settings, and the AI
 * pipeline (FilmAiPanel: what it wrote and found, and what LGN decides).
 */
import { useCallback, useEffect, useState } from 'react';
import { filmFacts } from '../../components/beyond/beyond';
import { adminFetch } from '../adminClient';
import { Alert, DeleteControl, PanelHead, SaveAllBar, SaveBar, Section, SelectField, TextArea, TextField } from '../panels/Fields';
import { errorMessage, useEditState, useSaveState } from '../panels/formState';
import { filmGuide, PracticePanel, ReflectPanel } from '../panels';
import { HANDLING_LABEL, type AdminFilmDetail, type Handling } from './filmsTypes';
import { FilmAiPanel, StatusPill } from './ReviewQueue';

export type FilmTab = 'reflect' | 'practice' | 'settings' | 'ai';

const TABS: { id: FilmTab; label: string }[] = [
  { id: 'reflect', label: 'Reflect' },
  { id: 'practice', label: 'Practice' },
  { id: 'settings', label: 'Settings' },
  { id: 'ai', label: 'AI' },
];

export const isFilmTab = (value: string | undefined): value is FilmTab => TABS.some((t) => t.id === value);

interface Props {
  tmdbId: number;
  tab: FilmTab;
  /** Open another tab. The shell asks first if there is unsaved work. */
  onTab: (tab: FilmTab) => void;
  /** The film was removed, or could not be loaded: back to the list. */
  onGone: () => void;
  /** The sidebar's and the area's counts should re-read. */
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

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <button type="button" className="apnl-btn" onClick={onGone}>Back to films</button>
      </>
    );
  }
  if (!film) return <p className="admin-muted">Loading…</p>;

  const title = film.film?.title ?? `Film ${film.tmdb_id}`;
  const owner = filmGuide(film);

  return (
    <>
      <header className="fa-film-head">
        <h3 className="fa-film-title">{title}</h3>
        <p className="admin-muted">
          {film.film ? filmFacts(film.film) : 'TMDB details unavailable right now.'}
          {' · '}
          <a href={`/?view=film&tmdb=${film.tmdb_id}`} target="_blank" rel="noreferrer">Preview on the site ↗</a>
          {film.guide && film.guide.status !== 'none' && (
            <>
              {' · '}
              <StatusPill status={film.guide.status} reason={film.guide.held_reason} />
            </>
          )}
        </p>
      </header>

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
            {t.id === 'ai' && film.guide && film.guide.reports.length > 0 && (
              <span className="fa-pill fa-pill--warn">{film.guide.reports.length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="admin-panel" id="fa-tabpanel" role="tabpanel" aria-labelledby={`fa-tab-${tab}`}>
        {tab !== 'ai' && <SaveAllBar />}
        {tab === 'reflect' ? (
          <ReflectPanel owner={owner} onSaved={load} />
        ) : tab === 'practice' ? (
          <PracticePanel owner={owner} onSaved={load} />
        ) : tab === 'settings' ? (
          <FilmSettings film={film} onSaved={load} onGone={onGone} />
        ) : (
          <FilmAiPanel
            tmdbId={film.tmdb_id}
            onChanged={() => {
              void load();
              onChanged();
            }}
          />
        )}
      </div>
    </>
  );
}

/** What the selected option does, in the terms the server applies. */
const HANDLING_HELP: Record<Handling, string> = {
  normal: 'The Universal guide, always, with the film’s own guide beside it once there is one: AI-started when the pipeline writes it, then LGN or Filmmaker as you move it up.',
  ai_off: 'No AI-started guide for this film: none is written, and a section still at AI-started shows Universal only, with no message. Sections you have moved up to LGN or Filmmaker still show. Use it after a report or a filmmaker’s request. (To take a film out of the Library, use Exclude on the AI tab.)',
};

function FilmSettings({ film, onSaved, onGone }: { film: AdminFilmDetail; onSaved: () => void | Promise<void>; onGone: () => void }) {
  const { draft, dirty, set, reset, commit } = useEditState({
    handling: film.handling as string,
    care_note: film.care_note ?? '',
    logline: film.logline ?? '',
    interview_url: film.interview_url ?? '',
  });
  const save = useSaveState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="apnl">
      <PanelHead title="Settings" description="How the film’s page behaves, and LGN’s own lines on it." />
      <Section>
        <SelectField
          label="Handling"
          value={draft.handling as Handling}
          options={(Object.keys(HANDLING_LABEL) as Handling[]).map((h) => ({ value: h, label: HANDLING_LABEL[h] }))}
          onChange={(v) => set('handling', v)}
          help={HANDLING_HELP[draft.handling as Handling]}
        />
        <TextArea
          label="Care note"
          rows={3}
          value={draft.care_note}
          onChange={(v) => set('care_note', v)}
          help="Shown at the top of the film’s page. On a heavy film it takes the place of the standard note (“This film carries weight…”). The Support button already offers 988 and findahelpline.com."
        />
        <TextArea
          label="Logline"
          rows={2}
          value={draft.logline}
          onChange={(v) => set('logline', v)}
          help="Optional, and only shown if you write one: TMDB’s own summaries can spoil the film."
        />
        <TextField
          label="Beyond the Screen interview (YouTube link)"
          value={draft.interview_url}
          onChange={(v) => set('interview_url', v)}
          help="The filmmaker’s interview in LGN’s Beyond the Screen series: the “Meet the filmmaker” block at the foot of the film’s Watch tab. Empty (the default) hides that block."
        />
        <SaveBar
          dirty={dirty}
          save={save}
          saveLabel="Save settings"
          onReset={() => {
            reset();
            save.clearError();
          }}
          onSave={() =>
            void save.run(async () => {
              await adminFetch(`/api/admin/films/${film.tmdb_id}`, { method: 'PATCH', body: draft });
              commit(draft);
              await onSaved();
            })
          }
        />

        <div className="fa-foot">
          {error && <Alert>{error}</Alert>}
          <DeleteControl
            label="Remove this film"
            question="Delete its settings, its guide and every question and practice for it?"
            busy={busy}
            onConfirm={() => void run(async () => {
              await adminFetch(`/api/admin/films/${film.tmdb_id}`, { method: 'DELETE' });
              onGone();
            })}
          />
        </div>
      </Section>
    </div>
  );
}
