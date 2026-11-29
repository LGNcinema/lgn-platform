import { useState, type FormEvent } from 'react';
import '../forms/forms.css';
import './ImproveQuestion.css';
import { API_URL } from '../../api';
import { LgnDialog } from '../LgnDialog';

type Section = 'filmmaker' | 'intention' | 'process';
type Send = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

/**
 * "IMPROVE THIS SECTION" under each Behind the film section, and its popup
 * (Figma "IMPROVE THIS SECTION"): what could be more accurate, and an email if
 * the visitor would like a reply. Goes to the admin's Site pages > Feedback.
 */
export function ImproveSection({ capsuleId, section }: { capsuleId: number; section: Section }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="improve-section-link lgn-label" onClick={() => setOpen(true)}>
        Improve this section
      </button>
      {open && <ImproveSectionDialog capsuleId={capsuleId} section={section} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImproveSectionDialog({ capsuleId, section, onClose }: { capsuleId: number; section: Section; onClose: () => void }) {
  const [send, setSend] = useState<Send>({ kind: 'idle' });
  const clearError = () => setSend((s) => (s.kind === 'error' ? { kind: 'idle' } : s));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const message = String(data.get('message') ?? '').trim();
    if (!message) {
      setSend({ kind: 'error', message: 'Tell us what we could improve.' });
      return;
    }
    setSend({ kind: 'sending' });
    try {
      const res = await fetch(`${API_URL}/api/submissions/section-feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capsule_id: capsuleId,
          section,
          message,
          email: String(data.get('email') ?? '').trim() || null,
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
          <p role="status">Thank you. We read every note, and it helps us keep each film’s page accurate.</p>
        </div>
      ) : (
        <form className="story-dialog-body improve-form" onSubmit={(e) => void submit(e)} noValidate>
          <label className="improve-prompt" htmlFor="improve-section-message">
            Let us know how we can improve the accuracy of this film’s details and information, as shown on this page.
          </label>
          <textarea
            id="improve-section-message"
            name="message"
            className="lgn-field lgn-field--quiet improve-suggestion improve-message"
            placeholder="Inaccurate information, a question that doesn’t fit..."
            rows={6}
            maxLength={3000}
            onChange={clearError}
          />
          <input
            name="email"
            type="email"
            className="lgn-field lgn-field--quiet improve-credit"
            placeholder="Your email, if you’d like a reply (optional)"
            aria-label="Your email, if you’d like a reply (optional)"
            autoComplete="email"
            maxLength={320}
            onChange={clearError}
          />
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
        </form>
      )}
    </LgnDialog>
  );
}
