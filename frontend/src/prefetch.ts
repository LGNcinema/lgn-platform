/**
 * The site's admin-editable text, fetched once per visit and shared: the
 * shared texts (/api/guide), the About and legal pages (/api/about) and the
 * Witness quotes (/api/witness). `prefetchForPage` starts the requests the
 * opening page needs as the site boots, before React has drawn anything, so
 * the text is usually there by the time the page asks for it. A failed request
 * is forgotten, so the next page that needs it tries again.
 */
import { API_URL } from './api';

const cache = new Map<string, Promise<unknown>>();

export function loadJson<T>(path: string): Promise<T | null> {
  let pending = cache.get(path) as Promise<T | null> | undefined;
  if (!pending) {
    pending = fetch(`${API_URL}${path}`)
      .then((res) => (res.ok ? (res.json() as Promise<T>) : null))
      .catch(() => null)
      .then((value) => {
        if (value === null) cache.delete(path);
        return value;
      });
    cache.set(path, pending);
  }
  return pending;
}

/** Start what the page in this URL will need (the public site only). */
export function prefetchForPage(location: Location): void {
  if (location.pathname.startsWith('/admin')) return;
  const view = new URLSearchParams(location.search).get('view') ?? 'campfire';
  // The shared texts: story Reflect / Practice, Behind the film, For
  // filmmakers, the Witness intro and Invest.
  if (['capsule', 'for-filmmakers', 'timeline', 'invest'].includes(view)) void loadJson('/api/guide');
  if (view === 'about' || view === 'legal') void loadJson('/api/about');
  if (view === 'timeline') void loadJson('/api/witness');
}
