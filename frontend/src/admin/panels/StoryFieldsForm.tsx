/**
 * StoryFieldsForm -- a small editor for a few story-level (capsule) fields,
 * saved on their own. Used where a tab needs one or two of the story's own
 * fields next to its other content: "Before the film" and Beyond the Screen
 * on Watch, "Before release" on Details, the copyright
 * cast and crew and the three sections on Behind the film. A Go Beyond film's
 * tabs use it the same way, on the film's record (`record`).
 *
 * It PATCHes only its own keys, so it never overwrites a field another panel
 * owns.
 */
import { useId, useMemo, type ReactNode } from 'react';
import type { CapsuleDetail } from '../../types';
import { adminFetch } from '../adminClient';
import { SaveBar, Section, TextArea, TextField } from './Fields';
import type { PanelProps } from './Fields';
import { orNull, str, useEditState, useSaveState } from './formState';

export type StoryTextKey =
  | 'pre_watch_prompt'
  | 'pre_watch_supporting_text'
  | 'bts_copyright'
  | 'bts_credits'
  | 'bts_filmmaker'
  | 'bts_intention'
  | 'bts_process'
  | 'teaser_title'
  | 'teaser_text'
  | 'spark_url'
  | 'interview_url'
  | 'logline';

export interface StoryFieldSpec {
  key: StoryTextKey;
  label: string;
  /** Rows for a textarea; omit for a one-line field. */
  rows?: number;
  help?: string;
  placeholder?: string;
  /** A link or code: monospaced, and trimmed on save. */
  mono?: boolean;
}

/** A record other than a story (a Go Beyond film): its saved values, and where they are PATCHed. */
export interface FieldsRecord {
  values: Partial<Record<StoryTextKey, string | null | undefined>>;
  path: string;
}

type Props = {
  title: string;
  fields: StoryFieldSpec[];
  /** More of the section, under the fields and above its Save (e.g. a photo). */
  children?: ReactNode;
  onSaved: PanelProps['onSaved'];
} & ({ capsule: CapsuleDetail; record?: never } | { record: FieldsRecord; capsule?: never });

type Draft = Record<string, string>;

export function StoryFieldsForm({ capsule, record, onSaved, title, fields, children }: Props) {
  const values: FieldsRecord['values'] = capsule ?? record.values;
  const path = capsule ? `/api/admin/capsules/${capsule.id}` : record.path;
  const keys = fields.map((f) => f.key).join(',');
  const incoming = useMemo(() => {
    const out: Draft = {};
    for (const f of fields) out[f.key] = str(values[f.key]);
    return out;
    // Recomputed when any of this form's own values changes on the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, ...fields.map((f) => values[f.key])]);
  const { draft, dirty, set, reset, commit } = useEditState<Draft>(incoming);
  const save = useSaveState();
  const errorId = useId();

  const handleSave = () =>
    save.run(async () => {
      const body: Record<string, string | null> = {};
      for (const f of fields) body[f.key] = orNull(f.mono ? draft[f.key].trim() : draft[f.key]);
      await adminFetch(path, { method: 'PATCH', body });
      commit(draft);
      await onSaved();
    });

  return (
    <Section title={title}>
      {fields.map((f) =>
        f.rows ? (
          <TextArea
            key={f.key}
            label={f.label}
            value={draft[f.key]}
            rows={f.rows}
            help={f.help}
            placeholder={f.placeholder}
            disabled={save.saving}
            onChange={(value) => set(f.key, value)}
          />
        ) : (
          <TextField
            key={f.key}
            label={f.label}
            value={draft[f.key]}
            help={f.help}
            placeholder={f.placeholder}
            mono={f.mono}
            disabled={save.saving}
            onChange={(value) => set(f.key, value)}
          />
        ),
      )}
      {children}
      <SaveBar dirty={dirty} save={save} onSave={handleSave} onReset={reset} errorId={errorId} />
    </Section>
  );
}
