import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import './StoryReflect.css';
import type { CapsuleDetail } from '../../types';
import { DimensionSections } from './DimensionSections';
import { copyToClipboard } from './clipboard';
import { byDimension, DIMENSIONS, type Dimension } from './campfire';
import { capsuleSubject, universalText, useGuideTexts, useSectionVersion, type GuideSubject } from './guide';
import { RichText } from '../RichText';
import { guideFoot, guidePreface } from './GuideNotes';
import { ImproveQuestion } from './ImproveQuestion';
import type { GuideVersion } from '../../types';

interface Props {
  capsule: CapsuleDetail;
}

/** The question(s) for a circle: a reflection's `content`, or its title when
 *  that's all the admin filled in. "Reflection 2:"-style names are dropped. */
function questionOf(r: { title?: string | null; content?: string | null }): string {
  return r.content?.trim() || (r.title?.trim() ?? '').replace(/^reflection\s*\d+\s*[:.\-–—]?\s*$/i, '');
}

/**
 * What "Copy" puts on the clipboard: the story, the circle, its
 * questions, the visitor's own words, and where it came from. Plain text so it
 * pastes cleanly into notes, email or a journal.
 *
 *   Lightpoles
 *   LGN · JULY 2026 · Self        (a film's label: "LGN · Go Beyond · 2019")
 *
 *   Questions:
 *   1. ...
 *
 *   My reflection:
 *   ...
 *
 *   Life > Numbers · <this site's address>
 *
 * The sign-off uses the site's own host rather than a fixed domain, so the
 * copy always points somewhere real -- localhost, a preview, or production.
 */
function buildCopy(title: string, label: string, dimension: Dimension, questions: string[], text: string): string {
  const circle = DIMENSIONS.find((d) => d.key === dimension)?.label ?? '';
  const lines = [title, `${label} · ${circle}`, ''];
  if (questions.length) {
    lines.push(questions.length === 1 ? 'Question:' : 'Questions:');
    questions.forEach((q, i) => lines.push(questions.length === 1 ? q : `${i + 1}. ${q}`));
    lines.push('');
  }
  lines.push('My reflection:', text.trim() || '(Nothing written yet.)', '');
  lines.push(`Life > Numbers · ${window.location.host}`);
  return lines.join('\n');
}


/**
 * Right column of Reflect. Figma v3: "Campfire—reflect".
 *
 * PRIVACY -- the page promises "nothing you write is saved", so this component
 * makes NO network request with the visitor's text and stores nothing: answers
 * live in memory while the page is open (so opening another row keeps them),
 * and "Copy" puts one on the visitor's own clipboard. Anyone changing this:
 * keep it that way, or change the copy first.
 */
export function StoryReflect({ capsule }: Props) {
  const subject = useMemo(() => capsuleSubject(capsule), [capsule]);
  return <ReflectSections subject={subject} />;
}

/** Reflect for a story or for any other film: the same rows, versions and "Improve this question". */
export function ReflectSections({ subject }: { subject: GuideSubject }) {
  const groups = useMemo(() => byDimension(subject.reflections), [subject.reflections]);
  const [answers, setAnswers] = useState<Partial<Record<Dimension, string>>>({});
  useEffect(() => setAnswers({}), [subject.id]);
  const texts = useGuideTexts();
  const { versions, version, setVersion } = useSectionVersion(subject, 'reflect');
  const questionsFor = (dimension: Dimension) =>
    version === 'universal'
      ? [universalText(texts, 'reflect', dimension).trim()].filter(Boolean)
      : groups[dimension].map(questionOf).filter(Boolean);

  return (
    <DimensionSections
      variant="reflect"
      resetKey={subject.id}
      intro={<RichText text={texts?.reflect_intro} />}
      versions={versions}
      version={version}
      onVersion={setVersion}
      preface={guidePreface(subject, version)}
      foot={guideFoot(subject, version, 'reflect')}
      renderBody={(dimension) => (
        <ReflectAnswer
          key={`${subject.id}-${dimension}`}
          text={answers[dimension] ?? ''}
          onChange={(text) => setAnswers((prev) => ({ ...prev, [dimension]: text }))}
          title={subject.title}
          label={subject.label}
          dimension={dimension}
          questions={questionsFor(dimension)}
          capsuleId={subject.capsuleId}
          tmdbId={subject.tmdbId}
          version={version}
        />
      )}
    />
  );
}

interface AnswerProps {
  text: string;
  onChange: (text: string) => void;
  title: string;
  label: string;
  dimension: Dimension;
  questions: string[];
  capsuleId?: number;
  tmdbId?: number;
  version: GuideVersion;
}

/** One circle's question, the visitor's box, and "Copy". */
function ReflectAnswer({ text, onChange, title, label, dimension, questions, capsuleId, tmdbId, version }: AnswerProps) {
  const fieldId = useId();

  return (
    <div className="reflect-answer">
      {questions.length > 0 ? (
        <div className="reflect-questions">
          {questions.map((q, i) => (
            <p key={i}>
              <label htmlFor={i === 0 ? fieldId : undefined}>{q}</label>
            </p>
          ))}
        </div>
      ) : (
        <p className="reflect-questions">
          <label htmlFor={fieldId}>This question is still being written. Write freely in the meantime.</label>
        </p>
      )}

      <AnswerField id={fieldId} text={text} onChange={onChange} copyText={() => buildCopy(title, label, dimension, questions, text)}>
        {questions.length > 0 && (
          <ImproveQuestion
            capsuleId={capsuleId}
            tmdbId={tmdbId}
            filmTitle={title}
            section="reflect"
            dimension={dimension}
            version={version}
            question={questions.join('\n')}
          />
        )}
      </AnswerField>
    </div>
  );
}

interface AnswerFieldProps {
  id: string;
  text: string;
  onChange: (text: string) => void;
  /** What "Copy" puts on the clipboard. */
  copyText: () => string;
  /** After Copy, in the same row of actions ("Improve this question.", "Report a problem."). */
  children?: ReactNode;
}

/** The visitor's box and "Copy" -- which turns into "Copied! Paste it somewhere safe—" until they type
 *  again (Figma popup 9). Reflect's, and a held film's page's. PRIVACY: nothing typed here is sent or kept. */
export function AnswerField({ id, text, onChange, copyText, children }: AnswerFieldProps) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  return (
    <>
      <textarea
        id={id}
        className="lgn-field lgn-field--quiet reflect-field"
        placeholder="Write it out if it helps..."
        value={text}
        onChange={(e) => {
          onChange(e.target.value);
          setCopied('idle');
        }}
      />

      <div className="reflect-actions">
        {copied === 'copied' ? (
          <span className="lgn-btn reflect-copied" role="status">
            Copied! Paste it somewhere safe—
          </span>
        ) : (
          <button
            type="button"
            className="lgn-btn reflect-save"
            onClick={async () => {
              const ok = await copyToClipboard(copyText());
              setCopied(ok ? 'copied' : 'failed');
            }}
          >
            Copy
          </button>
        )}
        {copied === 'failed' && (
          <span className="reflect-status" role="status">
            It couldn’t be copied automatically. Select your text to copy it.
          </span>
        )}
        {children}
      </div>
    </>
  );
}
