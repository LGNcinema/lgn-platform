/**
 * The review queue (the doc's Admin MVP): the films LGN may need to look at, listed by what put them
 * there. Held films, guides that failed review (they stay on Universal, their last draft kept), excluded
 * films, and films whose page a viewer reported, reports first. Opening one goes to the film's AI tab
 * (FilmAiPanel, below) to read it and decide; its text is edited on the film's Reflect and Practice tabs.
 *
 * What the buttons do (all explained on the film's own page):
 *   held             Confirm: LGN puts the stand-taking note on the page. Clear: a false alarm,
 *                    the film goes back through writing and review.
 *   failed review    Publish: the last draft goes live, as the film's AI-started guide.
 *   excluded         Restore: it goes back through the generation flow and skips the beyond-R check.
 *   any film         Exclude: out of the Library. Start over: write this one film's guide again by
 *                    hand (there is no batch regeneration).
 * Clear, restore and run the pipeline on the spot, from the saved research, so the result is on
 * screen when it returns (it can take a minute or two).
 */
import { useCallback, useEffect, useState } from 'react';
import { DIMENSIONS } from '../../components/campfire/campfire';
import { adminFetch } from '../adminClient';
import { Alert, Disclosure, Note, SaveBar, TextArea } from '../panels/Fields';
import { errorMessage, useEditState, useSaveState } from '../panels/formState';
import {
  REASON_LABEL,
  REVIEW_CHECK_LABEL,
  STATUS_LABEL,
  TAGS,
  type AdminGuide,
  type AiRun,
  type FeedbackItem,
  type GuideJson,
  type GuideStatus,
  type ReviewIssue,
  type ReviewItem,
} from './filmsTypes';

const WARN: GuideStatus[] = ['held', 'excluded', 'failed'];
const LONG = 10 * 60 * 1000; // a run-now action runs the pipeline in the request

const fmtDate = (iso: string | null) => (iso ? new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).toLocaleString() : '');
const money = (n: number | null | undefined) => (n == null ? 'cost unknown' : `$${n.toFixed(4)}`);

/** A guide's state as a pill. Universal only is a warning when it is there because the guide failed review. */
export function StatusPill({ status, reason }: { status: GuideStatus; reason?: string | null }) {
  const warn = WARN.includes(status) || (status === 'universal_only' && reason === 'failed_review');
  return <span className={`fa-pill${warn ? ' fa-pill--warn' : status === 'published' ? ' fa-pill--on' : ''}`}>{STATUS_LABEL[status]}</span>;
}

// ----------------------------------------------------------------------------- the list

type Filter = 'needs' | 'held' | 'universal_only' | 'excluded' | 'reported' | 'published' | 'all';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'needs', label: 'Needs a person' },
  { id: 'held', label: 'Held' },
  { id: 'universal_only', label: 'Universal only' },
  { id: 'excluded', label: 'Excluded' },
  { id: 'reported', label: 'Reported' },
  { id: 'published', label: 'Live guides' },
  { id: 'all', label: 'All' },
];

