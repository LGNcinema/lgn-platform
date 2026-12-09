import { useId, useState, type ReactNode } from 'react';
import './InvestPage.css';
import { RichText } from '../RichText';
import { useGuideTexts } from '../campfire/guide';
import { useClient } from '../../client';

interface Props {
  /** "Storyboard >" under Share. */
  onOpenStoryboard: () => void;
  /** "For filmmakers >" under Build. */
  onOpenFilmmakers: () => void;
}

/** The Givebutter donation widget's id (edited in Givebutter). */
const GIVEBUTTER_WIDGET_ID = 'Lyl381';

type Row = { key: string; title: string; body?: ReactNode };

/**
 * Invest. Figma "INVEST": "Invest", the giving details and the Givebutter
 * donation widget on the left; on the right an intro and three ruled rows --
 * Build, Share, Give -- all closed to start (UX). The text is the admin's
 * (Site pages > Invest); two Give lines there are still placeholders.
 * Phones: one column, the widget inside the Give row.
 */
export function InvestPage({ onOpenStoryboard, onOpenFilmmakers }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const ids = useId();
  const mobile = useClient() === 'mobile';

  // Givebutter's script (index.html) fills this in. Under the giving details
  // on desktop (Justin); on phones inside the Give row (UX, 2026-12).
  const widget = (
    <div className="invest-widget">
      <givebutter-widget id={GIVEBUTTER_WIDGET_ID}></givebutter-widget>
    </div>
  );

  // The text is edited in the admin (Site pages > Invest); the titles and
  // buttons are fixed here.
  const texts = useGuideTexts();
  const rows: Row[] = [
    {
      key: 'build',
      title: 'Build',
      body: (
        <>
          <RichText text={texts?.invest_build} className="invest-row-text" />
          <button type="button" className="lgn-btn invest-btn" onClick={onOpenFilmmakers}>
            For filmmakers
          </button>
        </>
      ),
    },
    {
      key: 'share',
      title: 'Share',
      body: (
        <>
          <RichText text={texts?.invest_share} className="invest-row-text" />
          <button type="button" className="lgn-btn invest-btn" onClick={onOpenStoryboard}>
            Storyboard
          </button>
        </>
      ),
    },
    {
      key: 'give',
      title: 'Give',
      body: (
        <>
          <RichText text={texts?.invest_give} className="invest-row-text" />
          {mobile && widget}
        </>
      ),
    },
  ];

  return (
    <div className="invest">
      <aside className="invest-side">
        <h1 className="invest-title">Invest</h1>
        <RichText text={texts?.invest_side} className="invest-side-text" />
        <RichText text={texts?.invest_small} className="invest-small" />
        {!mobile && widget}
      </aside>

      <div className="invest-main">
        {/* Its paragraphs run together on desktop; phones put a blank line
            between them (UX). */}
        <RichText text={texts?.invest_intro} className="invest-intro" />
        {rows.map((row) => {
          const isOpen = open === row.key && Boolean(row.body);
          return (
            <section key={row.key} className={`invest-row${isOpen ? ' is-open' : ''}`}>
              <h2 className="invest-row-title">
                <button
                  type="button"
                  className="invest-row-toggle"
                  aria-expanded={row.body ? isOpen : undefined}
                  aria-controls={row.body ? `${ids}-${row.key}` : undefined}
                  disabled={!row.body}
                  onClick={() => setOpen(isOpen ? null : row.key)}
                >
                  <span>{row.title}</span>
                  {row.body && (
                    <span className="invest-row-caret" aria-hidden="true">
                      {isOpen ? 'v' : '>'}
                    </span>
                  )}
                </button>
              </h2>
              {row.body && (
                <div id={`${ids}-${row.key}`} className="invest-row-body" hidden={!isOpen}>
                  {isOpen && row.body}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
