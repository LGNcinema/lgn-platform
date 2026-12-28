/** The sidebar card for what only AI-started guides need (the films themselves are in Stories and films):
 *  one row, like the Storyboard's, to the review queue, the prompts and cost, and the search's inbox. */
interface Props {
  /** The AI-started guides area is open (not a film). */
  active: boolean;
  /** Whether visitors can see Go Beyond; null until known. */
  live: boolean | null;
  /** Films to review plus visitor notes nobody has dealt with yet. */
  waiting: number;
  onOpen: () => void;
}

export function FilmsNav({ active, live, waiting, onOpen }: Props) {
  const status = live === null ? '' : live ? 'On for visitors' : 'Off for visitors';
  return (
    <section className="admin-picker admin-sb-nav" aria-label="AI-started guides">
      <h2 className="admin-section-title">AI-started guides</h2>
      <button
        type="button"
        className={`admin-capsule-row admin-sb-nav-row${active ? ' is-selected' : ''}`}
        aria-current={active ? 'page' : undefined}
        onClick={onOpen}
      >
        <span>
          <span className="admin-sb-nav-title">Review, prompts and cost</span>
          <span className="admin-sb-nav-sub">
            {[status, waiting > 0 ? `${waiting} waiting` : ''].filter(Boolean).join(' · ') || 'Held films, the pipeline, its cost'}
          </span>
        </span>
        {waiting > 0 && (
          <span className="admin-count" aria-hidden="true">
            {waiting}
          </span>
        )}
      </button>
    </section>
  );
}
