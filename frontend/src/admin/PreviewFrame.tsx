/**
 * PreviewFrame -- the page the admin Preview tab loads inside its iframe.
 *
 * The public layout is measured against the browser window (`--dp` is
 * 100vw / 1920, and the columns are placed from the page centre), so it can
 * only look right in a window of its own. The Preview tab therefore gives it
 * one: an iframe the size of a real screen, scaled down to fit. Inside it, this page
 * renders the story the way App does -- header, story page, footer -- so vw,
 * media queries and `document` all mean what they mean on the real site, and
 * a phone-sized one gets the phone layout (client.ts).
 *
 * It holds no data of its own and fetches nothing. The admin posts it the
 * saved story -- or the About pages' working copy -- over postMessage, and
 * only a same-origin parent is listened to, so opening /admin/preview-frame
 * directly shows an empty page: nothing unpublished is exposed by this route.
 */
import { CareNote } from '../components/campfire/CareNote';
import { useEffect, useState } from 'react';
import { FilmCard, TeaserCard } from '../components/campfire/CampfireHome';
import { hasBehindTheScenes, StoryBehind } from '../components/campfire/StoryBehind';
import { PhotoLoaderContext } from '../components/campfire/StoryPhoto';
import { StoryPractice } from '../components/campfire/StoryPractice';
import { StoryReflect } from '../components/campfire/StoryReflect';
import { StoryFoot, StoryShell } from '../components/campfire/StoryShell';
import { StoryWatch } from '../components/campfire/StoryWatch';
import type { StorySection } from '../components/campfire/campfire';
import { SiteFooter } from '../components/chrome/SiteFooter';
import { SiteHeader } from '../components/chrome/SiteHeader';
import type { AboutContent, CapsuleDetail, CapsulePhoto } from '../types';
import { MobileHeader } from '../mobile/MobileHeader';
import { useClient } from '../client';
import { AboutPage } from '../components/about/AboutPage';
import { LegalPage } from '../components/about/LegalPage';
import type { AboutSubView, SiteView } from '../components/chrome/SiteHeader';
import { API_URL, getToken } from './adminClient';

/** What the admin sends: a story (the Preview tab), or an About page's
 *  working copy (About pages > Preview). */
export type PreviewMessage =
  | { type: 'lgn-preview'; capsule: CapsuleDetail }
  | { type: 'lgn-preview-about'; content: AboutContent; sub: AboutPreviewPage };

/** An About page, or Privacy, Terms & Accessibility (its text is edited with
 *  the About pages', though on the site it is a page of its own). */
export type AboutPreviewPage = AboutSubView | 'legal';

/** What this page sends once it is listening, so the tab knows to post. */
export const PREVIEW_READY = 'lgn-preview-ready';

const noop = () => {};

/** The site's header, the phone's or desktop's, as App picks it. */
function PreviewHeader({ view }: { view: SiteView }) {
  const Header = useClient() === 'mobile' ? MobileHeader : SiteHeader;
  return <Header currentView={view} theme="light" onNavigate={noop} />;
}

