/**
 * AboutPanel -- the About pages' text: Life > Numbers, LGN Cinema, People and
 * FAQs, and Privacy, Terms & Accessibility. Each page is a list of sections (a heading and its
 * paragraphs) in order; People is three lists (Team, Board of Directors,
 * Advisory Council). The page layout, menu and photos stay fixed.
 *
 * Edits change a working copy only. The bar at the top says whether it
 * differs from what the site shows, previews it on the real page, and
 * publishes it (or discards it, back to the published version).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AboutPageKey, AboutSection, AdminAboutContent, Person, PersonCategory } from '../../types';
import type { PreviewMessage } from '../PreviewFrame';
import { formatLocal, parseNaiveUtc } from '../publishing';
import { PreviewWindow } from './PreviewPanel';
import { adminFetch } from '../adminClient';
import { Alert, DeleteControl, ListPanel, Note, PanelHead, Section } from './Fields';
import type { ListFieldSpec } from './Fields';
import { str } from './formState';

type SectionDraft = { heading: string; body: string };
type PersonDraft = {
  name: string;
  role: string;
  bio: string;
  film_lead: string;
  film_title: string;
  film_year: string;
  film_why: string;
  film_url: string;
};

const FORMAT_HELP = (
  <>
    Leave a blank line between paragraphs. <code>**The Library.**</code> sets a bold lead-in;{' '}
    <code>[Charliebird](https://...)</code> makes a link; <code>[For filmmakers](/?view=for-filmmakers)</code> links to
    a page here.
  </>
);

const SECTION_FIELDS: ListFieldSpec<SectionDraft>[] = [
  { key: 'heading', label: 'Heading', kind: 'text' },
  { key: 'body', label: 'Text', kind: 'textarea', rows: 6, help: FORMAT_HELP },
];

const FAQ_FIELDS: ListFieldSpec<SectionDraft>[] = [
  { key: 'heading', label: 'Question', kind: 'text', required: true },
  {
    key: 'body',
    label: 'Answer',
    kind: 'textarea',
    rows: 4,
    help: <>A question without an answer shows on the page but can't be opened. {FORMAT_HELP}</>,
  },
];

const LEGAL_FIELDS: ListFieldSpec<SectionDraft>[] = [
  { key: 'heading', label: 'Heading', kind: 'text', help: 'Leave empty for the intro.' },
  {
    key: 'body',
    label: 'Text',
    kind: 'textarea',
    rows: 10,
    help: <>Lines starting with "- " make a bulleted list. {FORMAT_HELP}</>,
  },
];

const TEXT_ONLY_FIELDS: ListFieldSpec<SectionDraft>[] = [
  { key: 'body', label: 'Text', kind: 'textarea', rows: 6, help: FORMAT_HELP },
];

const PERSON_FIELDS: ListFieldSpec<PersonDraft>[] = [
  { key: 'name', label: 'Name', kind: 'text', required: true },
  { key: 'role', label: 'Role', kind: 'text', placeholder: 'Founder and Executive Director' },
  { key: 'bio', label: 'Bio', kind: 'textarea', rows: 5 },
  { key: 'film_lead', label: 'Film line lead-in', kind: 'text', placeholder: 'A film that moved him' },
  { key: 'film_title', label: 'Film title', kind: 'text', help: 'Leave empty to hide the film line.' },
  { key: 'film_year', label: 'Film year', kind: 'text' },
  {
    key: 'film_why',
    label: 'Why',
    kind: 'text',
    help: 'Optional. One sentence on why the film moved them. Leave empty to hide.',
  },
  { key: 'film_url', label: 'Film link (optional)', kind: 'text', placeholder: 'https://' },
];

const toSectionDraft = (s: AboutSection): SectionDraft => ({ heading: str(s.heading), body: str(s.body) });
const toPersonDraft = (p: Person): PersonDraft => ({
  name: str(p.name),
  role: str(p.role),
  bio: str(p.bio),
  film_lead: str(p.film_lead),
  film_title: str(p.film_title),
  film_year: str(p.film_year),
  film_why: str(p.film_why),
  film_url: str(p.film_url),
});

const BLANK_SECTION: SectionDraft = { heading: '', body: '' };
const BLANK_PERSON: PersonDraft = {
  name: '',
  role: '',
  bio: '',
  film_lead: '',
  film_title: '',
  film_year: '',
  film_why: '',
  film_url: '',
};

type Tab = 'life-numbers' | 'lgn-cinema' | 'people' | 'faqs' | 'legal';
const TABS: { id: Tab; label: string }[] = [
  { id: 'life-numbers', label: 'Life > Numbers' },
  { id: 'lgn-cinema', label: 'LGN Cinema' },
  { id: 'people', label: 'People' },
  { id: 'faqs', label: 'FAQs' },
  { id: 'legal', label: 'Privacy, terms, accessibility' },
];
const GROUPS: { key: PersonCategory; label: string; singular: string }[] = [
  { key: 'team', label: 'Team', singular: 'team member' },
  { key: 'board', label: 'Board of Directors', singular: 'board member' },
  { key: 'advisory', label: 'Advisory Council', singular: 'council member' },
];

/** `about`: the four About pages, as tabs. `legal`: Privacy, Terms &
 *  Accessibility alone (a page of its own on the site, but its text shares the
 *  About pages' draft and Publish). */
