import { useEffect, useId, useState, type ReactNode } from 'react';
import './DimensionSections.css';
import { DIMENSIONS, type Dimension } from './campfire';
import { GUIDE_TIERS, tierDots } from './GuidesDialog';

interface Props {
  /** Closes the open section when the film changes. */
  resetKey: number;
  /** The open section's body. */
  renderBody: (dimension: Dimension) => ReactNode;
  /** Practice's list leaves more room under it than Reflect's form. */
  variant: 'reflect' | 'practice';
  /** The paragraphs above the rows. */
  intro: ReactNode;
  /** The guide's tier, 1-4: its entry in the legend is black, the rest grey.
   *  Every LGN Presents story is 4, as in StoryShell. */
  tier?: number;
}

/**
 * Self / Neighbor / World, the layout Reflect and Practice share in V3.
 * Figma: "Campfire—reflect", "Campfire—practice" -- three ruled rows with
 * the names in display type; one is open at a time ("v"), the others show
 * ">". All start closed (UX, 2026-11). Above them (Figma, 2026-11-28): a
 * short intro and the four tiers, this guide's in black.
 */
export function DimensionSections({ resetKey, renderBody, variant, intro, tier = 4 }: Props) {
  const [open, setOpen] = useState<Dimension | null>(null);
  const ids = useId();

  useEffect(() => setOpen(null), [resetKey]);

  return (
    <div className={`dim dim--${variant}`}>
      <div className="dim-intro">{intro}</div>
      <ul className="dim-tiers lgn-label" aria-label="Guide tiers">
        {GUIDE_TIERS.map((t, i) => (
          <li key={t.label} className={i + 1 === tier ? 'is-current' : undefined} aria-current={i + 1 === tier || undefined}>
            <span className="dim-tiers-dots" aria-hidden="true">
              {tierDots(i + 1)}
            </span>
            {t.label}
          </li>
        ))}
      </ul>
      <div className="dim-list">
        {DIMENSIONS.map(({ key, label }) => {
          const isOpen = open === key;
          return (
            <section key={key} className={`dim-row${isOpen ? ' open' : ''}`}>
              <h2 className="dim-heading">
                <button
                  type="button"
                  className="dim-toggle"
                  aria-expanded={isOpen}
                  aria-controls={`${ids}-${key}`}
                  onClick={() => setOpen(isOpen ? null : key)}
                >
                  <span>{label}</span>
                  <span className="dim-chevron" aria-hidden="true">{isOpen ? 'v' : '>'}</span>
                </button>
              </h2>
              <div id={`${ids}-${key}`} className="dim-body" hidden={!isOpen}>
                {isOpen && renderBody(key)}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
