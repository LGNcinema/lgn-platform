import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { LoadedPhoto } from './campfire';

interface Props {
  photo: LoadedPhoto;
  /** Where the frame sits over the photo's spare width / height, 0..1. */
  position: { x: number; y: number };
  onChange: (position: { x: number; y: number }) => void;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * The author's photo in the Storyboard's frame (the reader's, 600 x 285),
 * filling it as it will on the board. Drag it, or use the arrow keys, to
 * choose what shows (Karson, 2026-12: check and adjust the crop before
 * posting). The same position crops the photo on submit (cropPhoto), so
 * what's shown here is what's posted.
 */
export function PhotoCropper({ photo, position, onChange }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);

  // How far the photo overflows the frame, in screen px, on each axis.
  const overflow = () => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    const scale = Math.max(box.width / photo.width, box.height / photo.height);
    return { x: photo.width * scale - box.width, y: photo.height * scale - box.height };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: position };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const o = overflow();
    // Dragging the photo right shows more of its left: the frame moves left.
    onChange({
      x: o.x > 0 ? clamp(d.from.x - (e.clientX - d.x) / o.x) : d.from.x,
      y: o.y > 0 ? clamp(d.from.y - (e.clientY - d.y) / o.y) : d.from.y,
    });
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = 0.05;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    onChange({ x: clamp(position.x + move[0]), y: clamp(position.y + move[1]) });
  };

  return (
    <div className="photo-crop">
      <div
        ref={frame}
        className="photo-crop-frame"
        role="img"
        tabIndex={0}
        aria-label="Your photo as it will show. Drag it, or use the arrow keys, to choose what shows."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <img
          src={photo.src}
          alt=""
          draggable={false}
          style={{ objectPosition: `${position.x * 100}% ${position.y * 100}%` }}
        />
      </div>
      <p className="photo-crop-hint lgn-label">Drag the photo to choose what shows</p>
    </div>
  );
}
