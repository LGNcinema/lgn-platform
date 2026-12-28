import { useMemo, useRef, useState } from 'react';
import './StoryboardStrip.css';
import type { CapsuleDetail, CapsuleSummary, Dimension } from '../../types';
import type { PickedFilm } from '../forms/FilmPicker';
import { useClient } from '../../client';
import { SlideRow } from '../../mobile/SlideRow';
import { storiesInOrder, type Engagement } from './campfire';
import { AddStoryDialog, StoryCard, StoryReader } from './Storyboard';
import { useStories } from './stories';

/** What the form opens tagged with, besides the film. */
export interface StoryTags {
  engagement: Engagement;
  dimension: Dimension | null;
  /** The story to start from: what they wrote in Reflect. */
  text?: string;
}

/** Whose Storyboard this is: one of LGN's stories, or a Go Beyond film (by its TMDB id). */
export interface StripFilm {
  capsuleId?: number;
  tmdbId?: number;
  title: string;
  year?: string;
  /** The reader's line about the film. */
  description?: string | null;
}

export const storyStrip = (capsule: CapsuleDetail): StripFilm => ({
  capsuleId: capsule.id,
  title: capsule.title,
  description: capsule.film?.description,
});

interface Props {
  film: StripFilm;
  /** Every published film, for the form's film tags. */
  films: CapsuleSummary[];
  /** The film search is open: the form can tag any film. */
  filmSearch?: boolean;
  /** The tab on screen: "Add your story" tags the story with it. */
  section: Engagement;
  /** The form's tags while it is open ("Share" on Reflect and Practice opens
   *  it from outside, its circle tagged too), or null. */
  adding: StoryTags | null;
  onAdding: (tags: StoryTags | null) => void;
  /** "Watch with us" in the reader: this film's Watch tab. */
  onWatch: () => void;
}

const PER_PAGE = 3;

/**
 * The Storyboard under a film's guide, on all three tabs (UX and product,
 * 2026-12): the stories about this film in a row, newest first -- three at a
 * time with arrows on desktop, one at a time on phones -- and "Add your
 * story". A film with none yet shows empty cards, "Be the first to add." in
 * the first. Cards, reader and form are the Storyboard page's own. Every Go
 * Beyond film has one too (Karson, 2026-12-28): the stories tagged with that
 * film.
 */
export function StoryboardStrip({ film, films, filmSearch, section, adding, onAdding, onWatch }: Props) {
  const mobile = useClient() === 'mobile';
  const rootRef = useRef<HTMLElement>(null);
  const ordered = useMemo(() => storiesInOrder(films), [films]);
  const own = useMemo(
    () => (film.capsuleId ? [{ id: film.capsuleId, title: film.title }] : []),
    [film.capsuleId, film.title],
  );
  // What the form opens on: the story's film, or this Go Beyond film as it is.
  const formFilm = useMemo<number | PickedFilm>(
    () => film.capsuleId ?? { title: film.title, year: film.year ?? '', tmdbId: film.tmdbId },
    [film.capsuleId, film.title, film.year, film.tmdbId],
  );
  const { load, all, addMine, removeMine } = useStories(own, false, film.tmdbId);
  const [page, setPage] = useState(0);
  const [reading, setReading] = useState<string | null>(null);
  const [thanks, setThanks] = useState(false);

  const stories = useMemo(
    () => [...all].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')),
    [all],
  );
  const pageCount = Math.max(1, Math.ceil(stories.length / (mobile ? 1 : PER_PAGE)));
  const at = Math.min(page, pageCount - 1);
  const readingIndex = stories.findIndex((s) => s.key === reading);

  const add = () => {
    setThanks(false);
    setReading(null);
    onAdding({ engagement: section, dimension: null });
  };

  const card = (s: (typeof stories)[number]) => (
    <StoryCard
      story={s}
      namesFilm={false}
      onOpen={() => setReading(s.key)}
      onRemove={s.status === 'declined' ? () => removeMine(s.capsuleId, s.id) : undefined}
    />
  );

  return (
    <section ref={rootRef} className="strip" aria-labelledby="strip-heading">
      <div className="strip-bar">
        <h2 id="strip-heading" className="strip-heading">
          Storyboard
        </h2>
        <p className="strip-note">How people have taken {film.title} beyond the screen.</p>
        <div className="strip-actions">
          {!mobile && pageCount > 1 && (
            <>
              <button type="button" className="lgn-arrow" aria-label="Previous stories" disabled={at === 0} onClick={() => setPage(at - 1)}>
                &lt;
              </button>
              <button
                type="button"
                className="lgn-arrow"
                aria-label="More stories"
                disabled={at >= pageCount - 1}
                onClick={() => setPage(at + 1)}
              >
                &gt;
              </button>
            </>
          )}
          <button type="button" className="lgn-btn" onClick={add}>
            Add your story
          </button>
        </div>
      </div>

      <p className="strip-thanks" role="status">
        {thanks && 'Thank you. Your story is with our team for review. It will join the storyboard once approved.'}
      </p>

      {stories.length === 0 && load === 'error' && (
        <p className="strip-status">The stories could not be loaded. Please try again later.</p>
      )}
      {stories.length === 0 && load === 'ready' && (
        <ul className="storyboard-cards strip-empty">
          <li>
            <button type="button" className="strip-blank strip-blank--first" onClick={add}>
              <span className="strip-blank-title">Be the first to add.</span>
              <span className="strip-blank-text">How did this film move you? A thought, a conversation, a first step.</span>
            </button>
          </li>
          <li className="strip-blank" aria-hidden="true" />
          <li className="strip-blank" aria-hidden="true" />
        </ul>
      )}
      {stories.length > 0 &&
        (mobile ? (
          <SlideRow page={at} count={pageCount} onPage={setPage} label="Stories" className="storyboard-cards">
            {stories.map((s, i) => (
              <li key={s.key} inert={i !== at}>
                {card(s)}
              </li>
            ))}
          </SlideRow>
        ) : (
          <ul className="storyboard-cards">
            {stories.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((s) => (
              <li key={s.key}>{card(s)}</li>
            ))}
          </ul>
        ))}

      <StoryReader
        story={stories[readingIndex] ?? null}
        filmDescription={film.description}
        onClose={() => setReading(null)}
        onNext={readingIndex >= 0 && readingIndex < stories.length - 1 ? () => setReading(stories[readingIndex + 1].key) : undefined}
        onPrevious={readingIndex > 0 ? () => setReading(stories[readingIndex - 1].key) : undefined}
        onOpenFilm={() => {
          setReading(null);
          onWatch();
        }}
        onAdd={add}
      />

      <AddStoryDialog
        open={adding !== null}
        films={ordered}
        initialFilm={formFilm}
        filmSearch={filmSearch}
        initialEngagement={adding?.engagement ?? null}
        initialFocus={adding?.dimension ?? null}
        initialText={adding?.text}
        onClose={() => onAdding(null)}
        onShared={(filmId, entry) => {
          addMine(filmId, entry);
          onAdding(null);
          setPage(0);
          setThanks(true);
          // The form may have been opened from a question well above.
          rootRef.current?.scrollIntoView({ block: 'center' });
        }}
      />
    </section>
  );
}
