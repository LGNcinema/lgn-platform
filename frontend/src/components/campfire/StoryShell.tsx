import { useEffect, useState, type ReactNode } from 'react';
import './StoryShell.css';
import { API_URL } from '../../api';
import type { CapsuleDetail, GemeTuning, GuideVersion } from '../../types';
import { filmFacts } from '../../filmInfo';
import { GemeChat } from '../GemeChat';
import { GUIDE_TIERS, GuidesDialog, tierDots } from './GuidesDialog';
import { storyVersion } from './guide';
import { CastCrewDialog, ShareDialog, SupportDialog } from './StoryDialogs';
import { STORY_NAV_SECTIONS, type StorySection } from './campfire';
import { useClient } from '../../client';

/**
 * Geme's entry point, the icon in the panel's bottom-left corner. Off for the
 * first version of the site: the chat (GemeChat), its API and the dev tuning
 * panel all remain, so turning this back on is the whole change.
 */
const SHOW_GEME = false;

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
  /** At the foot of the left column (above Geme, when shown): Watch's
   *  "Beyond the Screen" / "Behind the film", or "Add to the storyboard". */
  leftFoot?: ReactNode;
  /** The active section's content, rendered in the right column. */
  children: ReactNode;
}


/**
 * The film page frame shared by Watch, Reflect and Practice. Figma V3:
 * "LGN PRESENTS—FEATURED", "REFLECT", "PRACTICE" (and "SEARCH—WATCH", which
 * reuses it for any film).
 *
 * "<" over an #EDEDED panel (x 40..1880 at 1920). Across its top: the guide's
 * most specific version as dots ("●●●● FILMMAKER") at the left, "HOW THESE GUIDES ARE
 * MADE" and "SHARE" from the 660 line, "NEED SUPPORT?" at the right -- each
 * opening its popup. Below: the title, the Watch / Reflect / Practice tabs,
 * the film's details and "+ Cast and Crew" on the left, buttons at its foot;
 * the section on the right (from x = 660).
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
  children,
}: Props) {
  const film = capsule?.film;
  const [chatOpen, setChatOpen] = useState(false);
  const [popup, setPopup] = useState<'guides' | 'share' | 'support' | 'credits' | null>(null);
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

  const factsBlock = (facts.length > 0 || description || credits || factsExtra) && (
    <div className="story-shell-facts">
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
      <span className="story-shell-dots" aria-hidden="true">{tierDots(version)}</span>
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
    </>
  );

  const back = embedded ? null : (
    <button
      type="button"
      className="story-shell-back"
      aria-label="Back to LGN Presents"
      data-label="LGN Presents"
      onClick={onBackToCampfire}
    >
      &lt;
    </button>
  );

  // Phones (Figma mobile "LGN PRESENTS—FEATURED" / "REFLECT"): one column in
  // the panel. The tier and "Share" across its top; the title and the tabs;
  // then Watch shows the still and the film's details, while Reflect and
  // Practice show the details first, then the section. The
  // buttons, then "How these guides are made" and "Need support?" across the
  // foot. Geme stays desktop-only while it is off.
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
          {/* The tabs stay under the title on every section (UX), so they
              don't move when you switch. */}
          {nav}
          {section === 'watch' ? (
            <>
              <div className="story-shell-right">
                {notice}
                {children}
              </div>
              {factsBlock}
            </>
          ) : (
            <>
              {factsBlock}
              <div className="story-shell-right">
                {notice}
                {children}
              </div>
            </>
          )}
          {leftFoot && <div className="story-shell-foot">{leftFoot}</div>}
          <div className="story-shell-labels story-shell-labels--foot lgn-label">
            {labelButton('guides', 'How these guides are made')}
            {labelButton('support', 'Need support?', ' story-shell-support')}
          </div>
        </div>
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

      {popups}

      {chatOpen && capsule && (
        // Keyed on the tuning version so an Apply in the dev panel starts a
        // fresh conversation with the new settings from the first word.
        <GemeChat key={gemeTuningVersion} capsule={capsule} onClose={() => setChatOpen(false)} tuning={gemeTuning} />
      )}
    </div>
  );
}

interface WatchFootProps {
  /** "Behind the film >": its page. Omit to leave the block out. */
  onOpenMaking?: () => void;
  /** "Meet the filmmaker >": the filmmaker's interview. Omit to leave the block out. */
  interviewUrl?: string | null;
}

/**
 * Watch's two short sections at the foot of the left column (Karson's mock,
 * 2026-12), each a caps label over a rule, a line of text and its button, so
 * the steps after the film aren't missed: "Behind the film" over "Beyond the
 * Screen" (the filmmaker's interview in LGN's YouTube series), each shown when
 * there is one. A monthly story and any other film both use this one.
 */
export function WatchFoot({ onOpenMaking, interviewUrl }: WatchFootProps) {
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

interface StoryFootProps {
  capsule: CapsuleDetail;
  section: StorySection;
  /** "Behind the film >": the story's Behind the film page. Omit to hide. */
  onOpenMaking?: () => void;
  onAddToStoryboard: () => void;
}

/**
 * The foot of the panel's left column. Reflect and Practice: "Add to the
 * storyboard". Watch: Behind the film and Beyond the Screen (WatchFoot).
 */
export function StoryFoot({ capsule, section, onOpenMaking, onAddToStoryboard }: StoryFootProps) {
  if (section !== 'watch') {
    return (
      <button type="button" className="lgn-btn" onClick={onAddToStoryboard}>
        Add to the storyboard
      </button>
    );
  }
  return <WatchFoot onOpenMaking={onOpenMaking} interviewUrl={capsule.spark_url} />;
}
