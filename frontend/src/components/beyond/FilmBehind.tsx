import { BehindPage, type BehindSection } from '../campfire/BehindPage';
import { ImproveSection } from '../campfire/ImproveSection';
import { RichText } from '../RichText';
import { filmCredits, filmFactLines, type FilmDetail } from './beyond';

/** What an unwritten section says. */
const IN_PROGRESS = 'This section is in progress.';

/**
 * "Behind the film" for any other film (Beyond the Screen): the same page as a
 * monthly story's (BehindPage). Each section is what LGN wrote for it (the
 * admin's Behind the film tab); until then the Filmmaker section is the
 * director, from TMDB, and Intention and Process say they are in progress.
 * All three offer "Improve this section".
 * The large picture is the film's still, when TMDB has one (a poster is the
 * wrong shape for it).
 */
export function FilmBehind({ film, onBack, onClaimGuide }: { film: FilmDetail; onBack: () => void; onClaimGuide?: () => void }) {
  const written = (text: string | null) => text?.trim();
  const sections: BehindSection[] = [
    { key: 'filmmaker', label: 'Filmmaker', text: written(film.bts_filmmaker) || written(film.director) || IN_PROGRESS },
    { key: 'intention', label: 'Intention', text: written(film.bts_intention) || IN_PROGRESS },
    { key: 'process', label: 'Process', text: written(film.bts_process) || IN_PROGRESS },
  ].map((s) => ({
    key: s.key,
    label: s.label,
    body: <RichText text={s.text} className="story-behind-section-body" />,
    improve: (
      <ImproveSection tmdbId={film.tmdb_id} filmTitle={film.title} section={s.key as 'filmmaker' | 'intention' | 'process'} onClaimGuide={onClaimGuide} />
    ),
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
