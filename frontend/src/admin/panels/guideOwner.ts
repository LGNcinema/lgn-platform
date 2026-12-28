/**
 * Whose guide the Reflect and Practice panels edit: a monthly story's, or any
 * other film's (Go Beyond). Both are the same guide -- Self / Neighbor / World
 * rows, and a version per section (AI-started, LGN or Filmmaker) that grows as
 * the guide is worked on -- kept in different tables, so this says where each
 * one's rows and version are saved.
 */
import type { CapsuleDetail, Dimension, StoryGuideTier } from '../../types';

export type GuideSection = 'reflect' | 'practice';

/** One question or practice, as either table returns it. */
export interface GuideRow {
  id: number;
  dimension?: Dimension | null;
  content?: string | null;
  steps?: string | null;
  tips?: string | null;
}

export interface GuideOwner {
  reflections: GuideRow[];
  practices: GuideRow[];
  reflect_tier: StoryGuideTier;
  practice_tier: StoryGuideTier;
  /** Its own guide is off (Details): visitors see the Universal guide only. */
  guideOff: boolean;
  /** Where a new row of a section is POSTed. */
  createPath: (section: GuideSection) => string;
  /** The REST collection a saved row is PATCHed and DELETEd under (`/api/admin/<collection>/<id>`). */
  collection: (section: GuideSection) => string;
  /** PATCHed with `{ reflect_tier }` or `{ practice_tier }`. */
  versionPath: string;
  /** What the site does with a section that has rows, said under the version picker. */
  versionHelp: string;
}

export function storyGuide(capsule: CapsuleDetail): GuideOwner {
  const collection = (section: GuideSection) => (section === 'reflect' ? 'reflections' : 'practices');
  return {
    reflections: capsule.reflections,
    practices: capsule.practices,
    reflect_tier: capsule.reflect_tier ?? 'filmmaker',
    practice_tier: capsule.practice_tier ?? 'filmmaker',
    guideOff: capsule.guide_off === true,
    createPath: (section) => `/api/admin/capsules/${capsule.id}/${collection(section)}`,
    collection,
    versionPath: `/api/admin/capsules/${capsule.id}`,
    versionHelp: 'Shown first on the site, with Universal as the other choice.',
  };
}

/** A Go Beyond film's own guide. The AI-started one is copied in when the pipeline publishes it. */
export function filmGuide(film: {
  tmdb_id: number;
  reflections: GuideRow[];
  practices: GuideRow[];
  reflect_tier: StoryGuideTier;
  practice_tier: StoryGuideTier;
  guide_off: boolean;
}): GuideOwner {
  return {
    reflections: film.reflections,
    practices: film.practices,
    reflect_tier: film.reflect_tier,
    practice_tier: film.practice_tier,
    guideOff: film.guide_off,
    createPath: (section) => `/api/admin/films/${film.tmdb_id}/prompts/${section}`,
    collection: () => 'film-prompts',
    versionPath: `/api/admin/films/${film.tmdb_id}`,
    versionHelp:
      'Offered beside Universal on the site. AI-started opens on Universal until the visitor picks it; LGN and Filmmaker open first, as on a story.',
  };
}
