import { useEffect, useState } from 'react';
import type { CapsuleDetail, CapsulePhoto } from '../../types';
import { PhotoViewer } from './PhotoViewer';
import { StoryPhoto } from './StoryPhoto';
import { RichText } from '../RichText';
import { filmFacts, parseCredits } from '../../filmInfo';
import { guideLinks, useGuideTexts } from './guide';
import { ImproveSection } from './ImproveSection';
import { BehindPage, type BehindSection } from './BehindPage';
import { useClient } from '../../client';
import { SlideRow } from '../../mobile/SlideRow';

interface Props {
  capsule: CapsuleDetail;
  /** "< Back": to the film's page. */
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
 * A monthly story's "Behind the film": the shared page (BehindPage) with
 * everything from the admin's Behind the film tab -- the large picture, the
 * written sections, the credits, the copyright line and logo, and the
 * gallery -- each left out when empty.
 * Each gallery photo opens large (PhotoViewer).
 */
export function StoryBehind({ capsule, onBack, onClaimGuide }: Props) {
  const photos = capsule.bts_photos ?? [];
  const mobile = useClient() === 'mobile';
  const [photoPage, setPhotoPage] = useState(0);
  useEffect(() => setPhotoPage(0), [capsule.id]);
  const texts = useGuideTexts();
  const sections: BehindSection[] = SECTIONS.map((s) => ({
    ...s,
    text: capsule[s.field]?.trim(),
    link: s.button ? guideLinks(texts?.[s.button])[0] : undefined,
  }))
    .filter((s) => s.text)
    .map((s) => ({
      key: s.field,
      label: s.label,
      body: <RichText text={s.text} className="story-behind-section-body" />,
      button: s.link ? { label: s.link.label, url: s.link.url } : null,
      improve: <ImproveSection capsuleId={capsule.id} section={s.key} onClaimGuide={onClaimGuide} />,
    }));
  const copyright = capsule.bts_copyright?.trim();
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

  return (
    <>
    <BehindPage
      title={capsule.title}
      resetKey={capsule.id}
      onBack={onBack}
      hero={capsule.bts_hero && <StoryPhoto photo={capsule.bts_hero} className="story-behind-hero" alt="" framed />}
      facts={filmFacts(capsule.film)}
      description={capsule.film?.description}
      credits={capsule.bts_credits}
      rights={
        (copyright || capsule.bts_logo) && (
          <div className="story-behind-rights">
            {copyright && <p className="story-behind-copyright">{copyright}</p>}
            {capsule.bts_logo && (
              <StoryPhoto photo={capsule.bts_logo} className="story-behind-logo" alt="Distributor / production company logo" />
            )}
          </div>
        )
      }
      sections={sections}
      gallery={
        photos.length > 0 &&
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
        ))
      }
    />
    <PhotoViewer photos={photos} index={viewing} onIndex={setViewing} />
    </>
  );
}
