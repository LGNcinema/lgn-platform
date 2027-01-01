import { useEffect, useRef, useState, type ReactNode } from 'react';
import './StoryShell.css';
import './StoryBehind.css';
import { ScrollCue } from '../ScrollCue';
import { CastCrewDialog } from './StoryDialogs';
import { useClient } from '../../client';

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
  /** "< Back": to the film's page. */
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
 * "Behind the film". Figma "BEHIND THE FILM", at 1920: "< Back" to the film (on desktop, over the large
 * picture); the large picture x 40..1880; then two columns -- on the left the title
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
  const mobile = useClient() === 'mobile';

  // A section change keeps the scroll position. This page starts at the top, or, where the large picture runs
  // past the window, centred on it (Justin, 2026-12).
  const heroRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const top = heroRef.current?.getBoundingClientRect();
    if (top && top.bottom > window.innerHeight) {
      window.scrollTo(0, top.top + (top.height - window.innerHeight) / 2);
    }
  }, [resetKey]);

  // On desktop the page opens on the picture, past its top, so the way back lies over the picture
  // (Karson, 2026-12).
  const overlaid = !mobile && Boolean(hero);
  const back = (
    <button
      type="button"
      className={overlaid ? 'story-behind-back' : 'story-shell-back'}
      aria-label={`Back to ${title}`}
      onClick={onBack}
    >
      &lt; Back
    </button>
  );

  return (
    <div className="story-behind">
      {!overlaid && back}

      {hero && (
        <div className="story-behind-top" ref={heroRef}>
          {overlaid && back}
          {hero}
          {/* On desktop the picture fills the first screen and can look like the whole page; on phones the
              text already shows under it. */}
          {!mobile && <ScrollCue label="More about the film" target=".story-behind-columns" className="lgn-arrow story-behind-cue" />}
        </div>
      )}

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
