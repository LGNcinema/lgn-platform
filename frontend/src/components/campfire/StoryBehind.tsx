import { useEffect, useRef, useState } from 'react';
import './StoryShell.css';
import './StoryBehind.css';
import type { CapsuleDetail, CapsulePhoto } from '../../types';
import { ScrollCue } from '../ScrollCue';
import { PhotoViewer } from './PhotoViewer';
import { StoryPhoto } from './StoryPhoto';
import { RichText } from '../RichText';
import { CastCrewDialog } from './StoryDialogs';
import { filmFacts, parseCredits } from '../../filmInfo';
import { guideLinks, useGuideTexts } from './guide';
import { ImproveSection } from './ImproveSection';
import { useClient } from '../../client';
import { SlideRow } from '../../mobile/SlideRow';

interface Props {
  capsule: CapsuleDetail;
  /** "< [film]": back to the film's page. */
  onBack: () => void;
  /** "Claim its guide >" in Improve this section: For filmmakers, this film
   *  chosen. Not in the admin's preview. */
  onClaimGuide?: () => void;
}

/** The written part, in order: the label on the left, the text (and, for
 *  Intention and Process, the site-wide button) on the right. */
const SECTIONS = [
  { field: 'bts_filmmaker', key: 'filmmaker', label: 'Filmmaker', button: null },
  { field: 'bts_intention', key: 'intention', label: 'Intention', button: 'bts_intention_button' },
  { field: 'bts_process', key: 'process', label: 'Process', button: 'bts_process_button' },
] as const;


/** Whether the story has a behind-the-scenes page to offer. */
export function hasBehindTheScenes(capsule: CapsuleDetail): boolean {
  return Boolean(
    capsule.bts_hero ||
      capsule.bts_logo ||
      capsule.bts_copyright?.trim() ||
      parseCredits(capsule.bts_credits).length ||
      capsule.bts_photos?.length ||
      SECTIONS.some((s) => capsule[s.field]?.trim()),
  );
}

/**
 * "Behind the film". Figma "BEHIND THE FILM", at 1920:
 *
 * "< (the film's title)" back to the film; the large picture x 40..1880; then two columns --
 * on the left the title (48 size), the film's year / director / runtime, its
 * description and "+ Cast and Crew" (the credits, in a popup), with the
 * copyright line and logo under them; on the right (the 660 line) "Behind
 * the film" and Filmmaker, Intention and Process as ruled rows, each label at
 * 660 and its text at 970 -- Intention and Process with a button that's the
 * same on every film for now. Then the gallery, three to a row, each photo
 * opening large (PhotoViewer).
 *
 * Every part comes from the admin's Behind the film tab and is left out when
 * empty.
 */
