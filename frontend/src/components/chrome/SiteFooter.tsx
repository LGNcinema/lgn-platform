import { useState } from 'react';
import './SiteFooter.css';
import { GiveDialog, NewsletterDialog } from './FooterDialogs';
import type { AboutSubView, SiteView } from './SiteHeader';

interface Props {
  theme: 'light' | 'dark';
  onNavigate: (view: SiteView) => void;
  /** Opens one of the About pages (FAQs is one of them). */
  onOpenAbout: (sub: AboutSubView) => void;
}

const CONTACT_EMAIL = 'info@lgncinema.org';

/**
 * Global footer. Figma "FOOTER V3": a 1px rule across the page, then three
 * columns on the 40 / 660 / 1280 lines -- links; contact and address; a
 * "Newsletter" and "Give" buttons (Givebutter's forms in popups) -- and a
 * bottom row of the wordmark, the EIN and the copyright.
 *
 * Where it deliberately does NOT follow the frame: the frame spells the
 * social link "Youtube"; the brand is "YouTube".
 */
export function SiteFooter({ theme, onNavigate, onOpenAbout }: Props) {
  const [dialog, setDialog] = useState<'newsletter' | 'give' | null>(null);

  const link = (label: string, onClick: () => void) => (
    <li>
      <button type="button" className="lgn-link" onClick={onClick}>
        {label}
      </button>
    </li>
  );

  return (
    <footer className="lgn-footer">
      <NewsletterDialog open={dialog === 'newsletter'} onClose={() => setDialog(null)} />
      <GiveDialog open={dialog === 'give'} onClose={() => setDialog(null)} />
      <div className="footer-grid">
        <nav className="footer-col col-nav" aria-label="Footer">
          <ul className="footer-list">
            {link('About', () => onOpenAbout('life-numbers'))}
            {link('Invest', () => onNavigate('invest'))}
            {link('For filmmakers', () => onNavigate('for-filmmakers'))}
            {link('FAQs', () => onOpenAbout('faqs'))}
          </ul>
          <ul className="footer-list footer-list--gap">
            {link('A witness through time', () => onNavigate('timeline'))}
            <li>
              <a className="lgn-link" href="https://www.youtube.com/@lgncinema" target="_blank" rel="noopener noreferrer">
                YouTube
              </a>
            </li>
          </ul>
        </nav>

        <div className="footer-col col-contact">
          <p className="footer-text">
            <a className="lgn-link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
          <address className="footer-text">
            Life is Greater than Numbers
            <br />
            1950 W Corporate Way, STE 31556
            <br />
            Anaheim, CA 92801
          </address>
          <p className="footer-text">
            <button type="button" className="lgn-link" onClick={() => onNavigate('legal')}>
              Privacy, terms, accessibility
            </button>
          </p>
        </div>

        <div className="footer-col col-join">
          <button type="button" className="lgn-btn" aria-haspopup="dialog" onClick={() => setDialog('newsletter')}>
            Newsletter
          </button>
          <button type="button" className="lgn-btn" aria-haspopup="dialog" onClick={() => setDialog('give')}>
            Give
          </button>
        </div>

        {/* Every LGN logo leads home (UX). */}
        <button type="button" className="footer-logo" onClick={() => onNavigate('campfire')}>
          <img
            src={theme === 'dark' ? '/images/lgn-logo-registered-white.svg' : '/images/lgn-logo-registered.svg'}
            alt="Life is Greater than Numbers: home"
          />
        </button>
        <p className="footer-bottom">501(c)(3) EIN: 33-2376438</p>
        <p className="footer-bottom">&copy;{new Date().getFullYear()} Life is Greater than Numbers</p>
      </div>
    </footer>
  );
}
