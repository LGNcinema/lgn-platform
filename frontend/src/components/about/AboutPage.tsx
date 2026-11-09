import { useEffect, useId, useState } from 'react';
import './AboutPage.css';
import { loadJson } from '../../prefetch';
import type { AboutContent, AboutPageKey, AboutSection, Person, PersonCategory } from '../../types';
import type { AboutSubView } from '../chrome/SiteHeader';
import { RichText } from '../RichText';
import { useClient } from '../../client';
import { Credits } from './Credits';

interface Props {
  sub: AboutSubView;
  onSelect: (sub: AboutSubView) => void;
  theme: 'light' | 'dark';
  /** Add the Credits page (TMDB's logo and notice): only while Beyond the Screen is on. */
  showCredits?: boolean;
  /** Render this content instead of fetching the published pages (the
   *  admin's preview of the working copy). */
  content?: AboutContent;
}

const MENU: { key: AboutSubView; label: string }[] = [
  { key: 'life-numbers', label: 'Life > Numbers' },
  { key: 'lgn-cinema', label: 'LGN Cinema' },
  { key: 'people', label: 'People' },
  { key: 'faqs', label: 'FAQs' },
];

const PEOPLE_GROUPS: { key: PersonCategory; label: string }[] = [
  { key: 'team', label: 'Team' },
  { key: 'board', label: 'Board of Directors' },
  { key: 'advisory', label: 'Advisory Council' },
];

export type AboutLoad = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; content: AboutContent };

/** The published About content (sections, people, the legal page), or the
 *  admin preview's working copy when it is passed in. */
export function useAboutContent(content?: AboutContent): AboutLoad {
  const [fetched, setFetched] = useState<AboutLoad>({ state: 'loading' });
  useEffect(() => {
    if (content) return;
    let alive = true;
    // Shared for the visit (see prefetch.ts): started as the site boots on an
    // About or legal page, and reused between them.
    void loadJson<AboutContent>('/api/about').then((data) => {
      if (alive) setFetched(data ? { state: 'ready', content: data } : { state: 'failed' });
    });
    return () => {
      alive = false;
    };
  }, [content]);
  return content ? { state: 'ready', content } : fetched;
}

/**
 * The About pages. Figma "ABOUT—LIFE > NUMBERS", "—LGN CINEMA", "—PEOPLE"
 * and "—FAQ's": the menu on the left (the current page marked
 * "> " and in black, the others grey), the text from the 660 line, and a
 * fixed photo -- on the right, or under the menu on People.
 *
 * The text is edited in the admin's About pages (sections and people), so
 * it is fetched; the layout, menu and photos are fixed.
 */
