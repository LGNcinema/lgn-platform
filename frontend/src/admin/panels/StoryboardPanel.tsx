/**
 * StoryboardPanel -- review what visitors shared on the storyboard.
 *
 * Two places use it: a story's own Storyboard tab (`capsuleId` set), and the
 * central review page at /admin/storyboard (`capsuleId` null), which lists
 * every story's submissions grouped by story.
 *
 * Nothing a visitor submits is public until it is approved here. Three lists
 * -- Waiting for review, On the storyboard, Declined -- and every card has one
 * obvious next action. Each submission is shown as it will look on the
 * Storyboard, with the reviewer's tools beside it: the Self / Neighbor / World
 * tag (set it before approving), the author's email if they left one, and
 * spam hints worked out by the server. "Edit" corrects the text, name, city
 * or typed film in any of the three lists, with the card showing the result
 * as it is typed.
 *
 * Memory: the lists carry no images. Each photo is fetched on its own, only
 * for cards actually rendered, and released when the card goes away.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CapsuleSummary, Dimension } from '../../types';
import { DIMENSIONS } from '../../components/campfire/campfire';
import { AdminApiError, API_URL, adminFetch, getToken } from '../adminClient';
import { Alert, FormRow, PanelHead, TextArea, TextField } from './Fields';
import { useDirtyRegistration } from './formState';
import { SiteTextsForm } from './SiteTextsForm';

type Status = 'pending' | 'approved' | 'declined';

/** Stories about films that aren't LGN's: the API's capsule_id 0 (their own
 *  capsule_id is null; the film is film_title / film_year). */
const OTHER_FILMS = 0;

interface Submission {
  id: number;
  capsule_id: number | null;
  film_title: string | null;
  film_year: string | null;
  tmdb_id: number | null;
  content: string | null;
  author_name: string | null;
  author_last_name: string | null;
  /** "Share without my name": shown as "A neighbor". */
  is_anonymous: boolean;
  author_location: string | null;
  author_email: string | null;
  status: Status;
  /** Always true for new submissions; older ones could opt out. */
  consent_to_share: boolean;
  has_photo: boolean;
  created_at: string | null;
  reviewed_at: string | null;
  dimension: Dimension | null;
  /** The author's optional tags (watch / reflect / practice; other films). */
  engagement: 'watch' | 'reflect' | 'practice' | null;
  extra_films: { title: string; year?: string | null; capsule_id?: number | null }[];
  spam_reasons: string[];
}

/** What "Edit" can change; the lengths are the API's. */
type Edits = Pick<Submission, 'content' | 'author_name' | 'author_last_name' | 'author_location' | 'film_title' | 'film_year'>;
const EDITABLE: { key: keyof Edits; max: number; label: string }[] = [
  { key: 'content', max: 5000, label: 'story' },
  { key: 'author_name', max: 60, label: 'first name' },
  { key: 'author_last_name', max: 60, label: 'last name' },
  { key: 'author_location', max: 80, label: 'city' },
  { key: 'film_title', max: 200, label: 'film' },
  { key: 'film_year', max: 10, label: 'year' },
];

/** The fields that differ from what is saved. */
const changesIn = (item: Submission, edits: Edits): Partial<Edits> =>
  Object.fromEntries(EDITABLE.filter(({ key }) => (item[key] ?? '') !== (edits[key] ?? '')).map(({ key }) => [key, edits[key]]));

const FILTERS: { id: Status; label: string; empty: string }[] = [
  { id: 'pending', label: 'Waiting for review', empty: 'Nothing is waiting for review. New submissions will appear here.' },
  { id: 'approved', label: 'On the storyboard', empty: 'No stories are on the storyboard yet.' },
  { id: 'declined', label: 'Declined', empty: 'Nothing has been declined.' },
];

