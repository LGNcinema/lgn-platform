/**
 * Which model, and at what effort, runs each step of the pipeline; and a dry run, to try a film with any models
 * before choosing them. A pick takes effect for the next model call, with no deploy. A slot left on "Server
 * default" follows the server's FILM_AI_*_MODEL settings.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { FilmSearchResult } from '../../components/beyond/beyond';
import { adminFetch } from '../adminClient';
import { Alert, Note, SaveBar, SelectField } from '../panels/Fields';
import { errorMessage, useEditState, useSaveState } from '../panels/formState';
import { ReviewNotes } from './ReviewQueue';
import { STATUS_LABEL, type DryRunResult, type GuideJson, type ModelPick, type ModelSlot, type ModelsView } from './filmsTypes';

const SLOTS: { slot: ModelSlot; label: string }[] = [
  { slot: 'research', label: 'Research' },
  { slot: 'writing', label: 'Writing' },
  { slot: 'review', label: 'Review' },
  { slot: 'heavy_writing', label: 'Writing, heavy films' },
  { slot: 'heavy_review', label: 'Review, heavy films' },
];
const LONG = 10 * 60 * 1000; // a dry run runs the whole pipeline in the request
const price = (n: number | null) => (n == null ? 'no price' : `$${n.toFixed(2)}`);
const money = (n: number | null | undefined) => (n == null ? 'cost unknown' : `$${n.toFixed(3)}`);

type Draft = Record<string, string>; // `${slot}_model`, `${slot}_effort`

function toDraft(view: ModelsView, from: 'picked' | 'now'): Draft {
  const d: Draft = {};
  for (const { slot } of SLOTS) {
    const s = view.slots[slot];
    d[`${slot}_model`] = from === 'picked' ? (s.picked?.model ?? '') : s.model;
    d[`${slot}_effort`] = from === 'picked' ? (s.picked?.effort ?? '') : (s.effort ?? '');
  }
  return d;
}

function toSlots(draft: Draft): Partial<Record<ModelSlot, ModelPick>> {
  return Object.fromEntries(
    SLOTS.map(({ slot }) => [slot, { model: draft[`${slot}_model`], effort: draft[`${slot}_effort`] || null }]),
  );
}

const BASE: Partial<Record<ModelSlot, string>> = { heavy_writing: 'Writing', heavy_review: 'Review' };

/** What runs for a slot now, in a few words: "claude-haiku-5-5" or "claude-sonnet-5-6 · low". */
const runs = (view: ModelsView, slot: ModelSlot) => `${view.slots[slot].model}${view.slots[slot].effort ? ` · ${view.slots[slot].effort}` : ''}`;

/** The one line under a saved-picks row: what runs now, while the row has unsaved changes (what Revert brings back). */
function rowNote(view: ModelsView, draft: Draft, slot: ModelSlot): string | undefined {
  const s = view.slots[slot];
  const changed = draft[`${slot}_model`] !== (s.picked?.model ?? '') || draft[`${slot}_effort`] !== (s.picked?.effort ?? '');
  return changed ? `Now: ${runs(view, slot)}` : undefined;
}

/** What the empty choice means for a slot. A heavy slot with no heavy model on the server follows the ordinary one. */
function defaultLabel(view: ModelsView, slot: ModelSlot): string {
  const base = BASE[slot] && (slot.replace('heavy_', '') as ModelSlot);
  if (base && view.slots[slot].default.model === view.slots[base].default.model) return `Same as ${BASE[slot]} (${view.slots[base].model})`;
  return `Server default (${view.slots[slot].default.model})`;
}

/** The five rows of model and effort choices, for the saved picks or for one dry run. */
function ModelRows({ view, draft, set, withDefault }: { view: ModelsView; draft: Draft; set: (k: string, v: string) => void; withDefault: boolean }) {
  const models = view.available.map((m) => ({ value: m.id, label: `${m.id} · ${price(m.input)} in / ${price(m.output)} out${m.offered ? '' : ' (not offered to this key)'}` }));
  return (
    <div className="fa-models">
      {SLOTS.map(({ slot, label }) => {
        const d = view.slots[slot].default;
        const options = [
          ...(withDefault ? [{ value: '', label: defaultLabel(view, slot) }] : []),
          ...models,
        ];
        // A model typed into the server's settings that isn't in the list still shows as chosen.
        const current = draft[`${slot}_model`];
        if (current && !options.some((o) => o.value === current)) options.push({ value: current, label: current });
        return (
          <div key={slot} className="fa-model-row">
            <SelectField
              label={label} value={current} options={options} onChange={(v) => set(`${slot}_model`, v)}
              help={withDefault ? rowNote(view, draft, slot) : undefined}
            />
            <SelectField
              label="Effort"
              value={draft[`${slot}_effort`]}
              options={[{ value: '', label: d.effort ? `Default (${d.effort})` : 'The model’s default' }, ...view.efforts.map((e) => ({ value: e, label: e }))]}
              onChange={(v) => set(`${slot}_effort`, v)}
            />
          </div>
        );
      })}
    </div>
  );
}

export function ModelPicker() {
  const [view, setView] = useState<ModelsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<ModelsView>('/api/admin/film-ai/models').then(setView, (err) => setError(errorMessage(err)));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!view) return <p className="admin-muted">Loading models…</p>;
  return (
    <>
      <Picks view={view} onSaved={setView} />
      <DryRun view={view} />
    </>
  );
}

