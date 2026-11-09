import { FilmSearch } from './FilmSearch';

interface Props {
  onOpenFilm: (tmdbId: number) => void;
  onOpenStory: (capsuleId: number) => void;
  /** On a film's own page: the film on screen, shown in the field. */
  filmTitle?: string;
}

/**
 * The film search that stays above a film's page, as in the frames, so a visitor
 * can look up another film without going back. (The landing page puts the same
 * search in its hero.)
 */
export function BeyondSearch({ onOpenFilm, onOpenStory, filmTitle }: Props) {
  return (
    <section className="beyond-search" aria-label="Search for a film">
      <FilmSearch onOpenFilm={onOpenFilm} onOpenStory={onOpenStory} initialQuery={filmTitle} />
    </section>
  );
}
