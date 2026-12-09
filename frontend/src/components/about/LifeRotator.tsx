import { useEffect, useState } from 'react';
import './LifeRotator.css';

/**
 * "Life > ___" at the top of About > Life > Numbers (Karson, 2026-12): "Life
 * >" stays put and the word after it cycles. Seven SVG lockups on one
 * viewBox (6830 x 1241, `public/tenets/`), stacked, one shown at a time,
 * each a CSS mask over `currentColor` so it takes the text colour (dark
 * theme included).
 *
 * Accessibility, as delivered: never more than three changes a second
 * (WCAG 2.3.1), pause / play by clicking the words because it loops
 * (2.2.2, the button's title says which), the still
 * "Life > Money" for reduced motion, and one label for screen readers.
 */
const WORDS = ['money', 'data', 'tech', 'scores', 'age', 'odds', 'speed'] as const;
const INTERVAL_MS = 350;

export function LifeRotator() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const stopped = paused || reducedMotion;
  useEffect(() => {
    if (stopped) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % WORDS.length), INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [stopped]);

  const shown = reducedMotion ? 0 : index;
  const frames = (
    <span
      className="life-rotator-frames"
      role="img"
      aria-label="Life is greater than money, data, tech, scores, age, odds and speed."
    >
      {WORDS.map((word, i) => (
        <span
          key={word}
          aria-hidden="true"
          className="life-rotator-frame"
          style={{
            ['--frame' as string]: `url(/tenets/life-${word}.svg)`,
            visibility: i === shown ? 'visible' : 'hidden',
          }}
        />
      ))}
    </span>
  );
  if (reducedMotion) return <span className="life-rotator">{frames}</span>;
  // Clicking (or Enter / Space on) the words pauses and plays them.
  return (
    <button
      type="button"
      className="life-rotator life-rotator--toggle"
      title={paused ? 'Play' : 'Pause'}
      onClick={() => setPaused((p) => !p)}
    >
      {frames}
    </button>
  );
}
