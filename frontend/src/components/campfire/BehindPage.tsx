import { useEffect, useState, type ReactNode } from 'react';
import './StoryShell.css';
import './StoryBehind.css';
import { CastCrewDialog } from './StoryDialogs';

/** One written section of a Behind the film page. */
export interface BehindSection {
  key: string;
  label: string;
  /** Its text; a film with nothing written yet shows a line saying so. */
  body: ReactNode;
  /** The site-wide button under Intention and Process, if there is one. */
  button?: { label: string; url: string } | null;
  /** "Improve this section", and what goes with it. */
  improve: ReactNode;
}

interface Props {
  title: string;
  /** Changes when the film does: the page starts at the top again. */
  resetKey: string | number;
  /** "< [film]": back to the film's page. */
  onBack: () => void;
  /** The large picture across the top, when there is one. */
  hero?: ReactNode;
  /** The film's year / director / runtime lines. */
  facts: string[];
  description?: string | null;
  /** "Role: Name, Name" lines for "+ Cast and Crew". */
  credits?: string | null;
  /** Under the credits: the copyright line and the distributor's logo. */
  rights?: ReactNode;
  /** Filmmaker, Intention and Process, in order. */
  sections: BehindSection[];
  /** After the columns: the photos from the making of the film. */
  gallery?: ReactNode;
}

/**
 * "Behind the film". Figma "BEHIND THE FILM", at 1920: "<" back to the film;
 * the large picture x 40..1880; then two columns -- on the left the title
 * (48 size), the film's year / director / runtime, its description and
 * "+ Cast and Crew" (the credits, in a popup), with the copyright line and
 * logo under them; on the right (the 660 line) "Behind the film" and
 * Filmmaker, Intention and Process as ruled rows, each label at 660 and its
 * text at 970 -- Intention and Process with a button that's the same on every
 * film for now. Then the gallery, three to a row.
 *
 * The page for a monthly story (StoryBehind) and for any other film
 * (FilmBehind) is this one, so the two can't drift apart. Every part is left
 * out when empty.
 */
export function BehindPage({ title, resetKey, onBack, hero, facts, description, credits, rights, sections, gallery }: Props) {
  const [castOpen, setCastOpen] = useState(false);
  const cast = credits?.trim();

  // A section change keeps the scroll position; this page starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [resetKey]);

  return (
    <div className="story-behind">
      <button type="button" className="story-shell-back" aria-label={`Back to ${title}`} data-label={title} onClick={onBack}>
        &lt;
      </button>

      {hero}

      <div className="story-behind-columns">
        <div className="story-behind-film">
          <h1 className="story-behind-title">{title}</h1>
          {facts.length > 0 && (
            <p className="story-behind-facts">
              {facts.map((f, i) => (
                <span key={i}>
                  {i > 0 && <br />}
                  {f}
                </span>
              ))}
            </p>
          )}
          {description?.trim() && <p className="story-behind-description">{description.trim()}</p>}
          {cast && (
            <button type="button" className="story-shell-cast" onClick={() => setCastOpen(true)}>
              + Cast and Crew
            </button>
          )}
          {rights}
        </div>

        {sections.length > 0 && (
          <div className="story-behind-written">
            <h2 className="story-behind-heading">Behind the film</h2>
            {sections.map((s) => (
              <section key={s.key} className="story-behind-section">
                <h3 className="story-behind-section-heading">{s.label}</h3>
                <div className="story-behind-section-text">
                  {s.body}
                  {s.button && (
                    <a className="lgn-btn story-behind-section-btn" href={s.button.url} target="_blank" rel="noopener noreferrer">
                      {s.button.label}
                    </a>
                  )}
                  {s.improve}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {gallery}

      {cast && <CastCrewDialog open={castOpen} onClose={() => setCastOpen(false)} title={title} credits={cast} />}
    </div>
  );
}
