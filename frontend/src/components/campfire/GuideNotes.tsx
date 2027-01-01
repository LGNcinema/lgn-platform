import type { ReactNode } from 'react';
import type { GuideVersion } from '../../types';
import type { GuideSubject } from './guide';

/**
 * The lines a film's page adds around its guide (the AI-started guide's preface; the two that sit under the
 * Universal questions), shared by Reflect and Practice. A monthly story sets none of the fields they read, so
 * it gets none of them.
 */

/** Top of every AI-started guide. "reporting a problem" opens the Report window. */
export function guidePreface(subject: GuideSubject, version: GuideVersion): ReactNode {
  if (version !== 'ai' || !subject.onReport) return null;
  return (
    <>
      Drafted by AI as a starting point, so mistakes can happen. Help shape this guide by improving a question or{' '}
      <button type="button" className="dim-preface-link" onClick={subject.onReport}>
        reporting a problem
      </button>
      .
    </>
  );
}

/** Under the Universal questions: why the film has no guide of its own, and (on Reflect) that the questions may not fit. */
export function guideFoot(subject: GuideSubject, version: GuideVersion, section: 'reflect' | 'practice'): ReactNode {
  if (version !== 'universal') return null;
  const lines = [
    subject.notEnoughInfo &&
      'We couldn’t find enough about this film to start its own guide yet. Help build one by tapping “Improve this” on any question or practice.',
    section === 'reflect' &&
      subject.experimental &&
      'Our universal questions may not fit every film, especially ones without a conventional story. If you have a better question for this film, tap “Improve this” to share your idea.',
  ].filter(Boolean);
  return lines.length > 0 ? lines.map((line) => <p key={String(line)}>{line}</p>) : null;
}
