/**
 * Beyond the Screen: search any film, then Reflect and Practice on it.
 * Types and API calls for /api/films/*. The film's details come live from
 * TMDB through our server; nothing about a film is kept in the browser except
 * the visitor's own answers (see ReflectSections: on this device only).
 */
import { API_URL } from '../../api';
import { formatMinutes } from '../../filmInfo';
import type { Dimension, StoryGuideTier } from '../../types';

export type PromptKind = 'reflect' | 'practice';
/** Where a film's AI-started guide is (the server's film_guides.status). */
export type GuideStatus =
  | 'none' | 'generating' | 'published' | 'universal_only' | 'held' | 'confirmed_harmful' | 'excluded' | 'failed';

/** A guide is on its way: being written, or waiting to retry a step that failed. */
export const guideComing = (status: GuideStatus | undefined): boolean => status === 'generating' || status === 'failed';

export interface FilmSearchResult {
  tmdb_id: number | null;
  title: string;
  year: number | null;
  poster_url: string | null;
  source: 'lgn' | 'tmdb';
  capsule_id: number | null;
}

export interface FilmDetail {
  tmdb_id: number;
  title: string;
  year: number | null;
  runtime: number | null;
  director: string | null;
  cast: string[];
  genres: string[];
  poster_url: string | null;
  /** The Watch tab's picture, a still from TMDB. null: use the poster. */
  still_url: string | null;
  /** ai_off: LGN switched the AI-started level off for this film (Universal only, no toggle, no message). */
  /** The note of care: shown, not shown, or null for automatic (shown on a heavy film); in LGN's words or the standard ones. */
  care_note_shown: boolean | null;
  care_note: string | null;
  logline: string | null;
  /** Beyond the Screen: the filmmaker's interview, if LGN added one. null: the Watch tab leaves the section out. */
  interview_url: string | null;
  /** Behind the film, as LGN wrote it. null: TMDB's director, and "in progress". */
  bts_filmmaker: string | null;
  bts_intention: string | null;
  bts_process: string | null;
  lgn_capsule_id: number | null;
}

export interface FilmPrompt {
  id: number;
  kind: PromptKind;
  dimension: Dimension;
  position: number;
  title: string | null;
  content: string | null;
  steps: string | null;
  tips: string | null;
}

/** A guide being written: the step it is on, how long it has been going, and how long a guide usually takes. */
export interface GuideBuilding {
  stage: 'research' | 'writing' | 'review' | null;
  elapsed_seconds: number;
  estimate_seconds: number;
}

/** What the page may know about a film's guide. A viewer only ever meets four flags (excluded, held,
 *  heavy, ai_off); the tags research finds are LGN's, and never come here. */
interface FilmGuideInfo {
  status: GuideStatus;
  /** Set while a guide is being written (or waiting to be retried): how far along it is. */
  building: GuideBuilding | null;
  /** Held: which note to show, neutral or stand-taking (LGN confirmed). Universal is hidden. */
  hold: 'hold' | 'stand' | null;
  hold_note: string | null;
  /** Heavy: the standard heavy-film note above the guide. Never a list of reasons. */
  heavy: boolean;
  /** On Universal for want of a guide of its own (too little to write from, or it failed review): a line says so. */
  not_enough_info: boolean;
  /** A film without a story: the experimental-films line. */
  experimental: boolean;
  /** Under "How this film was made", once LGN has reviewed it. */
  watch_note: string | null;
}

/** The film's own guide, read as a story's: each kind's rows and its version. Universal (/api/guide) is
 *  always offered beside it; a kind with no rows is Universal only. */
export interface FilmPromptsResponse {
  /** The film's own guide is off: the Universal guide only, and none is generated. */
  guide_off: boolean;
  /** AI-started guides are off site-wide (Feature flags): none is written, and AI-started sections aren't sent. */
  ai_off: boolean;
  reflections: FilmPrompt[];
  practices: FilmPrompt[];
  reflect_tier: StoryGuideTier;
  practice_tier: StoryGuideTier;
  guide: FilmGuideInfo;
}

export class FilmApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** A film outside the Library (rated NC-17 or X, marked adult, flagged beyond R, or hidden by LGN): the server
 *  answers its pages with a 404 whose detail is "excluded", and the page shows the excluded message. */
