/** A guide version's dots ("●●●●" for Filmmaker), drawn the same everywhere
 *  they appear: the guide's labels, the popups and admin-written text. The
 *  look is .guide-dots (index.css); the version's name says it in words. */
export function GuideDots({ count }: { count: number }) {
  return (
    <span className="guide-dots" aria-hidden="true">
      {'●'.repeat(count)}
    </span>
  );
}
