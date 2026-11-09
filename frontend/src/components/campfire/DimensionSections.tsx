import { useEffect, useId, useState, type ReactNode } from 'react';
import './DimensionSections.css';
import type { GuideVersion } from '../../types';
import { DIMENSIONS, type Dimension } from './campfire';
import { GUIDE_TIERS, tierDots } from './GuidesDialog';

interface Props {
  /** Closes the open section when the film changes. */
  resetKey: number | string;
  /** The open section's body. */
  renderBody: (dimension: Dimension) => ReactNode;
  /** Practice's list leaves more room under it than Reflect's form. */
  variant: 'reflect' | 'practice';
  /** The paragraphs above the rows (the same for every version). */
  intro: ReactNode;
  /** The versions on offer, most specific first: the story's own and
   *  Universal, or Universal alone. */
  versions: GuideVersion[];
  version: GuideVersion;
  onVersion: (version: GuideVersion) => void;
  /** A guide still being written: shown beside the versions as grey text
   *  ("We're starting a guide for this film."), not as something to pick. */
  pending?: string;
}

/**
 * Self / Neighbor / World, the layout Reflect and Practice share in V3.
 * Figma: "Campfire—reflect", "Campfire—practice" -- three ruled rows with
 * the names in display type; one is open at a time ("v"), the others show
 * ">". All start closed (UX, 2026-11). Above them: a short intro and the
 * versions on offer, the one shown in black (UX, 2026-11-28).
 */
export function DimensionSections({ resetKey, renderBody, variant, intro, versions, version, onVersion, pending }: Props) {
  const [open, setOpen] = useState<Dimension | null>(null);
  const ids = useId();

  useEffect(() => setOpen(null), [resetKey]);

  return (
    <div className={`dim dim--${variant}`}>
      <div className="dim-intro">{intro}</div>
      <VersionPicker versions={versions} version={version} onVersion={onVersion} pending={pending} />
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

const versionLabel = (v: GuideVersion) => GUIDE_TIERS.find((t) => t.key === v)?.label ?? v;

/** The versions on offer side by side, most specific first ("●●● LGN
 *  ● UNIVERSAL", UX mock 2026-11-28): the one shown black and underlined, the
 *  other grey until hovered. A single version is shown the same way, as text. */
function VersionPicker({ versions, version, onVersion, pending }: Pick<Props, 'versions' | 'version' | 'onVersion' | 'pending'>) {
  const tag = (v: GuideVersion) => (
    <>
      <span className="dim-version-dots" aria-hidden="true">
        {tierDots(v)}
      </span>
      <span className="dim-version-name">{versionLabel(v)}</span>
    </>
  );

  if (versions.length < 2) {
    return (
      <div className="dim-version lgn-label">
        <span className="dim-version-option is-current">{tag(version)}</span>
        {pending && (
          <span className="dim-version-option dim-version-pending" role="status">
            {pending}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="dim-version lgn-label" role="group" aria-label="Guide version">
      {versions.map((v) => (
        <button
          key={v}
          type="button"
          className={`dim-version-option${v === version ? ' is-current' : ''}`}
          aria-pressed={v === version}
          onClick={() => onVersion(v)}
        >
          {tag(v)}
        </button>
      ))}
    </div>
  );
}