export function AboutPanel({ pages }: { pages: 'about' | 'legal' }) {
  const [content, setContent] = useState<AdminAboutContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(pages === 'legal' ? 'legal' : 'life-numbers');
  const tabs = TABS.filter((t) => (pages === 'legal' ? t.id === 'legal' : t.id !== 'legal'));
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState<'publish' | 'discard' | null>(null);

  const load = useCallback(async () => {
    try {
      setContent(await adminFetch<AdminAboutContent>('/api/admin/about'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The About pages could not be loaded.');
    }
  }, []);

  const act = async (action: 'publish' | 'discard') => {
    setBusy(action);
    try {
      setContent(await adminFetch<AdminAboutContent>(`/api/admin/about/${action}`, { method: 'POST' }));
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `The About pages could not be ${action === 'publish' ? 'published' : 'reset'}.`,
      );
    } finally {
      setBusy(null);
    }
  };

  // The working copy as the preview frame takes it; a new object only when
  // the content or page changes, so the frame re-renders on a save.
  const previewMessage = useMemo<PreviewMessage | null>(
    () =>
      content
        ? {
            type: 'lgn-preview-about',
            content: { sections: content.sections, people: content.people, legal_updated_at: content.legal_updated_at },
            sub: tab,
          }
        : null,
    [content, tab],
  );
  const publishedAt = parseNaiveUtc(content?.published_at);
  const legalUpdatedAt = parseNaiveUtc(content?.legal_updated_at);

  useEffect(() => {
    void load();
  }, [load]);

  const sectionsOf = (page: AboutPageKey) => content?.sections.filter((s) => s.page === page) ?? [];

  const sectionList = (page: AboutPageKey, singular: string, fields = SECTION_FIELDS) => (
    <ListPanel<AboutSection, SectionDraft>
      items={sectionsOf(page)}
      singular={singular}
      collection="about_sections"
      createPath="/api/admin/about/sections"
      fixedBody={{ page }}
      fields={fields}
      toDraft={toSectionDraft}
      blank={BLANK_SECTION}
      nameKey={fields.some((f) => f.key === 'heading') ? 'heading' : 'body'}
      onSaved={load}
      reorderable
      emptyText={`No ${singular}s yet. Add the first one above.`}
    />
  );

  return (
    <div className="apnl">
      <PanelHead
        title={pages === 'legal' ? 'Privacy, terms, accessibility' : 'About pages'}
        description={
          <>
            {pages === 'legal'
              ? 'The Privacy, Terms & Accessibility page, from the site\u2019s footer.'
              : 'The text of the four About pages, in the order it appears.'}{' '}
            Your edits are saved as a draft: preview them on the real page, then publish to update the site. This page
            and the About pages publish together, so Publish here also publishes any About
            {pages === 'legal' ? '' : ' or Privacy'} edits waiting.{' '}
            <a href={tab === 'legal' ? '/?view=legal' : `/?view=about&sub=${tab}`} target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />

      {content && (
        <div className={`apnl-publish${content.has_unpublished_changes ? ' is-dirty' : ''}`} role="status">
          <p className="apnl-publish-text">
            {content.has_unpublished_changes ? (
              <>
                <strong>Unpublished changes.</strong> The site still shows the version published{' '}
                {publishedAt ? formatLocal(publishedAt) : 'before'}.
              </>
            ) : (
              <>
                <strong>Published.</strong> The site shows exactly this
                {publishedAt ? ` (published ${formatLocal(publishedAt)})` : ''}.
              </>
            )}
          </p>
          <div className="apnl-publish-actions">
            <button type="button" className="apnl-btn" onClick={() => setPreviewing((v) => !v)}>
              {previewing ? 'Hide preview' : 'Preview'}
            </button>
            <button
              type="button"
              className="apnl-btn apnl-btn--primary"
              disabled={!content.has_unpublished_changes || busy !== null}
              onClick={() => void act('publish')}
            >
              {busy === 'publish' ? 'Publishing...' : 'Publish'}
            </button>
            {content.has_unpublished_changes && content.published_at && (
              <DeleteControl
                label="Discard changes"
                question="Discard every unpublished change, back to the published version?"
                busy={busy !== null}
                onConfirm={() => void act('discard')}
              />
            )}
          </div>
        </div>
      )}

      {tabs.length > 1 && (
        <div className="admin-tabs" role="tablist" aria-label="About pages">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`admin-tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {previewing && previewMessage && (
        <PreviewWindow
          message={previewMessage}
          src="/admin/preview-frame"
          label={TABS.find((t) => t.id === tab)?.label ?? 'About'}
          stateLine={
            content?.has_unpublished_changes
              ? 'Draft -- your saved edits, not yet on the site.'
              : 'Published -- this is what visitors see now.'
          }
        />
      )}

      {error ? <Alert>{error}</Alert> : null}
      {!content && !error ? <Note>Loading...</Note> : null}

      {content && tab === 'life-numbers' && (
        <Section title="Sections">
          <Note>Under the Life &gt; Numbers wordmark, above the "Explore LGN Cinema" button.</Note>
          {sectionList('life-numbers', 'section')}
        </Section>
      )}

      {content && tab === 'lgn-cinema' && <Section title="Sections">{sectionList('lgn-cinema', 'section')}</Section>}

      {content &&
        tab === 'people' &&
        GROUPS.map((g) => (
          <Section key={g.key} title={g.label}>
            <ListPanel<Person, PersonDraft>
              items={content.people.filter((p) => p.category === g.key)}
              singular={g.singular}
              collection="people"
              createPath="/api/admin/about/people"
              fixedBody={{ category: g.key }}
              fields={PERSON_FIELDS}
              toDraft={toPersonDraft}
              blank={BLANK_PERSON}
              nameKey="name"
              onSaved={load}
              reorderable
              emptyText={`Nobody in ${g.label} yet. The heading is hidden on the site until someone is added.`}
            />
          </Section>
        ))}

      {content && tab === 'faqs' && (
        <>
          <Section title="Questions">{sectionList('faqs', 'question', FAQ_FIELDS)}</Section>
          <Section title="Credits">
            <Note>The small print under the questions.</Note>
            {sectionList('credits', 'credits block')}
          </Section>
        </>
      )}

      {content && tab === 'legal' && (
        <>
          <Note>
            "Last updated" on the page is set by itself: the day a publish last changed any text on this tab
            {legalUpdatedAt ? ` (now ${formatLocal(legalUpdatedAt)})` : ''}.
          </Note>
          <Section title="Sections">
            <Note>
              A section without a heading is the intro at the top. Each section with a heading (Privacy, Terms,
              Accessibility) is a dropdown. Lines starting with "- " make a bulleted list.
            </Note>
            {sectionList('legal', 'section', LEGAL_FIELDS)}
          </Section>
          <Section title="Contact">
            <Note>The left column, under the title.</Note>
            {sectionList('legal-contact', 'contact block', TEXT_ONLY_FIELDS)}
          </Section>
          <Section title="Small print">
            <Note>In grey under the contact block, above "Last updated".</Note>
            {sectionList('legal-note', 'note', TEXT_ONLY_FIELDS)}
          </Section>
        </>
      )}
    </div>
  );
}
