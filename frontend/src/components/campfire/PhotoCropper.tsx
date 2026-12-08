import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import './PhotoCropper.css';
import { PHOTO_FRAME, type LoadedPhoto, type PhotoCrop } from './campfire';

interface Props {
  photo: LoadedPhoto;
  crop: PhotoCrop;
  onChange: (crop: PhotoCrop) => void;
  /** The frame's shape, width / height: the Storyboard's when left out; a
   *  story's pictures in the admin pass their place's on the page. */
  ratio?: number;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** How far the author may zoom in, past the photo filling the frame. */
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(1, z));

/**
 * The author's photo in the Storyboard's frame (the reader's, 600 x 285),
 * filling it as it will on the board. Drag it, or use the arrow keys, to
 * choose what shows, and zoom in with the slider or - / + (Karson, 2026-12:
 * check and adjust the crop before posting). The same crop is cut on submit
 * (cropPhoto), so what's shown here is what's posted. The admin uses it too,
 * to place a story's pictures in their frames (kept as the photo's `crop`,
 * the file left whole).
 */
export function PhotoCropper({ photo, crop, onChange, ratio }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: PhotoCrop } | null>(null);

  // The photo's size as a share of the frame's (1 = the frame's width /
  // height): covering it, then zoomed.
  const frameRatio = ratio ?? PHOTO_FRAME.width / PHOTO_FRAME.height;
  const photoRatio = photo.width / photo.height;
  const w = Math.max(1, photoRatio / frameRatio) * crop.zoom;
  const h = Math.max(1, frameRatio / photoRatio) * crop.zoom;

  // How far the photo overflows the frame, in screen px, on each axis.
  const overflow = () => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: box.width * (w - 1), y: box.height * (h - 1) };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: crop };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const o = overflow();
    // Dragging the photo right shows more of its left: the frame moves left.
    onChange({
      ...crop,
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
    if (move) {
      e.preventDefault();
      onChange({ ...crop, x: clamp(crop.x + move[0]), y: clamp(crop.y + move[1]) });
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault();
      zoomTo(crop.zoom + (e.key === '-' ? -ZOOM_STEP : ZOOM_STEP));
    }
  };
  const zoomTo = (zoom: number) => onChange({ ...crop, zoom: clampZoom(zoom) });

  const imgStyle: CSSProperties = {
    width: `${w * 100}%`,
    height: `${h * 100}%`,
    left: `${(1 - w) * crop.x * 100}%`,
    top: `${(1 - h) * crop.y * 100}%`,
  };

  return (
    <div className="photo-crop">
      <div
        ref={frame}
        className="photo-crop-frame"
        style={ratio ? { aspectRatio: ratio } : undefined}
        role="img"
        tabIndex={0}
        aria-label="Your photo as it will show. Drag it, or use the arrow keys, to choose what shows; + and - zoom."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <img src={photo.src} alt="" draggable={false} style={imgStyle} />
      </div>
      <div className="photo-crop-bar">
        <p className="photo-crop-hint lgn-label">Drag the photo to choose what shows</p>
        <div className="photo-crop-zoom">
          <button
            type="button"
            className="photo-crop-zoom-btn"
            aria-label="Zoom out"
            disabled={crop.zoom <= 1}
            onClick={() => zoomTo(crop.zoom - ZOOM_STEP)}
          >
            −
          </button>
          <input
            type="range"
            className="photo-crop-slider"
            aria-label="Zoom"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            onChange={(e) => zoomTo(Number(e.target.value))}
          />
          <button
            type="button"
            className="photo-crop-zoom-btn"
            aria-label="Zoom in"
            disabled={crop.zoom >= MAX_ZOOM}
            onClick={() => zoomTo(crop.zoom + ZOOM_STEP)}
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}
