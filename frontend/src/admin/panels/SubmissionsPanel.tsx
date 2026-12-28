/**
 * SubmissionsPanel -- what visitors sent about one story or Go Beyond film, on
 * its Submissions tab: its concerns (a film's "Report a problem"), its guide
 * improvements and Behind the film notes, and its filmmaker requests. The same
 * cards as Feedback and requests, narrowed to this film; a story linked to
 * TMDB also gets what was sent about that film. (Storyboard posts stay on the
 * story's Storyboard tab.)
 */
import type { ReactNode } from 'react';
import { FilmmakerRequestsPanel } from './FilmmakerRequestsPanel';
import { QuestionFeedbackPanel, type FilmAbout } from './QuestionFeedbackPanel';

interface Props {
  about: FilmAbout;
  /** A film's concerns, above the rest. */
  concerns?: ReactNode;
  /** After a change: the sidebar's waiting counts re-read. */
  onReviewed: () => void;
}

export function SubmissionsPanel({ about, concerns, onReviewed }: Props) {
  return (
    <>
      {concerns}
      <QuestionFeedbackPanel about={about} onReviewed={onReviewed} />
      <FilmmakerRequestsPanel about={about} onReviewed={onReviewed} />
    </>
  );
}
