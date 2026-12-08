import type { ReactNode } from 'react';
import type { CapsuleSummary } from '../../types';
import type { PickedFilm } from './FilmPicker';
import { SearchSoon } from './SearchSoon';

interface Props {
  /** The note where the film search will go (see SearchSoon). */
  note: ReactNode;
  /** LGN's published films, offered as chips. */
  films: CapsuleSummary[];
  /** Films already chosen, left out. */
  exclude?: number[];
  onPick: (film: PickedFilm) => void;
}

/**
 * Choosing a film while film search waits on TMDB (Karson, 2026-12): the
 * search bar says it's on its way, and LGN's own films, which need no
 * search, are offered as chips under it. Replace with the real search when
 * it opens (FilmPicker / Cooper's TMDB search).
 */
export function LgnFilmChooser({ note, films, exclude = [], onPick }: Props) {
  const offered = films.filter((f) => !exclude.includes(f.id));
  return (
    <div className="lgn-film-chooser">
      <SearchSoon>{note}</SearchSoon>
      {offered.length > 0 && (
        <>
          <p className="form-prompt">Or choose one of LGN’s films:</p>
          <div className="form-chips">
            {offered.map((f) => (
              <button key={f.id} type="button" className="lgn-chip" onClick={() => onPick({ title: f.title, year: '', capsuleId: f.id })}>
                + {f.title}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
