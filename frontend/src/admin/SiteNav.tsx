/**
 * The sidebar's cards under Storyboard, for what isn't a story:
 * - Feedback and requests (first, as it is what needs answering): notes from
 *   "Improve this question / section", reports on Storyboard stories, and
 *   filmmakers' requests to claim a guide;
 * - Site pages: the home page's demo video, the About pages, the pages of their own (A witness through
 *   time, Privacy / terms / accessibility, For filmmakers, Invest), the
 *   popups' text, and the Universal guide every story's Reflect and Practice
 *   share;
 * - Feature flags: the switches that turn features on or off for visitors.
 */
export const SITE_PAGES = ['home', 'about', 'witness', 'legal', 'filmmakers', 'invest', 'popups', 'guide', 'feedback', 'reports', 'requests', 'flags'] as const;
export type SitePage = (typeof SITE_PAGES)[number];

interface SiteNavProps {
  active: SitePage | null;
  /** Claim requests waiting for a reply. */
  waitingRequests: number;
  /** "Improve this question / section" notes not yet reviewed. */
  waitingFeedback: number;
  /** "Report this story" reports not yet reviewed. */
  waitingReports: number;
  /** The Feature flags row's line: which are off. */
  flagsSub: string;
  onOpen: (page: SitePage) => void;
}

const GROUPS: { title: string; pages: { id: SitePage; title: string; sub: string }[] }[] = [
  {
    title: 'Feedback and requests',
    pages: [
      { id: 'feedback', title: 'Feedback', sub: 'Improve this question / section' },
      { id: 'reports', title: 'Story reports', sub: 'Report this story, on the Storyboard' },
      { id: 'requests', title: 'Filmmaker requests', sub: 'Claims from the For filmmakers page' },
    ],
  },
  {
    title: 'Site pages',
    pages: [
      { id: 'home', title: 'Home page', sub: 'Demo video (i), logline capitals' },
      { id: 'about', title: 'About pages', sub: 'Life > Numbers, LGN Cinema, People, FAQs' },
      { id: 'witness', title: 'A witness through time', sub: 'The intro and the quotes, by era' },
      { id: 'legal', title: 'Privacy, terms, accessibility', sub: 'From the footer' },
      { id: 'filmmakers', title: 'For filmmakers', sub: 'The page’s text' },
      { id: 'invest', title: 'Invest', sub: 'The page’s text' },
      { id: 'popups', title: 'Popups', sub: 'Support, guides, LGN Presents and more' },
      { id: 'guide', title: 'Universal guide', sub: 'Reflect and Practice for every story' },
    ],
  },
  {
    title: 'Feature flags',
    pages: [{ id: 'flags', title: 'Flags', sub: '' }],
  },
];

export function SiteNav({ active, waitingRequests, waitingFeedback, waitingReports, flagsSub, onOpen }: SiteNavProps) {
  return (
    <>
      {GROUPS.map((group) => (
        <section key={group.title} className="admin-picker admin-sb-nav" aria-label={group.title}>
          <h2 className="admin-section-title">{group.title}</h2>
          {group.pages.map((p) => {
            const count =
              p.id === 'requests' ? waitingRequests : p.id === 'feedback' ? waitingFeedback : p.id === 'reports' ? waitingReports : 0;
            return (
              <button
                key={p.id}
                type="button"
                className={`admin-capsule-row admin-sb-nav-row${active === p.id ? ' is-selected' : ''}`}
                aria-current={active === p.id ? 'page' : undefined}
                onClick={() => onOpen(p.id)}
              >
                <span>
                  <span className="admin-sb-nav-title">{p.title}</span>
                  <span className="admin-sb-nav-sub">{count > 0 ? `${count} waiting` : p.id === 'flags' ? flagsSub : p.sub}</span>
                </span>
                {count > 0 && (
                  <span className="admin-count" aria-hidden="true">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </section>
      ))}
    </>
  );
}
