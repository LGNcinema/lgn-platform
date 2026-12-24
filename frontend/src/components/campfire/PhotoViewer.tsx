import { useEffect } from 'react';
import './PhotoViewer.css';
import type { CapsulePhoto } from '../../types';
import { LgnDialog } from '../LgnDialog';
import { useSwipe } from '../../mobile/useSwipe';
import { StoryPhoto } from './StoryPhoto';

/**
 * Behind the film's photos, large, in a popup: the whole picture (the page
 * shows it cut to its frame), with "< Previous" and "Next >", the arrow keys
 * or a swipe to go through them. `index` is the photo open, or null.
 */
export function PhotoViewer({
  photos,
  index,
  onIndex,
}: {
  photos: CapsulePhoto[];
  index: number | null;
  onIndex: (index: number | null) => void;
}) {
  const open = index !== null && index < photos.length;
  const previous = open && index > 0 ? () => onIndex(index - 1) : undefined;
  const next = open && index < photos.length - 1 ? () => onIndex(index + 1) : undefined;
  const swipe = useSwipe(previous, next);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') previous?.();
      if (e.key === 'ArrowRight') next?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <LgnDialog
      open={open}
      onClose={() => onIndex(null)}
      className="photo-viewer"
      label={open ? `Photo ${index + 1} of ${photos.length}` : 'Photo'}
    >
      <div className="photo-viewer-body" {...swipe}>
        {open && <StoryPhoto key={photos[index].id} photo={photos[index]} className="photo-viewer-photo" />}
        {photos.length > 1 && (
          <nav className="photo-viewer-nav" aria-label="Photos">
            <button type="button" className="lgn-link" disabled={!previous} onClick={previous}>
              &lt; Previous
            </button>
            <button type="button" className="lgn-link" disabled={!next} onClick={next}>
              Next &gt;
            </button>
          </nav>
        )}
      </div>
    </LgnDialog>
  );
}
