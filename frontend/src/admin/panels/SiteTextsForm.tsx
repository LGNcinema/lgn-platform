/**
 * SiteTextsForm -- a few of the site's shared texts (guide_texts), edited
 * together and saved at once (live within a minute). Used by the pages of
 * their own (For filmmakers, A witness through time, Invest), Popups and the
 * Storyboard page's tagline.
 */
import { useCallback, useEffect, useState } from 'react';
import type { GuideTexts } from '../../types';
import { adminFetch } from '../adminClient';
import { Alert, Note, SaveBar, Section, TextArea, Toggle } from './Fields';
import { useSaveState } from './formState';

interface SiteTextBase {
  key: keyof GuideTexts;
  label: string;
  help?: string;
}

/** Text, or an on / off switch stored as text: `off` when switched off, empty
 *  (as before anyone sets it) when on. */
export type SiteTextField = SiteTextBase & ({ kind?: 'text'; rows: number } | { kind: 'toggle'; off: string });

export const FORMAT_HELP =
  'Leave a blank line between paragraphs; a single line break stays a line break. **Bold** and [text](https://...) work as on the About pages.';

export function SiteTextsForm({ title, fields }: { title: string; fields: SiteTextField[] }) {
  const [saved, setSaved] = useState<GuideTexts | null>(null);
  const [draft, setDraft] = useState<GuideTexts | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const save = useSaveState();

  const load = useCallback(async () => {
    try {
      const texts = await adminFetch<GuideTexts>('/api/admin/guide');
      setSaved(texts);
      setDraft(texts);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The text could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = saved !== null && draft !== null && fields.some((f) => saved[f.key] !== draft[f.key]);

  // Sends every shared text, so only this form's fields change; the rest are
  // re-read first so another tab's recent save isn't overwritten.
  const onSave = () =>
    save.run(async () => {
      if (!draft) return;
      const latest = await adminFetch<GuideTexts>('/api/admin/guide');
      const body = { ...latest, ...Object.fromEntries(fields.map((f) => [f.key, draft[f.key]])) };
      const texts = await adminFetch<GuideTexts>('/api/admin/guide', { method: 'PUT', body });
      setSaved(texts);
      setDraft(texts);
    });

  return (
    <Section title={title}>
      {loadError && <Alert>{loadError}</Alert>}
      {!draft && !loadError && <Note>Loading...</Note>}
      {draft &&
        fields.map((f) => {
          const set = (value: string) => setDraft((d) => (d ? { ...d, [f.key]: value } : d));
          return f.kind === 'toggle' ? (
            <Toggle
              key={f.key}
              label={f.label}
              help={f.help}
              checked={draft[f.key] !== f.off}
              onChange={(on) => set(on ? '' : f.off)}
            />
          ) : (
            <TextArea key={f.key} label={f.label} rows={f.rows} help={f.help} value={draft[f.key]} onChange={set} />
          );
        })}
      {draft && <SaveBar dirty={dirty} save={save} onSave={onSave} onReset={() => setDraft(saved)} />}
    </Section>
  );
}
