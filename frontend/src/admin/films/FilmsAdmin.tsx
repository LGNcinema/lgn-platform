/**
 * Go Beyond films in the admin. A film is opened from the sidebar's Stories and films list (Go Beyond), and
 * edited as a story is (FilmEditor). What only AI-started guides need is its own area, under one header (the
 * title and the on/off switch for visitors) with three tabs:
 *
 *   /admin/films/:tmdbId/:tab   one film: film (Watch, the default), reflect, practice, bts, details,
 *                               preview, submissions, ai
 *   /admin/films/review         Review: held films, guides that failed review, excluded films, reported pages
 *   /admin/films/prompts        the pipeline's three prompts, the models, and what running them costs
 *   /admin/films/inbox          "Can't find it?" notes from the film search
 */
import { useMatch } from 'react-router-dom';
import { AiPrompts } from './AiPrompts';
import { FilmEditor, isFilmTab } from './FilmEditor';
import { FilmInbox } from './FilmInbox';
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
  /** The inbox and review counts and the sidebar's film list should re-read. */
  onChanged: () => void;
  /** Go to another page of this area. The shell asks first if there is unsaved work. */
  go: (path: string) => void;
}

export function FilmsAdmin({ flag, inboxNew, reviewWaiting, onChanged, go }: Props) {
  const tabMatch = useMatch('/admin/films/:which/:tab')?.params;
  const which = useMatch('/admin/films/:which')?.params.which ?? tabMatch?.which;
  const id = Number(which);
  const filmId = which && Number.isInteger(id) && id > 0 ? id : null;

  if (filmId) {
    return (
      <FilmEditor
        key={filmId}
        tmdbId={filmId}
        tab={isFilmTab(tabMatch?.tab) ? tabMatch.tab : 'film'}
        onTab={(tab) => go(`/admin/films/${filmId}/${tab}`)}
        onGone={() => go('/admin/films/review')}
        onChanged={onChanged}
      />
    );
  }

  const page = which === 'prompts' ? 'prompts' : which === 'inbox' ? 'inbox' : 'review';
  const count = (label: string, n: number) => (n > 0 ? `${label} (${n})` : label);
  const tabs = [
    { id: 'review', label: count('Review', reviewWaiting), path: '/admin/films/review' },
    { id: 'prompts', label: 'Prompts and cost', path: '/admin/films/prompts' },
    { id: 'inbox', label: count('Inbox', inboxNew), path: '/admin/films/inbox' },
  ];

  return (
    <div className="apnl fa">
      <header className="fa-head">
        <h2 className="fa-title">AI-started guides</h2>
        <VisitorSwitch flag={flag} />
      </header>
      {flag.state && !flag.state.enabled && (
        <p className="fa-head-note">Visitors can’t see any of this yet.</p>
      )}

      <nav className="admin-tabs fa-tabs" aria-label="AI-started guides">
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
        <FilmInbox onChanged={onChanged} onOpenFilm={(tmdbId) => go(`/admin/films/${tmdbId}/film`)} />
      ) : page === 'prompts' ? (
        <AiPrompts />
      ) : (
        <ReviewList onOpen={(tmdbId, reported) => go(`/admin/films/${tmdbId}/${reported ? 'submissions' : 'ai'}`)} />
      )}
    </div>
  );
}
