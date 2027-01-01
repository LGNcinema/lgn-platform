/**
 * The pipeline's three prompts, as an editable setting, the models that run them, and what running them costs.
 *
 * Saving creates a NEW version and makes it the one new guides use: nothing is overwritten
 * and nothing needs a deploy. Every guide records the versions that made it, and a run
 * keeps the versions it started with even if they are edited while it is running.
 */
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '../adminClient';
import { Alert, Disclosure, Note, SaveBar, TextArea, TextField } from '../panels/Fields';
import { errorMessage, useEditState, useSaveState } from '../panels/formState';
import type { AiPromptVersion, CostSummary, CostTotals } from './filmsTypes';
import { ModelPicker } from './ModelPicker';

const NAMES: { name: AiPromptVersion['name']; title: string; about: string }[] = [
  { name: 'research', title: 'Step 1: Research', about: 'Searches the web and writes an internal brief on the film. Nobody sees the brief.' },
  { name: 'writing', title: 'Step 2: Writing', about: 'Turns the brief into the AI-started guide, or declines when a flag says a person should handle the film.' },
  { name: 'review', title: 'Step 3: Review', about: 'A final checklist before the guide is published. It can run on a cheaper model.' },
];

const money = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(2)}`);
const when = (iso: string | null) => (iso ? new Date(iso + (iso.endsWith('Z') ? '' : 'Z')).toLocaleDateString() : '');

function Totals({ label, t }: { label: string; t: CostTotals }) {
  return (
    <li>
      <strong>{label}:</strong> {t.runs} {t.runs === 1 ? 'guide' : 'guides'} · {money(t.cost_usd)}
      {t.runs > 0 && t.average_cost_usd != null && <> ({money(t.average_cost_usd)} each)</>}
      {t.without_cost > 0 && <span className="admin-muted"> · {t.without_cost} without a reported cost</span>}
    </li>
  );
}

export function AiPrompts() {
  const [prompts, setPrompts] = useState<Record<string, AiPromptVersion[]> | null>(null);
  const [cost, setCost] = useState<CostSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [p, c] = await Promise.all([
        adminFetch<Record<string, AiPromptVersion[]>>('/api/admin/film-ai/prompts'),
        adminFetch<CostSummary>('/api/admin/film-ai/cost'),
      ]);
      setPrompts(p);
      setCost(c);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <Alert>{error}</Alert>;
  if (!prompts) return <p className="admin-muted">Loading…</p>;

  return (
    <>
      {cost && (
        <section aria-label="Cost">
          <h4 className="fa-subhead">What it costs</h4>
          <ul className="fa-issues">
            <li>
              <strong>Monthly cap:</strong> {cost.started_this_month} of {cost.monthly_cap} started by visitors this month. Each day adds a
              share, and unused days roll over: {cost.allowed_so_far} may have been started by now. Past that, new films stay on Universal until
              tomorrow’s share. (Guides you run yourself don’t count.)
            </li>
            <Totals label="Today" t={cost.today} />
            <Totals label="Last 7 days" t={cost.last_7_days} />
            <Totals label="All time" t={cost.all_time} />
          </ul>
          <p className="admin-muted">Cost is what the model service reported for each run. A run it didn’t report for is counted, not guessed.</p>
          <CapEditor cost={cost} onSaved={setCost} />
        </section>
      )}
      <ModelPicker />
      <Note>
        These are the three instructions the pipeline gives a model. Saving makes a new version for new guides; each guide records which versions made it.
      </Note>
      {NAMES.map((n) => (
        <PromptEditor key={n.name} {...n} versions={prompts[n.name] ?? []} onChanged={load} />
      ))}
    </>
  );
}

function PromptEditor({ name, title, about, versions, onChanged }: (typeof NAMES)[number] & { versions: AiPromptVersion[]; onChanged: () => Promise<void> }) {
  const active = versions.find((v) => v.active) ?? versions[0];
  const { draft, dirty, set, setMany, reset, commit } = useEditState({ body: active?.body ?? '', note: '' });
  const save = useSaveState();
  const [error, setError] = useState<string | null>(null);

  return (
    <Disclosure summary={`${title} · version ${active?.version ?? '?'} in use`}>
      <p className="admin-muted">{about}</p>
      <TextArea label="Prompt" rows={18} value={draft.body} onChange={(v) => set('body', v)} />
      <TextField label="What changed (optional)" value={draft.note} onChange={(v) => set('note', v)} />
      <SaveBar
        dirty={dirty} save={save} saveLabel="Save as a new version"
        onReset={() => { reset(); save.clearError(); }}
        onSave={() => void save.run(async () => {
          await adminFetch(`/api/admin/film-ai/prompts/${name}`, { method: 'PUT', body: { body: draft.body, note: draft.note || null } });
          commit({ body: draft.body, note: '' });
          await onChanged();
        })}
      />
      {error && <Alert>{error}</Alert>}
      {versions.length > 1 && (
        <>
          <p className="apnl-label">Versions</p>
          <ul className="fa-issues">
            {versions.map((v) => (
              <li key={v.version}>
                <strong>v{v.version}</strong> {when(v.created_at)} {v.note ? `· ${v.note}` : ''}{v.active ? ' · in use' : ''}{' '}
                {!v.active && (
                  <button
                    type="button" className="apnl-btn apnl-btn--link"
                    onClick={() => void adminFetch(`/api/admin/film-ai/prompts/${name}/activate/${v.version}`, { method: 'POST' }).then(onChanged, (e) => setError(errorMessage(e)))}
                  >
                    Use this one
                  </button>
                )}{' '}
                {v.body !== draft.body && (
                  <button type="button" className="apnl-btn apnl-btn--link" onClick={() => setMany({ body: v.body })}>
                    Load its text to edit
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Disclosure>
  );
}

/** The month's cap: LGN's own, or the server's FILM_AI_MONTHLY_CAP. Takes effect from the next visit. */
function CapEditor({ cost, onSaved }: { cost: CostSummary; onSaved: (c: CostSummary) => void }) {
  const { draft, dirty, set, reset, commit } = useEditState({ cap: String(cost.monthly_cap) });
  const save = useSaveState();
  const value = draft.cap.trim();
  const invalid = !/^\d+$/.test(value);
  const put = (monthly_cap: number | null) =>
    save.run(async () => {
      const next = await adminFetch<CostSummary>('/api/admin/film-ai/cap', { method: 'PUT', body: { monthly_cap } });
      commit({ cap: String(next.monthly_cap) });
      onSaved(next);
    });
  return (
    <div className="fa-cap">
      <TextField
        label="New films a month"
        value={draft.cap}
        onChange={(v) => set('cap', v)}
        inputMode="numeric"
        invalid={invalid}
        help={
          cost.monthly_cap_source === 'admin'
            ? `Set here. The server’s is ${cost.monthly_cap_default}.`
            : 'The server’s (FILM_AI_MONTHLY_CAP). Set your own here, with no deploy. 0 starts none.'
        }
      />
      <SaveBar
        dirty={dirty && !invalid} save={save} saveLabel="Save cap" onReset={() => { reset(); save.clearError(); }}
        onSave={() => void put(Number(value))}
      />
      {cost.monthly_cap_source === 'admin' && (
        <button type="button" className="apnl-btn apnl-btn--link" disabled={save.saving} onClick={() => void put(null)}>
          Use the server’s cap ({cost.monthly_cap_default})
        </button>
      )}
    </div>
  );
}
