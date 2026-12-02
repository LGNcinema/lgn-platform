import type { CSSProperties, ReactNode } from 'react';
import './SlideRow.css';
import { useSwipe } from './useSwipe';

interface Props {
  /** The item on screen, 0-based. */
  page: number;
  count: number;
  onPage: (page: number) => void;
  /** Names the "< Previous" / "Next >" controls for screen readers. */
  label: string;
  /** Extra class for the row (the <ul>). */
  className?: string;
  /** One <li> per item. Give the off-page ones `inert`: they sit outside
   *  the screen, so they mustn't be tabbed to or read out. */
  children: ReactNode;
}

/**
 * Phones: one item at a time, the whole set in a row that slides to the
 * current one -- the motion of the home page's film carousel. A sideways
 * swipe moves it, as "< Previous" / "Next >" under it do: grey, black only
 * while pressed, and hidden where there's nowhere to go, like the About
 * pages' step links. Used by the
 * Storyboard (a month's posts) and Behind the film (the photos).
 */
export function SlideRow({ page, count, onPage, label, className, children }: Props) {
  const swipe = useSwipe(page > 0 ? () => onPage(page - 1) : undefined, page < count - 1 ? () => onPage(page + 1) : undefined);
  return (
    <>
      <ul className={`m-slides${className ? ` ${className}` : ''}`} style={{ '--page': page } as CSSProperties} {...swipe}>
        {children}
      </ul>
      {count > 1 && (
        <nav className="m-slides-pager" aria-label={label}>
          <button type="button" className="lgn-link" disabled={page === 0} onClick={() => onPage(page - 1)}>
            &lt; Previous
          </button>
          <button type="button" className="lgn-link" disabled={page >= count - 1} onClick={() => onPage(page + 1)}>
            Next &gt;
          </button>
        </nav>
      )}
    </>
  );
}
