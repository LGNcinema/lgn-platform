import { useMemo, useState } from 'react';
import './StoryPractice.css';
import type { CapsuleDetail } from '../../types';
import { splitLines } from '../../filmInfo';
import { DimensionSections } from './DimensionSections';
import { byDimension, DIMENSIONS, type Dimension } from './campfire';
import { CalendarDialog } from './StoryDialogs';
import { capsuleSubject, guideLinks, universalText, useGuideTexts, useSectionVersion, type GuideSubject } from './guide';
import { RichText } from '../RichText';
import { ImproveQuestion } from './ImproveQuestion';

interface Props {
  capsule: CapsuleDetail;
}

/**
 * Right column of Practice. Figma v3: "Campfire—practice" -- the same
 * Self / Neighbor / World rows as Reflect, each opening onto a numbered
 * list of steps.
 */
export function StoryPractice({ capsule }: Props) {
  const subject = useMemo(() => capsuleSubject(capsule), [capsule]);
  return <PracticeSections subject={subject} />;
}

/** Practice for a story or for any other film. */
export function PracticeSections({ subject }: { subject: GuideSubject }) {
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
  // Every World practice offers these in place of "Add to calendar".
  const worldLinks = guideLinks(texts?.world_links);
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
        pending={subject.pending}
        renderBody={(dimension) => {
          const steps = stepsFor(dimension);
          const tips = tipsFor(dimension);
          return steps.length > 0 ? (
            <>
              {/* Figma "PRACTICE": the instruction in black, then the grey
                  "For example:" options, as square bullets like Invest's. Until the practice model
                  settles (UX), the first line is the instruction and the
                  rest are the options. */}
              <p className="practice-instruction">{steps[0]}</p>
              {steps.length > 1 && (
                <div className="practice-examples">
                  <p>For example:</p>
                  <ul>
                    {steps.slice(1).map((step, i) => (
                      <li key={i}>{step.replace(/^for example[,:]?\s*/i, '')}</li>
                    ))}
                  </ul>
                </div>
              )}
              {tips.length > 0 && (
                <div className="practice-tips">
                  <p className="lgn-label">Tips</p>
                  {tips.map((tip, i) => (
                    <p key={i} className="practice-tips-text">
                      {tip}
                    </p>
                  ))}
                </div>
              )}
              <div className="question-actions practice-actions">
                {dimension === 'world' && worldLinks.length > 0 ? (
                  worldLinks.map((link) => (
                    <a key={link.url} className="lgn-btn" href={link.url} target="_blank" rel="noopener noreferrer">
                      {link.label}
                    </a>
                  ))
                ) : (
                  <button type="button" className="lgn-btn" onClick={() => setCalendarFor(dimension)}>
                    Add to calendar
                  </button>
                )}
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