/** Naive-UTC timestamps from the API, shown in the reviewer's local time. */
function toDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatWhen(value: string | null): string {
  const date = toDate(value);
  return date ? date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

/** "02.15.2027", as the Storyboard card shows it. */
function dotDate(value: string | null): string {
  const d = toDate(value);
  return d ? `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.${d.getFullYear()}` : '';
}

/** A submission's photo, fetched with the admin token (an <img src> can't send
 *  one). The object URL is revoked when the card unmounts. */
function ReviewPhoto({ id, name }: { id: number; name: string | null }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const token = getToken();
    fetch(`${API_URL}/api/admin/storyboard/${id}/photo`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        /* the card still reads fine without its photo */
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return (
    <span className="apnl-sb-photo">
      {src ? <img src={src} alt={name ? `Photo of ${name}` : 'Submitted photo'} /> : null}
    </span>
  );
}

/** The submission as the public Storyboard card will show it (V3), at half
 *  size. The tag line uses the reviewer's current Self / Neighbor / World
 *  choice, so it shows the result of that choice too. A story longer than the
 *  card's four lines opens in place from "Read more", and is open while it is
 *  being edited. */
function CardPreview({ item, filmTitle, editing }: { item: Submission; filmTitle: string; editing: boolean }) {
  const dim = DIMENSIONS.find((d) => d.key === item.dimension)?.label;
  const byline =
    item.author_name && !item.is_anonymous ? [item.author_name, item.author_location].filter(Boolean).join(', ') : 'A neighbor';
  const textRef = useRef<HTMLParagraphElement>(null);
  const [opened, setOpen] = useState(false);
  const open = opened || editing;
  const [cut, setCut] = useState(false);
  // Whether the closed card cuts the text off; again when its width changes.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, item.content]);
  return (
    <div className={`apnl-sb-preview${open ? ' is-open' : ''}`} aria-label="How it will look on the Storyboard">
      <p ref={textRef} className="apnl-sb-preview-text">{item.content}</p>
      <p className="apnl-sb-preview-byline">
        {byline}
        <br />
        {dotDate(item.created_at)}
      </p>
      <p className="apnl-sb-preview-foot">
        {cut && !editing ? (
          <button type="button" className="apnl-sb-preview-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Show less' : 'Read more >'}
          </button>
        ) : (
          <span>Read more &gt;</span>
        )}
        <span>{dim ? `${filmTitle}, ${dim}` : filmTitle}</span>
      </p>
    </div>
  );
}

/** "Edit": the card's text, name, city and typed film. */
function EditForm({
  item,
  edits,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  item: Submission;
  edits: Edits;
  busy: boolean;
  onChange: (edits: Edits) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const field = (key: keyof Edits) => ({
    value: edits[key] ?? '',
    disabled: busy,
    onChange: (value: string) => onChange({ ...edits, [key]: value }),
  });
  const tooLong = EDITABLE.find(({ key, max }) => (edits[key]?.length ?? 0) > max);
  const typedFilm = item.capsule_id === null && item.tmdb_id === null;
  const problem = tooLong
    ? `The ${tooLong.label} can be up to ${tooLong.max.toLocaleString()} characters.`
    : !edits.content?.trim()
      ? 'The story can’t be empty.'
      : typedFilm && !edits.film_title?.trim()
        ? 'The film needs a title.'
        : null;
  const changed = Object.keys(changesIn(item, edits)).length > 0;
  return (
    <form
      className="apnl-sb-edit"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <TextArea
        label="Story"
        rows={8}
        help={item.author_email ? 'For more than a typo, please ask the author first, by the email above.' : undefined}
        {...field('content')}
      />
      <FormRow>
        <TextField label="First name" {...field('author_name')} />
        <TextField label="Last name (never shown)" {...field('author_last_name')} />
      </FormRow>
      <TextField
        label="City"
        help={item.is_anonymous ? 'They chose to share without their name, so neither name nor city is shown.' : undefined}
        {...field('author_location')}
      />
      {typedFilm && (
        <FormRow>
          <TextField label="Film" {...field('film_title')} />
          <TextField label="Year" {...field('film_year')} />
        </FormRow>
      )}
      {problem && <Alert>{problem}</Alert>}
      <div className="apnl-sb-actions">
        <button type="submit" className="apnl-btn apnl-btn--primary" disabled={busy || !changed || problem !== null}>
          {busy ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {item.status === 'approved' && <p className="apnl-sb-when">This story is on the storyboard: changes show there as soon as you save.</p>}
    </form>
  );
}

interface Props {
  /** One story's submissions (its own tab), or null for the Storyboard page. */
  capsuleId: number | null;
  /** A Go Beyond film's own tab: the stories tagged with it (by its TMDB id). */
  tmdbId?: number;
  /** Waiting-for-review counts by story, for the Storyboard page's story chips. */
  pendingCounts?: Record<number, number>;
  /** Tell the shell a decision was made, so its pending badges refresh. */
  onReviewed: () => void;
}

export function StoryboardPanel({ capsuleId, tmdbId, pendingCounts = {}, onReviewed }: Props) {
  const [filter, setFilter] = useState<Status>('pending');
  // The Storyboard page can narrow to one story; a story's own tab is already one.
  const [storyFilter, setStoryFilter] = useState<number | null>(null);
  const scopeId = capsuleId ?? storyFilter;
  const [items, setItems] = useState<Submission[] | null>(null);
  const [stories, setStories] = useState<CapsuleSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  // The one card being edited.
  const [editing, setEditing] = useState<{ id: number; edits: Edits } | null>(null);
  const editedItem = items?.find((i) => i.id === editing?.id);
  const unsaved = Boolean(editing && editedItem && Object.keys(changesIn(editedItem, editing.edits)).length);
  useDirtyRegistration(unsaved);
  /** Before the open edit goes away: ask if it has changes. */
  const leaveEdit = () => {
    if (unsaved && !window.confirm('Discard your unsaved changes to this story?')) return false;
    setEditing(null);
    return true;
  };

  // Story titles, for the group headings and the card previews' tag line.
  useEffect(() => {
    let cancelled = false;
    adminFetch<CapsuleSummary[]>('/api/admin/capsules')
      .then((all) => {
        if (!cancelled) setStories(Array.isArray(all) ? all : []);
      })
      .catch(() => {
        /* headings fall back to "Story #id" */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const scope = tmdbId ? `tmdb_id=${tmdbId}&` : scopeId === null ? '' : `capsule_id=${scopeId}&`;
        const data = await adminFetch<Submission[]>(`/api/admin/storyboard?${scope}status_filter=${filter}`, { signal });
        setItems(data);
      } catch (err) {
        if (err instanceof AdminApiError && err.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not load submissions.');
      }
    },
    [scopeId, tmdbId, filter],
  );

  useEffect(() => {
    const controller = new AbortController();
    setItems(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const titleOf = useMemo(() => new Map(stories.map((s) => [s.id, s.title])), [stories]);
  const storyName = (id: number) => (id === OTHER_FILMS ? 'Other films' : titleOf.get(id) || `Story #${id}`);
  // A card's film: its LGN story, or the film the author named.
  const filmOf = (item: Submission) =>
    item.capsule_id === null
      ? `${item.film_title ?? 'A film'}${item.film_year ? ` (${item.film_year})` : ''}`
      : storyName(item.capsule_id);

  const patch = async (item: Submission, body: { is_approved?: boolean; dimension?: Dimension | null } & Partial<Edits>) => {
    setBusyId(item.id);
    setError(null);
    try {
      const updated = await adminFetch<Submission>(`/api/admin/storyboard/${item.id}`, { method: 'PATCH', body });
      if ('is_approved' in body) {
        // It now belongs to another list: drop it from this one.
        setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? null);
        onReviewed();
      } else {
        setItems((prev) => prev?.map((i) => (i.id === item.id ? updated : i)) ?? null);
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That change could not be saved. Please try again.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  /** Permanent, from any of the three lists, so it asks first. */
  const remove = async (item: Submission) => {
    const whose = item.author_name ? `${item.author_name}’s story` : 'this story';
    const live = item.status === 'approved' ? ' It will also come off the public Storyboard.' : '';
    if (!window.confirm(`Delete ${whose} about ${filmOf(item)} permanently?${live} This cannot be undone.`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      await adminFetch(`/api/admin/storyboard/${item.id}`, { method: 'DELETE' });
      setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? null);
      onReviewed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That submission could not be deleted. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const [clearing, setClearing] = useState(false);
  const removeAllDeclined = async () => {
    const n = items?.length ?? 0;
    const where = tmdbId ? 'for this film' : scopeId === null ? 'across every story' : `for ${storyName(scopeId)}`;
    if (!window.confirm(`Delete all ${n} declined submission${n === 1 ? '' : 's'} ${where} permanently? This cannot be undone.`)) return;
    setClearing(true);
    setError(null);
    try {
      const scope = tmdbId ? `?tmdb_id=${tmdbId}` : scopeId === null ? '' : `?capsule_id=${scopeId}`;
      await adminFetch(`/api/admin/storyboard/declined${scope}`, { method: 'DELETE' });
      setItems([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The declined submissions could not be deleted. Please try again.');
    } finally {
      setClearing(false);
    }
  };

  // Grouped by story on the central page; one group on a story's own tab.
  const groups = useMemo(() => {
    if (!items) return [];
    const byStory = new Map<number, Submission[]>();
    for (const item of items) {
      const key = item.capsule_id ?? OTHER_FILMS;
      const list = byStory.get(key) ?? [];
      list.push(item);
      byStory.set(key, list);
    }
    return [...byStory.entries()];
  }, [items]);

  const active = FILTERS.find((f) => f.id === filter)!;
  const central = capsuleId === null && !tmdbId;
  const totalWaiting = Object.values(pendingCounts).reduce((sum, n) => sum + n, 0);

  return (
    <div className="apnl apnl--wide">
      <PanelHead
        title="Storyboard"
        description={
          central
            ? "Every story's storyboard submissions, grouped by story. Nothing appears on the public Storyboard until you approve it."
            : `What visitors shared about this ${tmdbId ? 'film' : 'story'}. Nothing appears on the public Storyboard until you approve it. Every submitter agreed to the Storyboard terms before posting.`
        }
      />

      {central && (
        <SiteTextsForm
          title="Storyboard page"
          fields={[
            {
              key: 'storyboard_tagline',
              label: 'Tagline (under “Storyboard”)',
              rows: 2,
              help: '**Bold** and [text](https://...) work here; one line only.',
            },
          ]}
        />
      )}

      {central && (
        <div className="apnl-sb-filters" role="group" aria-label="Show stories">
          <button
            type="button"
            className={`apnl-sb-filter${storyFilter === null ? ' is-active' : ''}`}
            aria-pressed={storyFilter === null}
            onClick={() => leaveEdit() && setStoryFilter(null)}
          >
            All stories
            {totalWaiting > 0 && <span className="admin-count">{totalWaiting}</span>}
          </button>
          {stories.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`apnl-sb-filter${storyFilter === s.id ? ' is-active' : ''}`}
              aria-pressed={storyFilter === s.id}
              onClick={() => leaveEdit() && setStoryFilter(s.id)}
            >
              {s.title || `Story #${s.id}`}
              {pendingCounts[s.id] ? <span className="admin-count">{pendingCounts[s.id]}</span> : null}
            </button>
          ))}
          <button
            type="button"
            className={`apnl-sb-filter${storyFilter === OTHER_FILMS ? ' is-active' : ''}`}
            aria-pressed={storyFilter === OTHER_FILMS}
            onClick={() => leaveEdit() && setStoryFilter(OTHER_FILMS)}
          >
            Other films
            {pendingCounts[OTHER_FILMS] ? <span className="admin-count">{pendingCounts[OTHER_FILMS]}</span> : null}
          </button>
        </div>
      )}

      <div className="apnl-sb-filters" role="group" aria-label="Show submissions">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`apnl-sb-filter${filter === f.id ? ' is-active' : ''}`}
            aria-pressed={filter === f.id}
            onClick={() => leaveEdit() && setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
        {filter === 'declined' && items !== null && items.length > 0 && (
          <button
            type="button"
            className="apnl-btn apnl-btn--ghost apnl-btn--danger apnl-sb-clear"
            disabled={clearing}
            onClick={() => void removeAllDeclined()}
          >
            {clearing ? 'Deleting…' : `Delete all declined (${items.length})`}
          </button>
        )}
      </div>

      {error && <Alert>{error}</Alert>}

      {items === null && !error && <p className="admin-muted">Loading&hellip;</p>}

      {items !== null && items.length === 0 && <p className="apnl-empty">{active.empty}</p>}

      {groups.map(([storyId, list]) => (
        <section key={storyId} className="apnl-sb-group" aria-label={storyName(storyId)}>
          {central && (
            <h3 className="apnl-sb-group-title">
              {storyName(storyId)} <span className="admin-muted">· {list.length}</span>
            </h3>
          )}
          <ul className="apnl-sb-list">
            {list.map((item) => {
              const busy = busyId === item.id;
              const edits = editing?.id === item.id ? editing.edits : null;
              const shown = edits ? { ...item, ...edits } : item;
              return (
                <li key={item.id} className="apnl-sb-card apnl-sb-card--v3">
                  <CardPreview item={shown} filmTitle={filmOf(shown)} editing={edits !== null} />

                  <div className="apnl-sb-review">
                    <div className="apnl-sb-who">
                      {item.has_photo ? (
                        <ReviewPhoto id={item.id} name={item.author_name} />
                      ) : (
                        <span className="apnl-sb-photo apnl-sb-photo--none" aria-hidden="true">
                          {item.author_name?.charAt(0).toUpperCase() ?? ''}
                        </span>
                      )}
                      <div>
                        <p className="apnl-sb-name">
                          {item.author_name ?? 'A neighbor'}
                          {item.author_last_name ? <> {item.author_last_name}</> : null}
                          {item.is_anonymous && item.author_name ? <span className="apnl-sb-city"> (shown as &ldquo;A neighbor&rdquo;)</span> : null}
                          {item.author_location ? <span className="apnl-sb-city"> &middot; {item.author_location}</span> : null}
                        </p>
                        <p className="apnl-sb-when">
                          Submitted {formatWhen(item.created_at)}
                          {item.status !== 'pending' && item.reviewed_at ? <> &middot; reviewed {formatWhen(item.reviewed_at)}</> : null}
                        </p>
                        {item.author_email && (
                          <p className="apnl-sb-when">
                            <a href={`mailto:${item.author_email}`}>{item.author_email}</a> (private, for edits)
                          </p>
                        )}
                        {(item.engagement || item.extra_films.length > 0) && (
                          <p className="apnl-sb-when">
                            {item.engagement && <>Engagement: {item.engagement[0].toUpperCase() + item.engagement.slice(1)}</>}
                            {item.engagement && item.extra_films.length > 0 && <> &middot; </>}
                            {item.extra_films.length > 0 && (
                              <>
                                Also tagged:{' '}
                                {item.extra_films
                                  .map((f) => `${f.title}${f.year ? ` (${f.year})` : ''}${f.capsule_id ? '' : ' (typed)'}`)
                                  .join(', ')}
                              </>
                            )}
                          </p>
                        )}
                      </div>
                    </div>

                    {item.spam_reasons.length > 0 && (
                      <p className="apnl-sb-spam">
                        <strong>Possible spam:</strong> {item.spam_reasons.join(' · ')}
                      </p>
                    )}

                    {!item.consent_to_share && (
                      <p className="apnl-sb-flag">
                        Submitted before sharing required consent, so it never appears publicly, even if approved.
                      </p>
                    )}

                    {edits ? (
                      <EditForm
                        item={item}
                        edits={edits}
                        busy={busy}
                        onChange={(next) => setEditing({ id: item.id, edits: next })}
                        onSave={() => void patch(item, changesIn(item, edits)).then((ok) => ok && setEditing(null))}
                        onCancel={leaveEdit}
                      />
                    ) : (
                      <>
                        <div className="apnl-sb-dims" role="group" aria-label="Self, Neighbor or World">
                          <span className="apnl-sb-dims-label">Tag</span>
                          {DIMENSIONS.map((d) => (
                            <button
                              key={d.key}
                              type="button"
                              className={`apnl-sb-filter${item.dimension === d.key ? ' is-active' : ''}`}
                              aria-pressed={item.dimension === d.key}
                              disabled={busy}
                              onClick={() => void patch(item, { dimension: item.dimension === d.key ? null : d.key })}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
    
                        <div className="apnl-sb-actions">
                          {item.status === 'pending' && (
                            <>
                              <button type="button" className="apnl-btn apnl-btn--primary" disabled={busy} onClick={() => void patch(item, { is_approved: true })}>
                                Approve
                              </button>
                              <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={() => void patch(item, { is_approved: false })}>
                                Decline
                              </button>
                            </>
                          )}
                          {item.status === 'approved' && (
                            <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={() => void patch(item, { is_approved: false })}>
                              Hide from storyboard
                            </button>
                          )}
                          {item.status === 'declined' && (
                            <button type="button" className="apnl-btn apnl-btn--ghost" disabled={busy} onClick={() => void patch(item, { is_approved: true })}>
                              Approve after all
                            </button>
                          )}
                          <button
                            type="button"
                            className="apnl-btn apnl-btn--ghost"
                            disabled={busy}
                            onClick={() => {
                              if (!leaveEdit()) return;
                              const { content, author_name, author_last_name, author_location, film_title, film_year } = item;
                              setEditing({ id: item.id, edits: { content, author_name, author_last_name, author_location, film_title, film_year } });
                            }}
                          >
                            Edit
                          </button>
                          <button type="button" className="apnl-btn apnl-btn--ghost apnl-btn--danger apnl-sb-clear" disabled={busy} onClick={() => void remove(item)}>
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