export const isExcluded = (err: unknown): boolean => err instanceof FilmApiError && err.status === 404 && err.message === 'excluded';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new FilmApiError('Could not reach the server. Please try again.', 0);
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { detail?: string }).detail ?? '';
    } catch {
      /* not JSON */
    }
    throw new FilmApiError(
      typeof detail === 'string' && detail ? detail : `Something went wrong (${res.status}).`,
      res.status,
    );
  }
  return res.json() as Promise<T>;
}

export const searchFilms = (q: string, signal?: AbortSignal) =>
  request<{ results: FilmSearchResult[]; notice: string | null }>(
    `/api/films/search?q=${encodeURIComponent(q)}`,
    { signal },
  );

export const fetchFilm = (tmdbId: number, signal?: AbortSignal) =>
  request<FilmDetail>(`/api/films/${tmdbId}`, { signal });

export const fetchFilmPrompts = (tmdbId: number, signal?: AbortSignal) =>
  request<FilmPromptsResponse>(`/api/films/${tmdbId}/prompts`, { signal });

/** One platform: its own search for the film, or TMDB's page if we have no
 *  search address for it (the server decides; see backend/app/watch_links.py). */
interface WatchProvider {
  name: string;
  url: string;
}

interface WatchGroup {
  kind: 'stream' | 'free' | 'ads' | 'rent' | 'buy';
  label: string;
  providers: WatchProvider[];
}

/** Where a film can be watched in one region. TMDB's data, which TMDB sources
 *  from JustWatch: anything that shows it must credit JustWatch. */
export interface FilmWatch {
  region: string;
  available: boolean;
  /** TMDB's own page for the film: "more options". */
  link: string;
  groups: WatchGroup[];
}

export const fetchFilmWatch = (tmdbId: number, region: string, signal?: AbortSignal) =>
  request<FilmWatch>(`/api/films/${tmdbId}/watch?region=${encodeURIComponent(region)}`, { signal });

/** The visitor's country for "where to watch": the region in their browser's
 *  language ("en-GB" -> GB), else the US. Never sent anywhere but our own API. */
export function visitorRegion(): string {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const region = /^[a-z]{2,3}-([A-Za-z]{2})\b/.exec(tag ?? '')?.[1];
    if (region) return region.toUpperCase();
  }
  return 'US';
}

/** Asks the server to write this film's AI-started guide if it should, and carries a stopped job on. Resolves
 *  once the server is done (it may take several seconds). */
export const startFilmAi = (tmdbId: number) =>
  request<{ status: GuideStatus }>(`/api/films/${tmdbId}/ai`, { method: 'POST' });

/** A report of a problem on a film's page, or a film the search couldn't find (a better question is
 *  "Improve this question", which has its own form). */
interface FeedbackPayload {
  type: 'something_off' | 'not_found';
  tmdb_id?: number;
  film_title?: string;
  message?: string;
  film_year_typed?: string;
  email?: string;
  /** Honeypot: stays empty for real visitors. */
  website?: string;
}

export const sendFilmFeedback = (payload: FeedbackPayload) =>
  request<{ ok: boolean }>('/api/submissions/film-feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

/** The film's details as a story lists them under its tabs, one to a line: year, director, runtime
 *  ("2001 / Hayao Miyazaki / 2h 5m"), whatever of it we have. */
export function filmFactLines(film: Pick<FilmDetail, 'year' | 'director' | 'runtime'>): string[] {
  return [film.year ? String(film.year) : '', film.director?.trim() ?? '', film.runtime ? formatMinutes(film.runtime) : ''].filter(Boolean);
}

/** "Role: Name, Name" lines for "+ Cast and Crew" (a blank line between groups): the director, then the cast. */
export function filmCredits(film: Pick<FilmDetail, 'director' | 'cast'>): string {
  return [film.director ? `Director: ${film.director}` : '', film.cast.length > 0 ? `Cast: ${film.cast.join(', ')}` : '']
    .filter(Boolean)
    .join('\n\n');
}

/** The same on one line, for the admin: "2001 · Hayao Miyazaki · 2h 5m". */
export function filmFacts(film: Pick<FilmDetail, 'year' | 'director' | 'runtime'>): string {
  return filmFactLines(film).join(' · ');
}
