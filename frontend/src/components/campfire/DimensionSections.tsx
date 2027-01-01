import { useEffect, useId, useState, type ReactNode } from 'react';
import './DimensionSections.css';
import type { GuideVersion } from '../../types';
import { DIMENSIONS, type Dimension } from './campfire';
import { GuideDots } from '../GuideDots';
import { GUIDE_TIERS, tierRank } from './GuidesDialog';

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
  /** Between the versions and the rows: what to know about the version shown (an AI-started guide's preface). */
  preface?: ReactNode;
  /** Under the rows: the lines that sit under the universal questions (a film's own guide isn't coming, or its
   *  questions may not fit). */
  foot?: ReactNode;
}

/**
 * Self / Neighbor / World, the layout Reflect and Practice share in V3.
 * Figma: "Campfire—reflect", "Campfire—practice" -- three ruled rows with
 * the names in display type; one is open at a time ("Reflect v"), the others
 * show "Reflect >", in grey: the word says what the arrow is for. All start closed (UX, 2026-11). Above them: a short intro and the
 * versions on offer, the one shown in black (UX, 2026-11-28).
 */
export function DimensionSections({ resetKey, renderBody, variant, intro, versions, version, onVersion, preface, foot }: Props) {
  const [open, setOpen] = useState<Dimension | null>(null);
  const ids = useId();

  useEffect(() => setOpen(null), [resetKey]);

  return (
    <div className={`dim dim--${variant}`}>
      <div className="dim-intro">{intro}</div>
      <VersionPicker versions={versions} version={version} onVersion={onVersion} />
      {preface && <p className="dim-preface">{preface}</p>}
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
                  <span className="dim-chevron" aria-hidden="true">
                    <span>{variant === 'reflect' ? 'Reflect' : 'Practice'}</span>
                    <span>{isOpen ? 'v' : '>'}</span>
                  </span>
                </button>
              </h2>
              <div id={`${ids}-${key}`} className="dim-body" hidden={!isOpen}>
                {isOpen && renderBody(key)}
              </div>
            </section>
          );
        })}
      </div>
      {foot && <div className="dim-foot">{foot}</div>}
    </div>
  );
}

const versionLabel = (v: GuideVersion) => GUIDE_TIERS.find((t) => t.key === v)?.label ?? v;

/** The versions on offer side by side, most specific first ("●●● LGN
 *  ● UNIVERSAL", UX mock 2026-11-28): the one shown black and underlined, the
 *  other grey until hovered. A single version is shown the same way, as text. */
function VersionPicker({ versions, version, onVersion }: Pick<Props, 'versions' | 'version' | 'onVersion'>) {
  const tag = (v: GuideVersion) => (
    <>
      <GuideDots count={tierRank(v)} />
      <span className="dim-version-name">{versionLabel(v)}</span>
    </>
  );

  if (versions.length < 2) {
    return (
      <div className="dim-version lgn-label">
        <span className="dim-version-option is-current">{tag(version)}</span>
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
