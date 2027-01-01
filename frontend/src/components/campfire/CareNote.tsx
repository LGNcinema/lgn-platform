import './CareNote.css';

/** The words when LGN hasn't written its own for the film. */
export const STANDARD_CARE_NOTE = 'This film carries weight. Go at your own pace, and tap “Need support?” anytime.';

/**
 * "A note of care" above a story's or film's guide (StoryShell's notice), in LGN's words for the film or the
 * standard ones. Whether it shows is set in the admin's Details for each story and film; a film's is
 * automatic until set, shown when research rated its weight significant or heavy. Never a list of reasons.
 */
export function CareNote({ words }: { words?: string | null }) {
  return (
    <aside className="care-note" role="note">
      <p className="lgn-label">A note of care</p>
      <p>{words?.trim() || STANDARD_CARE_NOTE}</p>
    </aside>
  );
}
