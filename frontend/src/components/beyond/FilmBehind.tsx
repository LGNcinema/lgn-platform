import { BehindPage, type BehindSection } from '../campfire/BehindPage';
import { ImproveSection } from '../campfire/ImproveSection';
import { RichText } from '../RichText';
import { filmCredits, filmFactLines, type FilmDetail } from './beyond';

/** What an unwritten section says. */
const IN_PROGRESS = 'This section is in progress.';

/**
 * "Behind the film" for any other film (Beyond the Screen): the same page as a
 * monthly story's (BehindPage). The Filmmaker section is the director, from
 * TMDB; Intention and Process are placeholders until someone who knows the
 * film writes them, and all three offer "Improve this section" so they can.
 * The large picture is the film's still, when TMDB has one (a poster is the
 * wrong shape for it).
 */
export function FilmBehind({ film, onBack }: { film: FilmDetail; onBack: () => void }) {
  const director = film.director?.trim();
  const sections: BehindSection[] = [
    { key: 'filmmaker', label: 'Filmmaker', text: director || IN_PROGRESS },
    { key: 'intention', label: 'Intention', text: IN_PROGRESS },
    { key: 'process', label: 'Process', text: IN_PROGRESS },
  ].map((s) => ({
    key: s.key,
    label: s.label,
    body: <RichText text={s.text} className="story-behind-section-body" />,
    improve: <ImproveSection tmdbId={film.tmdb_id} filmTitle={film.title} section={s.key as 'filmmaker' | 'intention' | 'process'} />,
  }));

  return (
    <BehindPage
      title={film.title}
      resetKey={film.tmdb_id}
      onBack={onBack}
      // TMDB's larger size (same file, same host), since this picture spans the page.
      hero={film.still_url && <img className="story-behind-hero" src={film.still_url.replace('/w780/', '/w1280/')} alt="" />}
      facts={filmFactLines(film)}
      description={film.logline}
      credits={filmCredits(film)}
      sections={sections}
    />
  );
}
