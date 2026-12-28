import { useMemo, useState } from 'react';
import './StoryPractice.css';
import type { CapsuleDetail } from '../../types';
import { splitLines } from '../../filmInfo';
import { DimensionSections } from './DimensionSections';
import { byDimension, DIMENSIONS, type Dimension } from './campfire';
import { CalendarDialog, GoFurtherDialog } from './StoryDialogs';
import { capsuleSubject, guideLinks, universalText, useGuideTexts, useSectionVersion, type GuideSubject } from './guide';
import { RichText } from '../RichText';
import { guideFoot, guidePreface } from './GuideNotes';
import { ImproveQuestion } from './ImproveQuestion';

interface Props {
  capsule: CapsuleDetail;
  /** "Share": the Storyboard form, tagged with this film, Practice and the circle. */
  onShare: (dimension: Dimension) => void;
}

/**
 * Right column of Practice. Figma v3: "Campfire—practice" -- the same
 * Self / Neighbor / World rows as Reflect, each opening onto a numbered
 * list of steps.
 */
export function StoryPractice({ capsule, onShare }: Props) {
  const subject = useMemo(() => capsuleSubject(capsule), [capsule]);
  return <PracticeSections subject={subject} onShare={onShare} />;
}

/** Practice for a story or for any other film. "Share" only where the film has a Storyboard (a monthly story). */
export function PracticeSections({ subject, onShare }: { subject: GuideSubject; onShare?: Props['onShare'] }) {
  const groups = useMemo(() => byDimension(subject.practices), [subject.practices]);
  const texts = useGuideTexts();
  const { versions, version, setVersion } = useSectionVersion(subject, 'practice');
  // splitLines, not split('\n'): seeded rows have historically stored the
  // separator as a literal backslash-n.
  const stepsFor = (dimension: Dimension) =>
    version === 'universal'
      ? splitLines(universalText(texts, 'practice', dimension))
      : groups[dimension].flatMap((p) => splitLines(p.steps ?? ''));
  const tipsFor = (dimension: Dimension) =>
    version === 'universal' ? [] : groups[dimension].map((p) => p.tips?.trim()).filter(Boolean);
  // Every World practice offers these, through "Go further", in place of
  // "Add to calendar".
  const worldLinks = guideLinks(texts?.world_links);
  const [goFurtherOpen, setGoFurtherOpen] = useState(false);
  // The circle whose "Add to Calendar" popup is open.
  const [calendarFor, setCalendarFor] = useState<Dimension | null>(null);
  const calendarSteps = calendarFor ? stepsFor(calendarFor) : [];

  return (
    <>
      <DimensionSections
        variant="practice"
        resetKey={subject.id}
        intro={<RichText text={texts?.practice_intro} />}
        versions={versions}
        version={version}
        onVersion={setVersion}
        preface={guidePreface(subject, version)}
        foot={guideFoot(subject, version, 'practice')}
        renderBody={(dimension) => {
          const steps = stepsFor(dimension);
          const extras = [...steps.slice(1), ...tipsFor(dimension).flatMap((tip) => splitLines(tip))];
          return steps.length > 0 ? (
            <>
              {/* The instruction in black, then the rest in grey, as square
                  bullets like Invest's, under one heading by the guide's
                  version (Karson, 2026-12): Universal and AI-started guides
                  are open practices, so "For example:" ways to do them; LGN
                  and Filmmaker guides are specific, so "Tips:" for doing them
                  well. A practice's own Tips field joins the same list. */}
              <p className="practice-instruction">{steps[0]}</p>
              {extras.length > 0 && (
                <div className="practice-examples">
                  <p>{version === 'universal' || version === 'ai' ? 'For example:' : 'Tips:'}</p>
                  <ul>
                    {extras.map((item, i) => (
                      // The page supplies the heading and the bullets: drop a typed "For example:", "Tips:", "1." or "-".
                      <li key={i}>{item.replace(/^(for example|tips?)[,:]?\s*/i, '').replace(/^(\d+[.)]|[-•*])\s+/, '')}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="question-actions practice-actions">
                <div className="question-buttons">
                  {dimension === 'world' && worldLinks.length > 0 ? (
                    <button type="button" className="lgn-btn" onClick={() => setGoFurtherOpen(true)}>
                      Go further
                    </button>
                  ) : (
                    <button type="button" className="lgn-btn" onClick={() => setCalendarFor(dimension)}>
                      Add to calendar
                    </button>
                  )}
                  {onShare && (
                    <button type="button" className="lgn-btn" onClick={() => onShare(dimension)}>
                      Share
                    </button>
                  )}
                </div>
                <ImproveQuestion
                  capsuleId={subject.capsuleId}
                  tmdbId={subject.tmdbId}
                  filmTitle={subject.title}
                  section="practice"
                  dimension={dimension}
                  version={version}
                  question={steps.join('\n')}
                />
              </div>
            </>
          ) : (
            <p className="practice-steps-empty">This practice is still being written. Check back soon.</p>
          );
        }}
      />
      <GoFurtherDialog open={goFurtherOpen} onClose={() => setGoFurtherOpen(false)} links={worldLinks} />
      <CalendarDialog
        open={calendarFor !== null}
        onClose={() => setCalendarFor(null)}
        title={subject.title}
        storyId={subject.capsuleId}
        filmLink={subject.tmdbId ? `${window.location.origin}/?view=film&tmdb=${subject.tmdbId}` : undefined}
        circle={DIMENSIONS.find((d) => d.key === calendarFor)?.label ?? ''}
        steps={calendarSteps}
      />
    </>
  );
}
