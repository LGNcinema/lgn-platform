import { useSyncExternalStore } from 'react';

/**
 * Which layout the visitor gets: the phone layout (Figma "LGN Web" mobile,
 * 402-wide frames) or the desktop one. Decided by the window's width, not the
 * device: rotating a phone, or narrowing a desktop window, switches live, and
 * there is no user-agent sniffing to go wrong (iPadOS reports itself as a
 * Mac). Tablets, at 768 and up, get desktop.
 *
 * `?client=mobile` / `?client=desktop` forces one, for review on a desktop
 * browser. It rides along in the URL like ?theme= (the URL sync leaves it).
 *
 * The answer is mirrored onto <html data-client="...">, which is what every
 * mobile style keys on ([data-client='mobile'] ...), so CSS and components
 * can never disagree.
 */
export type Client = 'mobile' | 'desktop';

export const MOBILE_MAX_WIDTH = 767;
const query = typeof window !== 'undefined' ? window.matchMedia(`(max-width: ${MOBILE_MAX_WIDTH}px)`) : null;

function forced(): Client | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('client');
  return value === 'mobile' || value === 'desktop' ? value : null;
}

export function currentClient(): Client {
  return forced() ?? (query?.matches ? 'mobile' : 'desktop');
}

const listeners = new Set<() => void>();
let client: Client = currentClient();

function update() {
  const next = currentClient();
  document.documentElement.dataset.client = next;
  if (next === client) return;
  client = next;
  listeners.forEach((l) => l());
}

/** Set <html data-client> before the first render, and keep it current.
 *  Call once, from main.tsx. */
export function startClientDetection() {
  update();
  query?.addEventListener('change', update);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useClient(): Client {
  return useSyncExternalStore(subscribe, () => client);
}

/** Switch the forced client (the dev toggle). null goes back to the width. */
export function forceClient(value: Client | null) {
  const params = new URLSearchParams(window.location.search);
  if (value) params.set('client', value);
  else params.delete('client');
  const search = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
  update();
}
