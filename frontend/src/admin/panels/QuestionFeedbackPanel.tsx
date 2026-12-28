/**
 * QuestionFeedbackPanel -- Site pages > Feedback, newest first:
 * - "Improve this question / practice" from a story's Reflect and Practice:
 *   which one (as it read when sent), what felt off, and optionally a better
 *   one and a name to credit;
 * - "Improve this section" from Behind the film: something to add or
 *   correct, where they learned it (optional) and an email for a reply.
 * Nothing is public; each is read, then marked reviewed or resolved.
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '../adminClient';
import { Alert, DeleteControl, Note, PanelHead } from './Fields';

type Status = 'new' | 'reviewed' | 'resolved';

/** One story's or film's submissions only (its Submissions tab); a story linked to TMDB gives both ids. */
export interface FilmAbout {
  capsuleId?: number | null;
  tmdbId?: number | null;
}

/** `?capsule_id=&tmdb_id=` for an inbox narrowed to one story or film. */
export function aboutQuery(about?: FilmAbout): string {
  if (!about) return '';
  const q = new URLSearchParams();
  if (about.capsuleId) q.set('capsule_id', String(about.capsuleId));
  if (about.tmdbId) q.set('tmdb_id', String(about.tmdbId));
  return `?${q}`;
}

/** Where a submission is acted on: its story's or Go Beyond film's tab. */
function tabLink(item: { capsule_id: number | null; tmdb_id: number | null }, tab: string): string | null {
  if (item.capsule_id) return `/admin/capsules/${item.capsule_id}/${tab}`;
  if (item.tmdb_id) return `/admin/films/${item.tmdb_id}/${tab}`;
  return null;
}

interface QuestionFeedback {
  kind: 'question';
  id: number;
  capsule_id: number | null;
  tmdb_id: number | null;
  film_title: string | null;
  section: 'reflect' | 'practice';
  dimension: 'self' | 'neighbor' | 'world';
  version: 'universal' | 'ai' | 'lgn' | 'filmmaker';
  question: string;
  reasons: string[];
  suggestion: string | null;
  credit_name: string | null;
  status: Status;
  admin_note: string | null;
  created_at: string | null;
}

interface SectionFeedback {
  kind: 'section';
  id: number;
  capsule_id: number | null;
  tmdb_id: number | null;
  film_title: string | null;
  section: 'filmmaker' | 'intention' | 'process';
  message: string;
  source: string | null;
  email: string | null;
  status: Status;
  admin_note: string | null;
  created_at: string | null;
}

type Feedback = QuestionFeedback | SectionFeedback;

const REASON_LABEL: Record<string, string> = {
  generic: 'Too generic',
  confusing: 'Confusing',
  leading: 'Too leading',
  insensitive: 'Insensitive',
  inaccurate: 'Inaccurate',
  hard: 'Hard to do',
  unsafe: 'Unsafe',
};

const VERSION_LABEL: Record<QuestionFeedback['version'], string> = {
  universal: 'Universal',
  ai: 'AI-started',
  lgn: 'LGN',
  filmmaker: 'Filmmaker',
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const STATUSES: { id: Status; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'reviewed', label: 'Reviewed' },
  { id: 'resolved', label: 'Resolved' },
];

interface Props {
  /** Called after a change, so the sidebar's waiting count refreshes. */
  onReviewed: () => void;
  /** One story's or film's only, on its Submissions tab. */
  about?: FilmAbout;
}

export function QuestionFeedbackPanel({ onReviewed, about }: Props) {
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('new');

  const load = useCallback(async () => {
    try {
      const [questions, sections] = await Promise.all([
        adminFetch<Omit<QuestionFeedback, 'kind'>[]>(`/api/admin/question-feedback${aboutQuery(about)}`),
        adminFetch<Omit<SectionFeedback, 'kind'>[]>(`/api/admin/section-feedback${aboutQuery(about)}`),
      ]);
      const all: Feedback[] = [
        ...questions.map((q) => ({ ...q, kind: 'question' as const })),
        ...sections.map((q) => ({ ...q, kind: 'section' as const })),
      ];
      all.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
      setItems(all);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feedback could not be loaded.');
    }
  }, [about?.capsuleId, about?.tmdbId]);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = async () => {
    await load();
    onReviewed();
  };

  const shown = (items ?? []).filter((r) => filter === 'all' || r.status === filter);

  return (
    <div className="apnl">
      <PanelHead
        title={about ? 'Improvements' : 'Feedback'}
        description={
          about
            ? 'Its “Improve this question.”, “Improve this practice.” and “Improve this section” notes, as in Feedback and requests > Feedback.'
            : 'From "Improve this question." under each Reflect question and "Improve this practice." under each practice, and "Improve this section" on Behind the film. A Universal question is changed in Site pages > Universal guide; everything else on the story’s or film’s own tabs.'
        }
      />
      <div className="admin-tabs" role="tablist" aria-label="Show">
        {[...STATUSES, { id: 'all' as const, label: 'All' }].map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={filter === s.id}
            className={`admin-tab${filter === s.id ? ' is-active' : ''}`}
            onClick={() => setFilter(s.id)}
          >
            {s.label}
            {s.id !== 'all' && items ? ` (${items.filter((r) => r.status === s.id).length})` : ''}
          </button>
        ))}
      </div>
      {error ? <Alert>{error}</Alert> : null}
      {!items && !error ? <Note>Loading...</Note> : null}
      {items && shown.length === 0 ? <p className="apnl-empty">Nothing here.</p> : null}
      <div className="apnl-list">
        {shown.map((r) => (
          <FeedbackCard key={`${r.kind}-${r.id}`} item={r} onChanged={changed} />
        ))}
      </div>
    </div>
  );
}

