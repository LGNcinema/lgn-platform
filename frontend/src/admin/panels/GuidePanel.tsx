/**
 * GuidePanel -- Site pages > Universal guide: the version of Reflect and
 * Practice every story offers (beside its own, when it has one), and the text
 * all stories share whichever version is shown -- the intros above Self /
 * Neighbor / World and World practice's buttons. Saving updates the site at
 * once (within a minute, through the CDN).
 */
import { useCallback, useEffect, useState } from 'react';
import type { GuideTexts } from '../../types';
import { adminFetch } from '../adminClient';
import { Alert, Note, PanelHead, SaveBar, Section, TextArea } from './Fields';
import { useSaveState } from './formState';

type Key = keyof GuideTexts;

const FORMAT = 'Leave a blank line between paragraphs. **Bold lead.** and [text](https://...) work as on the About pages.';
const PRACTICE_HELP = 'First line: the practice (in black). Each line after it: an example (grey, bulleted, under "For example:").';

const GROUPS: { title: string; note?: string; fields: { key: Key; label: string; rows: number; help?: string }[] }[] = [
  {
    title: 'Reflect',
    fields: [
      { key: 'reflect_intro', label: 'Intro (every story, every version)', rows: 5, help: FORMAT },
      { key: 'reflect_self', label: 'Self question', rows: 3 },
      { key: 'reflect_neighbor', label: 'Neighbor question', rows: 3 },
      { key: 'reflect_world', label: 'World question', rows: 3 },
    ],
  },
  {
    title: 'Practice',
    fields: [
      { key: 'practice_intro', label: 'Intro (every story, every version)', rows: 4, help: FORMAT },
      { key: 'practice_self', label: 'Self practice', rows: 5, help: PRACTICE_HELP },
      { key: 'practice_neighbor', label: 'Neighbor practice', rows: 5, help: PRACTICE_HELP },
      { key: 'practice_world', label: 'World practice', rows: 5, help: PRACTICE_HELP },
    ],
  },
  {
    title: 'World practice buttons',
    note: 'On every story’s World practice, in place of "Add to calendar". Leave empty to show "Add to calendar" instead.',
    fields: [
      {
        key: 'world_links',
        label: 'Buttons',
        rows: 3,
        help: 'One per line: the label, a "|", then the web address. For example: Volunteer near you | https://www.idealist.org/en',
      },
    ],
  },
];

export function GuidePanel() {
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
      setLoadError(err instanceof Error ? err.message : 'The Universal guide could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = saved !== null && draft !== null && (Object.keys(saved) as Key[]).some((k) => saved[k] !== draft[k]);

  const onSave = () =>
    void save.run(async () => {
      const texts = await adminFetch<GuideTexts>('/api/admin/guide', { method: 'PUT', body: draft });
      setSaved(texts);
      setDraft(texts);
    });

  return (
    <div className="apnl">
      <PanelHead
        title="Universal guide"
        description={
          <>
            The Reflect questions and practices every story offers. A story with its own questions or practices shows those
            first (marked AI-started, LGN or Filmmaker), with Universal as the other choice; a story without them shows
            Universal only. Saving updates the site straight away.
          </>
        }
      />
      {loadError && <Alert>{loadError}</Alert>}
      {!draft && !loadError && <Note>Loading...</Note>}
      {draft &&
        GROUPS.map((group) => (
          <Section key={group.title} title={group.title}>
            {group.note && <Note>{group.note}</Note>}
            {group.fields.map((f) => (
              <TextArea
                key={f.key}
                label={f.label}
                rows={f.rows}
                help={f.help}
                value={draft[f.key]}
                onChange={(value) => setDraft((d) => (d ? { ...d, [f.key]: value } : d))}
              />
            ))}
          </Section>
        ))}
      {draft && <SaveBar dirty={dirty} save={save} onSave={onSave} onReset={() => setDraft(saved)} sticky />}
    </div>
  );
}
