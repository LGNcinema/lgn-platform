import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './DimensionSections.css';
import type { GuideVersion } from '../../types';
import { DIMENSIONS, type Dimension } from './campfire';
import { GUIDE_TIERS, tierDots } from './GuidesDialog';

interface Props {
  /** Closes the open section when the film changes. */
  resetKey: number;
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
}

/**
 * Self / Neighbor / World, the layout Reflect and Practice share in V3.
 * Figma: "Campfire—reflect", "Campfire—practice" -- three ruled rows with
 * the names in display type; one is open at a time ("v"), the others show
 * ">". All start closed (UX, 2026-11). Above them: a short intro and the
 * version shown, with a caret to the other one when there are two (UX,
 * 2026-11-28).
 */
export function DimensionSections({ resetKey, renderBody, variant, intro, versions, version, onVersion }: Props) {
  const [open, setOpen] = useState<Dimension | null>(null);
  const ids = useId();

  useEffect(() => setOpen(null), [resetKey]);

  return (
    <div className={`dim dim--${variant}`}>
      <div className="dim-intro">{intro}</div>
      <VersionPicker versions={versions} version={version} onVersion={onVersion} />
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

function VersionTag({ version }: { version: GuideVersion }) {
  return (
    <>
      <span className="dim-version-dots" aria-hidden="true">
        {tierDots(version)}
      </span>
      {versionLabel(version)}
    </>
  );
}

/** The version shown ("●●●● FILMMAKER") and, when there's another, a caret
 *  that opens the choice. Closes on a pick, Escape or a click elsewhere. */
function VersionPicker({ versions, version, onVersion }: Pick<Props, 'versions' | 'version' | 'onVersion'>) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (versions.length < 2) {
    return (
      <div className="dim-version lgn-label">
        <span className="dim-version-current">
          <VersionTag version={version} />
        </span>
      </div>
    );
  }

  return (
    <div className="dim-version lgn-label" ref={root}>
      <button
        type="button"
        className="dim-version-current dim-version-toggle"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Guide version: ${versionLabel(version)}. Choose another`}
        onClick={() => setOpen((v) => !v)}
      >
        <VersionTag version={version} />
        <span className="dim-version-caret" aria-hidden="true">
          {open ? 'v' : '>'}
        </span>
      </button>
      <ul id={listId} className="dim-version-list" hidden={!open}>
        {versions.map((v) => (
          <li key={v}>
            <button
              type="button"
              className={`dim-version-option${v === version ? ' is-current' : ''}`}
              aria-pressed={v === version}
              onClick={() => {
                onVersion(v);
                setOpen(false);
              }}
            >
              <VersionTag version={v} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
