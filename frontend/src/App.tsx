import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { GemeTuningPanel } from './components/GemeTuningPanel';
import { SiteHeader, type AboutSubView, type SiteView } from './components/chrome/SiteHeader';
import { AboutPage } from './components/about/AboutPage';
import { LegalPage } from './components/about/LegalPage';
import { WitnessPage } from './components/witness/WitnessPage';
import { InvestPage } from './components/invest/InvestPage';
import { FilmmakersPage } from './components/filmmakers/FilmmakersPage';
import type { PickedFilm } from './components/forms/FilmPicker';
import { SiteFooter } from './components/chrome/SiteFooter';
import { MobileHeader } from './mobile/MobileHeader';
import { forceClient, useClient } from './client';
import { CampfireHome } from './components/campfire/CampfireHome';
import { StoryFoot, StoryShell } from './components/campfire/StoryShell';
import { StoryWatch } from './components/campfire/StoryWatch';
import { hasBehindTheScenes, StoryBehind } from './components/campfire/StoryBehind';
import { StoryReflect } from './components/campfire/StoryReflect';
import { StoryPractice } from './components/campfire/StoryPractice';
import { Storyboard } from './components/campfire/Storyboard';
import { StoryboardStrip, storyStrip, type StoryTags } from './components/campfire/StoryboardStrip';
import { FilmPage } from './components/beyond/FilmPage';
import { CareNote } from './components/campfire/CareNote';
import { fetchFeatures } from './components/beyond/features';
import { VALID_STORY_SECTIONS, type StorySection } from './components/campfire/campfire';
import type { CapsuleDetail, CapsuleSummary, GemeTuning } from './types';
import { API_URL } from './api';

// Renders inline inset:0 within the current page's own wrapper element (not a separate
// full-page overlay) so its columns/rows always match that wrapper's real box -- whatever
// its actual padding/aspect-ratio/height happens to be -- instead of independently guessing it.
const GridOverlay = ({ cols, rows }: { cols: number; rows: number }) => (
  <div className={`dev-grid-overlay ${cols === 12 ? 'mode-home' : 'mode-internal'}`}>
    <div className="dev-grid-cols-layer">
      {Array.from({ length: cols }).map((_, i) => (
        <div key={`col-${i}`} className={`dev-grid-col col-${i + 1}`}>
          <span className="dev-grid-label">Col {i + 1}</span>
        </div>
      ))}
    </div>
    <div className="dev-grid-rows-layer">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="dev-grid-row">
          <span className="dev-grid-label">R{i + 1}</span>
        </div>
      ))}
    </div>
  </div>
);



// `capsule` is a single story's page; `campfire` is the hub listing them. The
// backend still calls stories capsules, and so does this view name.
const VALID_VIEWS = ['campfire', 'capsule', 'storyboard', 'timeline', 'about', 'invest', 'for-filmmakers', 'legal', 'film'] as const;
const VALID_ABOUT_SUBVIEWS = ['life-numbers', 'lgn-cinema', 'people', 'faqs', 'credits'] as const;

/**
 * Views that open in a theme other than light. Everything absent from this map
 * gets `light`.
 *
 * "A Witness through Time" was designed dark -- see the paired light/dark
 * frames in `design/31_nodes_export`. It is the page's own presentation, not a
 * visitor preference, so it is keyed off the view rather than stored anywhere.
 */
const VIEW_DEFAULT_THEME: Partial<Record<typeof VALID_VIEWS[number], 'light' | 'dark'>> = {
  timeline: 'dark',
};