function QuestionDetails({ item }: { item: QuestionFeedback }) {
  const where = item.version === 'universal' ? null : item.section;
  return (
    <dl className="apnl-dl">
      <dt>Question</dt>
      <dd style={{ whiteSpace: 'pre-line' }}>{item.question}</dd>
      {item.reasons.length > 0 && (
        <>
          <dt>Feels</dt>
          <dd>{item.reasons.map((r) => REASON_LABEL[r] ?? r).join(', ')}</dd>
        </>
      )}
      {item.suggestion && (
        <>
          <dt>Suggested</dt>
          <dd style={{ whiteSpace: 'pre-line' }}>{item.suggestion}</dd>
        </>
      )}
      {item.credit_name && (
        <>
          <dt>Credit as</dt>
          <dd>{item.credit_name}</dd>
        </>
      )}
      <dt>Edit it in</dt>
      <dd>
        {where && tabLink(item, where) ? (
          <a href={tabLink(item, where)!}>Its {cap(where)} tab</a>
        ) : (
          <a href="/admin/guide">Universal guide</a>
        )}
      </dd>
    </dl>
  );
}

function SectionDetails({ item }: { item: SectionFeedback }) {
  return (
    <dl className="apnl-dl">
      <dt>Note</dt>
      <dd style={{ whiteSpace: 'pre-line' }}>{item.message}</dd>
      {item.source && (
        <>
          <dt>Learned from</dt>
          <dd style={{ whiteSpace: 'pre-line' }}>{item.source}</dd>
        </>
      )}
      {item.email && (
        <>
          <dt>Reply to</dt>
          <dd>
            <a href={`mailto:${item.email}`}>{item.email}</a>
          </dd>
        </>
      )}
      {tabLink(item, 'bts') && (
        <>
          <dt>Edit it in</dt>
          <dd>
            <a href={tabLink(item, 'bts')!}>Its Behind the film tab</a>
          </dd>
        </>
      )}
    </dl>
  );
}

function FeedbackCard({ item, onChanged }: { item: Feedback; onChanged: () => Promise<void> }) {
  const base = item.kind === 'question' ? '/api/admin/question-feedback' : '/api/admin/section-feedback';
  const [note, setNote] = useState(item.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`${base}/${item.id}`, { method: 'PATCH', body });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await adminFetch(`${base}/${item.id}`, { method: 'DELETE' });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The feedback could not be deleted.');
      setBusy(false);
    }
  };

  const when = item.created_at ? new Date(item.created_at).toLocaleDateString() : '';

  return (
    <article className="apnl-item">
      <div className="apnl-item-head">
        <h3 className="apnl-item-name">
          {item.film_title ?? 'A story'} ·{' '}
          {item.kind === 'question'
            ? `${cap(item.section)} · ${cap(item.dimension)} · ${VERSION_LABEL[item.version]}`
            : `Behind the film · ${cap(item.section)}`}
        </h3>
        <span className="apnl-item-id">{when}</span>
      </div>
      {item.kind === 'question' ? <QuestionDetails item={item} /> : <SectionDetails item={item} />}
      <label className="apnl-field">
        <span className="apnl-label">Note (only admins see this)</span>
        <textarea className="apnl-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
      </label>
      {error ? <Alert>{error}</Alert> : null}
      <div className="apnl-savebar">
        {STATUSES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`apnl-btn${item.status === s.id ? ' apnl-btn--primary' : ''}`}
            disabled={busy || (item.status === s.id && note === (item.admin_note ?? ''))}
            onClick={() => void patch({ status: s.id, admin_note: note.trim() || null })}
          >
            {item.status === s.id ? (note === (item.admin_note ?? '') ? s.label : 'Save note') : `Mark ${s.label.toLowerCase()}`}
          </button>
        ))}
        <DeleteControl label="Delete feedback" question="Delete this feedback permanently?" busy={busy} onConfirm={() => void remove()} />
      </div>
    </article>
  );
}
