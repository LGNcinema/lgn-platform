/**
 * Guide versions. A story's own Reflect and Practice each have a version
 * (AI-started, LGN or Filmmaker); the site-wide Universal version is always
 * offered beside it, so a section offers at most two: the story's own (when
 * it has any) and Universal. A story opens on its own; so does a film, except
 * where its own is still AI-started (`universalFirst`), and it is never
 * switched by itself when its guide arrives.
 */
import { useEffect, useState } from 'react';
import { loadJson } from '../../prefetch';
import type { CapsuleDetail, Dimension, GuideTexts, GuideVersion } from '../../types';
import { formatStoryMonth } from './campfire';
import { tierRank } from './GuidesDialog';

/**
 * What Reflect and Practice read about a film: a monthly story's own guide, or
 * the guide of any other film (Beyond the Screen). `capsuleSubject` makes one
 * from a story; the film page makes its own.
 */
export interface GuideSubject {
  /** Closes the open rows and clears answers when it changes. */
  id: number | string;
  title: string;
  /** Under the title in what "Copy" puts on the clipboard: "LGN · JULY 2026". */
  label: string;
  reflections: { dimension?: Dimension | null; title?: string | null; content?: string | null }[];
  practices: { dimension?: Dimension | null; steps?: string | null; tips?: string | null }[];
  reflect_tier?: GuideVersion | null;
  practice_tier?: GuideVersion | null;
  /** Where "Improve this question" and "Add to calendar" point back to: a
   *  story, or an outside film by its TMDB id. */
  capsuleId?: number;
  tmdbId?: number;
  /** A film: a section whose own guide is AI-started opens on Universal (the
   *  doc's rule: the guide may still be being written, and a reader is never
   *  switched out of the version they are reading when it arrives). LGN and
   *  Filmmaker sections open on their own, as a story's do. */
  universalFirst?: boolean;
  /** Told when the reader picks a version: the film page drops its "your guide is ready" note
   *  once they have opened the guide. */
  onShowVersion?: (version: GuideVersion) => void;
  /** A film without a conventional story: under its Universal questions, a line says they may not fit. */
  experimental?: boolean;
  /** The film has no guide of its own to offer (too little to write from, or it failed review): under the
   *  Universal questions, a line says so and invites an "Improve this". */
  notEnoughInfo?: boolean;
  /** A film's AI-started guide opens with a preface; "reporting a problem" in it calls this (the Report window). */
  onReport?: () => void;
}

export function capsuleSubject(capsule: CapsuleDetail): GuideSubject {
  // A story whose own guide is off is on Universal only (the public API sends none of it; the admin's
  // preview has it, and shows the page as visitors see it).
  const own = !capsule.guide_off;
  return {
    id: capsule.id,
    title: capsule.title,
    label: `LGN · ${formatStoryMonth(capsule.month)}`,
    reflections: own ? capsule.reflections ?? [] : [],
    practices: own ? capsule.practices ?? [] : [],
    reflect_tier: capsule.reflect_tier,
    practice_tier: capsule.practice_tier,
    capsuleId: capsule.id,
  };
}

/** The part of a story or film the version helpers read. */
type Tiered = Pick<GuideSubject, 'reflect_tier' | 'practice_tier' | 'universalFirst' | 'onShowVersion'> & {
  reflections?: unknown[] | null;
  practices?: unknown[] | null;
};

/** The versions a section offers, most specific first. */
export function sectionVersions(film: Tiered, section: 'reflect' | 'practice'): GuideVersion[] {
  const own = section === 'reflect' ? film.reflections : film.practices;
  const tier = section === 'reflect' ? film.reflect_tier : film.practice_tier;
  return own && own.length > 0 ? [tier ?? 'filmmaker', 'universal'] : ['universal'];
}

/** The story's most specific version across Reflect and Practice: the label
 *  at the top of its page. */
export function storyVersion(film: Tiered): GuideVersion {
  const [reflect] = sectionVersions(film, 'reflect');
  const [practice] = sectionVersions(film, 'practice');
  return tierRank(reflect) >= tierRank(practice) ? reflect : practice;
}

/** Universal's text for one section and circle. */
export function universalText(texts: GuideTexts | null, section: 'reflect' | 'practice', dimension: Dimension): string {
  return texts ? texts[`${section}_${dimension}`] : '';
}

/** "Label | https://..." lines as buttons; lines without a web address are skipped. */
export function guideLinks(text: string | undefined): { label: string; url: string }[] {
  return (text ?? '')
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter(([label, url]) => label && url && /^https?:\/\//.test(url))
    .map(([label, url]) => ({ label, url }));
}

/** The section's versions and the one shown: the one it opens on (the most
 *  specific, unless it is a film's AI-started one) to start, and again when
 *  the story or film changes. */
export function useSectionVersion(film: Tiered & { id: number | string }, section: 'reflect' | 'practice') {
  const versions = sectionVersions(film, section);
  const start = film.universalFirst && versions[0] === 'ai' ? 'universal' : versions[0];
  const [version, setVersion] = useState<GuideVersion>(start);
  useEffect(() => setVersion(start), [film.id, start]);
  const choose = (picked: GuideVersion) => {
    setVersion(picked);
    film.onShowVersion?.(picked);
  };
  return { versions, version: versions.includes(version) ? version : start, setVersion: choose };
}

/** The site's shared texts (the Universal guide, intros, page texts), fetched
 *  once per visit (see prefetch.ts). */
export function useGuideTexts(): GuideTexts | null {
  const [texts, setTexts] = useState<GuideTexts | null>(null);
  useEffect(() => {
    let alive = true;
    void loadJson<GuideTexts>('/api/guide').then((value) => alive && setTexts(value));
    return () => {
      alive = false;
    };
  }, []);
  return texts;
}
