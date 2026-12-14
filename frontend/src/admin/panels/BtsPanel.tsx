/**
 * BtsPanel -- the story's Behind the film page (Figma "BEHIND THE FILM"), top
 * to bottom: the large picture; the copyright line and logo; the cast and
 * crew (a popup on the page); Filmmaker, Intention and Process; the buttons
 * under Intention and Process (the same on every film); the gallery.
 *
 * The site offers the page (a button on Watch) once any of these has content.
 */
import { useCallback, useEffect, useState } from 'react';
import type { GuideTexts } from '../../types';
import { adminFetch } from '../adminClient';
import { BtsPhotos } from './BtsPhotos';
import { Alert, Note, PanelHead, SaveBar, Section, TextField } from './Fields';
import type { PanelProps } from './Fields';
import { useSaveState } from './formState';
import { StoryFieldsForm } from './StoryFieldsForm';

/** Every role the frame lists, as a starting point to fill in or trim. */
export const STANDARD_CREDITS = [
  'Directed By: ',
  'Written By: ',
  'Produced By: ',
  'Executive Producers: ',
  'Starring: ',
  '',
  'Director of Photography: ',
  'Production Designer: ',
  'Edited By: ',
  'Costume Designer: ',
  'Music By: ',
  'Casting By: ',
  '',
  'Color: ',
  'Sound: ',
  'Postproduction: ',
  'Compositor: ',
].join('\n');

/** Offered while the credits are empty: fills in the frame's roles to edit. */
function StartCredits({ capsule, onSaved }: PanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (capsule.bts_credits?.trim()) return null;
  return (
    <Note>
      No credits yet.{' '}
      <button
        type="button"
        className="apnl-btn apnl-btn--ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await adminFetch(`/api/admin/capsules/${capsule.id}`, { method: 'PATCH', body: { bts_credits: STANDARD_CREDITS } });
            await onSaved();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'That did not save. Please try again.');
          } finally {
            setBusy(false);
          }
        }}
      >
        Start from the standard roles
      </button>
      {error && <Alert>{error}</Alert>}
    </Note>
  );
}

/**
 * The buttons under Intention and Process: one label and link each, shared by
 * every film for now (stored with the Universal guide's text). A button shows
 * once it has a link.
 */
function BtsButtons() {
  const [texts, setTexts] = useState<GuideTexts | null>(null);
  const [draft, setDraft] = useState<Record<'intention' | 'process', { label: string; url: string }> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const save = useSaveState();

  const split = (value: string) => {
    const [label = '', url = ''] = value.split('|').map((p) => p.trim());
    return { label, url };
  };
  const load = useCallback(async () => {
    try {
      const t = await adminFetch<GuideTexts>('/api/admin/guide');
      setTexts(t);
      setDraft({ intention: split(t.bts_intention_button), process: split(t.bts_process_button) });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The buttons could not be loaded.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const join = (b: { label: string; url: string }) => (b.label.trim() || b.url.trim() ? `${b.label.trim()} | ${b.url.trim()}` : '');
  const dirty =
    texts !== null &&
    draft !== null &&
    (join(draft.intention) !== texts.bts_intention_button || join(draft.process) !== texts.bts_process_button);

  const onSave = () =>
    save.run(async () => {
      if (!texts || !draft) return;
      for (const b of [draft.intention, draft.process]) {
        if (b.url.trim() && !/^https?:\/\//.test(b.url.trim())) throw new Error('Links start with https:// (or http://).');
        if (b.url.trim() && !b.label.trim()) throw new Error('A button with a link needs a label.');
      }
      const saved = await adminFetch<GuideTexts>('/api/admin/guide', {
        method: 'PUT',
        body: { ...texts, bts_intention_button: join(draft.intention), bts_process_button: join(draft.process) },
      });
      setTexts(saved);
      setDraft({ intention: split(saved.bts_intention_button), process: split(saved.bts_process_button) });
    });

  const row = (key: 'intention' | 'process', name: string) =>
    draft && (
      <>
        <TextField
          label={`${name} button label`}
          value={draft[key].label}
          placeholder={key === 'intention' ? 'Book link here' : 'Interviews'}
          onChange={(label) => setDraft((d) => (d ? { ...d, [key]: { ...d[key], label } } : d))}
        />
        <TextField
          label={`${name} button link`}
          value={draft[key].url}
          placeholder="https://"
          onChange={(url) => setDraft((d) => (d ? { ...d, [key]: { ...d[key], url } } : d))}
          help={key === 'process' ? 'A button shows once it has a link; leave the link empty to hide it.' : undefined}
        />
      </>
    );

  return (
    <Section title="Buttons (the same on every film)">
      <Note>Under Intention and under Process on every film's Behind the film page, for now.</Note>
      {loadError && <Alert>{loadError}</Alert>}
      {row('intention', 'Intention')}
      {row('process', 'Process')}
      {draft && <SaveBar dirty={dirty} save={save} onSave={onSave} onReset={() => void load()} />}
    </Section>
  );
}

export function BtsPanel({ capsule, onSaved }: PanelProps) {
  const props = { capsule, onSaved };
  return (
    <div className="apnl">
      <PanelHead
        title="Behind the film"
        description='The Behind the film page, opened from a button on Watch. The button appears once anything below has content; empty parts are left out of the page. See it on the Preview tab, where “+ Cast and Crew” opens the popup.'
      />

      <BtsPhotos {...props} kind="hero" />

      <StoryFieldsForm
        {...props}
        title="Copyright"
        fields={[
          {
            key: 'bts_copyright',
            label: 'Copyright line',
            rows: 2,
            placeholder: 'Copyright © 2026 Production Company. All Rights Reserved.',
            help: 'Under "+ Cast and Crew", above the logo.',
          },
        ]}
      />

      <BtsPhotos {...props} kind="logo" />

      <StoryFieldsForm
        {...props}
        title="Cast and crew"
        fields={[
          {
            key: 'bts_credits',
            label: 'Cast and crew (the "+ Cast and Crew" popup)',
            rows: 18,
            help: 'One line each, as "Role: Name, Name" -- the role on the left, each name on its own line on the right (for the cast, "Character: Actor"). A blank line starts a new group, with a rule above it. Roles left without a name are not shown. To keep a comma inside a name, put a backslash before it: "We Make Movies\\, Inc." shows as "We Make Movies, Inc."',
          },
        ]}
      />
      <StartCredits {...props} />

      <StoryFieldsForm
        {...props}
        title="Filmmaker, Intention, Process"
        fields={[
          {
            key: 'bts_filmmaker',
            label: 'Filmmaker',
            rows: 4,
            help: 'Two or three sentences on the filmmaker and the key people around them: introduce a person and their background.',
          },
          {
            key: 'bts_intention',
            label: 'Intention',
            rows: 4,
            help: "Why the film exists, in the filmmaker's own words where possible. A short quote with its source is ideal.",
          },
          {
            key: 'bts_process',
            label: 'Process',
            rows: 6,
            help: 'Up to three choices, each one line about the choice and one about what it does for the film (where it was shot, how it was cast, a limit the makers worked within). A blank line starts a new paragraph.',
          },
        ]}
      />

      <BtsButtons />

      <BtsPhotos {...props} kind="bts" />
    </div>
  );
}
