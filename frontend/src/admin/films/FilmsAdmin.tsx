/**
 * "Go Beyond films" in the admin: one header (the title and the on/off switch),
 * four tabs, and whichever page is open.
 *
 *   /admin/films                one film list: find or add one, open one
 *   /admin/films/:tmdbId/:tab   one film (the Films tab stays lit): reflect (the default), practice,
 *                               settings, or ai (where the review queue opens it)
 *   /admin/films/review         Review: held films, guides that failed review, excluded films, reported pages
 *   /admin/films/prompts        the pipeline's three prompts, and what running them costs
 *   /admin/films/inbox          what visitors sent
 */
import { useMatch } from 'react-router-dom';
import { AiPrompts } from './AiPrompts';
import { FilmEditor, isFilmTab } from './FilmEditor';
import { FilmInbox } from './FilmInbox';
import { FilmList } from './FilmList';
import { ReviewList } from './ReviewQueue';
import { VisitorSwitch } from './VisitorSwitch';
import type { BeyondFlag } from './useBeyondFlag';
import './films.css';

interface Props {
  flag: BeyondFlag;
  /** Notes waiting in the inbox. */
  inboxNew: number;
  /** Films that need a person: held, failed review, or reported. */
  reviewWaiting: number;
  /** The inbox and review counts (here and in the sidebar) should re-read. */
  onChanged: () => void;
  /** Go to another page of this area. The shell asks first if there is unsaved work. */
  go: (path: string) => void;
}

export function FilmsAdmin({ flag, inboxNew, reviewWaiting, onChanged, go }: Props) {
  const tabMatch = useMatch('/admin/films/:which/:tab')?.params;
  const which = useMatch('/admin/films/:which')?.params.which ?? tabMatch?.which;
  const id = Number(which);
  const filmId = which && Number.isInteger(id) && id > 0 ? id : null;
  const filmTab = isFilmTab(tabMatch?.tab) ? tabMatch.tab : 'reflect';
  const page = which === 'review' ? 'review' : which === 'prompts' ? 'prompts' : which === 'inbox' ? 'inbox' : 'films';

  const count = (label: string, n: number) => (n > 0 ? `${label} (${n})` : label);
  const tabs = [
    { id: 'films', label: 'Films', path: '/admin/films' },
    { id: 'review', label: count('Review', reviewWaiting), path: '/admin/films/review' },
    { id: 'prompts', label: 'Prompts and cost', path: '/admin/films/prompts' },
    { id: 'inbox', label: count('Inbox', inboxNew), path: '/admin/films/inbox' },
  ];

  return (
    <div className="apnl fa">
      <header className="fa-head">
        <h2 className="fa-title">Films and questions</h2>
        <VisitorSwitch flag={flag} />
      </header>
      {flag.state && !flag.state.enabled && (
        <p className="fa-head-note">Visitors can’t see any of this yet.</p>
      )}

      <nav className="admin-tabs fa-tabs" aria-label="Go Beyond films">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={page === t.id ? 'page' : undefined}
            className={`admin-tab${page === t.id ? ' is-active' : ''}`}
            onClick={() => go(t.path)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {page === 'inbox' ? (
        <FilmInbox onChanged={onChanged} onOpenFilm={(tmdbId) => go(`/admin/films/${tmdbId}`)} />
      ) : page === 'prompts' ? (
        <AiPrompts />
      ) : page === 'review' ? (
        <ReviewList onOpen={(tmdbId) => go(`/admin/films/${tmdbId}/ai`)} />
      ) : filmId ? (
        <FilmEditor
          key={filmId}
          tmdbId={filmId}
          tab={filmTab}
          onTab={(tab) => go(`/admin/films/${filmId}/${tab}`)}
          onGone={() => go('/admin/films')}
          onChanged={onChanged}
        />
      ) : (
        <FilmList onOpen={(tmdbId) => go(`/admin/films/${tmdbId}`)} />
      )}
    </div>
  );
}