export function AboutPage({ sub, onSelect, theme, showCredits = false, content }: Props) {
  const load = useAboutContent(content);
  const mobile = useClient() === 'mobile';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [sub]);

  const sections = (page: AboutPageKey): AboutSection[] =>
    load.state === 'ready' ? load.content.sections.filter((s) => s.page === page) : [];
  const people = load.state === 'ready' ? load.content.people : [];

  // Phones (Figma mobile "ABOUT—LGN Cinema"): no side menu or photos.
  // "< previous" and "next >" in grey at the top left and right, the page's
  // name in black on its own line under them, and "< previous" / "next >"
  // again at the foot. Together they step through the four pages.
  // Credits (TMDB's logo and notice) is one more page, only while Beyond the Screen is on.
  const menu = showCredits ? [...MENU, { key: 'credits' as const, label: 'Credits' }] : MENU;
  const at = menu.findIndex((m) => m.key === sub);
  const prev = menu[at - 1];
  const next = menu[at + 1];
  const step = (item: (typeof menu)[number] | undefined, dir: 'prev' | 'next') =>
    item ? (
      <button type="button" className={`about-step about-step--${dir}`} onClick={() => onSelect(item.key)}>
        {dir === 'prev' ? `< ${item.label}` : `${item.label} >`}
      </button>
    ) : null;

  return (
    <div className={`about about--${sub}`}>
      {mobile && (
        <>
          <nav className="about-steps about-steps--top" aria-label="About">
            {step(prev, 'prev')}
            {step(next, 'next')}
          </nav>
          <p className="about-step-current" aria-current="page">
            {menu[at]?.label}
          </p>
        </>
      )}
      {!mobile && (
        <nav className="about-menu" aria-label="About">
          {menu.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className={`about-menu-link${sub === key ? ' is-current' : ''}`}
              aria-current={sub === key ? 'page' : undefined}
              onClick={() => onSelect(key)}
            >
              {sub === key && <span aria-hidden="true">&gt; </span>}
              {label}
            </button>
          ))}
          {sub === 'people' && <img className="about-photo about-photo--menu" src="/images/about-people.jpg" alt="" />}
        </nav>
      )}

      <div className="about-main">
        {load.state === 'failed' && <p className="about-note">This page couldn’t load. Please try again in a moment.</p>}

        {sub === 'life-numbers' && (
          <>
            <h1 className="about-wordmark">
              <img
                src={theme === 'dark' ? '/images/lgn-logo-registered-white.svg' : '/images/lgn-logo-registered.svg'}
                alt="Life > Numbers"
              />
            </h1>
            <Sections items={sections('life-numbers')} />
            <button type="button" className="lgn-btn about-cta" onClick={() => onSelect('lgn-cinema')}>
              Explore LGN Cinema
            </button>
          </>
        )}

        {sub === 'lgn-cinema' && (
          <>
            <h1 className="visually-hidden">LGN Cinema</h1>
            <Sections items={sections('lgn-cinema')} />
          </>
        )}

        {sub === 'people' && (
          <>
            <h1 className="visually-hidden">People</h1>
            {PEOPLE_GROUPS.map(({ key, label }) => {
              const group = people.filter((p) => p.category === key);
              if (group.length === 0) return null;
              return (
                <section key={key} className="about-people">
                  <h2 className="about-people-heading">{label}</h2>
                  {group.map((person) => (
                    <PersonRow key={person.id} person={person} />
                  ))}
                </section>
              );
            })}
          </>
        )}

        {sub === 'faqs' && (
          <>
            <h1 className="visually-hidden">FAQs</h1>
            <Faqs items={sections('faqs')} />
            {sections('credits').map((s) => (
              <section key={s.id} className="about-credits">
                {s.heading && <h2 className="about-credits-heading">{s.heading}</h2>}
                <RichText text={s.body} className="about-body" />
              </section>
            ))}
          </>
        )}

        {sub === 'credits' && showCredits && <Credits />}
      </div>

      {mobile ? (
        <nav className="about-steps about-steps--foot" aria-label="More about LGN">
          {step(prev, 'prev')}
          {step(next, 'next')}
        </nav>
      ) : (
        <>
          {sub === 'life-numbers' && <img className="about-photo about-photo--tall" src="/images/about-life-numbers.jpg" alt="" />}
          {sub === 'lgn-cinema' && <img className="about-photo about-photo--wide" src="/images/about-lgn-cinema.jpg" alt="" />}
        </>
      )}
    </div>
  );
}

function Sections({ items }: { items: AboutSection[] }) {
  return (
    <>
      {items.map((s) => (
        <section key={s.id} className="about-section">
          {s.heading && <h2 className="about-heading">{s.heading}</h2>}
          <RichText text={s.body} className="about-body" />
        </section>
      ))}
    </>
  );
}

/** A name and role on the left; the bio and "A film that moved him: ..." on
 *  the right; a rule above each. */
function PersonRow({ person }: { person: Person }) {
  const film = person.film_title?.trim();
  return (
    <article className="about-person">
      <div className="about-person-id">
        <h3 className="about-person-name">{person.name}</h3>
        {person.role && <p className="about-person-role">{person.role}</p>}
      </div>
      <div className="about-person-text">
        <RichText text={person.bio} className="about-body" />
        {film && (
          <p className="about-person-film">
            {person.film_lead?.trim() || 'A film that moved them'}:{' '}
            {person.film_url ? (
              <a className="rich-link" href={person.film_url} target="_blank" rel="noopener noreferrer">
                {film}
              </a>
            ) : (
              <span className="rich-link">{film}</span>
            )}
            {person.film_year && ` (${person.film_year})`}
          </p>
        )}
      </div>
    </article>
  );
}

/** Questions as ruled rows, all closed to start; one open at a time. A
 *  question without an answer yet is shown but can't open. */
export function Faqs({ items }: { items: AboutSection[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const ids = useId();
  return (
    <div className="about-faqs">
      {items.map((s) => {
        const answer = s.body?.trim();
        const isOpen = open === s.id && Boolean(answer);
        return (
          <section key={s.id} className={`about-faq${isOpen ? ' is-open' : ''}`}>
            <h2 className="about-faq-q">
              <button
                type="button"
                className="about-faq-toggle"
                aria-expanded={isOpen}
                aria-controls={`${ids}-${s.id}`}
                disabled={!answer}
                onClick={() => setOpen(isOpen ? null : s.id)}
              >
                <span>{s.heading}</span>
                <span className="about-faq-caret" aria-hidden="true">{isOpen ? 'v' : '>'}</span>
              </button>
            </h2>
            <div id={`${ids}-${s.id}`} hidden={!isOpen}>
              {isOpen && <RichText text={answer} className="about-body about-faq-a" />}
            </div>
          </section>
        );
      })}
    </div>
  );
}
