import { useEffect, useRef, useState, type ReactNode } from 'react';
import './FilmSearch.css';
import { FeedbackDialog } from './FeedbackDialog';
import { searchFilms, type FilmSearchResult } from './beyond';

interface Props {
  onOpenFilm?: (tmdbId: number) => void;
  onOpenStory?: (capsuleId: number) => void;
  /** In a form (For filmmakers): the chosen film is handed back instead of opening its page. */
  onPick?: (film: FilmSearchResult) => void;
  /** In a form: "Can't find it?" uses the title as typed. */
  onMissing?: (title: string) => void;
  /** On a film's own page: the film on screen, shown in the field. It is not
   *  searched for; the field only starts searching once the visitor edits it. */
  initialQuery?: string;
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; query: string; results: FilmSearchResult[]; notice: string | null }
  | { kind: 'error'; message: string };

const DEBOUNCE_MS = 300;

/**
 * "What film did you just watch?" -- the search on the Go Beyond page. Our own
 * stories list first (opening their full page), then any other film from TMDB.
 * The field and button are the landing page's own search row (`.cf-search`), so
 * it looks the same here, on a film's page and on the landing hero; the
 * results fall in underneath.
 */
export function FilmSearch({ onOpenFilm, onOpenStory, onPick, onMissing, initialQuery = '' }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const edited = useRef(false);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [notFoundOpen, setNotFoundOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const run = (text: string) => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setState({ kind: 'loading' });
    searchFilms(text, next.signal)
      .then(({ results, notice }) => setState({ kind: 'done', query: text, results, notice }))
      .catch((err: unknown) => {
        if (next.signal.aborted) return;
        setState({ kind: 'error', message: err instanceof Error ? err.message : 'Search is unavailable right now.' });
      });
  };

  useEffect(() => {
    if (!edited.current) return; // still showing the film on screen, not a search
    window.clearTimeout(timer.current);
    const text = query.trim();
    if (text.length < 2) {
      controller.current?.abort();
      setState({ kind: 'idle' });
      return;
    }
    timer.current = window.setTimeout(() => run(text), DEBOUNCE_MS);
    return () => window.clearTimeout(timer.current);
  }, [query]);

  useEffect(() => () => controller.current?.abort(), []);

  const open = (r: FilmSearchResult) => {
    if (onPick) onPick(r);
    else if (r.source === 'lgn' && r.capsule_id) onOpenStory?.(r.capsule_id);
    else if (r.tmdb_id) onOpenFilm?.(r.tmdb_id);
  };

  const onSubmit = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    const text = query.trim();
    if (text.length < 2) return;
    if (state.kind === 'done' && state.query === text && state.results.length === 1) open(state.results[0]);
    else if (!(state.kind === 'done' && state.query === text)) {
      window.clearTimeout(timer.current);
      run(text);
    }
  };

  const results = state.kind === 'done' ? state.results : [];

  return (
    <div className="fs">
      {/* "Film title" and "Search", the words the home page's own bar uses. Inside another form (onPick) it
          is no form of its own: a nested one would send the outer form on Enter. */}
      <SearchRow inForm={Boolean(onPick)} onSubmit={onSubmit}>
        <input
          className="lgn-field cf-search-field"
          type="search"
          name="film"
          placeholder="Film title"
          aria-label="Film title"
          autoComplete="off"
          id="film-search-field"
          value={query}
          onChange={(e) => {
            edited.current = true;
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              edited.current = true;
              setQuery('');
            }
            if (e.key === 'Enter' && onPick) onSubmit(e);
          }}
        />
        <button type={onPick ? 'button' : 'submit'} className="lgn-btn cf-search-btn" onClick={onPick ? onSubmit : undefined}>
          Search
        </button>
      </SearchRow>

      <div className="fs-results" role="status" aria-live="polite">
        {state.kind === 'loading' && <p className="fs-note">Searching…</p>}
        {state.kind === 'error' && <p className="fs-note">{state.message}</p>}
        {state.kind === 'done' && state.notice && <p className="fs-note">{state.notice}</p>}

        {results.length > 0 && (
          <ul className="fs-list">
            {results.map((r) => (
              <li key={`${r.source}-${r.capsule_id ?? r.tmdb_id}`}>
                <button type="button" className="fs-row" onClick={() => open(r)}>
                  {r.poster_url ? (
                    <img className="fs-poster" src={r.poster_url} alt="" loading="lazy" />
                  ) : (
                    <span className="fs-poster fs-poster--none" aria-hidden="true" />
                  )}
                  <span className="fs-title">{r.title}</span>
                  <span className="fs-meta">
                    {r.source === 'lgn' ? 'LGN story' : r.year ?? ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {state.kind === 'done' && results.length === 0 && !state.notice && (
          <p className="fs-note">No film found for “{state.query}”.</p>
        )}
        {state.kind === 'done' && (
          <button
            type="button"
            className="cf-text-btn fs-missing"
            onClick={() => (onMissing ? onMissing(state.query) : setNotFoundOpen(true))}
          >
            {onMissing ? `Can’t find it? Use “${state.query}” as typed.` : 'Can’t find it? Tell us about it.'}
          </button>
        )}
      </div>

      <FeedbackDialog
        open={notFoundOpen}
        onClose={() => setNotFoundOpen(false)}
        mode="not_found"
        typed={query.trim()}
      />
    </div>
  );
}

/** The field and button: a search form of its own, or (inside another form) just the row. */
function SearchRow({ inForm, onSubmit, children }: { inForm: boolean; onSubmit: (e: { preventDefault: () => void }) => void; children: ReactNode }) {
  return inForm ? (
    <div className="cf-search" role="search">{children}</div>
  ) : (
    <form className="cf-search" role="search" onSubmit={onSubmit}>{children}</form>
  );
}