async function loadAdminPhoto(photo: CapsulePhoto): Promise<Blob | null> {
  const token = getToken();
  const res = await fetch(`${API_URL}/api/admin/capsule-photos/${photo.id}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return res.ok ? res.blob() : null;
}

export function PreviewFrame() {
  const [data, setData] = useState<PreviewMessage | null>(null);
  // The Preview tab's second window opens on Behind the film (?section=making).
  const [section, setSection] = useState<StorySection>(() =>
    new URLSearchParams(window.location.search).get('section') === 'making' ? 'making' : 'watch',
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const msg = event.data as PreviewMessage | undefined;
      if (msg?.type === 'lgn-preview' || msg?.type === 'lgn-preview-about') setData(msg);
    };
    window.addEventListener('message', onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: PREVIEW_READY }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
  }, []);

  if (!data) return null;
  if (data.type === 'lgn-preview-about') return <AboutPreview content={data.content} sub={data.sub} />;
  const { capsule } = data;

  if (new URLSearchParams(window.location.search).get('section') === 'cards') return <CardsPreview capsule={capsule} />;

  const page =
    section === 'making' ? (
      <StoryBehind capsule={capsule} onBack={() => setSection('watch')} />
    ) : (
      <StoryShell
        capsule={capsule}
        section={section}
        onSelectSection={setSection}
        onBackToCampfire={noop}
        gemeTuning={null}
        gemeTuningVersion={0}
        careNote={capsule.care_note_shown ? <CareNote words={capsule.care_note} /> : undefined}
        leftFoot={
          <StoryFoot
            interviewUrl={capsule.spark_url}
            onOpenMaking={hasBehindTheScenes(capsule) ? () => setSection('making') : undefined}
          />
        }
      >
        {section === 'watch' && <StoryWatch capsule={capsule} onReflect={() => setSection('reflect')} />}
        {section === 'reflect' && <StoryReflect capsule={capsule} onShare={noop} />}
        {section === 'practice' && <StoryPractice capsule={capsule} onShare={noop} />}
      </StoryShell>
    );

  return (
    <>
      <PreviewHeader view="capsule" />
      <div className="page-body" style={{ position: 'relative', flexGrow: 1 }}>
        <main>
          {/* An unpublished story's photos aren't public: fetch them with the
              admin token instead. */}
          <PhotoLoaderContext.Provider value={loadAdminPhoto}>{page}</PhotoLoaderContext.Provider>
        </main>
        <SiteFooter theme="light" onNavigate={noop} onOpenAbout={noop} />
      </div>
    </>
  );
}

/** A story photo as an object URL fetched with the admin token (an
 *  unpublished story's photos aren't public). */
function useAdminPhotoUrl(photo: CapsulePhoto | null | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  const id = photo?.id;
  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    let made: string | undefined;
    let alive = true;
    void loadAdminPhoto(photo).then((blob) => {
      if (!blob || !alive) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
    // The photo is the same while its id is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return url;
}

/** The story's cards on the home page, at their size there: as it shows once
 *  live, and (when it has one) its teaser before release. */
function CardsPreview({ capsule }: { capsule: CapsuleDetail }) {
  const poster = useAdminPhotoUrl(capsule.poster);
  const teaserImage = useAdminPhotoUrl(capsule.teaser_image);
  const title = capsule.teaser_title?.trim();
  const text = capsule.teaser_text?.trim();
  const hasTeaser = Boolean(title || text || capsule.teaser_image);
  const mobile = useClient() === 'mobile';
  // Phones: CampfireHome.css's 310 x 500, one under the other.
  const slot = mobile
    ? { width: 310, height: 500 }
    : { width: 'calc(642 * var(--dp))', height: 'calc(825 * var(--dp))' };
  const layout = mobile
    ? { flexDirection: 'column' as const, gap: 40, padding: '40px var(--grid-margin)' }
    : { gap: 'calc(78 * var(--dp))', padding: '80px calc(80 * var(--dp))' };
  return (
    <div className="campfire-home" style={{ display: 'flex', ...layout }}>
      <div>
        <p className="lgn-label" style={{ marginBottom: 16 }}>Live</p>
        <div style={slot}>
          <FilmCard story={capsule} detail={capsule} interactive={false} onClick={noop} stillSrc={capsule.poster ? poster ?? '' : undefined} />
        </div>
      </div>
      {hasTeaser && (
        <div>
          <p className="lgn-label" style={{ marginBottom: 16 }}>Before release</p>
          <div style={slot}>
            <TeaserCard teaser={{ month: capsule.month, title, text, image_crop: capsule.teaser_image?.crop }} stillSrc={teaserImage} />
          </div>
        </div>
      )}
    </div>
  );
}

/** An About page (or the legal page) as the site renders it, from the working
 *  copy. The menu and footer work inside the frame; the admin's page tabs
 *  choose where it starts. */
function AboutPreview({ content, sub }: { content: AboutContent; sub: AboutPreviewPage }) {
  const [page, setPage] = useState<AboutPreviewPage>(sub);
  useEffect(() => setPage(sub), [sub]);
  return (
    <>
      <PreviewHeader view={page === 'legal' ? 'legal' : 'about'} />
      <div className="page-body" style={{ position: 'relative', flexGrow: 1 }}>
        <main>
          {page === 'legal' ? (
            <LegalPage content={content} />
          ) : (
            <AboutPage sub={page} onSelect={setPage} content={content} />
          )}
        </main>
        <SiteFooter
          theme="light"
          onNavigate={(view) => view === 'legal' && setPage('legal')}
          onOpenAbout={setPage}
        />
      </div>
    </>
  );
}
