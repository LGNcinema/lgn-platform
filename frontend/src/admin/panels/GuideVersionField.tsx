/**
 * Which version a story's or film's own Reflect or Practice is: AI-started,
 * LGN or Filmmaker. The site offers it with Universal (Site pages > Universal
 * guide) as the alternative. Saved as soon as it changes.
 */
import { useState } from 'react';
import type { StoryGuideTier } from '../../types';
import { adminFetch } from '../adminClient';
import { Alert, Note, SelectField } from './Fields';
import type { GuideOwner, GuideSection } from './guideOwner';

const OPTIONS: { value: StoryGuideTier; label: string }[] = [
  { value: 'filmmaker', label: 'Filmmaker -- shaped with the film’s makers' },
  { value: 'lgn', label: 'LGN -- reviewed and shaped by our team' },
  { value: 'ai', label: 'AI-started -- drafted with AI for this film' },
];

export function GuideVersionField({
  owner,
  section,
  onSaved,
}: {
  owner: GuideOwner;
  section: GuideSection;
  onSaved: () => void | Promise<void>;
}) {
  const field = section === 'reflect' ? 'reflect_tier' : 'practice_tier';
  const saved = owner[field];
  // The pick while it saves; otherwise what the story has.
  const [pending, setPending] = useState<StoryGuideTier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const value = pending ?? saved;

  const change = async (next: StoryGuideTier) => {
    setPending(next);
    setError(null);
    try {
      await adminFetch(owner.versionPath, { method: 'PATCH', body: { [field]: next } });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The version could not be saved.');
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      <SelectField<StoryGuideTier>
        label="Version"
        value={value}
        options={OPTIONS}
        disabled={pending !== null}
        onChange={(next) => void change(next)}
        help={
          <>
            {owner.versionHelp} Saved as soon as you pick.
            {section === 'reflect' && owner.reflections.length === 0 && ' Until there are questions here, the site shows Universal only.'}
            {section === 'practice' && owner.practices.length === 0 && ' Until there are practices here, the site shows Universal only.'}
          </>
        }
      />
      {error && <Alert>{error}</Alert>}
      {owner.guideOff && <Note>Its own guide is off (Details), so visitors see the Universal guide only.</Note>}
    </>
  );
}
