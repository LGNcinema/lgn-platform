import type { ReactNode } from 'react';
import './forms.css';

/**
 * A film search that isn't open yet (Karson, 2026-12: TMDB search waits on
 * Cooper's branch and TMDB's approval). It looks like the search field it
 * stands in for, but holds a note instead, wrapping onto more lines if it
 * needs them. Retire it, for the real search, when film search opens.
 */
export function SearchSoon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`lgn-field search-soon${className ? ` ${className}` : ''}`} role="note">
      {children}
    </div>
  );
}

