/**
 * The Storyboard's stories, shared by the Storyboard page and the row under
 * each film's guide (StoryboardStrip): everyone's approved stories, plus the
 * visitor's own, kept in this browser with where each one stands.
 */
import { useEffect, useMemo, useState } from 'react';
import type { CapsuleSummary, Dimension } from '../../types';
import {
  fetchFilmStories,
  fetchOtherFilmStories,
  fetchOwnStoryStatus,
  fetchStoryboard,
  storyPhotoSrc,
  type Engagement,
  type StoryboardStory,
  type StoryStatus,
} from './campfire';

/* --------------------------------------------------------------- storage
 * Per browser -- there are no visitor accounts. mineKey holds the stories
 * this browser submitted for one film, with the token that lets it ask the
 * server whether each was approved. Every access is wrapped: storage throws
 * outright in some privacy modes, and none of this may take the page down.
 * --------------------------------------------------------------------- */

const mineKey = (capsuleId: number) => `campfire_storyboard_mine_${capsuleId}`;

/** Where stories about films that aren't LGN's are kept on this page: in
 *  place of an LGN film's id (Karson, 2026-12: post about any film). */
export const OTHER_FILMS = 0;

export interface MyStory {
  id: number;
  token: string;
  content: string;
  author_name: string | null;
  author_location: string | null;
  /** The cropped JPEG data URL, so the visitor sees their photo while pending. */
  photo: string | null;
  created_at: string | null;
  status: StoryStatus;
  /** A story about another film: its title and year, and its TMDB id when it was found with the film search. */
  film_title?: string | null;
  film_year?: string | null;
  tmdb_id?: number | null;
  /** Removed from their own view (a declined story). */
  dismissed?: boolean;
}

function readMine(capsuleId: number): MyStory[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(mineKey(capsuleId)) ?? '[]');
    return Array.isArray(parsed) ? (parsed as MyStory[]) : [];
  } catch {
    return [];
  }
}

function writeMine(capsuleId: number, mine: MyStory[]) {
  try {
    localStorage.setItem(mineKey(capsuleId), JSON.stringify(mine));
  } catch {
    // Most likely over quota: keep the stories, drop the photo copies.
    try {
      localStorage.setItem(mineKey(capsuleId), JSON.stringify(mine.map((m) => ({ ...m, photo: null }))));
    } catch {
      // Blocked storage: the board just won't remember them next visit.
    }
  }
}

/* ----------------------------------------------------------------- data */

/** A story on the board, from any film, the visitor's own included. */
export interface BoardStory {
  key: string;
  id: number;
  /** The LGN film, or OTHER_FILMS for a story about any other film. */
  capsuleId: number;
  filmTitle: string;
  filmYear: string | null;
  content: string;
  author_name: string | null;
  author_location: string | null;
  photo: string | null;
  created_at: string | null;
  dimension: Dimension | null;
  engagement: Engagement | null;
  /** Titles of the other films the author tagged. */
  extra: string[];
  /** Set on the visitor's own stories only. */
  status?: StoryStatus;
}

/**
 * Every story about these films (and, for the Storyboard page, about any
 * other film; for a Go Beyond film's page, `tmdbId`, about that one), the
 * visitor's own first. Unsorted otherwise.
 */
