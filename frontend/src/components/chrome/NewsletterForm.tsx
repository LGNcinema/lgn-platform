import { useState, type FormEvent } from 'react';
import { API_URL } from '../../api';

type Status = 'idle' | 'sending' | 'done';

/**
 * The footer's newsletter signup (UX's mock, 2026-12). It goes through our API
 * to Givebutter's contacts (backend app/givebutter.py), which feed the donor
 * records and the monthly email. Once sent, the fields are emptied and the
 * thank-you takes the button's place (Karson, 2027-01) until the page is
 * refreshed or someone types in the form again.
 */
export function NewsletterForm({ onOpenLegal }: { onOpenLegal: () => void }) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [hint, setHint] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (status === 'sending') return;
    if (!first.trim() || !last.trim()) return setHint('Add your first and last name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setHint('Add your email address.');
    setHint(null);
    setStatus('sending');
    try {
      const res = await fetch(`${API_URL}/api/submissions/newsletter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ first_name: first, last_name: last, email }),
      });
      if (!res.ok) throw new Error();
      setStatus('done');
      setFirst('');
      setLast('');
      setEmail('');
    } catch {
      setStatus('idle');
      setHint('We couldn’t sign you up just now. Please try again later.');
    }
  };

  const field = (label: string, value: string, set: (v: string) => void, type: string, autoComplete: string) => (
    <input
      className="lgn-field lgn-field--quiet"
      type={type}
      placeholder={label}
      aria-label={label}
      aria-required="true"
      autoComplete={autoComplete}
      maxLength={type === 'email' ? 254 : 60}
      value={value}
      onChange={(e) => {
        set(e.target.value);
        setHint(null);
        if (status === 'done') setStatus('idle');
      }}
    />
  );

  return (
    <div className="newsletter">
      <p>Newsletter</p>
      <form noValidate onSubmit={onSubmit}>
        <div className="newsletter-names">
          {field('First name', first, setFirst, 'text', 'given-name')}
          {field('Last name', last, setLast, 'text', 'family-name')}
        </div>
        {field('Email address', email, setEmail, 'email', 'email')}
        <div className="newsletter-submit">
          {status !== 'done' && (
            <button type="submit" className="lgn-btn" disabled={status === 'sending'}>
              Sign up
            </button>
          )}
          <p role="status">{status === 'done' && <>Thank you. You&rsquo;re signed up.</>}</p>
        </div>
        <p className="newsletter-hint" role="alert">
          {hint}
        </p>
        <p className="newsletter-small">
          By signing up, you agree to receive emails from Life is Greater than Numbers. You also agree to the{' '}
          <button type="button" onClick={onOpenLegal}>
            terms and privacy policy
          </button>
          .
        </p>
      </form>
    </div>
  );
}
