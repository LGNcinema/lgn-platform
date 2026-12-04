/**
 * The review queue: films that need a person. Held films, guides waiting for review, and films
 * whose page a viewer reported, reports first. Open one to read it, edit it, and decide.
 *
 * What the buttons do (all explained on the film's own page):
 *   awaiting review   Approve: the guide goes live.
 *   held (harmful)    Confirm: LGN puts the stand-taking note on the page. Clear: a false alarm,
 *                     the film goes back through writing and review.
 *   held (harm made)  Release: the guide is written and the film goes live (and LGN can add a Watch
 *                     note). Keep held: it stays held, with the production-harm note.
 *   excluded          Restore: it goes back through the pipeline.
 * Clear, release and restore run the pipeline on the spot, from the saved research, so the result
 * is on screen when it returns (it can take a minute or two).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DIMENSIONS } from '../../components/campfire/campfire';
import { adminFetch } from '../adminClient';
import { Alert, Disclosure, Note, SaveBar, TextArea, TextField, Toggle } from '../panels/Fields';
import { errorMessage, useEditState, useSaveState } from '../panels/formState';
import {
  REASON_LABEL,
  STATUS_LABEL,
  type AdminGuide,
  type AiRun,
  type FeedbackItem,
  type GuideJson,
  type GuideStatus,
  type ReviewItem,
} from './filmsTypes';

const WARN: GuideStatus[] = ['held', 'awaiting_review', 'excluded', 'failed'];
const LONG = 10 * 60 * 1000; // a run-now action runs the pipeline in the request

const fmtDate = (iso: string | null) => (iso ? new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).toLocaleString() : '');
const money = (n: number | null | undefined) => (n == null ? 'cost unknown' : `$${n.toFixed(4)}`);

function StatusPill({ status }: { status: GuideStatus }) {
  return <span className={`fa-pill${WARN.includes(status) ? ' fa-pill--warn' : status === 'published' ? ' fa-pill--on' : ''}`}>{STATUS_LABEL[status]}</span>;
}

// ----------------------------------------------------------------------------- the list

type Filter = 'needs' | 'reported' | 'published' | 'excluded' | 'all';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'needs', label: 'Needs a person' },
  { id: 'reported', label: 'Reported' },
  { id: 'published', label: 'Live guides' },
  { id: 'excluded', label: 'Excluded' },
  { id: 'all', label: 'All' },
];

export function ReviewList({ onOpen }: { onOpen: (tmdbId: number) => void }) {
  const [filter, setFilter] = useState<Filter>('needs');
  const [tag, setTag] = useState('');
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(null);
    const query = new URLSearchParams();
    if (filter !== 'needs') query.set('status_filter', filter);
    if (tag) query.set('tag', tag);
    adminFetch<ReviewItem[]>(`/api/admin/film-review?${query}`).then(
      (rows) => {
        setItems(rows);
        setTags((known) => [...new Set([...known, ...rows.flatMap((r) => r.tags)])].sort());
      },
      (err) => setError(errorMessage(err)),
    );
  }, [filter, tag]);

  return (
    <>
      <div className="fa-filters" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} className={`apnl-btn${filter === f.id ? ' apnl-btn--primary' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        {tags.length > 0 && (
          <select className="apnl-input fa-tag-select" aria-label="Only films tagged" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Any tag</option>
            {tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      {items === null && !error && <p className="admin-muted">Loading…</p>}
      {items && items.length === 0 && (
        <p className="apnl-empty">{filter === 'needs' ? 'Nothing needs a person right now.' : 'No films here.'}</p>
      )}
      {items && items.length > 0 && (
        <ul className="fa-rows">
          {items.map((r) => (
            <li key={r.tmdb_id}>
              <button type="button" className="fa-row" onClick={() => onOpen(r.tmdb_id)}>
                <span className="fa-row-title">
                  {r.title ?? `Film ${r.tmdb_id}`} {r.year ? <span className="admin-muted">({r.year})</span> : null}
                </span>
                <span className="fa-row-pills">
                  {r.reports > 0 && <span className="fa-pill fa-pill--warn">{r.reports} {r.reports === 1 ? 'report' : 'reports'}</span>}
                  <StatusPill status={r.status} />
                  {r.tags.map((t) => <span key={t} className="fa-pill">{t}</span>)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// --------------------------------------------------------------------------- one film

/** A button that asks first when what it does is a statement on the public page. */
function Decision({ label, question, busy, primary, onRun }: {
  label: string; question?: string; busy: boolean; primary?: boolean; onRun: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span className="fa-ask" role="group" aria-label={label}>
        <span>{question}</span>
        <button type="button" className="apnl-btn apnl-btn--primary" disabled={busy} onClick={() => { setAsking(false); onRun(); }}>Yes, {label.toLowerCase()}</button>
        <button type="button" className="apnl-btn" onClick={() => setAsking(false)}>Cancel</button>
      </span>
    );
  }
  return (
    <button type="button" className={`apnl-btn${primary ? ' apnl-btn--primary' : ''}`} disabled={busy} onClick={() => (question ? setAsking(true) : onRun())}>
      {label}
    </button>
  );
}

