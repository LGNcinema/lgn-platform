import { useState, type ReactNode } from 'react';
import './StoryDialogs.css';
import { LgnDialog } from '../LgnDialog';
import { API_URL } from '../../api';
import { copyToClipboard } from './clipboard';
import { parseCredits } from '../../filmInfo';
import { RichBlocks, RichInline } from '../RichText';
import { useGuideTexts } from './guide';

interface DialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * "Share this film". Figma popup 5: "Send this guide to someone." and four
 * boxed buttons. "More" opens the device's own share sheet where there is one.
 */
export function ShareDialog({ open, onClose, title }: DialogProps & { title: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const url = window.location.href;
  const text = `${title}, with a guide for reflection and practice on LGN Cinema`;
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const texts = useGuideTexts();

  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Share this film">
      <div className="story-dialog-body">
        <p>
          <RichInline text={texts?.popup_share} />
        </p>
        <div className="story-dialog-buttons">
          <button
            type="button"
            className="lgn-btn"
            onClick={async () => setCopied((await copyToClipboard(url)) ? 'ok' : 'failed')}
          >
            {copied === 'ok' ? 'Link copied' : 'Copy link'}
          </button>
          <a className="lgn-btn" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}:\n${url}`)}`}>
            Email
          </a>
          <a className="lgn-btn" href={`sms:?&body=${encodeURIComponent(`${text}: ${url}`)}`}>
            Message
          </a>
          {canShare && (
            <button type="button" className="lgn-btn" onClick={() => void navigator.share({ title, text, url }).catch(() => {})}>
              More
            </button>
          )}
        </div>
        {copied === 'failed' && <p className="story-dialog-note">Couldn’t copy automatically. The link is: {url}</p>}
      </div>
    </LgnDialog>
  );
}

/** "Need support?" Figma popup 4; its text is admin Site pages > Popups. */
export function SupportDialog({ open, onClose }: DialogProps) {
  const texts = useGuideTexts();
  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Need support?">
      <div className="story-dialog-body">
        <RichBlocks text={texts?.popup_support} />
      </div>
    </LgnDialog>
  );
}

/** "Cast and crew". Figma popup 11: roles on the left, names on the right,
 *  from the story's credits ("Role: Name, Name" a line; a blank line between
 *  groups). */
export function CastCrewDialog({ open, onClose, title, credits }: DialogProps & { title: string; credits: string }) {
  return (
    <LgnDialog
      open={open}
      onClose={onClose}
      className="story-dialog story-dialog--credits"
      label={
        <>
          {title}
          <br />
          Cast and crew
        </>
      }
    >
      <CreditsList credits={credits} className="story-dialog-body" />
    </LgnDialog>
  );
}

/** "+ Film info" on phones' Reflect and Practice (UX, 2026-12): the Cast and
 *  crew popup with the film's date and logline (`children`) above the list. */
export function FilmInfoDialog({
  open,
  onClose,
  title,
  label,
  credits,
  children,
}: DialogProps & { title: string; label: string; credits?: string; children: ReactNode }) {
  return (
    <LgnDialog
      open={open}
      onClose={onClose}
      className="story-dialog story-dialog--credits"
      label={
        <>
          {title}
          <br />
          {label}
        </>
      }
    >
      <div className="story-dialog-body film-info">
        {children}
        {credits && <CreditsList credits={credits} />}
      </div>
    </LgnDialog>
  );
}

