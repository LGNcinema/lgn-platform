import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import './SiteGate.css';
import { API_URL } from '../../api';

type Gate = { state: 'checking' } | { state: 'open' } | { state: 'locked'; launch: Date };

/** "Sunday, January 10" in Anaheim's time, wherever the visitor is. */
function launchDay(launch: Date): string {
  return launch.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' });
}

/**
 * The pre-launch password gate (backend: app/site_gate.py). Until the public
 * launch the API serves the site only to visitors holding the site pass, an
 * HttpOnly cookie, so this asks whether the visitor has it before the site
 * mounts: nothing shows while it asks, the site once they're in, and
 * otherwise the Life > Numbers wordmark, the launch date and a password
 * field. After launch the API reports the site open and this renders the
 * site straight away.
 *
 * Retire after launch with the backend gate (see site_gate.py).
 */
export function SiteGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>({ state: 'checking' });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/site-access`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { locked: boolean; public_launch: string }) => {
        if (!cancelled) setGate(data.locked ? { state: 'locked', launch: new Date(data.public_launch) } : { state: 'open' });
      })
      // Can't ask: show the site. The API still refuses what it must, and
      // the site's own error state says so.
      .catch(() => !cancelled && setGate({ state: 'open' }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (gate.state === 'checking') return null;
  if (gate.state === 'open') return <>{children}</>;

  const unlock = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password') ?? '');
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/site-access`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) setGate({ state: 'open' });
      else setError(res.status === 401 ? 'That password isn’t right. Please try again.' : 'Something went wrong. Please try again.');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="site-gate">
      <h1 className="site-gate-logo">
        <img src="/images/lgn-logo-registered.svg" alt="Life is Greater than Numbers" />
      </h1>
      <p className="site-gate-message">LGN Cinema opens to everyone on {launchDay(gate.launch)}.</p>
      <p className="site-gate-note">Until then, enter the password to look around.</p>
      <form className="site-gate-form" onSubmit={(e) => void unlock(e)}>
        <input
          className="lgn-field site-gate-field"
          type="password"
          name="password"
          placeholder="Password"
          aria-label="Password"
          autoComplete="current-password"
          required
          onChange={() => setError(null)}
        />
        <button type="submit" className="lgn-btn site-gate-btn" disabled={sending} aria-busy={sending || undefined}>
          Enter
        </button>
      </form>
      <p className="site-gate-error" role="alert">
        {error}
      </p>
      <p className="site-gate-legal">Life is Greater than Numbers is a 501(c)(3) nonprofit organization. EIN: 33-2376438</p>
      <p className="site-gate-legal">
        Contact: <a className="rich-link" href="mailto:info@lgncinema.org">info@lgncinema.org</a>
      </p>
    </main>
  );
}
