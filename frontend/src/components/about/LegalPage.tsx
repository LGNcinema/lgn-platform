import { useEffect } from 'react';
import './AboutPage.css';
import type { AboutContent } from '../../types';
import { RichText } from '../RichText';
import { Faqs, useAboutContent } from './AboutPage';

/** "November 28, 2026" from a naive-UTC timestamp. */
function formatUpdated(value: string): string {
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Privacy, Terms & Accessibility (`?view=legal`), a page of its own reached
 * from the footer, like For Filmmakers. Figma "PRIVACY, TERMS,
 * ACCESSIBILITY": the title, contact and small print on the left with a
 * photo; the intro and Privacy / Terms / Accessibility as dropdowns from the
 * 660 line. Its text is edited (draft, preview, publish) with the About
 * pages' in the admin; "Last updated" is set by a publish that changes it.
 */
export function LegalPage({ content }: { content?: AboutContent }) {
  const load = useAboutContent(content);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const sections = (page: 'legal' | 'legal-contact' | 'legal-note') =>
    load.state === 'ready' ? load.content.sections.filter((s) => s.page === page) : [];
  const legal = sections('legal');
  const updated = load.state === 'ready' ? load.content.legal_updated_at : null;

  return (
    <div className="about about--legal">
      <aside className="about-legal-side">
        <h1 className="about-legal-title">
          Privacy, Terms
          <br />& Accessibility
        </h1>
        {sections('legal-contact').map((s) => (
          <RichText key={s.id} text={s.body} className="about-body about-legal-contact" />
        ))}
        {sections('legal-note').map((s) => (
          <RichText key={s.id} text={s.body} className="about-body about-legal-note" />
        ))}
        {updated && <p className="about-legal-note">Last updated {formatUpdated(updated)}.</p>}
        <img className="about-photo about-photo--legal" src="/images/legal.jpg" alt="" />
      </aside>
      <div className="about-main">
        {load.state === 'failed' && <p className="about-note">This page couldn’t load. Please try again in a moment.</p>}
        {legal
          .filter((s) => !s.heading?.trim())
          .map((s) => (
            <RichText key={s.id} text={s.body} className="about-body about-legal-intro" />
          ))}
        <Faqs items={legal.filter((s) => s.heading?.trim())} />
      </div>
    </div>
  );
}