function App() {
  const client = useClient();
  // Navigation / Router States
  // The page lives in the URL: ?view= (page), ?sub= (About tab), ?story= (which
  // story) and ?section= (its tab). They are read here on load, and kept in
  // sync below, so a refresh reopens the same page and Back/Forward work.
  const [currentView, setCurrentView] = useState<SiteView>(() => {
    const viewParam = new URLSearchParams(window.location.search).get('view');
    return (VALID_VIEWS as readonly string[]).includes(viewParam || '') ? (viewParam as typeof VALID_VIEWS[number]) : 'campfire';
  });
  // Beyond the Screen: which outside film (TMDB id) the film view shows.
  const [filmId, setFilmId] = useState<number | null>(() => {
    const id = Number(new URLSearchParams(window.location.search).get('tmdb'));
    return Number.isInteger(id) && id > 0 ? id : null;
  });
  const [aboutSubView, setAboutSubView] = useState<AboutSubView>(() => {
    const subParam = new URLSearchParams(window.location.search).get('sub');
    return (VALID_ABOUT_SUBVIEWS as readonly string[]).includes(subParam || '') ? (subParam as typeof VALID_ABOUT_SUBVIEWS[number]) : 'life-numbers';
  });

  // Database API States
  const [activeCapsule, setActiveCapsule] = useState<CapsuleDetail | null>(null);
  // "Claim its guide >" on Behind the film: For filmmakers with that film
  // chosen; forgotten once the visitor leaves the page.
  const [claimFilm, setClaimFilm] = useState<PickedFilm | null>(null);
  useEffect(() => {
    if (currentView !== 'for-filmmakers') setClaimFilm(null);
  }, [currentView]);
  const activeCapsuleIdRef = useRef<number | null>(null);
  activeCapsuleIdRef.current = activeCapsule?.id ?? null;
  const [allCapsules, setAllCapsules] = useState<CapsuleSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  /** Beyond the Screen on or off (an admin switch); null until the server has said. */
  const [beyondOn, setBeyondOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Determine if we are in a development environment or debugging mode
  const isDev = import.meta.env.DEV ||
                window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1' ||
                new URLSearchParams(window.location.search).get('debug') === 'true' ||
                new URLSearchParams(window.location.search).get('dev') === 'true';

  // Tabbed Navigation state for Capsule view is managed in parent/components

  // Which section of a story page is showing. ?section= sets it for QA; the old
  // ?action= is still read, and its retired values (discuss, gather) fall back
  // to Watch rather than to a section that no longer exists.
  const [storySection, setStorySection] = useState<StorySection>(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('section') || params.get('action');
    return (VALID_STORY_SECTIONS as readonly string[]).includes(raw || '') ? (raw as StorySection) : 'watch';
  });
  const [showGridOverlay, setShowGridOverlay] = useState<boolean>(() => {
    const gridParam = new URLSearchParams(window.location.search).get('grid');
    return gridParam === 'true' || gridParam === '1';
  });

  // Geme tuning (dev only). The panel edits Geme's persona and parameters for the
  // next conversation; the server only honours them where GEME_DEBUG is on, which
  // is also what gates the toggle appearing at all. Drafts are kept in
  // localStorage so a page reload doesn't lose wording someone was working on.
  const [gemeDebugAvailable, setGemeDebugAvailable] = useState(false);
  const [gemeTuningOpen, setGemeTuningOpen] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('geme') === 'tuning' || params.get('tune') === 'geme';
  });
  const [gemeTuning, setGemeTuning] = useState<GemeTuning | null>(() => {
    try {
      const saved = localStorage.getItem('lgn_geme_tuning');
      return saved ? (JSON.parse(saved) as GemeTuning) : null;
    } catch {
      return null;
    }
  });
  const [gemeTuningVersion, setGemeTuningVersion] = useState(0);

  useEffect(() => {
    fetch(`${API_URL}/api/geme/status`)
      .then((res) => (res.ok ? res.json() : { debug: false }))
      .then((data) => setGemeDebugAvailable(Boolean(data.debug)))
      .catch(() => setGemeDebugAvailable(false));
  }, []);

  const handleApplyGemeTuning = (tuning: GemeTuning | null) => {
    setGemeTuning(tuning);
    setGemeTuningVersion((v) => v + 1);
    if (tuning) localStorage.setItem('lgn_geme_tuning', JSON.stringify(tuning));
    else localStorage.removeItem('lgn_geme_tuning');
  };

  // Theme. The view decides (VIEW_DEFAULT_THEME above) unless something has
  // explicitly asked for one: ?theme=dark / ?dark=true, or the dev toggle.
  //
  // The override is deliberately NOT persisted. It used to be written to
  // localStorage on every render, which meant a stored value could never be
  // told apart from the default -- so any browser that had ever loaded the site
  // carried a "preference" it had never expressed, and that would now suppress
  // the timeline's dark default forever. Since the only way to set it is a
  // dev-only button, per-session is the honest lifetime; `?theme=` survives a
  // reload on its own by living in the URL.
  const [themeOverride, setThemeOverride] = useState<'light' | 'dark' | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const themeParam = params.get('theme') || (params.get('dark') === 'true' || params.get('dark') === '1' ? 'dark' : null);
    if (themeParam === 'dark') return 'dark';
    if (themeParam === 'light') return 'light';
    return null;
  });

  const theme: 'light' | 'dark' = themeOverride ?? VIEW_DEFAULT_THEME[currentView] ?? 'light';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Views are swapped in place rather than routed, so the browser has no
  // navigation to hang a scroll reset on and simply keeps the offset from the
  // page you left. Every footer link is by definition at the bottom of a
  // scrolled page, so following one used to drop you into the middle of the
  // next view. Reset on every view change instead.
  //
  // Scoped to `currentView` on purpose: the About sub-views and the capsule
  // sections are tabs within a page, and yanking the page to the top when
  // someone switches tab is its own annoyance.
  // A film page's "< LGN Presents" goes back to the LGN Presents section of the landing
  // page, not its top (UX). Set just before the view changes.
  const scrollToPresents = useRef(false);

  // A layout effect, so a page that opens further down (Behind the film) has
  // the last word.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (currentView === 'campfire' && scrollToPresents.current) {
      scrollToPresents.current = false;
      const section = document.querySelector('.cf-presents');
      if (section) window.scrollTo(0, section.getBoundingClientRect().top + window.scrollY - 40);
    }
  }, [currentView]);

  // Toggle Grid Overlay keyboard shortcut (Ctrl+G or Alt+G)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.altKey) && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setShowGridOverlay(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  // Fetch active capsule and all capsules
  const fetchData = async (capsuleId?: number) => {
    setLoading(true);
    setError(null);
    try {
      const capsuleEndpoint = capsuleId
        ? `${API_URL}/api/capsules/${capsuleId}`
        : `${API_URL}/api/capsules/active`;

      let capsuleRes = await fetch(capsuleEndpoint);
      // A ?story= that no longer exists (or isn't published) falls back to the
      // current story rather than an error page.
      if (!capsuleRes.ok && capsuleId) capsuleRes = await fetch(`${API_URL}/api/capsules/active`);
      if (!capsuleRes.ok) {
        throw new Error(`Failed to fetch capsule detail: ${capsuleRes.statusText}`);
      }
      const capsuleData = await capsuleRes.json();
      setActiveCapsule(capsuleData);

      const listRes = await fetch(`${API_URL}/api/capsules`);
      if (listRes.ok) {
        const listData = await listRes.json();
        setAllCapsules(listData);
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred while loading application data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const story = Number(new URLSearchParams(window.location.search).get('story'));
    fetchData(Number.isInteger(story) && story > 0 ? story : undefined);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchFeatures(controller.signal).then((f) => {
      if (!controller.signal.aborted) setBeyondOn(f.beyondTheScreen);
    });
    return () => controller.abort();
  }, []);

  // A link to the Credits tab means nothing while there is nothing to credit
  // (Beyond the Screen off): land on the first tab, not an empty page.
  useEffect(() => {
    if (beyondOn === false && aboutSubView === 'credits') setAboutSubView('life-numbers');
  }, [beyondOn, aboutSubView]);

  /* ---- the URL <-> page sync ----
   * Every navigation writes the page into the address bar, so a refresh
   * reopens it and Back/Forward step through pages. Only our own keys are
   * touched; testing params (?theme=, ?grid=, ?modal=, ...) are left as-is. */
  const NAV_KEYS = ['view', 'sub', 'story', 'section', 'action', 'tmdb'];
  const navSearch = (() => {
    const params = new URLSearchParams(window.location.search);
    // While a story is still loading, keep the ?story= already in the URL --
    // dropping it for a moment would add a stray step to the history.
    const pendingStory = params.get('story');
    NAV_KEYS.forEach((k) => params.delete(k));
    // The landing page (Go Beyond) is the bare URL.
    if (currentView !== 'campfire') params.set('view', currentView);
    if (currentView === 'about') params.set('sub', aboutSubView);
    if (['capsule', 'storyboard'].includes(currentView)) {
      const story = activeCapsule ? String(activeCapsule.id) : pendingStory;
      if (story) params.set('story', story);
    }
    if (currentView === 'capsule') params.set('section', storySection);
    if (currentView === 'film' && filmId) params.set('tmdb', String(filmId));
    const query = params.toString();
    return query ? `?${query}` : '';
  })();
  const firstNavSync = useRef(true);
  const restoringFromHistory = useRef(false);

  useEffect(() => {
    if (navSearch === window.location.search) return;
    const url = `${window.location.pathname}${navSearch}${window.location.hash}`;
    // The first write only fills in what the load implied (e.g. ?story=);
    // the page restored by Back/Forward must not push a new entry either.
    if (firstNavSync.current || restoringFromHistory.current) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
    firstNavSync.current = false;
    restoringFromHistory.current = false;
  }, [navSearch]);

  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const view = params.get('view') || 'campfire';
      const sub = params.get('sub');
      const section = params.get('section');
      const story = Number(params.get('story'));
      const tmdb = Number(params.get('tmdb'));
      restoringFromHistory.current = true;
      setFilmId(Number.isInteger(tmdb) && tmdb > 0 ? tmdb : null);
      setCurrentView((VALID_VIEWS as readonly string[]).includes(view) ? (view as SiteView) : 'campfire');
      if ((VALID_ABOUT_SUBVIEWS as readonly string[]).includes(sub || '')) {
        setAboutSubView(sub as typeof VALID_ABOUT_SUBVIEWS[number]);
      }
      if ((VALID_STORY_SECTIONS as readonly string[]).includes(section || '')) {
        setStorySection(section as StorySection);
      }
      if (Number.isInteger(story) && story > 0 && story !== activeCapsuleIdRef.current) fetchData(story);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // The Storyboard form on a film's page (StoryboardStrip), and what it opens
  // tagged with; null while closed. Reflect's and Practice's "Share" open it
  // too, with their circle.
  const [addingStory, setAddingStory] = useState<StoryTags | null>(null);
  useEffect(() => setAddingStory(null), [currentView, storySection]);

  const handleCapsuleSelect = (id: number) => {
    fetchData(id);
  };

  /** Open the page for any other film, by its TMDB id. */
  const openFilm = (tmdbId: number) => {
    setFilmId(tmdbId);
    setCurrentView('film');
  };

  /** Open one story's page, loading it first if it isn't the one on screen. */
  const openStory = (id: number, section: StorySection = 'watch') => {
    if (activeCapsule?.id !== id) handleCapsuleSelect(id);
    setStorySection(section);
    setCurrentView('capsule');
  };






  /** The header's (and the phone menu's) links. About always opens on its
   *  first page, Life > Numbers, wherever the visitor left it (UX). */
  const navigateFromHeader = (view: SiteView) => {
    if (view === 'about') setAboutSubView('life-numbers');
    navigate(view);
  };

  /** Header and footer links. Every LGN logo leads home (UX); on the home
   *  page already, it takes you back to its top instead of doing nothing. */
  const navigate = (view: SiteView) => {
    if (view === currentView && view === 'campfire') {
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    setCurrentView(view);
  };

  const renderActiveView = () => {
    if (loading || beyondOn === null) {
      return (
        <div className="loading-container">
          <div className="spinner"></div>
          <p>Loading platform...</p>
        </div>
      );
    }

    if (error || !activeCapsule) {
      return (
        <div className="error-container">
          <h2 className="error-title">Unable to load LGN Platform</h2>
          <p className="error-msg">{error || 'No active capsule was found in the database.'}</p>
          <button className="lgn-btn" onClick={() => fetchData()}>
            Try again
          </button>
        </div>
      );
    }

    switch (currentView) {
      case 'campfire':
        return (
          <CampfireHome
            stories={allCapsules}
            theme={theme}
            onOpenStory={(id) => openStory(id)}
            onOpenFilm={openFilm}
            beyondEnabled={beyondOn}
            onOpenFilmmakers={() => setCurrentView('for-filmmakers')}
            onOpenAbout={(sub) => {
              setAboutSubView(sub);
              setCurrentView('about');
            }}
          />
        );

      case 'capsule': {
        if (storySection === 'making') {
          return (
            <StoryBehind
              capsule={activeCapsule}
              onBack={() => setStorySection('watch')}
              onClaimGuide={() => {
                setClaimFilm({ title: activeCapsule.title, year: '', capsuleId: activeCapsule.id });
                setCurrentView('for-filmmakers');
              }}
            />
          );
        }
        return (
          <StoryShell
            capsule={activeCapsule}
            section={storySection}
            onSelectSection={setStorySection}
            onBackToCampfire={() => {
              scrollToPresents.current = true;
              setCurrentView('campfire');
            }}
            gemeTuning={gemeTuning}
            gemeTuningVersion={gemeTuningVersion}
            onOpenFilmmakers={() => setCurrentView('for-filmmakers')}
            careNote={activeCapsule.care_note_shown ? <CareNote words={activeCapsule.care_note} /> : undefined}
            leftFoot={
              <StoryFoot
                interviewUrl={activeCapsule.spark_url}
                onOpenMaking={hasBehindTheScenes(activeCapsule) ? () => setStorySection('making') : undefined}
              />
            }
            storyboard={
              <StoryboardStrip
                key={activeCapsule.id}
                film={storyStrip(activeCapsule)}
                films={allCapsules}
                filmSearch={beyondOn === true}
                section={storySection}
                adding={addingStory}
                onAdding={setAddingStory}
                onWatch={() => setStorySection('watch')}
              />
            }
          >
            {storySection === 'watch' && (
              <StoryWatch capsule={activeCapsule} onReflect={() => setStorySection('reflect')} />
            )}
            {storySection === 'reflect' && (
              <StoryReflect capsule={activeCapsule} onShare={(dimension, text) => setAddingStory({ engagement: 'reflect', dimension, text })} />
            )}
            {storySection === 'practice' && (
              <StoryPractice capsule={activeCapsule} onShare={(dimension) => setAddingStory({ engagement: 'practice', dimension })} />
            )}
          </StoryShell>
        );
      }

      case 'film':
        // Switched off, or a bad or missing ?tmdb=: nothing to show, so back to
        // the landing page (an old link to a film page lands there when the
        // feature is off).
        if (!beyondOn || !filmId) {
          setTimeout(() => setCurrentView('campfire'), 0);
          return null;
        }
        return (
          <FilmPage
            key={filmId}
            tmdbId={filmId}
            films={allCapsules}
            onBackToCampfire={() => setCurrentView('campfire')}
            onOpenFilm={openFilm}
            onOpenStory={(id) => openStory(id)}
            onOpenFilmmakers={() => setCurrentView('for-filmmakers')}
            onClaimGuide={(film) => {
              setClaimFilm(film);
              setCurrentView('for-filmmakers');
            }}
          />
        );

      case 'storyboard':
        return (
          <Storyboard
            capsule={activeCapsule}
            films={allCapsules}
            onOpenFilm={(id) => openStory(id)}
            filmSearch={beyondOn === true}
          />
        );

      case 'timeline':
        return <WitnessPage />;

      case 'for-filmmakers':
        return <FilmmakersPage key={claimFilm?.capsuleId ?? claimFilm?.tmdbId ?? 0} films={allCapsules} initialFilm={claimFilm} filmSearch={beyondOn === true} />;

      case 'about':
        return <AboutPage sub={aboutSubView} onSelect={setAboutSubView} showCredits={beyondOn === true} />;

      case 'legal':
        return <LegalPage />;

      case 'invest':
        return (
          <InvestPage
            onOpenStoryboard={() => setCurrentView('storyboard')}
            onOpenFilmmakers={() => setCurrentView('for-filmmakers')}
          />
        );
    }
  };


  return (
    <>
      {client === 'mobile' ? (
        <MobileHeader currentView={currentView} theme={theme} onNavigate={navigateFromHeader} />
      ) : (
        <SiteHeader currentView={currentView} theme={theme} onNavigate={navigateFromHeader} />
      )}

      <div className="page-body" style={{ position: 'relative', flexGrow: 1 }}>
      <main className={['campfire', 'capsule', 'film', 'storyboard', 'invest', 'timeline', 'about', 'for-filmmakers', 'legal'].includes(currentView) ? '' : 'container'}>
        {renderActiveView()}
      </main>

      <SiteFooter
        theme={theme}
        onNavigate={navigate}
        onOpenAbout={(sub) => {
          setAboutSubView(sub);
          setCurrentView('about');
        }}
      />

      {showGridOverlay && <GridOverlay cols={6} rows={3} />}
      </div>

      {isDev && (
        <>
          <button
            className="grid-toggle-btn"
            style={{ bottom: '228px' }}
            onClick={() => forceClient(client === 'mobile' ? 'desktop' : 'mobile')}
            title="Force the phone or desktop layout (?client=)"
          >
            <span>{client === 'mobile' ? '📱' : '🖥️'}</span>
            <span>Layout: {client === 'mobile' ? 'Phone' : 'Desktop'}</span>
          </button>

          <button
            className="grid-toggle-btn"
            style={{ bottom: '76px' }}
            onClick={() => setThemeOverride(theme === 'light' ? 'dark' : 'light')}
            title="Toggle Light / Dark Theme"
          >
            <span>{theme === 'light' ? '☀️' : '🌙'}</span>
            <span>Theme: {theme === 'light' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            className={`grid-toggle-btn${showGridOverlay ? ' active' : ''}`}
            onClick={() => setShowGridOverlay(!showGridOverlay)}
            title="Toggle 6-Column Grid Overlay (Ctrl+G)"
          >
            <span>🌐</span>
            <span>Grid Overlay {showGridOverlay ? 'ON' : 'OFF'}</span>
          </button>

          {/* Only where the server accepts tuning overrides -- i.e. GEME_DEBUG,
              which is set for local development and nowhere else. */}
          {gemeDebugAvailable && (
            <button
              className={`grid-toggle-btn${gemeTuning ? ' active' : ''}`}
              style={{ bottom: '152px' }}
              onClick={() => setGemeTuningOpen(true)}
              title="Edit Geme's persona and parameters, then test them live"
            >
              <span>🧪</span>
              <span>Geme Tuning{gemeTuning ? ' •' : ''}</span>
            </button>
          )}
        </>
      )}

      {gemeTuningOpen && gemeDebugAvailable && (
        <GemeTuningPanel
          capsuleId={activeCapsule?.id}
          tuning={gemeTuning}
          onApply={handleApplyGemeTuning}
          onClose={() => setGemeTuningOpen(false)}
        />
      )}
    </>
  );
}

export default App;