/** The cast and crew in ruled groups, each role beside its names. */
function CreditsList({ credits, className = '' }: { credits: string; className?: string }) {
  return (
    <div className={`credits-grid ${className}`}>
      {parseCredits(credits).map((group, gi) => (
        <div key={gi} className="credits-group">
          {group.map((row, ri) => (
            <div key={ri} className="credits-row">
              <span className="credits-role">{row.role}</span>
              <span className="credits-names">
                {row.names.map((n, ni) => (
                  <span key={ni}>{n}</span>
                ))}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Formats a local date/time as an iCalendar UTC stamp: 20270114T190000Z. */
function icsStamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');



/**
 * "Add intention to calendar". Figma popup 10: "When will you do it?", a day
 * and time, then Apple / Outlook (an .ics file) or Google (its event form).
 * The event: "Self practice: <film>"; its note the practice, its examples as
 * a bulleted list (HTML for Google and Outlook, "•" lines for plain-text
 * calendars), and a link to the film's page (Watch). Nothing is sent to LGN.
 */
export function CalendarDialog({
  open,
  onClose,
  title,
  storyId,
  circle,
  steps,
  filmLink,
}: DialogProps & { title: string; storyId?: number; /** Where the film is, when it isn't a story. */ filmLink?: string; circle: string; steps: string[] }) {
  const [when, setWhen] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T19:00`;
  });
  const start = new Date(when);
  const valid = !Number.isNaN(start.getTime());
  const end = valid ? new Date(start.getTime() + 30 * 60 * 1000) : start;
  const eventTitle = `${circle} practice: ${title}`;
  // The film's page opens on Watch; no `section`, so no "&sect" for Google's
  // HTML to read as "§".
  const link = filmLink ?? `${window.location.origin}/?view=capsule&story=${storyId}`;
  const [instruction = '', ...examples] = steps.map((s) => s.trim()).filter(Boolean);
  const exampleLines = examples.map((e) => e.replace(/^for example[,:]?\s*/i, ''));
  const linkLead = 'The film on LGN Cinema:';
  const html = [
    `<p>${escapeHtml(instruction)}</p>`,
    exampleLines.length ? `<p>For example:</p><ul>${exampleLines.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : '',
    `<p>${linkLead} <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
  ].join('');

  // Apple / Outlook: an .ics from the API (a real URL, which phones hand to
  // their calendar; a file built here never opened on iOS).
  const icsUrl = `${API_URL}/api/calendar/practice.ics?${new URLSearchParams([
    ['title', eventTitle],
    ['start', valid ? icsStamp(start) : ''],
    ['end', valid ? icsStamp(end) : ''],
    ['story', String(storyId)],
    ['instruction', instruction],
    ...exampleLines.map((e) => ['example', e]),
  ]).toString()}`;

  const google = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: eventTitle,
    details: html,
    dates: valid ? `${icsStamp(start)}/${icsStamp(end)}` : '',
  }).toString()}`;

  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Add intention to calendar">
      <div className="story-dialog-body">
        <label className="story-dialog-prompt" htmlFor="practice-when">
          When will you do it?
        </label>
        <input
          id="practice-when"
          className="lgn-field lgn-field--quiet story-dialog-when"
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
        <div className="story-dialog-buttons">
          <a className={`lgn-btn${valid ? '' : ' is-disabled'}`} href={icsUrl}>
            Apple / Outlook
          </a>
          <a className={`lgn-btn${valid ? '' : ' is-disabled'}`} href={google} target="_blank" rel="noopener noreferrer">
            Google
          </a>
        </div>
      </div>
    </LgnDialog>
  );
}

/**
 * "Go further" -- World practices' one button (Karson, 2026-12), in place of
 * the links side by side: each of the Universal guide's World links
 * (`world_links`, "Label | url" lines, admin Site pages > Universal guide) as
 * "Volunteer near you >", opening in a new tab, then a note that
 * the sites are independent of LGN (admin Site pages > Popups).
 */
export function GoFurtherDialog({ open, onClose, links }: DialogProps & { links: { label: string; url: string }[] }) {
  const texts = useGuideTexts();
  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Go further">
      <div className="story-dialog-body go-further">
        <ul className="go-further-links">
          {links.map((link) => (
            <li key={link.url}>
              <a className="lgn-btn" href={link.url} target="_blank" rel="noopener noreferrer">
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="go-further-note">
          <RichInline text={texts?.popup_go_further_note} />
        </p>
      </div>
    </LgnDialog>
  );
}
