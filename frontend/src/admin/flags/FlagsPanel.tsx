/**
 * Feature flags: every switch that turns a feature on or off for visitors, one card each, as the server
 * lists them (app/features.py). A flag follows the server's setting until it is set here; "Use the server's
 * setting" goes back to it. A new flag on the server appears here with no change to this page.
 */
import { Alert, PanelHead, Section } from '../panels/Fields';
import type { Flags } from './useFlags';
import './flags.css';

export function FlagsPanel({ flags }: { flags: Flags }) {
  const { list, busy, error, set } = flags;
  return (
    <div className="apnl">
      <PanelHead
        title="Feature flags"
        description="Turn features on or off for visitors, at once and with no deploy. Preview and the live site each keep their own. The admin works the same either way."
      />
      {error && <Alert>{error}</Alert>}
      {!list && !error && <p className="admin-muted">Loading…</p>}
      {list?.map((flag) => (
        <Section key={flag.key} title={flag.label}>
          <div className="flag-row">
            <span className="flag-state" role="status">
              <span className={`flag-dot${flag.enabled ? ' is-on' : ''}`} aria-hidden="true" />
              {flag.enabled ? 'On' : 'Off'}
            </span>
            <button
              type="button"
              className={`apnl-btn${flag.enabled ? '' : ' apnl-btn--primary'}`}
              disabled={busy !== null}
              onClick={() => void set(flag.key, !flag.enabled)}
            >
              {busy === flag.key ? 'Saving…' : flag.enabled ? 'Turn off' : 'Turn on'}
            </button>
            {flag.source === 'admin' ? (
              <button type="button" className="apnl-btn apnl-btn--link" disabled={busy !== null} onClick={() => void set(flag.key, null)}>
                Use the server’s setting ({flag.default ? 'on' : 'off'})
              </button>
            ) : (
              <span className="admin-muted">Following the server’s setting</span>
            )}
          </div>
          <p className="flag-description">{flag.description}</p>
        </Section>
      ))}
    </div>
  );
}

/** The sidebar's line for the flags: which are on (what visitors can see), if any. */
export function flagsSummary(flags: Flags): string {
  if (!flags.list) return 'Turn features on or off';
  const on = flags.list.filter((f) => f.enabled).map((f) => f.label);
  return on.length === 0 ? 'Everything off' : `On: ${on.join(', ')}`;
}
