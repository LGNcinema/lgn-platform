import { useEffect, useState, type ReactNode } from 'react';
import './StoryShell.css';
import { API_URL } from '../../api';
import type { CapsuleDetail, GemeTuning, GuideVersion } from '../../types';
import { filmFacts } from '../../filmInfo';
import { GemeChat } from '../GemeChat';
import { GuideDots } from '../GuideDots';
import { GUIDE_TIERS, GuidesDialog, tierRank } from './GuidesDialog';
import { storyVersion } from './guide';
import { CastCrewDialog, FilmInfoDialog, ShareDialog, SupportDialog } from './StoryDialogs';
import { STORY_NAV_SECTIONS, type StorySection } from './campfire';
import { useClient } from '../../client';

/**
 * Geme's entry point, the icon in the panel's bottom-left corner. Off for the
 * first version of the site: the chat (GemeChat), its API and the dev tuning
 * panel all remain, so turning this back on is the whole change.
 */
const SHOW_GEME = false;

/** Phones' Reflect and Practice: the button under the title, and its popup. */
const FILM_INFO_LABEL = 'Film info';

/** What the shell shows about a film that is not one of our stories. */
export interface ShellFilm {
  title: string;
  /** The guide's most specific version: the dots at the top left. */
  version: GuideVersion;
  /** A held film has no guide level to show. */
  hideTier?: boolean;
  /** The lines under the tabs (director, year, runtime). */
  facts?: string[];
  /** LGN's own short line about the film, if it wrote one. */
  description?: string | null;
  /** "Role: Name, Name" lines (a blank line between groups) for "+ Cast and Crew". */
  credits?: string | null;
}

interface Props {
  /** A monthly story. Omitted for any other film (Beyond the Screen), which
   *  describes itself in `film` instead. */
  capsule?: CapsuleDetail;
  film?: ShellFilm;
  /** The page already has its own heading above this panel (a film under the
   *  search bar): no back arrow and less space at the top. */
  embedded?: boolean;
  /** After "+ Cast and Crew" in the film's details (a film's "Not the right film?"). */
  factsExtra?: ReactNode;
  /** At the top of the section's column: a note (a film's guide being built, or its heavy-film note). */
  notice?: ReactNode;
  section: StorySection;
  onSelectSection: (section: StorySection) => void;
  onBackToCampfire: () => void;
  /** "For filmmakers >" in "How these guides are made". */
  onOpenFilmmakers?: () => void;
  /** Pass-through for the dev-only Geme tuning panel. */
  gemeTuning: GemeTuning | null;
  gemeTuningVersion: number;
  /** Replaces the film credit under the title (the search page's own copy). */
  intro?: ReactNode;
  /** Under the film's details (above Geme, when shown): "Behind the film"
   *  and "Beyond the Screen". */
  leftFoot?: ReactNode;
  /** Under the panel, on every tab: the film's stories (StoryboardStrip). */
  storyboard?: ReactNode;
  /** The active section's content, rendered in the right column. */
  children: ReactNode;
}


/**
 * The film page frame shared by Watch, Reflect and Practice. Figma V3:
 * "LGN PRESENTS—FEATURED", "REFLECT", "PRACTICE" (and "SEARCH—WATCH", which
 * reuses it for any film).
 *
 * "< LGN Presents" over an #EDEDED panel (x 40..1880 at 1920). Across its top: the guide's
 * most specific version as dots ("●●●● FILMMAKER") at the left, "HOW THESE GUIDES ARE
 * MADE" and "SHARE" from the 660 line, "NEED SUPPORT?" at the right -- each
 * opening its popup. Below: the title, the Watch / Reflect / Practice tabs,
 * the film's details, "+ Cast and Crew", "Behind the film" and "Beyond the
 * Screen" on the left; the section on the right (from x = 660). Under the
 * panel, the film's stories.
 */
