import { useState, type FormEvent } from 'react';
import '../forms/forms.css';
import './ImproveQuestion.css';
import { API_URL } from '../../api';
import { LgnDialog } from '../LgnDialog';

type Section = 'filmmaker' | 'intention' | 'process';
type Send = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface Props {
  /** A monthly story... */
  capsuleId?: number;
  /** ...or any other film, by its TMDB id (with its title as shown). */
  tmdbId?: number;
  filmTitle?: string;
  section: Section;
  /** "Made this film? Claim its guide >": For filmmakers, this film chosen. */
  onClaimGuide?: () => void;
}

/**
 * "IMPROVE THIS SECTION" under each Behind the film section, and its popup
 * (Karson, 2026-12): something about who made the film, why or how, or a
 * correction; where they learned it (optional); an email to follow up
 * (required). Goes to the admin's Site pages > Feedback. Under the form,
 * "Made this film? Claim its guide >".
 */
export function ImproveSection(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="improve-section-link lgn-label" onClick={() => setOpen(true)}>
        Improve this section
      </button>
      {open && <ImproveSectionDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImproveSectionDialog({ capsuleId, tmdbId, filmTitle, section, onClaimGuide, onClose }: Props & { onClose: () => void }) {
  const [send, setSend] = useState<Send>({ kind: 'idle' });
  const clearError = () => setSend((s) => (s.kind === 'error' ? { kind: 'idle' } : s));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const message = String(data.get('message') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    if (!message) return setSend({ kind: 'error', message: 'Tell us what you know, or what isn’t right.' });
    if (!email) return setSend({ kind: 'error', message: 'Add your email, so we can follow up.' });
    if (!EMAIL.test(email)) return setSend({ kind: 'error', message: 'That email address doesn’t look right.' });
    setSend({ kind: 'sending' });
    try {
      const res = await fetch(`${API_URL}/api/submissions/section-feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capsule_id: capsuleId ?? null,
          tmdb_id: tmdbId ?? null,
          film_title: filmTitle ?? null,
          section,
          message,
          source: String(data.get('source') ?? '').trim() || null,
          email,
          website: String(data.get('website') ?? ''),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.detail === 'string' ? body.detail : 'That didn’t send. Please try again.');
      }
      setSend({ kind: 'sent' });
    } catch (err) {
      setSend({ kind: 'error', message: err instanceof Error ? err.message : 'That didn’t send. Please try again.' });
    }
  };

  return (
    <LgnDialog open onClose={onClose} className="story-dialog improve-dialog" label="Improve this section">
      {send.kind === 'sent' ? (
        <div className="story-dialog-body">
          <p role="status">Thank you. We’ll check what you shared before adding it.</p>
        </div>
      ) : (
        <form className="story-dialog-body improve-form" onSubmit={(e) => void submit(e)} noValidate>
          <label className="improve-prompt" htmlFor="improve-section-message">
            Know something about who made this film, why, or how? Or spot something that isn’t right? Tell us, and
            we’ll add it to Behind the film.
          </label>
          <textarea
            id="improve-section-message"
            name="message"
            className="lgn-field lgn-field--quiet improve-suggestion improve-message"
            placeholder="A detail, a story from the set, a correction…"
            rows={6}
            maxLength={3000}
            onChange={clearError}
          />
          <input
            name="source"
            className="lgn-field lgn-field--quiet improve-credit"
            placeholder="Where did you learn this? (optional)"
            aria-label="Where did you learn this? (optional)"
            autoComplete="off"
            maxLength={1000}
          />
          <input
            name="email"
            type="email"
            className="lgn-field lgn-field--quiet improve-credit"
            placeholder="Your email (required)"
            aria-label="Your email (required)"
            aria-required="true"
            autoComplete="email"
            maxLength={320}
            onChange={clearError}
          />
          <p className="form-hint improve-note">We’ll only use this to follow up about what you shared.</p>
          {/* Bot trap: hidden from people, filled in by bots. */}
          <div aria-hidden="true" className="form-trap">
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </div>
          {send.kind === 'error' && (
            <p className="form-error" role="alert">
              {send.message}
            </p>
          )}
          <button type="submit" className="lgn-btn improve-send" disabled={send.kind === 'sending'}>
            {send.kind === 'sending' ? 'Sending…' : 'Send feedback'}
          </button>
          {onClaimGuide && (
            <div className="improve-claim">
              <p>Made this film?</p>
              <button
                type="button"
                className="lgn-btn"
                onClick={() => {
                  onClose();
                  onClaimGuide();
                }}
              >
                Claim its guide
              </button>
            </div>
          )}
        </form>
      )}
    </LgnDialog>
  );
}
