import { createContext, useContext, useEffect, useState, type CSSProperties } from 'react';
import { API_URL } from '../../api';
import type { CapsulePhoto, PhotoCrop } from '../../types';
import './StoryPhoto.css';

/**
 * How a story photo's bytes are fetched. On the public site, null: the photo
 * is a plain <img> on its public URL. The admin preview provides a loader
 * that fetches with the admin token instead, because an unpublished story's
 * photos are not public.
 */
export const PhotoLoaderContext = createContext<((photo: CapsulePhoto) => Promise<Blob | null>) | null>(null);

interface Props {
  photo: CapsulePhoto;
  className?: string;
  alt?: string;
  /** Shown as placed in its frame in the admin (the photo's `crop`); not for
   *  the logo, which is shown whole. */
  framed?: boolean;
}

/** The picture's place in its frame (see PhotoCrop): object-position puts
 *  x / y across what spills over, and scaling about that same point zooms
 *  in -- the same sums as PhotoCropper's preview. */
function framedStyle(crop: PhotoCrop | null | undefined): CSSProperties | undefined {
  if (!crop) return undefined;
  const at = `${crop.x * 100}% ${crop.y * 100}%`;
  return { objectPosition: at, transformOrigin: at, transform: crop.zoom > 1 ? `scale(${crop.zoom})` : undefined };
}

/**
 * A picture filling its frame (the class gives the frame its size and
 * shape), placed and zoomed as the admin chose. Only a zoomed one needs a
 * frame around it to clip the zoom; otherwise it is the plain <img>, so a
 * picture left as uploaded renders exactly as before.
 */
export function FramedImg({
  className,
  src,
  crop,
  alt = '',
  onError,
}: {
  className: string;
  src: string;
  crop?: PhotoCrop | null;
  alt?: string;
  onError?: () => void;
}) {
  if (!crop || crop.zoom <= 1) {
    const at = crop && (crop.x !== 0.5 || crop.y !== 0.5) ? { objectPosition: `${crop.x * 100}% ${crop.y * 100}%` } : undefined;
    return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" style={at} onError={onError} />;
  }
  return (
    <span className={`framed-img ${className}`}>
      <img src={src} alt={alt} loading="lazy" decoding="async" style={framedStyle(crop)} onError={onError} />
    </span>
  );
}

export function StoryPhoto({ photo, className, alt, framed }: Props) {
  const loader = useContext(PhotoLoaderContext);
  const [src, setSrc] = useState<string | null>(loader ? null : `${API_URL}${photo.url}`);

  useEffect(() => {
    if (!loader) {
      setSrc(`${API_URL}${photo.url}`);
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    loader(photo)
      .then((blob) => {
        if (!blob || cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [loader, photo]);

  if (src && framed) return <FramedImg className={className ?? ''} src={src} crop={photo.crop} alt={alt ?? photo.caption ?? ''} />;
  return src ? (
    <img className={className} src={src} alt={alt ?? photo.caption ?? ''} loading="lazy" decoding="async" />
  ) : (
    <span className={className} aria-hidden="true" />
  );
}
