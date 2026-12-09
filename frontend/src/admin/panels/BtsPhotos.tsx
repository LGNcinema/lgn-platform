/**
 * BtsPhotos -- photos for the story's behind-the-scenes page ("How this film
 * was made"): the gallery (up to nine; upload, caption, reorder, delete), or,
 * with `kind` 'hero' / 'logo', the page's one large picture or its logo
 * (upload replaces, delete clears). 'poster' and 'teaser' are the story's
 * pictures on the home page (Details tab), and 'still' the picture on the
 * Watch tab's player (Watch tab), single in the same way.
 *
 * Each picture but the logo can be placed in its frame on the page ("Adjust"):
 * dragged and zoomed as on the Storyboard (PhotoCropper), kept as the
 * photo's `crop`; the file stays whole.
 *
 * Photos are shrunk in this browser before upload (longest side 3200px for
 * the large picture, 2000px otherwise; WebP, or JPEG where the browser can't
 * make WebP, or PNG for a logo so its transparency survives), so a phone
 * photo never travels at full size.
 */
import { useEffect, useRef, useState } from 'react';
import type { CapsuleDetail, CapsulePhoto, PhotoCrop } from '../../types';
import { PhotoCropper } from '../../components/campfire/PhotoCropper';
import { canvasToDataUrl, type LoadedPhoto } from '../../components/campfire/campfire';
import { API_URL, adminFetch, getToken } from '../adminClient';
import { Alert, Note, Section } from './Fields';
import type { PanelProps } from './Fields';

export type PhotoKind = 'bts' | 'hero' | 'logo' | 'poster' | 'teaser' | 'still';

/** The gallery is a 3 x 3 grid; the server holds it to this too. */
const MAX_GALLERY = 9;

