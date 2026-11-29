/**
 * Guide versions. A story's own Reflect and Practice each have a version
 * (AI-started, LGN or Filmmaker); the site-wide Universal version is always
 * offered beside it. The page shows the most specific one first, so a section
 * offers at most two: the story's own (when it has any) and Universal.
 */
import { useEffect, useState } from 'react';
import { API_URL } from '../../api';
import type { CapsuleDetail, Dimension, GuideTexts, GuideVersion } from '../../types';
import { tierRank } from './GuidesDialog';

/** The versions a section offers, most specific first. */
export function sectionVersions(capsule: CapsuleDetail, section: 'reflect' | 'practice'): GuideVersion[] {
  const own = section === 'reflect' ? capsule.reflections : capsule.practices;
  const tier = section === 'reflect' ? capsule.reflect_tier : capsule.practice_tier;
  return own && own.length > 0 ? [tier ?? 'filmmaker', 'universal'] : ['universal'];
}

/** The story's most specific version across Reflect and Practice: the label
 *  at the top of its page. */
export function storyVersion(capsule: CapsuleDetail): GuideVersion {
  const [reflect] = sectionVersions(capsule, 'reflect');
  const [practice] = sectionVersions(capsule, 'practice');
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

/** The section's versions and the one shown: the most specific to start,
 *  and again whenever the story (or what it offers) changes. */
export function useSectionVersion(capsule: CapsuleDetail, section: 'reflect' | 'practice') {
  const versions = sectionVersions(capsule, section);
  const first = versions[0];
  const [version, setVersion] = useState<GuideVersion>(first);
  useEffect(() => setVersion(first), [capsule.id, first]);
  return { versions, version: versions.includes(version) ? version : first, setVersion };
}

let cached: Promise<GuideTexts | null> | null = null;

/** The Universal guide and shared intros, fetched once per page load. */
export function useGuideTexts(): GuideTexts | null {
  const [texts, setTexts] = useState<GuideTexts | null>(null);
  useEffect(() => {
    let alive = true;
    cached ??= fetch(`${API_URL}/api/guide`)
      .then((res) => (res.ok ? (res.json() as Promise<GuideTexts>) : null))
      .catch(() => null)
      .then((value) => {
        if (value === null) cached = null; // let a later mount retry
        return value;
      });
    void cached.then((value) => alive && setTexts(value));
    return () => {
      alive = false;
    };
  }, []);
  return texts;
}
