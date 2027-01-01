/**
 * Every feature flag (backend app/features.py), as the admin sees them. One instance lives in AdminApp, so
 * the Feature flags page, the sidebar and the pages that mention a flag all agree.
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '../adminClient';
import { errorMessage } from '../panels/formState';

export interface Flag {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
  /** "admin": set in the admin. "default": the server's own setting applies. */
  source: 'admin' | 'default';
  /** The server's setting: what applies until the flag is set here. */
  default: boolean;
}

export interface Flags {
  list: Flag[] | null;
  /** A flag's current value, or null until the flags have loaded. */
  on: (key: string) => boolean | null;
  /** The flag being saved, if any. */
  busy: string | null;
  error: string | null;
  /** true / false sets the flag; null goes back to the server's setting. */
  set: (key: string, enabled: boolean | null) => Promise<void>;
}

export function useFlags(signedIn: boolean): Flags {
  const [list, setList] = useState<Flag[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    adminFetch<Flag[]>('/api/admin/flags')
      .then((flags) => live && setList(flags))
      .catch((err) => live && setError(errorMessage(err)));
    return () => {
      live = false;
    };
  }, [signedIn]);

  const set = useCallback(async (key: string, enabled: boolean | null) => {
    setBusy(key);
    setError(null);
    try {
      const saved = await adminFetch<Flag>(`/api/admin/flags/${key}`, { method: 'PUT', body: { enabled } });
      setList((prev) => prev?.map((f) => (f.key === key ? saved : f)) ?? null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const on = useCallback((key: string) => list?.find((f) => f.key === key)?.enabled ?? null, [list]);

  return { list, on, busy, error, set };
}
