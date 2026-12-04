/**
 * StoryReportsPanel -- Feedback and requests > Story reports, newest first:
 * "Report this story" on the public Storyboard (Karson, 2026-12: to the
 * admin, not an email). Each shows why, the visitor's note, and the story as
 * it reads now; "Hide the story" takes it off the Storyboard (it can be
 * approved again on the Storyboard page). Reports are read, then marked
 * reviewed or resolved.
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '../adminClient';
import { Alert, DeleteControl, Note, PanelHead } from './Fields';

type Status = 'new' | 'reviewed' | 'resolved';

interface StoryReport {
  id: number;
  submission_id: number;
  reasons: string[];
  note: string | null;
  status: Status;
  admin_note: string | null;
  created_at: string | null;
  story_content: string | null;
  story_author: string | null;
  story_film: string | null;
  story_capsule_id: number | null;
  story_status: 'pending' | 'approved' | 'declined' | null;
}

const REASON_LABEL: Record<string, string> = {
  spam: 'Spam or advertising',
  offensive: 'Hateful or harmful',
  private: 'Shares private details',
  other: 'Something else',
};

const STORY_STATUS: Record<NonNullable<StoryReport['story_status']>, string> = {
  pending: 'Waiting for review',
  approved: 'On the Storyboard',
  declined: 'Hidden (not on the Storyboard)',
};

const STATUSES: { id: Status; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'reviewed', label: 'Reviewed' },
  { id: 'resolved', label: 'Resolved' },
];

interface Props {
  /** Called after a change, so the sidebar's waiting count refreshes. */
  onReviewed: () => void;
}

export function StoryReportsPanel({ onReviewed }: Props) {
  const [items, setItems] = useState<StoryReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('new');

  const load = useCallback(async () => {
    try {
      setItems(await adminFetch<StoryReport[]>('/api/admin/storyboard-reports'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reports could not be loaded.');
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
        title="Story reports"
        description='From "Report this story" on the public Storyboard. "Hide the story" takes it off the Storyboard; you can approve it again on the Storyboard page.'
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
          <ReportCard key={r.id} item={r} onChanged={changed} />
        ))}
      </div>
    </div>
  );
}

function ReportCard({ item, onChanged }: { item: StoryReport; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState(item.admin_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : failure);
    } finally {
      setBusy(false);
    }
  };

  const when = item.created_at ? new Date(item.created_at).toLocaleDateString() : '';

  return (
    <article className="apnl-item">
      <div className="apnl-item-head">
        <h3 className="apnl-item-name">
          {item.story_film ?? 'A story'} · {item.story_author ?? 'Anonymous'}
        </h3>
        <span className="apnl-item-id">{when}</span>
      </div>
      <dl className="apnl-dl">
        {item.reasons.length > 0 && (
          <>
            <dt>Reported for</dt>
            <dd>{item.reasons.map((r) => REASON_LABEL[r] ?? r).join(', ')}</dd>
          </>
        )}
        {item.note && (
          <>
            <dt>Their note</dt>
            <dd style={{ whiteSpace: 'pre-line' }}>{item.note}</dd>
          </>
        )}
        <dt>The story</dt>
        <dd style={{ whiteSpace: 'pre-line' }}>{item.story_content ?? '(This story has been deleted.)'}</dd>
        {item.story_status && (
          <>
            <dt>Now</dt>
            <dd>
              {STORY_STATUS[item.story_status]} · <a href="/admin/storyboard">Storyboard page</a>
            </dd>
          </>
        )}
      </dl>
      <label className="apnl-field">
        <span className="apnl-label">Note (only admins see this)</span>
        <textarea className="apnl-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
      </label>
      {error ? <Alert>{error}</Alert> : null}
      <div className="apnl-savebar">
        {item.story_status === 'approved' && (
          <button
            type="button"
            className="apnl-btn"
            disabled={busy}
            onClick={() =>
              void run(
                () => adminFetch(`/api/admin/storyboard/${item.submission_id}`, { method: 'PATCH', body: { is_approved: false } }),
                'The story could not be hidden.',
              )
            }
          >
            Hide the story
          </button>
        )}
        {STATUSES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`apnl-btn${item.status === s.id ? ' apnl-btn--primary' : ''}`}
            disabled={busy || (item.status === s.id && note === (item.admin_note ?? ''))}
            onClick={() =>
              void run(
                () => adminFetch(`/api/admin/storyboard-reports/${item.id}`, { method: 'PATCH', body: { status: s.id, admin_note: note.trim() || null } }),
                'That change could not be saved.',
              )
            }
          >
            {item.status === s.id ? (note === (item.admin_note ?? '') ? s.label : 'Save note') : `Mark ${s.label.toLowerCase()}`}
          </button>
        ))}
        <DeleteControl
          label="Delete report"
          question="Delete this report permanently? The story stays as it is."
          busy={busy}
          onConfirm={() =>
            void run(() => adminFetch(`/api/admin/storyboard-reports/${item.id}`, { method: 'DELETE' }), 'The report could not be deleted.')
          }
        />
      </div>
    </article>
  );
}