function Picks({ view, onSaved }: { view: ModelsView; onSaved: (v: ModelsView) => void }) {
  const incoming = useMemo(() => toDraft(view, 'picked'), [view]);
  const { draft, dirty, set, reset, commit } = useEditState(incoming);
  const save = useSaveState();
  return (
    <section aria-label="Models">
      <h4 className="fa-subhead">Models</h4>
      <p className="admin-muted">
        Heavy films are those research rates significant or heavy, tags horror, or finds arguing one side of a question people disagree on: their writing and review can run on a
        stronger model. Effort is how hard a model works, its thinking included: lower is cheaper and faster.
        {!view.listed && ' Anthropic’s list couldn’t be read here, so these are the models we have prices for.'}
      </p>
      <ModelRows view={view} draft={draft} set={set} withDefault />
      <SaveBar
        dirty={dirty} save={save} saveLabel="Save models" onReset={() => { reset(); save.clearError(); }}
        onSave={() => void save.run(async () => {
          const next = await adminFetch<ModelsView>('/api/admin/film-ai/models', { method: 'PUT', body: { slots: toSlots(draft) } });
          commit(draft);
          onSaved(next);
        })}
      />
    </section>
  );
}

function DryRun({ view }: { view: ModelsView }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<FilmSearchResult[] | null>(null);
  const [film, setFilm] = useState<FilmSearchResult | null>(null);
  const { draft, set } = useEditState(useMemo(() => toDraft(view, 'now'), [view]));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DryRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setError(null);
    try {
      setHits((await adminFetch<{ results: FilmSearchResult[] }>(`/api/admin/films/search?q=${encodeURIComponent(query.trim())}`)).results);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const run = async () => {
    if (!film?.tmdb_id) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await adminFetch<DryRunResult>('/api/admin/film-ai/dry-run', { method: 'POST', body: { tmdb_id: film.tmdb_id, slots: toSlots(draft) }, timeoutMs: LONG }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-label="Try a film">
      <h4 className="fa-subhead">Try a film</h4>
      <p className="admin-muted">
        Runs one film through the pipeline with the prompts in use and the models below, which start as the ones in use. Nothing is saved,
        nobody is emailed, and it doesn’t count against the month. It is billed like any run, and takes one to four minutes.
      </p>
      <form className="fa-search" role="search" onSubmit={(e) => void search(e)}>
        <input className="apnl-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a film on TMDB" aria-label="Find a film on TMDB" />
        <button type="submit" className="apnl-btn">Search</button>
      </form>
      {hits && hits.length === 0 && <p className="apnl-empty">No films found.</p>}
      {hits && hits.length > 0 && (
        <ul className="fa-hits">
          {hits.slice(0, 8).map((h) => (
            <li key={h.tmdb_id}>
              <span>{h.title} {h.year ? <span className="admin-muted">({h.year})</span> : null}</span>
              <button type="button" className={`apnl-btn${film?.tmdb_id === h.tmdb_id ? ' apnl-btn--primary' : ''}`} onClick={() => setFilm(h)}>
                {film?.tmdb_id === h.tmdb_id ? 'Chosen' : 'Choose'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ModelRows view={view} draft={draft} set={set} withDefault={false} />
      <button type="button" className="apnl-btn apnl-btn--primary" disabled={!film || running} onClick={() => void run()}>
        {running ? 'Running… (one to four minutes)' : film ? `Dry run ${film.title}` : 'Choose a film first'}
      </button>
      {error && <Alert>{error}</Alert>}
      {result && <DryRunView result={result} />}
    </section>
  );
}

function DryRunView({ result }: { result: DryRunResult }) {
  const guide = result.guide && result.guide.generate === true ? (result.guide as GuideJson) : null;
  return (
    <div className="fa-dry-run">
      <p>
        <strong>{result.film.title}{result.film.year ? ` (${result.film.year})` : ''}:</strong> {STATUS_LABEL[result.status] ?? result.status}
        {result.held_reason ? ` · ${result.held_reason.replace(/_/g, ' ')}` : ''} · {result.seconds}s · {money(result.cost_usd)}
        {result.error ? ` · ${result.error}` : ''}
      </p>
      {result.tags.length > 0 && <p className="fa-row-pills">{result.tags.map((t) => <span key={t} className="fa-pill">{t}</span>)}</p>}
      <ul className="fa-issues">
        {result.steps.map((s, i) => (
          <li key={i}>
            {s.step}: {s.model}{s.effort ? ` at ${s.effort}` : ''}{s.heavy_models ? ' (heavy film)' : ''}, {((s.ms ?? 0) / 1000).toFixed(1)}s,{' '}
            {(s.usage?.output_tokens ?? 0).toLocaleString()} out{s.thinking_tokens ? ` (thinking ${s.thinking_tokens.toLocaleString()})` : ''}, {money(s.cost_usd)}
            {s.error ? ` — ${s.error}` : ''}
          </li>
        ))}
      </ul>
      {result.review && <ReviewNotes review={result.review} />}
      {guide && (
        <div className="fa-dry-guide">
          {(['self', 'neighbor', 'world'] as const).map((dim) => (
            <div key={dim} className="fa-quote-card">
              <p className="apnl-label">{dim}</p>
              <p><strong>{guide.circles[dim].reflect}</strong></p>
              <p>{guide.circles[dim].practice}</p>
              <ul className="fa-issues">
                {guide.circles[dim].examples.map((e) => <li key={e.slot}><span className="admin-muted">{e.slot} · </span>{e.text}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}
      {result.guide && result.guide.generate === false && <Note>The writing step declined this film ({(result.guide as { reason: string }).reason}).</Note>}
    </div>
  );
}
