/**
 * Shared pieces for the Campfire -- the collection of stories that used to be
 * called "capsules". Each story is one monthly capsule (Lightpoles is Story
 * No. 1); the backend still calls them capsules, so the API types keep that
 * name and only the UI speaks of stories.
 */
import { API_URL } from '../../api';
import type { Dimension, PhotoCrop } from '../../types';

export type { Dimension };

/** Sections of a story page. `making` is reached from "More on making this
 *  film", not from the section nav, so it is absent from STORY_NAV_SECTIONS. */
export type StorySection = 'watch' | 'reflect' | 'practice' | 'making';

export const STORY_NAV_SECTIONS: { key: StorySection; label: string }[] = [
  { key: 'watch', label: 'Watch' },
  { key: 'reflect', label: 'Reflect' },
  { key: 'practice', label: 'Practice' },
];

export const VALID_STORY_SECTIONS = ['watch', 'reflect', 'practice', 'making'] as const;

/** Reflect and Practice are each organised in three widening circles. */

export const DIMENSIONS: { key: Dimension; label: string }[] = [
  { key: 'self', label: 'Self' },
  { key: 'neighbor', label: 'Neighbor' },
  { key: 'world', label: 'World' },
];

/**
 * Sort a story's reflections or practices into Self / Neighbor / World.
 *
 * Items the admin has tagged with a dimension go under it. Untagged items --
 * everything written before the dimensions existed -- fill the empty ones in
 * their CMS order, so Lightpoles' "Return / Respond / Join" practices land on
 * Self / Neighbor / World without anyone re-entering them. Anything left over
 * joins the last dimension rather than disappearing.
 */
export function byDimension<T extends { dimension?: Dimension | null }>(items: T[]): Record<Dimension, T[]> {
  const out: Record<Dimension, T[]> = { self: [], neighbor: [], world: [] };
  const untagged: T[] = [];
  for (const item of items) {
    if (item.dimension && item.dimension in out) out[item.dimension].push(item);
    else untagged.push(item);
  }
  for (const { key } of DIMENSIONS) {
    if (out[key].length === 0 && untagged.length > 0) out[key].push(untagged.shift() as T);
  }
  if (untagged.length) out.world.push(...untagged);
  return out;
}

const MONTH_NAMES = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

/** "2026-07" -> "JULY 2026". Tolerates "2026-07-01". Unparseable input is
 *  returned as-is rather than rendered as "UNDEFINED NaN". */
export function formatStoryMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return month;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** Stories in chronological order -- `month` is 'YYYY-MM', so a string sort is
 *  a date sort. Story No. 1 is the oldest. */
export function storiesInOrder<T extends { month: string }>(stories: T[]): T[] {
  return [...stories].sort((a, b) => a.month.localeCompare(b.month));
}

/** The next `count` months after `month`, as 'YYYY-MM' -- used for the hub's
 *  "Coming Soon" placeholders. The public API only returns published stories,
 *  so upcoming ones are placeholders derived here, not real data. */
export function monthsAfter(month: string, count: number): string[] {
  let [y, m] = month.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    out.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return out;
}

/** 'YYYY-MM' for a date, in the visitor's local time. */
function monthOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Months to label the hub's "Coming Soon" placeholders with.
 *
 * Counts forward from the latest published story -- but never from before the
 * current month. Without that floor, a campfire whose newest story is a few
 * months old advertises months that are already over: Lightpoles (2026-07)
 * seen in late September offered "Coming Soon: August 2026". The current month
 * itself is allowed, since a story scheduled for later this month is exactly
 * what "coming soon" means.
 *
 * These are still guesses about the schedule -- the public API hides
 * unpublished stories -- so they can drift from what is actually planned.
 */
export function comingSoonMonths(latestMonth: string, count: number, now: Date = new Date()): string[] {
  if (count <= 0) return [];
  const [afterLatest] = monthsAfter(latestMonth, 1);
  const current = monthOf(now);
  // 'YYYY-MM' compares correctly as a string.
  const start = afterLatest > current ? afterLatest : current;
  return [start, ...monthsAfter(start, count - 1)];
}

// ------------------------------------------------------------------ storyboard

export type StoryStatus = 'pending' | 'approved' | 'declined';

export interface StoryboardStory {
  id: number;
  content: string;
  /** The film of a story about a film that isn't LGN's (see fetchOtherFilmStories). */
  film_title?: string | null;
  film_year?: string | null;
  /** Null when the author left their name blank. */
  author_name: string | null;
  author_location: string | null;
  /** Path to the author's photo (relative to the API), or null. */
  photo_url: string | null;
  created_at: string | null;
  dimension?: Dimension | null;
  engagement?: Engagement | null;
  /** Other films the author tagged. */
  extra_films?: { title: string; year?: string | null; capsule_id?: number | null }[];
}

/** Approved stories, oldest first. The page shows them once the visitor has
 *  shared a story of their own. */
export interface StoryboardResponse {
  capsule_id: number;
  month: string;
  stories: StoryboardStory[];
}

export async function fetchStoryboard(capsuleId: number): Promise<StoryboardResponse> {
  const res = await fetch(`${API_URL}/api/capsules/${capsuleId}/storyboard`);
  if (!res.ok) throw new Error(`Could not load the storyboard (${res.status}).`);
  return res.json();
}

/** Approved stories about films that aren't LGN's, oldest first. */
/** Approved stories about one Go Beyond film (its TMDB id), oldest first: its page's Storyboard. */
export async function fetchFilmStories(tmdbId: number): Promise<StoryboardStory[]> {
  const res = await fetch(`${API_URL}/api/storyboard/films/${tmdbId}`);
  if (!res.ok) throw new Error(`Could not load the storyboard (${res.status}).`);
  return ((await res.json()) as { stories: StoryboardStory[] }).stories;
}

