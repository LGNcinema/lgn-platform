import { useId, useState } from 'react';
import '../campfire/StoryReflect.css';
import '../campfire/ImproveQuestion.css';
import { AnswerField } from '../campfire/StoryReflect';

interface Props {
  /** The note for this hold: neutral, or stand-taking (LGN confirmed the film). */
  note: string;
  title: string;
  /** "Report a problem": opens the Report window. */
  onReport: () => void;
}

/**
 * A held film's page (and a confirmed one's). Universal's questions and the Storyboard are hidden:
 * the note, Reflect's text box (a place to put whatever the visitor is carrying), and a Report link.
 *
 * PRIVACY: as Reflect everywhere. This makes NO network request with what the visitor writes and
 * stores nothing; "Copy" puts it on their own clipboard. Keep it that way, or change the copy first.
 */
export function HoldPanel({ note, title, onReport }: Props) {
  const [text, setText] = useState('');
  const fieldId = useId();

  return (
    <div className="film-hold reflect-answer">
      <p className="film-hold-note">{note}</p>
      <p className="reflect-questions">
        <label htmlFor={fieldId}>In your own words, what was this film about?</label>
      </p>
      <AnswerField
        id={fieldId}
        text={text}
        onChange={setText}
        copyText={() => `${title}\n\nIn my own words:\n${text.trim() || '(Nothing written yet.)'}`}
      >
        <button type="button" className="improve-question-link" onClick={onReport}>
          Report a problem.
        </button>
      </AnswerField>
    </div>
  );
}
