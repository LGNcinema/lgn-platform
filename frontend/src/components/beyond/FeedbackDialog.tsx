import { useEffect, useState, type FormEvent } from 'react';
import './FeedbackDialog.css';
import { LgnDialog } from '../LgnDialog';
import { sendFilmFeedback } from './beyond';

/** "Report a problem" (a film's page) and "Can't find it?" (the search). */
type FeedbackMode = 'something_off' | 'not_found';

interface Props {
  open: boolean;
  onClose: () => void;
  mode: FeedbackMode;
  /** The film on screen (a report). */
  film?: { tmdb_id: number; title: string };
  /** For "can't find it": what they had typed in the search box. */
  typed?: string;
}

const COPY = {
  // One small window: one optional field and Send; no sign-in. LGN gets an email with the film, the page and
  // the reason if one was given, and the page stays as it is.
  something_off: {
    label: 'Report a problem',
    done: 'Thanks, we’ll take a look.',
  },
  not_found: {
    label: 'Can’t find it?',
    done: 'Thank you. We’ll look for it.',
  },
} satisfies Record<FeedbackMode, { label: string; done: string }>;

/**
 * The small form for what a visitor can tell LGN about a film. It posts to the admin inbox (and an email
 * to LGN): never to the AI, never shown to other visitors.
 */
export function FeedbackDialog({ open, onClose, mode, film, typed }: Props) {
  const copy = COPY[mode];
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [year, setYear] = useState('');
  const [email, setEmail] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  // A fresh form each time it opens.
  useEffect(() => {
    if (!open) return;
    setMessage('');
    setTitle(typed ?? '');
    setYear('');
    setEmail('');
    setTrap('');
    setState('idle');
    setError('');
  }, [open, mode, typed]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      await sendFilmFeedback({
        type: mode,
        tmdb_id: film?.tmdb_id,
        film_title: mode === 'not_found' ? title.trim() : film?.title,
        message: message.trim() || undefined,
        film_year_typed: mode === 'not_found' ? year.trim() || undefined : undefined,
        email: mode === 'not_found' ? email.trim() || undefined : undefined,
        website: trap,
      });
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t send. Please try again.');
      setState('error');
    }
  };

  return (
    <LgnDialog open={open} onClose={onClose} label={copy.label} className="feedback-dialog">
      {state === 'done' ? (
        <div className="feedback-body">
          <p role="status">{copy.done}</p>
          <button type="button" className="lgn-btn" onClick={onClose}>Close</button>
        </div>
      ) : (
        <form className="feedback-body" onSubmit={(e) => void submit(e)}>
          {mode === 'not_found' && (
            <>
              <p>Tell us which film you were looking for and we’ll look into adding it.</p>
              <div className="feedback-row">
                <label className="feedback-field">
                  <span className="lgn-label">Film title</span>
                  <input className="lgn-field" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={300} />
                </label>
                <label className="feedback-field feedback-field--year">
                  <span className="lgn-label">Year</span>
                  <input className="lgn-field" value={year} onChange={(e) => setYear(e.target.value)} maxLength={16} inputMode="numeric" />
                </label>
              </div>
            </>
          )}

          <label className="feedback-field">
            <span className="lgn-label">{mode === 'not_found' ? 'Anything else we should know?' : 'What’s wrong? (optional)'}</span>
            <textarea
              className="lgn-field lgn-field--quiet feedback-text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={mode === 'not_found' ? 'Optional' : undefined}
              maxLength={2000}
            />
          </label>

          {mode === 'not_found' && (
            <label className="feedback-field">
              <span className="lgn-label">Email, if you’d like a reply (optional)</span>
              <input className="lgn-field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} />
            </label>
          )}

          {/* Bot trap: real visitors never see or fill this. */}
          <div aria-hidden="true" className="feedback-trap">
            <input type="text" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
          </div>

          <div className="feedback-actions">
            <button type="submit" className="lgn-btn" disabled={state === 'sending'}>
              {state === 'sending' ? 'Sending…' : 'Send'}
            </button>
            {state === 'error' && <span className="feedback-error" role="alert">{error}</span>}
          </div>
        </form>
      )}
    </LgnDialog>
  );
}