export async function fetchOtherFilmStories(): Promise<StoryboardStory[]> {
  const res = await fetch(`${API_URL}/api/storyboard/other-films`);
  if (!res.ok) throw new Error(`Could not load the storyboard (${res.status}).`);
  return ((await res.json()) as { stories: StoryboardStory[] }).stories;
}

/** An API-relative photo path made absolute for <img src>. */
export const storyPhotoSrc = (path: string) => `${API_URL}${path}`;

export interface StorySubmission {
  /** The story's film: one of LGN's (capsule_id), or any other by title (and its TMDB id, when it was
   *  found with the film search). */
  capsule_id?: number;
  film_title?: string;
  film_year?: string;
  tmdb_id?: number;
  content: string;
  author_name?: string;
  author_location?: string;
  /** Optional, only so LGN can ask about edits; never shown publicly. */
  /** Only seen by LGN. */
  author_last_name?: string;
  /** "Share without my name": shown as "A neighbor", without name or city. */
  anonymous?: boolean;
  author_email?: string;
  /** "Email me when each month's film arrives": the server adds the email to Givebutter. */
  monthly_email?: boolean;
  /** Always true: the form is only offered after the visitor agrees to the
   *  storyboard terms, and the API rejects anything else. */
  consent_to_share: true;
  /** The cropped JPEG data URL (see cropPhoto), or omitted. */
  photo?: string;
  /** Optional tags: the level of engagement and the focus. */
  engagement?: Engagement;
  dimension?: Dimension;
  /** Other films the story refers to: LGN's (capsule_id) or typed titles. */
  extra_films?: { title: string; year?: string; capsule_id?: number }[];
}

export type Engagement = 'watch' | 'reflect' | 'practice';

export const ENGAGEMENTS: { key: Engagement; label: string }[] = [
  { key: 'watch', label: 'Watch' },
  { key: 'reflect', label: 'Reflect' },
  { key: 'practice', label: 'Practice' },
];

export interface StoryReceipt {
  id: number;
  /** Lets this browser check on the submission later. Keep it private. */
  token: string;
  status: StoryStatus;
  created_at: string | null;
}

export async function submitStory(payload: StorySubmission): Promise<StoryReceipt> {
  const res = await fetch(`${API_URL}/api/submissions/storyboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Could not share your story (${res.status}).`);
  return res.json();
}

export type StoryReportReason = 'spam' | 'offensive' | 'private' | 'other';

/** "Report this story": to the admin's Story reports, not an email. */
export async function reportStory(payload: { submission_id: number; reasons: StoryReportReason[]; note?: string }): Promise<void> {
  const res = await fetch(`${API_URL}/api/submissions/storyboard-report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Your report couldn’t be sent (${res.status}).`);
}

/** Where the visitor's own submission stands. Null if it can't be checked
 *  (offline, or the server no longer knows it) -- callers keep what they had. */
export async function fetchOwnStoryStatus(id: number, token: string): Promise<StoryStatus | null> {
  try {
    const res = await fetch(`${API_URL}/api/submissions/storyboard/${id}?token=${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { status: StoryStatus };
    return body.status;
  } catch {
    return null;
  }
}

/** The Storyboard's photo frame, the reader's: 600 x 285, sent at about
 *  twice that so it's sharp on high-density screens. A photo is cropped to it
 *  before it's sent, so the list, the reader and the admin all show what the
 *  author chose. */
export const PHOTO_FRAME = { width: 1260, height: 600 };

/** A canvas as a WebP data URL where this browser can encode one (about a
 *  third smaller than JPEG at the same quality), else as a JPEG. Browsers
 *  that can't encode WebP hand back a PNG instead, hence the check. */
export function canvasToDataUrl(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', quality);
}

export interface LoadedPhoto {
  /** A JPEG data URL, at most 2400px on its long side. */
  src: string;
  width: number;
  height: number;
}

/**
 * A photo file, decoded in the browser and scaled down to 2400px on its long
 * side for the crop preview (enough for a 3x zoom into the frame) -- the original is never uploaded. Throws a
 * readable Error for files the browser can't decode (e.g. HEIC on most
 * desktop browsers).
 */
export async function loadPhoto(file: File): Promise<LoadedPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('That photo couldn\u2019t be opened here. Try a JPG or PNG.');
    });
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Your browser couldn\u2019t prepare the photo.');
    ctx.drawImage(img, 0, 0, width, height);
    return { src: canvas.toDataURL('image/jpeg', 0.92), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type { PhotoCrop } from '../../types';

/**
 * The part of `photo` that fills PHOTO_FRAME, as a WebP (or JPEG) data URL: the photo
 * scaled to cover the frame, times `zoom`, with the frame at x / y across
 * what spills over -- the same sums PhotoCropper's preview uses, so the crop
 * matches what the author chose.
 */

export async function cropPhoto(photo: LoadedPhoto, position: PhotoCrop): Promise<string> {
  const img = new Image();
  img.src = photo.src;
  await img.decode();
  const { width: W, height: H } = PHOTO_FRAME;
  const scale = Math.max(W / photo.width, H / photo.height) * position.zoom;
  const sw = W / scale;
  const sh = H / scale;
  const sx = (photo.width - sw) * position.x;
  const sy = (photo.height - sh) * position.y;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser couldn\u2019t prepare the photo.');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  // Under the API's limit (MAX_PHOTO_BASE64_CHARS, 300,000): most photos fit
  // at the first quality; a very busy one steps down until it does.
  for (const quality of [0.88, 0.8, 0.7, 0.6, 0.5]) {
    const url = canvasToDataUrl(canvas, quality);
    if (url.length < 290_000) return url;
  }
  throw new Error('That photo is too detailed to send. Please try another.');
}
