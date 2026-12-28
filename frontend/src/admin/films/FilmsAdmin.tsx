/**
 * "Go Beyond films" in the admin: one header (the title and the on/off switch),
 * four tabs, and whichever page is open.
 *
 *   /admin/films             Films: find or add one, open one
 *   /admin/films/:tmdbId     one film (the Films tab stays lit)
 *   /admin/films/review      Review: held films, guides that failed review, excluded films, reported pages
 *   /admin/films/review/:id  one of them, to read, edit and decide
 *   /admin/films/prompts     the pipeline's three prompts, and what running them costs
 *   /admin/films/inbox       what visitors sent
 */
import { useMatch } from 'react-router-dom';
import { AiPrompts } from './AiPrompts';
import { FilmEditor } from './FilmEditor';
import { FilmInbox } from './FilmInbox';
import { FilmList } from './FilmList';
import { ReviewDetail, ReviewList } from './ReviewQueue';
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
  const which = useMatch('/admin/films/:which')?.params.which;
  const reviewId = Number(useMatch('/admin/films/review/:id')?.params.id);
  const id = Number(which);
  const filmId = which && Number.isInteger(id) && id > 0 ? id : null;
  const page = reviewId || which === 'review' ? 'review' : which === 'prompts' ? 'prompts' : which === 'inbox' ? 'inbox' : 'films';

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
        reviewId ? (
          <ReviewDetail key={reviewId} tmdbId={reviewId} onBack={() => go('/admin/films/review')} onChanged={onChanged} />
        ) : (
          <ReviewList onOpen={(tmdbId) => go(`/admin/films/review/${tmdbId}`)} />
        )
      ) : filmId ? (
        <FilmEditor key={filmId} tmdbId={filmId} onGone={() => go('/admin/films')} onOpenReview={() => go(`/admin/films/review/${filmId}`)} />
      ) : (
        <FilmList onOpen={(tmdbId) => go(`/admin/films/${tmdbId}`)} />
      )}
    </div>
  );
}