export function ReviewList({ onOpen }: { onOpen: (tmdbId: number, reported: boolean) => void }) {
  const [filter, setFilter] = useState<Filter>('needs');
  const [tag, setTag] = useState('');
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  // The tags research can give, plus any "language: ..." tag seen so far.
  const [languages, setLanguages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(null);
    const query = new URLSearchParams();
    if (filter !== 'needs') query.set('status_filter', filter);
    if (tag) query.set('tag', tag);
    adminFetch<ReviewItem[]>(`/api/admin/film-review?${query}`).then(
      (rows) => {
        setItems(rows);
        setLanguages((known) => [...new Set([...known, ...rows.flatMap((r) => r.tags).filter((t) => t.startsWith('language: '))])].sort());
      },
      (err) => setError(errorMessage(err)),
    );
  }, [filter, tag]);

  // Searching the briefs by tag looks at every film, not just the ones that need a person.
  const pickTag = (value: string) => {
    setTag(value);
    if (value && filter === 'needs') setFilter('all');
  };

  return (
    <>
      <div className="fa-filters" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} className={`apnl-btn${filter === f.id ? ' apnl-btn--primary' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <select className="apnl-input fa-tag-select" aria-label="Only films tagged" value={tag} onChange={(e) => pickTag(e.target.value)}>
          <option value="">Any tag</option>
          {[...TAGS, ...languages].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {items === null && !error && <p className="admin-muted">Loading…</p>}
      {items && items.length === 0 && (
        <p className="apnl-empty">{filter === 'needs' && !tag ? 'Nothing needs a person right now.' : 'No films here.'}</p>
      )}
      {items && items.length > 0 && (
        <ul className="fa-rows">
          {items.map((r) => (
            <li key={r.tmdb_id}>
              <button type="button" className="fa-row" onClick={() => onOpen(r.tmdb_id, r.reports > 0)}>
                <span className="fa-row-title">
                  {r.title ?? `Film ${r.tmdb_id}`} {r.year ? <span className="admin-muted">({r.year})</span> : null}
                </span>
                <span className="fa-row-pills">
                  {r.reports > 0 && <span className="fa-pill fa-pill--warn">{r.reports} {r.reports === 1 ? 'report' : 'reports'}</span>}
                  <StatusPill status={r.status} reason={r.held_reason} />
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

interface AiPanelProps {
  tmdbId: number;
  /** Something changed that the film's own guide (its rows), the sidebar's and the tabs' counts should hear about. */
  onChanged: () => void;
}

/** One film's AI-started guide: where the pipeline is, what LGN decides, and what the pipeline wrote and found. */
export function FilmAiPanel({ tmdbId, onChanged }: AiPanelProps) {
  const [guide, setGuide] = useState<AdminGuide | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setGuide(await adminFetch<AdminGuide>(`/api/admin/film-review/${tmdbId}`));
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

  if (!guide) return error ? <Alert>{error}</Alert> : <p className="admin-muted">Loading…</p>;

  const { status } = guide;
  const json = isGuide(guide.guide) ? guide.guide : null;
  const working = busy !== null;
  const failedReview = status === 'universal_only' && guide.held_reason === 'failed_review';

  return (
    <>
      {guide.held_reason && <p className="admin-muted">{REASON_LABEL[guide.held_reason] ?? guide.held_reason}</p>}
      {guide.tags.length > 0 && <p className="fa-row-pills">{guide.tags.map((t) => <span key={t} className="fa-pill">{t}</span>)}</p>}

      {error && <Alert>{error}</Alert>}
      {working && <Note>{busy === 'start-over' ? 'Starting over…' : 'Working on it. This can take a minute or two while the model writes.'}</Note>}

      <div className="fa-actions" role="group" aria-label="Decide">
        {failedReview && json && (
          <Decision
            primary label="Publish this draft" busy={working} onRun={() => void post('publish')}
            question="This guide didn’t get through review. It goes live as the AI wrote it, as the film’s AI-started guide, and you edit it on the Reflect and Practice tabs. Publish it?"
          />
        )}
        {status === 'held' && (
          <>
            <Decision
              primary label="Confirm: harmful by design" busy={working} onRun={() => void post('confirm')}
              question="This puts LGN on record: the page will say the film was made to make audiences see some people as less than they are. Are you sure?"
            />
            <Decision label="Clear: a false alarm" busy={working} onRun={() => void post('clear')} question="Send it back through writing and review as an ordinary film?" />
          </>
        )}
        {status === 'excluded' && (
          <Decision
            primary label="Restore" busy={working} onRun={() => void post('restore')}
            question="Restore this film? It goes back through the generation flow, and the beyond-R check is skipped from now on."
          />
        )}
        {(status === 'none' || status === 'failed' || status === 'generating') && (
          <Decision primary label="Run now" busy={working} onRun={() => void post('run')} />
        )}
        {/* Regenerating one film by hand: never a guide LGN edited, which is never thrown away. */}
        {['published', 'universal_only'].includes(status) && !guide.guide_edited_at && (
          <Decision
            label="Start over" busy={working} onRun={() => void startOver()}
            question="Throw this guide away and research and write it again? Its AI-started questions and practices go with it."
          />
        )}
        {status !== 'excluded' && (
          <Decision
            label="Exclude" busy={working} onRun={() => void post('exclude')}
            question="Take this film out of the Library? It leaves the search, and its page says it isn’t in the Library. You can restore it later."
          />
        )}
      </div>


      {json && <AiDraft guide={json} status={status} edited={guide.guide_edited_at} />}
      {!json && isGuide(guide.guide) === false && guide.guide && (
        <Note>The writing step declined this film ({String((guide.guide as { reason?: string }).reason ?? 'no reason given')}); there is no guide to read.</Note>
      )}

      <LgnFields key={`${status}-${guide.watch_note ?? ''}`} tmdbId={tmdbId} guide={guide} onSaved={async () => { await load(); onChanged(); }} />

      {guide.review && <ReviewNotes review={guide.review} />}
      {guide.brief && <Brief brief={guide.brief} />}
      <RunLog tmdbId={tmdbId} runs={guide.runs} cost={guide.cost_usd} versions={guide.prompt_versions} />
    </>
  );
}

/** What the last review found, each issue under the check it breaks. Issues that stopped the guide come first;
 *  polish notes (craft the writer was asked to fix, which never hold a guide back) follow. */
export function ReviewNotes({ review }: { review: NonNullable<AdminGuide['review']> }) {
  const stops = review.issues.filter((i) => i.blocks);
  const polish = review.issues.filter((i) => !i.blocks);
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const counts = [stops.length ? `${count(stops.length, 'issue')} that stop${stops.length === 1 ? 's' : ''} it` : '', polish.length ? count(polish.length, 'polish note') : ''].filter(Boolean);
  const line = (i: ReviewIssue, n: number) => (
    <li key={n}>
      <span className="admin-muted">{REVIEW_CHECK_LABEL[i.check] ?? (i.check || 'No check named')} · </span>
      <strong>{i.where}</strong>: {i.problem} <span className="admin-muted">Fix: {i.fix}</span>
    </li>
  );
  return (
    <Disclosure summary={`Review: ${review.pass ? 'passed' : 'failed'} (draft ${review.attempt})${counts.length ? ` · ${counts.join(', ')}` : ''}`}>
      {review.issues.length === 0 ? <p className="admin-muted">Nothing found.</p> : (
        <>
          {stops.length > 0 && <ul className="fa-issues">{stops.map(line)}</ul>}
          {polish.length > 0 && (
            <>
              <h5 className="fa-subhead">Polish notes (these never hold a guide back)</h5>
              <ul className="fa-issues">{polish.map(line)}</ul>
            </>
          )}
        </>
      )}
    </Disclosure>
  );
}

/** "Report a problem" on the film's page, open ones first: on the film's Submissions tab. The page stays as it
 *  is until LGN acts on one (its guide can be turned off on Details, or the film excluded on AI). */
export function FilmConcerns({ tmdbId, onChanged }: { tmdbId: number; onChanged: () => void }) {
  const [reports, setReports] = useState<FeedbackItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setReports(await adminFetch<FeedbackItem[]>(`/api/admin/film-feedback?types=something_off&tmdb_id=${tmdbId}`));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [tmdbId]);
  useEffect(() => {
    void load();
  }, [load]);
  const open = (reports ?? []).filter((r) => r.status !== 'resolved');
  return (
    <section className="apnl fa-reports" aria-label="Concerns">
      <h2 className="fa-subhead">Concerns</h2>
      <p className="admin-muted">“Report a problem” on the film’s page. The page stays as it is until you act on one.</p>
      {error && <Alert>{error}</Alert>}
      {reports && open.length === 0 && <p className="apnl-empty">No open concerns.</p>}
      {open.map((r) => (
        <article key={r.id} className="fa-quote-card">
          <p className="admin-muted">{fmtDate(r.created_at)}{r.email ? ` · ${r.email}` : ''}</p>
          {r.message ? <p>{r.message}</p> : <p className="admin-muted">No reason given.</p>}
          <button
            type="button" className="apnl-btn"
            onClick={() => void adminFetch(`/api/admin/film-feedback/${r.id}`, { method: 'PATCH', body: { status: 'resolved' } })
              .then(() => { void load(); onChanged(); }, (e) => setError(errorMessage(e)))}
          >
            Mark done
          </button>
        </article>
      ))}
    </section>
  );
}

// -------------------------------------------------------------- the guide as the AI wrote it

/** Read-only: what the writer produced. Published, it was copied into the film's Reflect and Practice, where
 *  LGN edits it; a guide that failed review is what "Publish this draft" would put there. */
function AiDraft({ guide, status, edited }: { guide: GuideJson; status: GuideStatus; edited: string | null }) {
  const where = status === 'published'
    ? edited ? `Copied into the film’s Reflect and Practice; LGN has edited it there (${fmtDate(edited)}).` : 'Copied into the film’s Reflect and Practice, where you edit it.'
    : 'Not on the page.';
  return (
    <Disclosure summary={`The guide as the AI wrote it · ${where}`}>
      {DIMENSIONS.map(({ key, label }) => {
        const c = guide.circles[key];
        return (
          <section key={key} className="fa-circle">
            <h5 className="apnl-label">{label}{c.anchor ? <span className="admin-muted"> · anchored in: {c.anchor}</span> : null}</h5>
            <p><span className="admin-muted">Reflect · </span>{c.reflect}</p>
            <p><span className="admin-muted">Practice · </span>{c.practice}</p>
            <ul className="fa-issues">{c.examples.map((e) => <li key={e.slot}><span className="admin-muted">{e.slot} · </span>{e.text}</li>)}</ul>
          </section>
        );
      })}
    </Disclosure>
  );
}

// -------------------------------------------------------------- LGN's own fields

function LgnFields({ tmdbId, guide, onSaved }: { tmdbId: number; guide: AdminGuide; onSaved: () => Promise<void> }) {
  const { draft, dirty, set, reset, commit } = useEditState({
    watch_note: guide.watch_note ?? '',
    stand_taking_note: guide.stand_taking_note ?? '',
  });
  const save = useSaveState();
  return (
    <Disclosure summary={`LGN notes${guide.watch_note ? ' · Watch note' : ''}`}>
      <TextArea
        label="Watch page note" rows={3} value={draft.watch_note} onChange={(v) => set('watch_note', v)}
        help="For maker conduct, placed under “How this film was made” as written. One factual, sourced sentence in the middle, clear about status (alleged, admitted, recanted, charged, convicted, acquitted)."
      />
      <TextArea
        label="Stand-taking note" rows={4} value={draft.stand_taking_note} onChange={(v) => set('stand_taking_note', v)}
        help="Shown only once you have confirmed the film as harmful by design (it starts as the standard note, with the film’s title). Until then a held film shows the neutral hold note."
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

/** Prompt 1's brief, as LGN reads it: the tags and flags are for LGN only; the viewer meets just the four flags. */
function Brief({ brief }: { brief: Record<string, unknown> }) {
  const b = brief as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const tags = (b.tags ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const heavy = b.weight === 'significant' || b.weight === 'heavy';
  const flags = [...(b.beyond_r ? ['beyond R'] : []), ...(b.harmful_by_design ? ['harmful by design'] : []), ...(heavy ? ['heavy'] : [])];
  const sources = (b.sources ?? []) as { url: string; supports: string }[];
  const named = (b.real_events?.verified_namable ?? []) as { name: string; what: string }[];
  const accused = (b.who_may_feel_accused ?? []) as string[];
  const record = (label: string, r?: { found?: boolean; summary?: string; status?: string }) =>
    r?.found ? <p className="fa-quote">{label}: {r.summary}{r.status ? ` (${r.status})` : ''}</p> : null;
  return (
    <Disclosure summary={`What the research found · ${b.format ?? ''}${b.story_depth ? ` · ${b.story_depth}` : ''} · weight ${b.weight ?? '?'}`}>
      <p><strong>{b.identity?.title}</strong> ({b.identity?.year}), {b.identity?.director || 'director unknown'} · confidence {b.identity?.confidence}</p>
      {flags.length > 0 && <p className="fa-row-pills">{flags.map((f) => <span key={f} className="fa-pill">{f}</span>)}</p>}
      {b.heart?.sentence && <p>The heart of it: {b.heart.sentence}{b.heart.central_idea ? <span className="admin-muted"> Central idea: {b.heart.central_idea}</span> : null}</p>}
      <p>{b.synopsis}</p>
      {b.argument && <p className="fa-quote">Argument: {b.argument}{accused.length > 0 ? ` Hardest on: ${accused.join('; ')}.` : ''}</p>}
      {record('Production harm', tags.production_harm)}
      {record('Maker conduct', tags.maker_conduct)}
      {b.harmful_by_design_reason && <p className="fa-quote">Why it may be harmful by design: {b.harmful_by_design_reason}</p>}
      {b.weight_verified === false && <p>The film’s weight couldn’t be verified.</p>}
      {Array.isArray(tags.dated_portrayals) && tags.dated_portrayals.length > 0 && <p>Dated portrayals: {tags.dated_portrayals.join('; ')}</p>}
      {Array.isArray(b.guidance_risks) && b.guidance_risks.length > 0 && <p>Guidance risks: {b.guidance_risks.join('; ')}</p>}
      {named.length > 0 && <p>Real people and works a guide may name: {named.map((n) => `${n.name} (${n.what})`).join('; ')}</p>}
      {b.ready_for_writing === false && b.reason_if_not && <p className="fa-quote">Not ready for writing: {b.reason_if_not}</p>}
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