export function useStories(films: Pick<CapsuleSummary, 'id' | 'title'>[], withOtherFilms = false, tmdbId?: number) {
  // Keyed on the ids, so an equal-but-new list doesn't fetch again.
  const filmIds = films.map((f) => f.id).join(',');
  const [load, setLoad] = useState<'loading' | 'error' | 'ready'>('loading');
  const [stories, setStories] = useState<(StoryboardStory & { filmId: number })[]>([]);
  const [mine, setMine] = useState<Record<number, MyStory[]>>({});

  // Everyone's approved stories, for every film.
  useEffect(() => {
    let cancelled = false;
    const ids = filmIds ? filmIds.split(',').map(Number) : [];
    setLoad('loading');
    setStories([]);
    const other = tmdbId
      ? fetchFilmStories(tmdbId).catch(() => null)
      : withOtherFilms
        ? fetchOtherFilmStories().catch(() => null)
        : Promise.resolve(null);
    void Promise.all([Promise.allSettled(ids.map((id) => fetchStoryboard(id))), other]).then(([results, otherFilms]) => {
      if (cancelled) return;
      if ((results.length > 0 || tmdbId) && results.every((r) => r.status === 'rejected') && otherFilms === null) {
        setLoad('error');
        return;
      }
      setStories([
        ...results.flatMap((r) =>
          r.status === 'fulfilled' ? r.value.stories.map((s) => ({ ...s, filmId: r.value.capsule_id })) : [],
        ),
        ...(otherFilms ?? []).map((s) => ({ ...s, filmId: OTHER_FILMS })),
      ]);
      setLoad('ready');
    });
    return () => {
      cancelled = true;
    };
  }, [filmIds, withOtherFilms, tmdbId]);

  // The visitor's own stories, and where each pending one stands now.
  useEffect(() => {
    const ids = [...(filmIds ? filmIds.split(',').map(Number) : []), ...(withOtherFilms || tmdbId ? [OTHER_FILMS] : [])];
    const stored = Object.fromEntries(ids.map((id) => [id, readMine(id)]));
    setMine(stored);
    let cancelled = false;
    for (const id of ids) {
      const pending = stored[id].filter((m) => m.status === 'pending');
      if (pending.length === 0) continue;
      void Promise.all(pending.map((m) => fetchOwnStoryStatus(m.id, m.token).then((s) => [m.id, s] as const))).then(
        (results) => {
          if (cancelled) return;
          const next = new Map(results.filter(([, s]) => s !== null) as [number, StoryStatus][]);
          if (next.size === 0) return;
          setMine((prev) => {
            const updated = (prev[id] ?? []).map((m) => (next.has(m.id) ? { ...m, status: next.get(m.id)! } : m));
            writeMine(id, updated);
            return { ...prev, [id]: updated };
          });
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [filmIds, withOtherFilms, tmdbId]);

  /** Keep a story the visitor just sent, under its film. */
  const addMine = (filmId: number, entry: MyStory) =>
    setMine((prev) => {
      const updated = [entry, ...readMine(filmId).filter((m) => m.id !== entry.id)];
      writeMine(filmId, updated);
      return { ...prev, [filmId]: updated };
    });

  const removeMine = (filmId: number, id: number) =>
    setMine((prev) => {
      const updated = (prev[filmId] ?? []).map((m) => (m.id === id ? { ...m, dismissed: true } : m));
      writeMine(filmId, updated);
      return { ...prev, [filmId]: updated };
    });

  // Approved stories plus the visitor's own (each once: an approved one of
  // theirs comes back from the server too, and shows as theirs).
  const all = useMemo<BoardStory[]>(() => {
    const titleOf = new Map(films.map((f) => [f.id, f.title]));
    const film = (id: number, s: { film_title?: string | null; film_year?: string | null }) => ({
      capsuleId: id,
      filmTitle: id === OTHER_FILMS ? s.film_title ?? '' : titleOf.get(id) ?? '',
      filmYear: id === OTHER_FILMS ? s.film_year ?? null : null,
    });
    const own = Object.entries(mine).flatMap(([id, list]) =>
      list
        // On a Go Beyond film's page, only the visitor's stories about that film.
        .filter((m) => !m.dismissed && (!tmdbId || m.tmdb_id === tmdbId))
        .map<BoardStory>((m) => ({
          key: `m-${m.id}`,
          id: m.id,
          ...film(Number(id), m),
          content: m.content,
          author_name: m.author_name,
          author_location: m.author_location,
          photo: m.photo,
          created_at: m.created_at,
          dimension: null,
          engagement: null,
          extra: [],
          status: m.status,
        })),
    );
    const ownIds = new Set(own.map((s) => s.id));
    const others = stories
      .filter((s) => !ownIds.has(s.id))
      .map<BoardStory>((s) => ({
        key: `s-${s.id}`,
        id: s.id,
        ...film(s.filmId, s),
        content: s.content,
        author_name: s.author_name,
        author_location: s.author_location,
        photo: s.photo_url ? storyPhotoSrc(s.photo_url) : null,
        created_at: s.created_at,
        dimension: s.dimension ?? null,
        engagement: s.engagement ?? null,
        extra: (s.extra_films ?? []).map((f) => f.title),
      }));
    return [...own, ...others];
  }, [mine, stories, films, tmdbId]);

  return { load, all, addMine, removeMine };
}