function isGuide(g: AdminGuide['guide']): g is GuideJson {
  return Boolean(g && g.generate === true);
}

interface DetailProps {
  tmdbId: number;
  onBack: () => void;
  /** Something changed that the sidebar's and the tabs' counts should hear about. */
  onChanged: () => void;
}

export function ReviewDetail({ tmdbId, onBack, onChanged }: DetailProps) {
  const [guide, setGuide] = useState<AdminGuide | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [g, film] = await Promise.all([
        adminFetch<AdminGuide>(`/api/admin/film-review/${tmdbId}`),
        adminFetch<{ film: { title: string; year: number | null } | null }>(`/api/admin/films/${tmdbId}`),
      ]);
      setGuide(g);
      setTitle(film.film ? `${film.film.title}${film.film.year ? ` (${film.film.year})` : ''}` : `Film ${tmdbId}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [tmdbId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (name: string, request: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await request();
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const post = (action: string, body: unknown = {}) =>
    act(action, () => adminFetch(`/api/admin/film-review/${tmdbId}/${action}`, { method: 'POST', body, timeoutMs: LONG }));
  const startOver = () => act('start-over', () => adminFetch(`/api/admin/films/${tmdbId}/ai`, { method: 'DELETE' }));

  if (!guide) {
    return (
      <>
        {error ? <Alert>{error}</Alert> : <p className="admin-muted">Loading…</p>}
        <button type="button" className="apnl-btn" onClick={onBack}>Back to the queue</button>
      </>
    );
  }

  const { status } = guide;
  const harmful = guide.held_reason === 'harmful_by_design_candidate';
  const harmMade = guide.held_reason === 'production_harm';
  const json = isGuide(guide.guide) ? guide.guide : null;
  const working = busy !== null;

  return (
    <>
      <button type="button" className="apnl-btn apnl-btn--link" onClick={onBack}>← Back to the queue</button>
      <header className="fa-film-head">
        <h3 className="fa-film-title">{title}</h3>
        <p className="admin-muted">
          <StatusPill status={status} />{' '}
          {guide.held_reason && (REASON_LABEL[guide.held_reason] ?? guide.held_reason)}{' '}
          <a href={`/?view=film&tmdb=${tmdbId}`} target="_blank" rel="noreferrer">Open the page ↗</a>
        </p>
        {guide.tags.length > 0 && <p className="fa-row-pills">{guide.tags.map((t) => <span key={t} className="fa-pill">{t}</span>)}</p>}
      </header>

      {error && <Alert>{error}</Alert>}
      {working && <Note>{busy === 'start-over' ? 'Starting over…' : 'Working on it. This can take a minute or two while the model writes.'}</Note>}

      <div className="fa-actions" role="group" aria-label="Decide">
        {status === 'awaiting_review' && (
          <Decision primary label="Approve and publish" busy={working} onRun={() => void post('approve')} />
        )}
        {status === 'held' && harmful && (
          <>
            <Decision
              primary label="Confirm: harmful by design" busy={working} onRun={() => void post('confirm')}
              question="This puts LGN on record: the page will say the film was made to make audiences see some people as less than they are. Are you sure?"
            />
            <Decision label="Clear: a false alarm" busy={working} onRun={() => void post('clear')} question="Send it back through writing and review as an ordinary film?" />
          </>
        )}
        {(status === 'held' || status === 'kept_held') && harmMade && (
          <>
            <Decision primary label="Release" busy={working} onRun={() => void post('release')} question="Release the film: it gets a guide, and you can add a Watch page note?" />
            {status === 'held' && <Decision label="Keep held" busy={working} onRun={() => void post('keep-held')} />}
          </>
        )}
        {status === 'excluded' && (
          <Decision primary label="Restore" busy={working} onRun={() => void post('restore')} question="Restore this film? It goes back through the pipeline." />
        )}
        {(status === 'none' || status === 'failed' || status === 'generating') && (
          <Decision primary label="Run now" busy={working} onRun={() => void post('run')} />
        )}
        {['published', 'awaiting_review', 'universal_only'].includes(status) && (
          <Decision
            label="Start over" busy={working} onRun={() => void startOver()}
            question={guide.guide_edited_at ? 'You edited this guide by hand, so it can’t be started over.' : 'Throw this guide away and research and write it again?'}
          />
        )}
      </div>

      {guide.reports.length > 0 && <Reports reports={guide.reports} onDone={() => { void load(); onChanged(); }} />}

      {json && <GuideEditor key={guide.guide_edited_at ?? 'generated'} tmdbId={tmdbId} guide={json} edited={guide.guide_edited_at} onSaved={async () => { await load(); onChanged(); }} />}
      {!json && isGuide(guide.guide) === false && guide.guide && (
        <Note>The writing step declined this film ({String((guide.guide as { reason?: string }).reason ?? 'no reason given')}); there is no guide to read.</Note>
      )}

      <LgnFields key={`${status}-${guide.watch_note ?? ''}`} tmdbId={tmdbId} guide={guide} onSaved={async () => { await load(); onChanged(); }} />

      {guide.review && (
        <Disclosure summary={`Review: ${guide.review.pass ? 'passed' : 'failed'} (attempt ${guide.review.attempt})${guide.review.issues.length ? ` · ${guide.review.issues.length} issue${guide.review.issues.length === 1 ? '' : 's'}` : ''}`}>
          {guide.review.issues.length === 0 ? <p className="admin-muted">No issues.</p> : (
            <ul className="fa-issues">
              {guide.review.issues.map((i, n) => (
                <li key={n}><strong>{i.item}</strong>: {i.problem} <span className="admin-muted">Fix: {i.fix}</span></li>
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {guide.brief && <Brief brief={guide.brief} />}
      <RunLog tmdbId={tmdbId} runs={guide.runs} cost={guide.cost_usd} versions={guide.prompt_versions} />
    </>
  );
}

function Reports({ reports, onDone }: { reports: FeedbackItem[]; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="fa-reports" aria-label="Reports">
      <h4 className="fa-subhead">Reported by viewers</h4>
      {error && <Alert>{error}</Alert>}
      {reports.map((r) => (
        <article key={r.id} className="fa-quote-card">
          <p className="admin-muted">{fmtDate(r.created_at)}{r.email ? ` · ${r.email}` : ''}</p>
          <p>{r.message}</p>
          <button
            type="button" className="apnl-btn"
            onClick={() => void adminFetch(`/api/admin/film-feedback/${r.id}`, { method: 'PATCH', body: { status: 'resolved' } }).then(onDone, (e) => setError(errorMessage(e)))}
          >
            Mark done
          </button>
        </article>
      ))}
      <p className="admin-muted">The page stays as it is until you act on it.</p>
    </section>
  );
}

// -------------------------------------------------------------- editing the guide's text

function GuideEditor({ tmdbId, guide, edited, onSaved }: { tmdbId: number; guide: GuideJson; edited: string | null; onSaved: () => Promise<void> }) {
  const incoming = useMemo(() => {
    const d: Record<string, string | boolean> = {
      content_note: guide.content_note ?? '', show_content_note: guide.show_content_note, elevate_support: guide.elevate_support,
    };
    for (const { key } of DIMENSIONS) {
      const c = guide.circles[key];
      d[`${key}_reflect`] = c.reflect;
      d[`${key}_practice`] = c.practice;
      for (let n = 1; n <= 3; n += 1) d[`${key}_ex${n}`] = c.examples[n - 1] ?? '';
    }
    return d;
  }, [guide]);
  const { draft, dirty, set, reset, commit } = useEditState(incoming);
  const save = useSaveState();

  const onSave = () =>
    void save.run(async () => {
      const circles = Object.fromEntries(
        DIMENSIONS.map(({ key }) => [key, {
          reflect: String(draft[`${key}_reflect`]),
          practice: String(draft[`${key}_practice`]),
          examples: [1, 2, 3].map((n) => String(draft[`${key}_ex${n}`])).filter((e) => e.trim()),
        }]),
      );
      await adminFetch(`/api/admin/film-review/${tmdbId}/guide`, {
        method: 'PATCH',
        body: { circles, content_note: draft.content_note, show_content_note: draft.show_content_note, elevate_support: draft.elevate_support },
      });
      commit(draft);
      await onSaved();
    });

  return (
    <section className="fa-set" aria-label="The guide">
      <h4 className="fa-subhead">The guide</h4>
      <p className="fa-status">
        {edited ? `Edited by hand on ${fmtDate(edited)}: generation will never overwrite it.` : 'As the AI wrote it. Editing it by hand means generation will never overwrite it.'}
      </p>
      {DIMENSIONS.map(({ key, label }) => (
        <fieldset key={key} className="fa-circle">
          <legend className="apnl-label">{label}{guide.circles[key].anchor ? <span className="admin-muted"> · anchored in: {guide.circles[key].anchor}</span> : null}</legend>
          <div className="fa-circle-fields">
            <TextArea label="Reflect" rows={2} value={String(draft[`${key}_reflect`])} onChange={(v) => set(`${key}_reflect`, v)} />
            <TextArea label="Practice" rows={2} value={String(draft[`${key}_practice`])} onChange={(v) => set(`${key}_practice`, v)} />
            {[1, 2, 3].map((n) => (
              <TextField key={n} label={`Example ${n}`} placeholder="If ___, ___." value={String(draft[`${key}_ex${n}`])} onChange={(v) => set(`${key}_ex${n}`, v)} />
            ))}
          </div>
        </fieldset>
      ))}
      <TextArea
        label="Content note" rows={2} value={String(draft.content_note)} onChange={(v) => set('content_note', v)}
        help="One or two plain sentences naming what the film depicts, with no graphic detail."
      />
      <Toggle label="Show the content note at the top of the page" checked={Boolean(draft.show_content_note)} onChange={(v) => set('show_content_note', v)} />
      <Toggle label="Make the Support button prominent" checked={Boolean(draft.elevate_support)} onChange={(v) => set('elevate_support', v)} />
      <SaveBar dirty={dirty} save={save} saveLabel="Save the guide" onSave={onSave} onReset={() => { reset(); save.clearError(); }} />
    </section>
  );
}

// -------------------------------------------------------------- LGN's own fields

function LgnFields({ tmdbId, guide, onSaved }: { tmdbId: number; guide: AdminGuide; onSaved: () => Promise<void> }) {
  const { draft, dirty, set, reset, commit } = useEditState({
    watch_note: guide.watch_note ?? '',
    stand_taking_note: guide.stand_taking_note ?? '',
    storyboard_enabled: guide.storyboard_enabled,
  });
  const save = useSaveState();
  return (
    <Disclosure summary={`LGN notes${guide.watch_note ? ' · Watch note' : ''}${guide.storyboard_enabled ? ' · Storyboard on' : ''}`}>
      <TextArea
        label="Watch page note" rows={3} value={draft.watch_note} onChange={(v) => set('watch_note', v)}
        help="For production harm or maker conduct, placed under “How this film was made” as written. One factual, sourced sentence in the middle, clear about status (alleged, admitted, recanted, charged, convicted, acquitted)."
      />
      <TextArea
        label="Stand-taking note" rows={4} value={draft.stand_taking_note} onChange={(v) => set('stand_taking_note', v)}
        help="Shown only once you have confirmed the film as harmful by design. Until then a flagged film shows the neutral hold note."
      />
      <Toggle
        label="Open the Storyboard for this film" checked={draft.storyboard_enabled} onChange={(v) => set('storyboard_enabled', v)}
        help="Recorded for when films outside the monthly stories have a Storyboard."
      />
      <SaveBar
        dirty={dirty} save={save} saveLabel="Save notes" onReset={() => { reset(); save.clearError(); }}
        onSave={() => void save.run(async () => {
          await adminFetch(`/api/admin/film-review/${tmdbId}/guide`, { method: 'PATCH', body: draft });
          commit(draft);
          await onSaved();
        })}
      />
    </Disclosure>
  );
}

// -------------------------------------------------------- what the research found, the log

function Brief({ brief }: { brief: Record<string, unknown> }) {
  const b = brief as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const flags = ['beyond_r', 'harmful_by_design_candidate', 'needs_human_review', 'family_film', 'faith_based', 'light_tone', 'based_on_real_events']
    .filter((k) => b[k]);
  const sens = (b.sensitivities ?? {}) as { weight?: string; weight_verified?: boolean; content?: string[]; dated_portrayals?: string[]; guidance_risks?: string[] };
  const sources = (b.sources ?? []) as { url: string; supports: string }[];
  return (
    <Disclosure summary={`What the research found · ${b.format ?? ''}${b.story_depth ? ` · ${b.story_depth}` : ''} · weight ${sens.weight ?? '?'}`}>
      <p><strong>{b.identity?.title}</strong> ({b.identity?.year}), {b.identity?.director || 'director unknown'} · confidence {b.identity?.confidence}</p>
      {flags.length > 0 && <p className="fa-row-pills">{flags.map((f) => <span key={f} className="fa-pill">{f.replace(/_/g, ' ')}</span>)}</p>}
      <p>{b.synopsis}</p>
      {(b.production_harm?.found || b.maker_conduct?.found) && (
        <p className="fa-quote">
          {b.production_harm?.found && <>Production harm: {b.production_harm.summary} ({b.production_harm.status})<br /></>}
          {b.maker_conduct?.found && <>Maker conduct: {b.maker_conduct.summary} ({b.maker_conduct.status})</>}
        </p>
      )}
      {b.harmful_by_design_reason && <p className="fa-quote">Why it may be harmful by design: {b.harmful_by_design_reason}</p>}
      {sens.content && sens.content.length > 0 && <p>Heavy content: {sens.content.join(', ')}{sens.weight_verified === false ? ' (not verified)' : ''}</p>}
      {sens.dated_portrayals && sens.dated_portrayals.length > 0 && <p>Dated portrayals: {sens.dated_portrayals.join('; ')}</p>}
      {sens.guidance_risks && sens.guidance_risks.length > 0 && <p>Guidance risks: {sens.guidance_risks.join('; ')}</p>}
      {b.contested && <p>Contested: {b.contested}</p>}
      {sources.length > 0 && (
        <>
          <p className="apnl-label">Sources</p>
          <ul className="fa-issues">
            {sources.map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noreferrer">{s.url}</a> <span className="admin-muted">{s.supports}</span></li>)}
          </ul>
        </>
      )}
    </Disclosure>
  );
}

function RunLog({ tmdbId, runs, cost, versions }: { tmdbId: number; runs: number; cost: number | null; versions: Record<string, number> | null }) {
  const [log, setLog] = useState<AiRun[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && log === null) void adminFetch<AiRun[]>(`/api/admin/film-ai/runs?tmdb_id=${tmdbId}`).then(setLog, () => setLog([]));
  }, [open, log, tmdbId]);
  return (
    <section>
      <Disclosure summary={`How this guide came to be · ${runs} ${runs === 1 ? 'run' : 'runs'} · ${money(cost)}${versions ? ` · prompts v${versions.research}/${versions.writing}/${versions.review}` : ''}`}>
        <button type="button" className="apnl-btn apnl-btn--link" onClick={() => setOpen(true)} hidden={open}>Load the run log</button>
        {log && log.length === 0 && <p className="admin-muted">No runs yet.</p>}
        {log?.map((run) => (
          <article key={run.id} className="fa-quote-card">
            <p><strong>{fmtDate(run.started_at)}</strong> · started by {run.triggered_by} · ended {run.outcome ?? 'unfinished'} · {money(run.cost_usd)}{run.error ? ` · ${run.error}` : ''}</p>
            <ul className="fa-issues">
              {(run.steps ?? []).map((s, i) => (
                <li key={i}>
                  {s.step}: {s.model}, {((s.ms ?? 0) / 1000).toFixed(1)}s, {(s.usage?.input_tokens ?? 0).toLocaleString()} in / {(s.usage?.output_tokens ?? 0).toLocaleString()} out
                  {s.usage?.searches ? `, ${s.usage.searches} searches` : ''}, {money(s.cost_usd)}{s.error ? ` — ${s.error}` : ''}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </Disclosure>
    </section>
  );
}