export function StoryBehind({ capsule, onBack, onClaimGuide }: Props) {
  const photos = capsule.bts_photos ?? [];
  const mobile = useClient() === 'mobile';
  const [photoPage, setPhotoPage] = useState(0);
  useEffect(() => setPhotoPage(0), [capsule.id]);
  const texts = useGuideTexts();
  const sections = SECTIONS.map((s) => ({
    ...s,
    text: capsule[s.field]?.trim(),
    link: s.button ? guideLinks(texts?.[s.button])[0] : undefined,
  })).filter((s) => s.text);
  const copyright = capsule.bts_copyright?.trim();
  const credits = capsule.bts_credits?.trim();
  const facts = filmFacts(capsule.film);
  const [castOpen, setCastOpen] = useState(false);
  // The gallery photo open large.
  const [viewing, setViewing] = useState<number | null>(null);
  const photoButton = (photo: CapsulePhoto, i: number) => (
    <button
      type="button"
      className="story-behind-photo-btn"
      aria-label={`${photo.caption?.trim() || `Photo ${i + 1}`}: see it larger`}
      aria-haspopup="dialog"
      onClick={() => setViewing(i)}
    >
      <StoryPhoto photo={photo} className="story-behind-photo" framed />
    </button>
  );

  // A section change keeps the scroll position. This page starts at the top,
  // or, where the large picture runs past the window, centred on it (Justin,
  // 2026-12).
  const heroRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const hero = heroRef.current?.getBoundingClientRect();
    if (hero && hero.bottom > window.innerHeight) {
      window.scrollTo(0, hero.top + (hero.height - window.innerHeight) / 2);
    }
  }, [capsule.id]);

  // On desktop the page opens on the picture, past its top, so the way back
  // lies over the picture (Karson, 2026-12). A long title is cut with "...".
  const overlaid = !mobile && Boolean(capsule.bts_hero);
  const back = (
    <button
      type="button"
      className={overlaid ? 'story-behind-back' : 'story-shell-back'}
      aria-label={`Back to ${capsule.title}`}
      onClick={onBack}
    >
      &lt; {capsule.title}
    </button>
  );

  return (
    <div className="story-behind">
      {!overlaid && back}

      {capsule.bts_hero && (
        <div className="story-behind-top" ref={heroRef}>
          {overlaid && back}
          <StoryPhoto photo={capsule.bts_hero} className="story-behind-hero" alt="" framed />
          {/* On desktop the picture fills the first screen and can look like
              the whole page; on phones the text already shows under it. */}
          {!mobile && <ScrollCue label="More about the film" target=".story-behind-columns" className="lgn-arrow story-behind-cue" />}
        </div>
      )}

      <div className="story-behind-columns">
        <div className="story-behind-film">
          <h1 className="story-behind-title">{capsule.title}</h1>
          {facts.length > 0 && (
            <p className="story-behind-facts">
              {facts.map((f, i) => (
                <span key={i}>
                  {i > 0 && <br />}
                  {f}
                </span>
              ))}
            </p>
          )}
          {capsule.film?.description?.trim() && <p className="story-behind-description">{capsule.film.description.trim()}</p>}
          {credits && (
            <button type="button" className="story-shell-cast" onClick={() => setCastOpen(true)}>
              + Cast and Crew
            </button>
          )}
          {(copyright || capsule.bts_logo) && (
            <div className="story-behind-rights">
              {copyright && <p className="story-behind-copyright">{copyright}</p>}
              {capsule.bts_logo && (
                <StoryPhoto photo={capsule.bts_logo} className="story-behind-logo" alt="Distributor / production company logo" />
              )}
            </div>
          )}
        </div>

        {sections.length > 0 && (
          <div className="story-behind-written">
            <h2 className="story-behind-heading">Behind the film</h2>
            {sections.map((s) => (
              <section key={s.field} className="story-behind-section">
                <h3 className="story-behind-section-heading">{s.label}</h3>
                <div className="story-behind-section-text">
                  <RichText text={s.text} className="story-behind-section-body" />
                  {s.link && (
                    <a className="lgn-btn story-behind-section-btn" href={s.link.url} target="_blank" rel="noopener noreferrer">
                      {s.link.label}
                    </a>
                  )}
                  <ImproveSection capsuleId={capsule.id} section={s.key} onClaimGuide={onClaimGuide} />
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {photos.length > 0 &&
        (mobile ? (
          // Phones: one photo at a time, swipe or "< Previous" / "Next >" (UX).
          <div className="story-behind-gallery" role="group" aria-label="Photos from the making of the film">
            <SlideRow page={Math.min(photoPage, photos.length - 1)} count={photos.length} onPage={setPhotoPage} label="Photos">
              {photos.map((photo, i) => (
                <li key={photo.id} inert={i !== Math.min(photoPage, photos.length - 1)}>
                  {photoButton(photo, i)}
                </li>
              ))}
            </SlideRow>
          </div>
        ) : (
          <ul className="story-behind-gallery" aria-label="Photos from the making of the film">
            {photos.map((photo, i) => (
              <li key={photo.id}>{photoButton(photo, i)}</li>
            ))}
          </ul>
        ))}

      <PhotoViewer photos={photos} index={viewing} onIndex={setViewing} />
      {credits && (
        <CastCrewDialog open={castOpen} onClose={() => setCastOpen(false)} title={capsule.title} credits={credits} />
      )}
    </div>
  );
}