/** A picked file as a data URL, at most `maxSide` on its longest side. */
async function shrink(file: File, maxSide: number, png: boolean): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('That photo could not be opened here. Try a JPG or PNG.');
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser could not prepare the photo.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return png ? canvas.toDataURL('image/png') : canvasToDataUrl(canvas, 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const CENTRED: PhotoCrop = { x: 0.5, y: 0.5, zoom: 1 };

/** The photo as an object URL, fetched with the admin token (drafts' photos
 *  aren't public). */
function useAdminPhotoSrc(id: number): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const token = getToken();
    fetch(`${API_URL}/api/admin/capsule-photos/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((res) => (res.ok ? res.blob() : null))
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
  }, [id]);
  return src;
}

/** The thumbnail: the logo whole; the others in their frame's shape, placed
 *  as on the page. */
function AdminPhoto({ src, ratio, crop }: { src: string | null; ratio?: number; crop?: PhotoCrop }) {
  const at = crop ? `${crop.x * 100}% ${crop.y * 100}%` : undefined;
  return (
    <span className={`apnl-bts-thumb${ratio ? '' : ' apnl-bts-thumb--contain'}`} style={ratio ? { height: 160 / ratio } : undefined}>
      {src ? (
        <img
          src={src}
          alt=""
          style={crop ? { objectPosition: at, transformOrigin: at, transform: crop.zoom > 1 ? `scale(${crop.zoom})` : undefined } : undefined}
        />
      ) : null}
    </span>
  );
}

/** The photo's size, for the cropper (it is shown filling its frame). */
function usePhotoSize(src: string | null, wanted: boolean): LoadedPhoto | null {
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  useEffect(() => {
    if (!src || !wanted) return;
    let cancelled = false;
    const img = new Image();
    img.src = src;
    img
      .decode()
      .then(() => {
        if (!cancelled) setPhoto({ src, width: img.naturalWidth, height: img.naturalHeight });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [src, wanted]);
  return photo;
}

function PhotoRow({
  photo,
  ratio,
  single,
  first,
  last,
  onMove,
  onChanged,
}: {
  photo: CapsulePhoto;
  /** Its frame's shape on the page (width / height); none for the logo. */
  ratio?: number;
  /** The large picture or the logo: no caption, nothing to reorder. */
  single: boolean;
  first: boolean;
  last: boolean;
  onMove: (dir: -1 | 1) => void;
  onChanged: () => void | Promise<void>;
}) {
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = caption !== (photo.caption ?? '');
  const src = useAdminPhotoSrc(photo.id);
  // "Adjust": the crop being chosen, or null while closed.
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const loaded = usePhotoSize(src, crop !== null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="apnl-bts-row">
      <AdminPhoto src={src} ratio={ratio} crop={photo.crop} />
      <div className="apnl-bts-fields">
        {!single && (
          <>
            <label className="admin-field-label" htmlFor={`bts-caption-${photo.id}`}>
              Caption (optional, read aloud to screen readers)
            </label>
            <input
              id={`bts-caption-${photo.id}`}
              className="apnl-input"
              value={caption}
              disabled={busy}
              onChange={(e) => setCaption(e.target.value)}
            />
          </>
        )}
        <div className="apnl-bts-actions">
          {!single && dirty && (
            <button
              type="button"
              className="apnl-btn apnl-btn--primary"
              disabled={busy}
              onClick={() => void run(() => adminFetch(`/api/admin/capsule-photos/${photo.id}`, { method: 'PATCH', body: { caption } }))}
            >
              Save caption
            </button>
          )}
          {!single && (
            <>
              <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy || first} onClick={() => onMove(-1)} aria-label="Move earlier">
                ↑
              </button>
              <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy || last} onClick={() => onMove(1)} aria-label="Move later">
                ↓
              </button>
            </>
          )}
          {ratio && crop === null && (
            <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={() => setCrop(photo.crop ?? CENTRED)}>
              Adjust
            </button>
          )}
          <button
            type="button"
            className="apnl-btn apnl-btn--ghost apnl-btn--danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Delete this photo permanently?')) {
                void run(() => adminFetch(`/api/admin/capsule-photos/${photo.id}`, { method: 'DELETE' }));
              }
            }}
          >
            Delete
          </button>
        </div>
        {crop !== null && ratio && (
          <div className="apnl-crop">
            {loaded ? <PhotoCropper photo={loaded} crop={crop} onChange={setCrop} ratio={ratio} /> : <Note>Loading the photo...</Note>}
            <div className="apnl-bts-actions">
              <button
                type="button"
                className="apnl-btn apnl-btn--primary"
                disabled={busy || !loaded}
                onClick={() =>
                  void run(async () => {
                    await adminFetch(`/api/admin/capsule-photos/${photo.id}`, { method: 'PATCH', body: { crop } });
                    setCrop(null);
                  })
                }
              >
                Save position
              </button>
              <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={() => setCrop(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </li>
  );
}

/** Each kind's place on the page, and how it is uploaded. */
const KINDS: Record<PhotoKind, { title: string; note: string; maxSide: number; png: boolean; ratio?: number }> = {
  hero: {
    title: 'Large picture',
    note: 'Across the top of the page, under "< [film]". A wide still (16:9) works best.',
    maxSide: 3200,
    png: false,
    ratio: 1841 / 1060,
  },
  logo: {
    title: 'Distributor / production company logo',
    note: 'Under the copyright line. A PNG with a transparent background works best.',
    maxSide: 1200,
    png: true,
  },
  poster: {
    title: 'Poster',
    note: 'The picture on this story\u2019s card on the home page, in place of the video\u2019s frame. A wide image (16:9) works best; leave empty to keep the frame. Uploads and deletions save straight away.',
    maxSide: 2000,
    png: false,
    ratio: 595 / 335,
  },
  teaser: {
    title: 'Teaser picture',
    note: 'On the card before the story goes live. A wide image (16:9) works best. Uploads and deletions save straight away.',
    maxSide: 2000,
    png: false,
    ratio: 595 / 335,
  },
  still: {
    title: 'Video still',
    note: 'The picture on the player on the Watch tab, before it\u2019s pressed, in place of the video\u2019s own frame (the Thumbnail URL above). Also on the home page card when there\u2019s no poster. A wide image (16:9) works best; leave empty to keep the video\u2019s frame. Uploads and deletions save straight away.',
    maxSide: 3200,
    png: false,
    ratio: 16 / 9,
  },
  bts: {
    title: 'Gallery',
    note: `Up to ${MAX_GALLERY} photos, three to a row, in this order.`,
    maxSide: 2000,
    png: false,
    ratio: 599 / 337,
  },
};

function photosOf(capsule: CapsuleDetail, kind: PhotoKind): CapsulePhoto[] {
  if (kind === 'hero') return capsule.bts_hero ? [capsule.bts_hero] : [];
  if (kind === 'logo') return capsule.bts_logo ? [capsule.bts_logo] : [];
  if (kind === 'poster') return capsule.poster ? [capsule.poster] : [];
  if (kind === 'teaser') return capsule.teaser_image ? [capsule.teaser_image] : [];
  if (kind === 'still') return capsule.still ? [capsule.still] : [];
  return capsule.bts_photos ?? [];
}

interface Props extends PanelProps {
  kind: PhotoKind;
  /** Inside another section (Details > Before release): a label, not a card. */
  bare?: boolean;
}

export function BtsPhotos({ capsule, onSaved, kind, bare }: Props) {
  const spec = KINDS[kind];
  const single = kind !== 'bts';
  const photos = photosOf(capsule, kind);
  const room = single ? 1 : MAX_GALLERY - photos.length;
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const list = Array.from(files).slice(0, Math.max(room, 0));
    if (files.length > list.length) setError(`The gallery holds ${MAX_GALLERY} photos, so only the first ${list.length} were added.`);
    setUploading(list.length);
    try {
      for (const file of list) {
        const image = await shrink(file, spec.maxSide, spec.png);
        await adminFetch(`/api/admin/capsules/${capsule.id}/photos`, { method: 'POST', body: { image, kind } });
        setUploading((n) => n - 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'A photo could not be uploaded.');
    } finally {
      setUploading(0);
      if (fileRef.current) fileRef.current.value = '';
      await onSaved();
    }
  };

  // Swap positions with the neighbour (positions are renumbered 1..n first, so
  // equal or missing ones from older rows sort out too).
  const move = async (index: number, dir: -1 | 1) => {
    const order = photos.map((p) => p.id);
    const other = index + dir;
    [order[index], order[other]] = [order[other], order[index]];
    setError(null);
    try {
      await Promise.all(
        order.map((id, i) => adminFetch(`/api/admin/capsule-photos/${id}`, { method: 'PATCH', body: { position: i + 1 } })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The new order could not be saved.');
    }
    await onSaved();
  };

  const addLabel = single ? (photos.length ? 'Replace' : '+ Upload') : '+ Add photos';

  const body = (
    <>
      <Note>{spec.note}</Note>
      {photos.length > 0 && (
        <ol className="apnl-bts-list">
          {photos.map((photo, i) => (
            <PhotoRow
              key={photo.id}
              photo={photo}
              ratio={spec.ratio}
              single={single}
              first={i === 0}
              last={i === photos.length - 1}
              onMove={(dir) => void move(i, dir)}
              onChanged={onSaved}
            />
          ))}
        </ol>
      )}
      <div className="apnl-savebar">
        <button type="button" className="apnl-btn" disabled={uploading > 0 || room <= 0} onClick={() => fileRef.current?.click()}>
          {uploading > 0 ? `Uploading ${uploading}...` : room <= 0 ? `Gallery full (${MAX_GALLERY})` : addLabel}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple={!single}
          hidden
          onChange={(e) => void upload(e.target.files)}
        />
      </div>
      {error && <Alert>{error}</Alert>}
    </>
  );

  return bare ? (
    <div className="apnl-subsection">
      <p className="admin-field-label">{spec.title}</p>
      {body}
    </div>
  ) : (
    <Section title={spec.title}>{body}</Section>
  );
}
