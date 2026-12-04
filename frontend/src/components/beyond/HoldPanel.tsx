import { useId, useState } from 'react';
import '../campfire/StoryReflect.css';
import { copyToClipboard } from '../campfire/clipboard';

interface Props {
  /** The note for this hold: neutral, stand-taking (LGN confirmed the film) or production harm. */
  note: string;
  title: string;
}

/**
 * A held film's page. Universal's questions and the Storyboard are hidden: only a note, and a
 * text box that works like Reflect, a place to put whatever the visitor is carrying.
 *
 * PRIVACY: as Reflect everywhere. This makes NO network request with what the visitor writes and
 * stores nothing; "Copy" puts it on their own clipboard. Keep it that way, or change the copy first.
 */
export function HoldPanel({ note, title }: Props) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const fieldId = useId();

  return (
    <div className="film-hold reflect-answer">
      <p className="film-hold-note">{note}</p>
      <p className="reflect-questions">
        <label htmlFor={fieldId}>In your own words, what was this film about?</label>
      </p>
      <textarea
        id={fieldId}
        className="lgn-field lgn-field--quiet reflect-field"
        placeholder="Write it out if it helps..."
        value={text}
        onChange={(e) => {
          setText(e.target.value);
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
              const ok = await copyToClipboard(`${title}\n\nIn my own words:\n${text.trim() || '(Nothing written yet.)'}`);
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
      </div>
    </div>
  );
}
