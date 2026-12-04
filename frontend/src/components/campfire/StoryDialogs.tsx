import { useState } from 'react';
import './StoryDialogs.css';
import { LgnDialog } from '../LgnDialog';
import { API_URL } from '../../api';
import { copyToClipboard } from './clipboard';
import { parseCredits } from '../../filmInfo';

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

  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Share this film">
      <div className="story-dialog-body">
        <p>Send this guide to someone.</p>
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

/** "Need support?" Figma popup 4. */
export function SupportDialog({ open, onClose }: DialogProps) {
  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Need support?">
      <div className="story-dialog-body">
        <p>
          Films can bring up a lot, and sometimes more than we expected. If something here has stirred up feelings that
          are hard to carry, you don’t have to carry them alone.
        </p>
        <p>
          <strong>Talk to someone you trust.</strong> A friend, a family member, or a counselor is a good place to start.
        </p>
        <p>
          <strong>In the United States,</strong> you can call or text 988, or chat at{' '}
          <a className="rich-link" href="https://988lifeline.org" target="_blank" rel="noopener noreferrer">
            988lifeline.org
          </a>
          , to reach the 988 Suicide &amp; Crisis Lifeline. It’s free and open 24 hours a day.
        </p>
        <p>
          <strong>Outside the United States,</strong> find free, confidential support in your country at{' '}
          <a className="rich-link" href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">
            findahelpline.com
          </a>
          .
        </p>
        <p>
          <strong>If you or someone else is in immediate danger,</strong> call 911 or your local emergency number.
        </p>
        <p>LGN Cinema is a place for reflection. It isn’t a substitute for professional care.</p>
      </div>
    </LgnDialog>
  );
}

/** "Cast and crew". Figma popup 11: roles on the left, names on the right,
 *  from the story's credits ("Role: Name, Name" a line; a blank line between
 *  groups). */
export function CastCrewDialog({ open, onClose, title, credits }: DialogProps & { title: string; credits: string }) {
  const groups = parseCredits(credits);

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
      <div className="story-dialog-body credits-grid">
        {groups.map((group, gi) => (
          <div key={gi} className="credits-group">
            {group.map((row, ri) => (
              <div key={ri} className="credits-row">
                <span className="credits-role">{row.role}</span>
                <span className="credits-names">
                  {row.names
                    .split(',')
                    .map((n) => n.trim())
                    .filter(Boolean)
                    .map((n, ni) => (
                      <span key={ni}>{n}</span>
                    ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </LgnDialog>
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
}: DialogProps & { title: string; storyId: number; circle: string; steps: string[] }) {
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
  const link = `${window.location.origin}/?view=capsule&story=${storyId}`;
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

/** "Idealist" from https://www.idealist.org/en: the site's name, for the
 *  option's label. */
function siteName(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const name = host.split('.')[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return '';
  }
}

/**
 * "Go further" -- World practices' one button (Karson, 2026-12), in place of
 * the links side by side: each of the Universal guide's World links
 * (`world_links`, "Label | url" lines, admin Site pages > Universal guide) as
 * "Volunteer near you · Idealist >", opening in a new tab, then a note that
 * the sites are independent of LGN.
 */
export function GoFurtherDialog({ open, onClose, links }: DialogProps & { links: { label: string; url: string }[] }) {
  return (
    <LgnDialog open={open} onClose={onClose} className="story-dialog" label="Go further">
      <div className="story-dialog-body go-further">
        <ul className="go-further-links">
          {links.map((link) => {
            const site = siteName(link.url);
            return (
              <li key={link.url}>
                <a className="lgn-btn" href={link.url} target="_blank" rel="noopener noreferrer">
                  {site ? `${link.label} · ${site}` : link.label}
                </a>
              </li>
            );
          })}
        </ul>
        <p className="go-further-note">These links take you to independent sites LGN isn’t affiliated with.</p>
      </div>
    </LgnDialog>
  );
}
