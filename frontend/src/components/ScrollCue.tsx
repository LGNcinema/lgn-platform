/**
 * A small box with a downward arrow at the foot of the first screen, where
 * what's below it could be missed (UX, 2026-12): on the home page, down to
 * LGN Presents; on desktop's Behind the film, down past the large picture. It
 * is part of the page, so it scrolls away with it; each page places it.
 */
export function ScrollCue({ label, target, className }: { label: string; target: string; className: string }) {
  return (
    <button
      type="button"
      className={`lgn-arrow lgn-arrow--down ${className}`}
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
      <span aria-hidden="true">&gt;</span>
    </button>
  );
}
