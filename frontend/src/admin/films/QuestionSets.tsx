/**
 * LGN's own guide for a film, edited the way it is read: Reflect and Practice as two
 * tabs, each ONE form with a slot per circle (Self, Neighbor, World) and one Save.
 *
 * Reflect is a question. Practice is a sentence (a small action for the week) and the
 * tips for doing it well, which the page shows under "Tips": that is what an LGN or
 * Filmmaker practice carries. The "For example:" options belong to the Universal and
 * AI-started guides, not to this one. Saved the way a story's practice is: the sentence
 * is `steps`, the tips are `tips`.
 *
 * An emptied slot is a removed question: Save sends the slots that have text and the
 * server makes that the whole set (PUT /api/admin/films/{id}/prompts/{kind}). Once LGN
 * has written a kind, visitors see it first, with Universal one click away; the
 * AI-started guide goes away for that kind.
 */
import { useId, useMemo, useState } from 'react';
import { DIMENSIONS } from '../../components/campfire/campfire';
import type { PromptKind } from '../../components/beyond/beyond';
import { splitLines } from '../../filmInfo';
import { adminFetch } from '../adminClient';
import { SaveBar, TextArea } from '../panels/Fields';
import { useEditState, useSaveState } from '../panels/formState';
import type { FilmPrompt } from '../../components/beyond/beyond';

type Saved = () => void | Promise<void>;
type Draft = Record<string, string>;

const KINDS: { kind: PromptKind; label: string; noun: string }[] = [
  { kind: 'reflect', label: 'Reflect', noun: 'questions' },
  { kind: 'practice', label: 'Practice', noun: 'practices' },
];

/** One value per box, keyed `<circle>_<field>`. The first saved row of a circle fills it. */
function toDraft(kind: PromptKind, rows: FilmPrompt[]): Draft {
  const draft: Draft = {};
  for (const { key } of DIMENSIONS) {
    const row = rows.find((r) => r.kind === kind && r.dimension === key);
    if (kind === 'reflect') {
      draft[`${key}_content`] = row?.content ?? '';
      continue;
    }
    // The sentence is the first line of the steps. Any lines after it are the "For example"
    // options of an AI-started draft, which an LGN practice doesn't carry.
    draft[`${key}_practice`] = splitLines(row?.steps ?? '')[0] ?? '';
    draft[`${key}_tips`] = row?.tips ?? '';
  }
  return draft;
}

type Built = { items: Record<string, unknown>[] } | { error: string };

/** The slots that have text, ready to send; or what is wrong with the form. */
function toItems(kind: PromptKind, draft: Draft): Built {
  const items: Record<string, unknown>[] = [];
  for (const { key, label } of DIMENSIONS) {
    if (kind === 'reflect') {
      const content = draft[`${key}_content`].trim();
      if (content) items.push({ dimension: key, content });
      continue;
    }
    // One line: a second line would show on the page as a "For example" option.
    const practice = draft[`${key}_practice`].replace(/\s*\n\s*/g, ' ').trim();
    const tips = draft[`${key}_tips`].trim();
    if (practice) items.push({ dimension: key, steps: practice, ...(tips ? { tips } : {}) });
    else if (tips) return { error: `${label}: add the practice sentence, or clear its tips.` };
  }
  return { items };
}

interface SetProps {
  kind: PromptKind;
  /** Every saved row of LGN's guide (both kinds); this picks its own. */
  saved: FilmPrompt[];
  /** Where Save goes: the whole set for this kind. */
  endpoint: string;
  /** The AI-started guide as rows (both kinds), to start from. */
  ai?: FilmPrompt[];
  /** The site-wide Universal guide's text (`reflect_self`, ...), shown as a hint in an empty Reflect slot. */
  hints?: Record<string, string>;
  onSaved: Saved;
}

