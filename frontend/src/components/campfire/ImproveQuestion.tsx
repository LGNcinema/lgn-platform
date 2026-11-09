import { useState, type FormEvent } from 'react';
import '../forms/forms.css';
import './ImproveQuestion.css';
import { API_URL } from '../../api';
import type { Dimension, GuideVersion } from '../../types';
import { LgnDialog } from '../LgnDialog';

type Section = 'reflect' | 'practice';

/** Each form's wording and reasons (Karson, 2026-12): a reflection's
 *  question, or a practice. No "Spoilers": people use guides after watching. */
const FORMS = {
  reflect: {
    noun: 'question',
    reasons: [
      { key: 'generic', label: 'Too generic' },
      { key: 'confusing', label: 'Confusing' },
      { key: 'leading', label: 'Too leading' },
      { key: 'insensitive', label: 'Insensitive' },
      { key: 'inaccurate', label: 'Inaccurate' },
    ],
  },
  practice: {
    noun: 'practice',
    reasons: [
      { key: 'generic', label: 'Too generic' },
      { key: 'hard', label: 'Hard to do' },
      { key: 'leading', label: 'Too leading' },
      { key: 'insensitive', label: 'Insensitive' },
      { key: 'unsafe', label: 'Unsafe' },
    ],
  },
} as const;
type Reason = (typeof FORMS)[Section]['reasons'][number]['key'];

interface Props {
  /** A monthly story... */
  capsuleId?: number;
  /** ...or any other film, by its TMDB id (with its title as shown). */
  tmdbId?: number;
  filmTitle?: string;
  section: Section;
  dimension: Dimension;
  version: GuideVersion;
  /** The question as shown (Practice: the instruction and its examples). */
  question: string;
}

type Send = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

/**
 * "Improve this question." under a reflection's questions, "Improve this
 * practice." under a practice, and its popup: what feels off (one or more),
 * a better question or practice and a name to credit, both optional. Goes to
 * the admin's Feedback; the visitor's own reflection is never part of it.
 */
export function ImproveQuestion(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="improve-question-link" onClick={() => setOpen(true)}>
        Improve this {FORMS[props.section].noun}.
      </button>
      {open && <ImproveQuestionDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function ImproveQuestionDialog({ capsuleId, tmdbId, filmTitle, section, dimension, version, question, onClose }: Props & { onClose: () => void }) {
  const form = FORMS[section];
  const [reasons, setReasons] = useState<Reason[]>([]);
  const [send, setSend] = useState<Send>({ kind: 'idle' });

  // A fresh choice clears the "choose something" note.
  const clearError = () => setSend((s) => (s.kind === 'error' ? { kind: 'idle' } : s));
  const toggle = (key: Reason) => {
    setReasons((r) => (r.includes(key) ? r.filter((k) => k !== key) : [...r, key]));
    clearError();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const suggestion = String(data.get('suggestion') ?? '').trim();
    if (!reasons.length && !suggestion) {
      setSend({ kind: 'error', message: `Choose what feels off, or suggest a better ${form.noun}.` });
      return;
    }
    setSend({ kind: 'sending' });
    try {
      const res = await fetch(`${API_URL}/api/submissions/question-feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capsule_id: capsuleId ?? null,
          tmdb_id: tmdbId ?? null,
          film_title: filmTitle ?? null,
          section,
          dimension,
          version,
          question,
          reasons,
          suggestion: suggestion || null,
          credit_name: String(data.get('credit_name') ?? '').trim() || null,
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
    <LgnDialog open onClose={onClose} className="story-dialog improve-dialog" label={`Improve this ${form.noun}`}>
      {send.kind === 'sent' ? (
        <div className="story-dialog-body">
          <p role="status">Thank you. Our team reads every suggestion.</p>
        </div>
      ) : (
        <form className="story-dialog-body improve-form" onSubmit={(e) => void submit(e)} noValidate>
          <fieldset className="improve-fieldset">
            <legend className="improve-prompt">
              This {form.noun} feels… <span className="improve-hint">(Choose one or multiple)</span>
            </legend>
            <div className="form-chips">
              {form.reasons.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className={`lgn-chip${reasons.includes(r.key) ? ' is-on' : ''}`}
                  aria-pressed={reasons.includes(r.key)}
                  onClick={() => toggle(r.key)}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="improve-prompt improve-better" htmlFor="improve-suggestion">
            Suggest a better {form.noun}
          </label>
          <textarea
            id="improve-suggestion"
            name="suggestion"
            className="lgn-field lgn-field--quiet improve-suggestion"
            placeholder={`Your ${form.noun} (optional)`}
            rows={3}
            maxLength={2000}
            onChange={clearError}
          />
          <input
            name="credit_name"
            className="lgn-field lgn-field--quiet improve-credit"
            placeholder="Name to credit if we use it (optional)"
            aria-label="Name to credit if we use it (optional)"
            autoComplete="name"
            maxLength={200}
          />
          <p className="form-hint improve-note">Suggestions go to our team. We only keep your name if you’d like credit.</p>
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
