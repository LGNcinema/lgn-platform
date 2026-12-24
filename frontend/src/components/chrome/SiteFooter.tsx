import { useState } from 'react';
import './SiteFooter.css';
import { useClient } from '../../client';
import { GiveDialog } from './GiveDialog';
import { NewsletterForm } from './NewsletterForm';
import type { AboutSubView, SiteView } from './SiteHeader';

interface Props {
  theme: 'light' | 'dark';
  onNavigate: (view: SiteView) => void;
  /** Opens one of the About pages (FAQs is one of them). */
  onOpenAbout: (sub: AboutSubView) => void;
}

const CONTACT_EMAIL = 'info@lgncinema.org';
const LEGAL_LABEL = 'Privacy, terms, accessibility';

/**
 * Global footer (UX's mock, 2026-12): a 1px rule across the page, then three
 * columns on the 40 / 660 / 1280 lines -- links and "Give to LGN" (the giving
 * form in a popup); contact and address; the newsletter form -- and a bottom
 * row of the wordmark, the EIN and the copyright. On phones the links and the
 * address sit side by side, and the legal link joins the links.
 *
 * Where it deliberately does NOT follow the mocks: they spell the social link
 * "Youtube" (the brand is "YouTube"), and desktop's leaves out "A witness
 * through time", which nothing else on the site links to.
 */
export function SiteFooter({ theme, onNavigate, onOpenAbout }: Props) {
  const [giving, setGiving] = useState(false);
  const mobile = useClient() === 'mobile';
  const openLegal = () => onNavigate('legal');

  const link = (label: string, onClick: () => void) => (
    <li>
      <button type="button" className="lgn-link" onClick={onClick}>
        {label}
      </button>
    </li>
  );

  return (
    <footer className="lgn-footer">
      <GiveDialog open={giving} onClose={() => setGiving(false)} />
      <div className="footer-grid">
        <div className="footer-col col-nav">
          <nav aria-label="Footer">
            <ul className="footer-list">
              {link('About', () => onOpenAbout('life-numbers'))}
              {link('Invest', () => onNavigate('invest'))}
              {link('For filmmakers', () => onNavigate('for-filmmakers'))}
              {link('FAQs', () => onOpenAbout('faqs'))}
              <li>
                <a className="lgn-link" href="https://www.youtube.com/@lgncinema" target="_blank" rel="noopener noreferrer">
                  YouTube
                </a>
              </li>
              {link('A witness through time', () => onNavigate('timeline'))}
              {mobile && link(LEGAL_LABEL, openLegal)}
            </ul>
          </nav>
          <button type="button" className="lgn-btn footer-give" aria-haspopup="dialog" onClick={() => setGiving(true)}>
            Give to LGN
          </button>
        </div>

        <div className="footer-col col-contact">
          <p className="footer-text">
            <a className="lgn-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
          {/* Phones run the last two lines together (no <br>). */}
          <address className="footer-text">
            Life is Greater than Numbers, Inc.
            <br />
            1950 W Corporate Way, STE 31556 {!mobile && <br />}
            Anaheim, CA 92801
          </address>
          {!mobile && (
            <p className="footer-text">
              <button type="button" className="lgn-link" onClick={openLegal}>
                {LEGAL_LABEL}
              </button>
            </p>
          )}
        </div>

        <div className="footer-col col-newsletter">
          <NewsletterForm onOpenLegal={openLegal} />
        </div>

        {/* Every LGN logo leads home (UX). */}
        <button type="button" className="footer-logo" onClick={() => onNavigate('campfire')}>
          <img
            src={theme === 'dark' ? '/images/lgn-logo-registered-white.svg' : '/images/lgn-logo-registered.svg'}
            alt="Life is Greater than Numbers: home"
          />
        </button>
        <p className="footer-bottom">501(c)(3) EIN: 33-2376438</p>
        <p className="footer-bottom">&copy;{new Date().getFullYear()} Life is Greater than Numbers, Inc.</p>
      </div>
    </footer>
  );
}
