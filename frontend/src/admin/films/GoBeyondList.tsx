/**
 * The Go Beyond side of the sidebar's Stories and films list: every film a visitor has opened (or LGN added),
 * newest first, a page at a time, each tagged with its guide's version and state. The search looks through
 * their titles (stored from TMDB, so the list asks TMDB for nothing) and offers TMDB itself to add any other
 * film. A film that is one of LGN's stories is listed with the stories.
 */
import { useEffect, useState } from 'react';
import type { FilmSearchResult } from '../../components/beyond/beyond';
import { GUIDE_TIERS } from '../../components/campfire/GuidesDialog';
import { adminFetch } from '../adminClient';
import { errorMessage } from '../panels/formState';
import { STATUS_LABEL, type AdminFilmList, type AdminFilmRow, type FilmFilter } from './filmsTypes';

const FILTERS: { id: FilmFilter; label: string }[] = [
  { id: 'all', label: 'All films' },
  { id: 'ai', label: 'AI-started' },
  { id: 'lgn', label: 'LGN' },
  { id: 'filmmaker', label: 'Filmmaker' },
  { id: 'none', label: 'No guide of its own' },
];
const PAGE = 50;
const WARN = ['held', 'excluded', 'failed'];

interface Props {
  selectedId: number | null;
  onSelect: (tmdbId: number) => void;
  /** Bumped when a film's editor saves, so its tags stay in step. */
  refreshKey: number;
}

export function GoBeyondList({ selectedId, onSelect, refreshKey }: Props) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilmFilter>('all');
  const [list, setList] = useState<AdminFilmList | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  const [hits, setHits] = useState<FilmSearchResult[] | null>(null);
  const [adding, setAdding] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      const q = new URLSearchParams({ q: query.trim(), filter, limit: String(shown) });
      adminFetch<AdminFilmList>(`/api/admin/films?${q}`).then(
        (data) => alive && (setList(data), setError(null)),
        (err) => alive && setError(errorMessage(err)),
      );
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, filter, shown, refreshKey]);

  useEffect(() => {
    setShown(PAGE);
    setHits(null);
  }, [query, filter]);

  const findOnTmdb = async () => {
    try {
      setHits((await adminFetch<{ results: FilmSearchResult[] }>(`/api/admin/films/search?q=${encodeURIComponent(query.trim())}`)).results);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const add = async (tmdbId: number) => {
    setAdding(tmdbId);
    try {
      // Adding a film that is already here just opens it.
      await adminFetch('/api/admin/films', { method: 'POST', body: { tmdb_id: tmdbId } });
      setHits(null);
      setQuery('');
      onSelect(tmdbId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAdding(null);
    }
  };

  const films = list?.films ?? [];
  return (
    <>
      <input
        className="admin-input admin-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search films, or find one on TMDB"
        aria-label="Search Go Beyond films"
      />
      <select className="admin-input" aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as FilmFilter)}>
        {FILTERS.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}{list ? ` (${list.counts[f.id]})` : ''}
          </option>
        ))}
      </select>

      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {!list && !error && <p className="admin-muted">Loading films...</p>}
      {list && films.length === 0 && (
        <p className="admin-muted">{query.trim() ? 'No film here matches that search.' : 'No films yet. One appears here once a visitor opens its page.'}</p>
      )}

      {query.trim().length >= 2 && (
        <button type="button" className="admin-btn-ghost admin-btn-sm" onClick={() => void findOnTmdb()}>
          Find “{query.trim()}” on TMDB
        </button>
      )}
      {hits && (
        <ul className="admin-capsule-list" aria-label="On TMDB">
          {hits.length === 0 && <li className="admin-muted">Nothing on TMDB either.</li>}
          {hits.map((h) => (
            <li key={h.tmdb_id}>
              <button type="button" className="admin-capsule-row" disabled={adding !== null} onClick={() => void add(h.tmdb_id as number)}>
                <span className="admin-capsule-meta">
                  <span className="admin-capsule-month">TMDB{h.year ? ` · ${h.year}` : ''}</span>
                  <span className="admin-capsule-title">{h.title}</span>
                </span>
                <span className="fa-pill">{adding === h.tmdb_id ? 'Opening…' : 'Open'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Its own scroll, so a long list never pushes the sidebar's other cards down. */}
      <div className="fa-side-scroll">
        <ul className="admin-capsule-list">
          {films.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className={`admin-capsule-row${f.tmdb_id === selectedId ? ' is-selected' : ''}`}
                aria-current={f.tmdb_id === selectedId ? 'true' : undefined}
                onClick={() => onSelect(f.tmdb_id)}
              >
                <span className="admin-capsule-meta">
                  <span className="admin-capsule-month">Go Beyond{f.year ? ` · ${f.year}` : ''}</span>
                  <span className="admin-capsule-title">{f.title ?? `TMDB ${f.tmdb_id}`}</span>
                </span>
                <FilmTags film={f} />
              </button>
            </li>
          ))}
        </ul>
        {list && films.length < list.total && (
          <button type="button" className="admin-btn-ghost admin-btn-sm" onClick={() => setShown((n) => n + PAGE)}>
            Show more ({list.total - films.length})
          </button>
        )}
      </div>
    </>
  );
}

/** A film's tags in the list: its guide's version, a guide that is off, and a pipeline state that needs a look. */
function FilmTags({ film }: { film: AdminFilmRow }) {
  const version = film.version ? GUIDE_TIERS.find((t) => t.key === film.version)?.label : null;
  return (
    <span className="fa-row-pills">
      {film.guide_off ? (
        <span className="fa-pill fa-pill--warn">Guide off</span>
      ) : version ? (
        <span className={`fa-pill${film.version === 'ai' ? '' : ' fa-pill--on'}`}>{version}</span>
      ) : null}
      {WARN.includes(film.guide_status) && <span className="fa-pill fa-pill--warn">{STATUS_LABEL[film.guide_status]}</span>}
    </span>
  );
}