export function StoryShell({
  capsule,
  film: filmProp,
  embedded = false,
  factsExtra,
  notice,
  section,
  onSelectSection,
  onBackToCampfire,
  onOpenFilmmakers,
  gemeTuning,
  gemeTuningVersion,
  intro,
  leftFoot,
  storyboard,
  children,
}: Props) {
  const film = capsule?.film;
  const [chatOpen, setChatOpen] = useState(false);
  const [popup, setPopup] = useState<'guides' | 'share' | 'support' | 'credits' | 'info' | null>(null);
  // A story describes itself through its capsule; any other film through `film`.
  const title = filmProp?.title ?? capsule?.title ?? '';
  const facts = filmProp?.facts ?? (capsule ? filmFacts(film) : []);
  const description = filmProp ? filmProp.description?.trim() : film?.description?.trim();
  const credits = (filmProp ? filmProp.credits : capsule?.bts_credits)?.trim();
  const version = filmProp?.version ?? (capsule ? storyVersion(capsule) : 'universal');
  const tierInfo = GUIDE_TIERS.find((t) => t.key === version) ?? GUIDE_TIERS[0];
  // null = still asking. Geme only appears once the server says it can talk.
  const [gemeEnabled, setGemeEnabled] = useState<boolean | null>(null);
  const mobile = useClient() === 'mobile';

  useEffect(() => {
    if (!SHOW_GEME) return;
    let cancelled = false;
    fetch(`${API_URL}/api/geme/status`)
      .then((res) => (res.ok ? res.json() : { enabled: false }))
      .then((data) => {
        if (!cancelled) setGemeEnabled(Boolean(data.enabled));
      })
      .catch(() => {
        if (!cancelled) setGemeEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const nav = (
    <nav className="story-shell-nav" aria-label="Film sections">
      {STORY_NAV_SECTIONS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          className={`story-shell-tab${section === key ? ' active' : ''}`}
          aria-current={section === key ? 'page' : undefined}
          onClick={() => onSelectSection(key)}
        >
          {label}
        </button>
      ))}
    </nav>
  );

  const hasDetails = facts.length > 0 || Boolean(description) || Boolean(credits) || Boolean(factsExtra);
  const factsText = (
    <>
      {facts.length > 0 && (
        <p>
          {facts.map((f, i) => (
            <span key={i}>
              {i > 0 && <br />}
              {f}
            </span>
          ))}
        </p>
      )}
      {description && <p className="story-shell-description">{description}</p>}
    </>
  );
  const factsBlock = hasDetails && (
    <div className="story-shell-facts">
      {factsText}
      {credits && (
        <button type="button" className="story-shell-cast" onClick={() => setPopup('credits')}>
          + Cast and Crew
        </button>
      )}
      {factsExtra}
    </div>
  );

  // A held film has no guide level to show; the label row keeps its place.
  const tierLabel = filmProp?.hideTier ? (
    <span />
  ) : (
    <span className="story-shell-tier">
      <GuideDots count={tierRank(version)} />
      {tierInfo.label}
    </span>
  );
  const labelButton = (key: 'guides' | 'share' | 'support', text: string, className = '') => (
    <button type="button" className={`story-shell-label-btn${className}`} onClick={() => setPopup(key)}>
      {text}
    </button>
  );

  const popups = (
    <>
      <GuidesDialog open={popup === 'guides'} onClose={() => setPopup(null)} onOpenFilmmakers={onOpenFilmmakers} />
      <ShareDialog open={popup === 'share'} onClose={() => setPopup(null)} title={title} />
      <SupportDialog open={popup === 'support'} onClose={() => setPopup(null)} />
      {credits && (
        <CastCrewDialog open={popup === 'credits'} onClose={() => setPopup(null)} title={title} credits={credits} />
      )}
      {mobile && hasDetails && (
        <FilmInfoDialog
          open={popup === 'info'}
          onClose={() => setPopup(null)}
          title={title}
          label={FILM_INFO_LABEL}
          credits={credits}
        >
          {factsText}
        </FilmInfoDialog>
      )}
    </>
  );

  const back = embedded ? null : (
    <button
      type="button"
      className="story-shell-back"
      aria-label="Back to LGN Presents"
      onClick={onBackToCampfire}
    >
      &lt; LGN Presents
    </button>
  );

  // Phones (Figma mobile "LGN PRESENTS—FEATURED" / "REFLECT"): one column in
  // the panel. The tier and "Share" across its top; the title and the tabs;
  // the section; on Watch, the film's details under it, while on Reflect and
  // Practice they open in a popup from "+ Film info" between the title and the
  // tabs (UX, 2026-12), cast and crew included; then "Behind the film" and "Beyond the
  // Screen", and "How these guides are made" and "Need support?" across the foot.
  // Geme stays desktop-only while it is off.
  if (mobile) {
    return (
      <div className={`story-shell${embedded ? ' story-shell--embedded' : ''}`}>
        {back}
        <div className="story-shell-panel">
          <div className="story-shell-labels lgn-label">
            {tierLabel}
            {labelButton('share', 'Share')}
          </div>
          <div className="story-shell-intro">
            <h1 className="story-shell-title">{title}</h1>
            {intro}
          </div>
          {section !== 'watch' && hasDetails && (
            <button
              type="button"
              className="story-shell-cast story-shell-info"
              aria-haspopup="dialog"
              onClick={() => setPopup('info')}
            >
              + {FILM_INFO_LABEL}
            </button>
          )}
          {nav}
          <div className="story-shell-right">
            {notice}
            {children}
          </div>
          {section === 'watch' && factsBlock}
          {leftFoot && <div className="story-shell-foot">{leftFoot}</div>}
          <div className="story-shell-labels story-shell-labels--foot lgn-label">
            {labelButton('guides', 'How these guides are made')}
            {labelButton('support', 'Need support?', ' story-shell-support')}
          </div>
        </div>
        {storyboard}
        {popups}
      </div>
    );
  }

  return (
    <div className={`story-shell${embedded ? ' story-shell--embedded' : ''}`}>
      {back}

      <div className="story-shell-panel">
        <div className="story-shell-labels lgn-label">
          {tierLabel}
          <span className="story-shell-label-links">
            {labelButton('guides', 'How these guides are made')}
            {labelButton('share', 'Share')}
          </span>
          {labelButton('support', 'Need support?', ' story-shell-support')}
        </div>

        <div className="story-shell-left">
          {/* A minimum height, so the section links sit at the same height
              for every film however long its credit; a longer one pushes
              them down instead of overlapping. */}
          <div className="story-shell-intro">
            <h1 className="story-shell-title">{title}</h1>
            {intro}
          </div>

          {nav}

          {factsBlock}

          {leftFoot && <div className="story-shell-foot">{leftFoot}</div>}

          {SHOW_GEME && gemeEnabled && (
            <button type="button" className="story-shell-geme" onClick={() => setChatOpen(true)}>
              <img src="/images/geme.png" alt="Talk with Geme" />
            </button>
          )}
        </div>

        <div className="story-shell-right">
          {notice}
          {children}
        </div>
      </div>

      {storyboard}
      {popups}

      {chatOpen && capsule && (
        // Keyed on the tuning version so an Apply in the dev panel starts a
        // fresh conversation with the new settings from the first word.
        <GemeChat key={gemeTuningVersion} capsule={capsule} onClose={() => setChatOpen(false)} tuning={gemeTuning} />
      )}
    </div>
  );
}

interface StoryFootProps {
  /** "Behind the film >": its page. Omit to leave the block out. */
  onOpenMaking?: () => void;
  /** "Meet the filmmaker >": the filmmaker's interview in LGN's Beyond the Screen series. Omit to leave the block out. */
  interviewUrl?: string | null;
}

/**
 * Under the film's details, the same on all three tabs (Karson's mock,
 * 2026-12): two short sections, each a caps label over a rule, a line of text
 * and its button, so the steps after the film aren't missed -- "Behind the
 * film" over "Beyond the Screen" (the filmmaker's interview in LGN's YouTube
 * series), each shown when there is one. A monthly story and any other film
 * both use this one.
 */
export function StoryFoot({ onOpenMaking, interviewUrl }: StoryFootProps) {
  const interview = interviewUrl?.trim();
  if (!interview && !onOpenMaking) return null;
  return (
    <>
      {onOpenMaking && (
        <section className="story-foot-block" aria-label="Behind the film">
          <p className="lgn-label story-foot-label">Behind the film</p>
          <div className="story-foot-row">
            <p>Who made it, why, and how.</p>
            <button type="button" className="lgn-btn" onClick={onOpenMaking}>
              Take a closer look
            </button>
          </div>
        </section>
      )}
      {interview && (
        <section className="story-foot-block" aria-label="Beyond the Screen">
          <p className="lgn-label story-foot-label">Beyond the Screen</p>
          <div className="story-foot-row">
            <p>The filmmaker goes first with the reflection questions and practices they chose.</p>
            <a className="lgn-btn" href={interview} target="_blank" rel="noopener noreferrer">
              Meet the filmmaker
            </a>
          </div>
        </section>
      )}
    </>
  );
}
