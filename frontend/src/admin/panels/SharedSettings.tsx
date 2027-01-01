/**
 * Settings every story and Go Beyond film has, on its Details tab: whether its
 * own guide shows (a quick way to take a guide down, to Universal only), and
 * its note of care. A story also says which TMDB film it is, so that film's
 * page and search result are the story. Each takes where it saves (the
 * story's or the film's PATCH) and saves on its own.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { STANDARD_CARE_NOTE } from '../../components/campfire/CareNote';
import type { FilmSearchResult } from '../../components/beyond/beyond';
import { adminFetch } from '../adminClient';
import { Alert, Note, SaveBar, Section, SelectField, TextArea, Toggle } from './Fields';
import type { PanelProps } from './Fields';
import { errorMessage, useEditState, useSaveState } from './formState';

type Saved = PanelProps['onSaved'];

/** On or off, saved as soon as it changes (as the guide's version is). */
export function GuideSwitch({ off, path, noun, onSaved }: { off: boolean; path: string; noun: 'story' | 'film'; onSaved: Saved }) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = !(pending ?? off);
  const change = async (show: boolean) => {
    setPending(!show);
    setError(null);
    try {
      await adminFetch(path, { method: 'PATCH', body: { guide_off: !show } });
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(null);
    }
  };
  return (
    <Section title="Its own guide">
      <Toggle
        label={`Show this ${noun}’s own guide`}
        checked={shown}
        disabled={pending !== null}
        onChange={(show) => void change(show)}
        help={
          shown
            ? `Visitors see this ${noun}’s Reflect and Practice beside the Universal guide. Turn it off to take them down at once: the page shows Universal only, and nothing is deleted.`
            : `Off: the page shows the Universal guide only${noun === 'film' ? ', and no AI-started guide is written' : ''}. Its own guide is kept, to turn back on.`
        }
      />
      {error && <Alert>{error}</Alert>}
    </Section>
  );
}

type CareChoice = 'auto' | 'on' | 'off';

/** The note of care: whether it shows (a film's is automatic until set: shown on a heavy film) and its words. */
export function CareNoteSection({ shown, words, path, automatic, onSaved }: {
  shown: boolean | null;
  words: string | null | undefined;
  path: string;
  /** A Go Beyond film: research rates its weight, so "automatic" is a choice. */
  automatic?: boolean;
  onSaved: Saved;
}) {
  const choiceOf = (value: boolean | null): CareChoice => (value === null ? (automatic ? 'auto' : 'off') : value ? 'on' : 'off');
  const { draft, dirty, set, reset, commit } = useEditState({ choice: choiceOf(shown), words: words ?? '' });
  const save = useSaveState();
  const options: { value: CareChoice; label: string }[] = [
    ...(automatic ? [{ value: 'auto' as const, label: 'Automatic: shown when research rated the film heavy' }] : []),
    { value: 'on', label: 'Show it' },
    { value: 'off', label: 'Don’t show it' },
  ];
  return (
    <Section title="Note of care">
      <SelectField<CareChoice>
        label="A note of care on the page"
        value={draft.choice}
        options={options}
        onChange={(v) => set('choice', v)}
        help="Under the film’s details, on every tab (phones: above the guide). The Support button already offers 988 and findahelpline.com."
      />
      <TextArea
        label="Its words"
        rows={3}
        value={draft.words}
        placeholder={STANDARD_CARE_NOTE}
        onChange={(v) => set('words', v)}
        help="Optional; one short sentence fits best. Left empty, the page shows the standard words, greyed in the box."
      />
      <SaveBar
        dirty={dirty}
        save={save}
        onReset={() => {
          reset();
          save.clearError();
        }}
        onSave={() =>
          save.run(async () => {
            const care_note_shown = draft.choice === 'auto' ? null : draft.choice === 'on';
            await adminFetch(path, { method: 'PATCH', body: { care_note_shown, care_note: draft.words } });
            commit(draft);
            await onSaved();
          })
        }
      />
    </Section>
  );
}

/** Which TMDB film a story is, found with the admin's TMDB search. Linked, that film's Go Beyond page and
 *  search result are this story, so nothing is listed twice. A story not on TMDB (Lightpoles) stays unlinked. */
export function TmdbLinkSection({ capsuleId, tmdbId, onSaved }: { capsuleId: number; tmdbId: number | null; onSaved: Saved }) {
  const [linked, setLinked] = useState<{ title: string; year: number | null } | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<FilmSearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLinked(null);
    if (tmdbId === null) return;
    adminFetch<{ title: string; year: number | null }>(`/api/admin/tmdb-films/${tmdbId}`).then(setLinked, () => undefined);
  }, [tmdbId]);

  const link = async (id: number | null) => {
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/api/admin/capsules/${capsuleId}`, { method: 'PATCH', body: { tmdb_id: id } });
      setHits(null);
      setQuery('');
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setError(null);
    try {
      setHits((await adminFetch<{ results: FilmSearchResult[] }>(`/api/admin/films/search?q=${encodeURIComponent(query.trim())}`)).results);
    } catch (err) {
      setHits(null);
      setError(errorMessage(err));
    }
  };

  return (
    <Section title="On TMDB">
      {tmdbId !== null ? (
        <Note>
          This story is TMDB film {tmdbId}
          {linked ? `: ${linked.title}${linked.year ? ` (${linked.year})` : ''}` : ''}. Its Go Beyond page and search result
          open this story.{' '}
          <button type="button" className="apnl-btn apnl-btn--link" disabled={busy} onClick={() => void link(null)}>
            Unlink
          </button>
        </Note>
      ) : (
        <Note>Not linked. If the film is on TMDB, find it here so search lists it once, as this story.</Note>
      )}
      <form className="fa-search" role="search" onSubmit={(e) => void search(e)}>
        <input
          className="apnl-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find the film on TMDB"
          aria-label="Find the film on TMDB"
        />
        <button type="submit" className="apnl-btn">Search</button>
      </form>
      {hits && hits.length === 0 && <p className="apnl-empty">No films found.</p>}
      {hits && hits.length > 0 && (
        <ul className="fa-hits">
          {hits.map((h) => (
            <li key={h.tmdb_id}>
              <span>
                {h.title} {h.year ? <span className="admin-muted">({h.year})</span> : null}
              </span>
              <button type="button" className="apnl-btn" disabled={busy || h.tmdb_id === tmdbId} onClick={() => void link(h.tmdb_id ?? null)}>
                {h.tmdb_id === tmdbId ? 'Linked' : 'This is it'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <Alert>{error}</Alert>}
    </Section>
  );
}
