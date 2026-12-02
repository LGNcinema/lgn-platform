import { useRef, type TouchEvent } from 'react';

/**
 * A sideways touch swipe: left goes to the next item, right to the previous.
 * Spread the returned handlers on the swiped element. A short or mostly
 * vertical movement is ignored, so taps and page scrolling work as usual.
 * Pass undefined for a direction that has nowhere to go.
 *
 * Touch events rather than pointer events, and no `touch-action` on the
 * element: with pointer events the browser cancels a sideways drag as a
 * would-be scroll unless the element sets `touch-action: pan-y`, and with
 * that set, Chrome drops the click of the tap after a swipe -- so the card
 * wouldn't open. Touch events see the drag through to its end either way.
 */
export function useSwipe(onPrevious?: () => void, onNext?: () => void) {
  const from = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const t = e.touches[0];
      from.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const start = from.current;
      const t = e.changedTouches[0];
      from.current = null;
      if (!start || !t) return;
      const dx = t.clientX - start.x;
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(t.clientY - start.y)) return;
      const go = dx < 0 ? onNext : onPrevious;
      // After the gesture has finished, not inside it, so the card isn't
      // swapped out from under the touch that is still ending.
      if (go) window.setTimeout(go, 0);
    },
    onTouchCancel: () => {
      from.current = null;
    },
  };
}
