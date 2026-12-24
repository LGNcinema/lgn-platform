import type { ReactNode } from 'react';

interface Props {
  /** What it scrolls down to. */
  target: string;
  className: string;
  /** Its name, where it shows only the arrow. */
  label?: string;
  children?: ReactNode;
}

/**
 * A downward arrow at the foot of the first screen, where what's below it
 * could be missed (UX, 2026-12): quiet grey text on phones' home page, down to
 * LGN Presents; a small box on desktop's Behind the film, down past the large
 * picture. It is part of the page, so it scrolls away with it; each page
 * places and styles it.
 */
export function ScrollCue({ target, className, label, children }: Props) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      onClick={() => {
        const section = document.querySelector(target);
        if (!section) return;
        window.scrollTo({
          top: section.getBoundingClientRect().top + window.scrollY - 40,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }}
    >
      {children}
      <span className="scroll-cue-arrow" aria-hidden="true">
        &gt;
      </span>
    </button>
  );
}
