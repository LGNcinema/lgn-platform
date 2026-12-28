import type { ReactNode } from 'react';
import type { CapsuleSummary } from '../../types';
import { FilmSearch } from '../beyond/FilmSearch';
import type { PickedFilm } from './FilmPicker';
import { SearchSoon } from './SearchSoon';

interface Props {
  /** The film search (LGN's stories, then any film on TMDB) is open: offer it. */
  search?: boolean;
  /** Otherwise, the note where the film search will go (see SearchSoon). */
  note: ReactNode;
  /** LGN's published films, offered as chips. */
  films: CapsuleSummary[];
  /** Films already chosen, left out. */
  exclude?: number[];
  onPick: (film: PickedFilm) => void;
}

/**
 * Choosing a film. With the film search open (`search`, while Go Beyond is on
 * for visitors), the site's own search: LGN's stories first, then any film on
 * TMDB, or the title as typed when it can't be found. Otherwise the search bar
 * says it's on its way (Karson, 2026-12), and LGN's own films, which need no
 * search, are offered as chips under it.
 */
export function LgnFilmChooser({ search, note, films, exclude = [], onPick }: Props) {
  if (search) {
    return (
      <div className="lgn-film-chooser">
        <FilmSearch
          onPick={(r) =>
            onPick(r.source === 'lgn' && r.capsule_id
              ? { title: r.title, year: '', capsuleId: r.capsule_id }
              : { title: r.title, year: r.year ? String(r.year) : '', tmdbId: r.tmdb_id ?? undefined })
          }
          onMissing={(title) => onPick({ title, year: '' })}
        />
      </div>
    );
  }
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