function QuestionSet({ kind, saved, endpoint, ai = [], hints = {}, onSaved }: SetProps) {
  const { noun } = KINDS.find((k) => k.kind === kind)!;
  const reflect = kind === 'reflect';
  const rows = useMemo(() => saved.filter((r) => r.kind === kind), [saved, kind]);
  const draftAi = useMemo(() => ai.filter((r) => r.kind === kind), [ai, kind]);
  const incoming = useMemo(() => toDraft(kind, rows), [kind, rows]);

  const { draft, dirty, set, setMany, reset, commit } = useEditState(incoming);
  const save = useSaveState();
  const [fromAi, setFromAi] = useState(false);

  const written = DIMENSIONS.filter((d) => rows.some((r) => r.dimension === d.key));
  const missing = DIMENSIONS.filter((d) => !written.includes(d));
  // Rows past the first in a circle (made through the API) have no slot here.
  const extras = rows.length - written.length;

  const status =
    rows.length === 0
      ? `Nothing written yet, so visitors see the Universal ${noun}${draftAi.length ? ', with the AI-started guide beside it' : ''}.`
      : `Visitors see LGN’s ${noun} first, with the Universal ones one click away${missing.length ? `. ${missing.map((m) => m.label).join(' and ')} will read “still being written” in LGN’s` : ''}.`;

  const onSave = () => {
    const built = toItems(kind, draft);
    if ('error' in built) return save.fail(built.error);
    void save.run(async () => {
      await adminFetch(endpoint, { method: 'PUT', body: { items: built.items } });
      commit(draft);
      setFromAi(false);
      await onSaved();
    });
  };

  return (
    <form
      className="fa-set"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) onSave();
      }}
    >
      <p className="fa-status">{status}</p>

      {DIMENSIONS.map(({ key, label }) => {
        if (reflect) {
          const hint = hints[`reflect_${key}`];
          return (
            <TextArea
              key={key}
              label={label}
              rows={3}
              value={draft[`${key}_content`]}
              onChange={(v) => set(`${key}_content`, v)}
              placeholder={hint ? `Universal: ${hint}` : undefined}
            />
          );
        }
        return (
          <fieldset key={key} className="fa-circle">
            <legend className="apnl-label">{label}</legend>
            <div className="fa-circle-fields">
              <TextArea
                label="Practice"
                rows={2}
                help="One sentence: a small action someone could take this week."
                value={draft[`${key}_practice`]}
                onChange={(v) => set(`${key}_practice`, v)}
              />
              <TextArea
                label="Tips"
                rows={4}
                help="Advice for doing it well, one tip to a line. The page shows them as a bulleted list under “Tips:”, so there is no need to number them."
                placeholder="One tip to a line"
                value={draft[`${key}_tips`]}
                onChange={(v) => set(`${key}_tips`, v)}
              />
            </div>
          </fieldset>
        );
      })}

      {draftAi.length > 0 && (
        <p className="fa-ai">
          The AI wrote a draft.{' '}
          <button
            type="button"
            className="apnl-btn apnl-btn--link"
            onClick={() => {
              setMany(toDraft(kind, draftAi));
              setFromAi(true);
              save.clearError();
            }}
          >
            Start from it
          </button>
          {fromAi &&
            (reflect
              ? ' It’s filled in above: edit it, then Save.'
              : ' The practice sentences are filled in above. Its examples stay with the AI-started guide, so add tips of your own, then Save.')}
        </p>
      )}
      {extras > 0 && (
        <p className="fa-status">
          {extras} more {extras === 1 ? 'item' : 'items'} in a circle {extras === 1 ? 'isn’t' : 'aren’t'} shown here;
          saving removes {extras === 1 ? 'it' : 'them'}.
        </p>
      )}

      <SaveBar
        dirty={dirty}
        save={save}
        saveLabel="Save"
        onSave={onSave}
        onReset={() => {
          reset();
          setFromAi(false);
          save.clearError();
        }}
      />
      {rows.length > 0 && (
        <p className="fa-hint">
          Clear all three and Save to remove LGN’s {noun}: visitors go back to the Universal ones, with the AI-started
          guide beside them once there is one.
        </p>
      )}
    </form>
  );
}

interface Props {
  /** The saved rows being edited: LGN's guide for the film. */
  saved: FilmPrompt[];
  /** Where a kind's Save goes. */
  endpointFor: (kind: PromptKind) => string;
  hints?: Record<string, string>;
  ai?: FilmPrompt[];
  onSaved: Saved;
}

export function QuestionSets({ saved, endpointFor, hints, ai, onSaved }: Props) {
  const [tab, setTab] = useState<PromptKind>('reflect');
  const id = useId();

  return (
    <div className="fa-sets">
      <div className="admin-tabs fa-kind-tabs" role="tablist" aria-label="Question type">
        {KINDS.map(({ kind, label }) => (
          <button
            key={kind}
            type="button"
            role="tab"
            id={`${id}-${kind}-tab`}
            aria-controls={`${id}-${kind}`}
            aria-selected={tab === kind}
            className={`admin-tab${tab === kind ? ' is-active' : ''}`}
            onClick={() => setTab(kind)}
          >
            {label}
            {saved.some((r) => r.kind === kind) && <span className="fa-pill fa-pill--on">LGN</span>}
          </button>
        ))}
      </div>
      {/* Both stay mounted, so switching tabs never drops what was typed. */}
      {KINDS.map(({ kind }) => (
        <div
          key={kind}
          role="tabpanel"
          id={`${id}-${kind}`}
          aria-labelledby={`${id}-${kind}-tab`}
          hidden={tab !== kind}
        >
          <QuestionSet kind={kind} saved={saved} endpoint={endpointFor(kind)} hints={hints} ai={ai} onSaved={onSaved} />
        </div>
      ))}
    </div>
  );
}
