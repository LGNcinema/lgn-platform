/**
 * QuestionFeedbackPanel -- "Improve this question" notes from a story's Reflect
 * and Practice: which question (as it read when sent), what felt off, and
 * optionally a better question and a name to credit. Nothing is public; each
 * is read, then marked reviewed or resolved (e.g. once the guide is changed).
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '../adminClient';
import { Alert, DeleteControl, Note, PanelHead } from './Fields';

type Status = 'new' | 'reviewed' | 'resolved';

interface QuestionFeedback {
  id: number;
  capsule_id: number | null;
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

const REASON_LABEL: Record<string, string> = {
  generic: 'Too generic',
  confusing: 'Confusing',
  insensitive: 'Insensitive',
  spoilers: 'Spoilers',
  inaccurate: 'Inaccurate',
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
}

export function QuestionFeedbackPanel({ onReviewed }: Props) {
  const [items, setItems] = useState<QuestionFeedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('new');

  const load = useCallback(async () => {
    try {
      setItems(await adminFetch<QuestionFeedback[]>('/api/admin/question-feedback'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feedback could not be loaded.');
    }
  }, []);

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
        title="Question feedback"
        description={
          'From "Improve this question." under each Reflect and Practice question. A Universal question is changed in Site pages > Universal guide; a story’s own on its Reflect or Practice tab.'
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
          <FeedbackCard key={r.id} item={r} onChanged={changed} />
        ))}
      </div>
    </div>
  );
}

function FeedbackCard({ item, onChanged }: { item: QuestionFeedback; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState(item.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/api/admin/question-feedback/${item.id}`, { method: 'PATCH', body });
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
      await adminFetch(`/api/admin/question-feedback/${item.id}`, { method: 'DELETE' });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The feedback could not be deleted.');
      setBusy(false);
    }
  };

  const when = item.created_at ? new Date(item.created_at).toLocaleDateString() : '';
  const where = item.version === 'universal' ? null : item.section;

  return (
    <article className="apnl-item">
      <div className="apnl-item-head">
        <h3 className="apnl-item-name">
          {item.film_title ?? 'A story'} · {cap(item.section)} · {cap(item.dimension)} · {VERSION_LABEL[item.version]}
        </h3>
        <span className="apnl-item-id">{when}</span>
      </div>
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
          {where && item.capsule_id ? (
            <a href={`/admin/capsules/${item.capsule_id}/${where}`}>This story’s {cap(where)} tab</a>
          ) : (
            <a href="/admin/guide">Universal guide</a>
          )}
        </dd>
      </dl>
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
        <DeleteControl
          label="Delete feedback"
          question="Delete this feedback permanently?"
          busy={busy}
          onConfirm={() => void remove()}
        />
      </div>
    </article>
  );
}
