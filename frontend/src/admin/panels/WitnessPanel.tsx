/**
 * WitnessPanel -- Site pages > A witness through time: the line beside the
 * title, then the quotes era by era (oldest first), each with when it was
 * recorded, its source, the quote and its tag. Saving updates the site
 * straight away.
 */
import { useCallback, useEffect, useState } from 'react';
import type { WitnessEntry } from '../../types';
import { adminFetch } from '../adminClient';
import { Alert, ListPanel, Note, PanelHead, Section } from './Fields';
import type { ListFieldSpec } from './Fields';
import { str } from './formState';
import { SiteTextsForm } from './SiteTextsForm';

/** The page's eight eras, oldest first (as on the site). */
const ERAS = [
  'Before The Common Era',
  '1st-6th Centuries',
  'Medieval & Early Renaissance',
  '17th-18th Centuries (Early Modern)',
  '19th Century',
  'Early-Mid 20th Century',
  'Late 20th Century',
  '21st Century',
];

type EntryDraft = { recorded: string; source: string; quote: string; tag: string };

const FIELDS: ListFieldSpec<EntryDraft>[] = [
  { key: 'source', label: 'Source', kind: 'text', required: true, placeholder: 'Tao Te Ching' },
  {
    key: 'recorded',
    label: 'Recorded',
    kind: 'text',
    placeholder: 'c. 4th c. BCE',
    help: 'Shown in brackets, e.g. [C. 4th C. BCE]. Leave empty if unknown: it shows as [-].',
  },
  { key: 'quote', label: 'Witness (the quote)', kind: 'textarea', rows: 3, required: true },
  {
    key: 'tag',
    label: 'Tag',
    kind: 'text',
    placeholder: 'Life > Money',
    help: 'Kept with the quote; the page doesn\u2019t show the Tag column at the moment.',
  },
];

const BLANK: EntryDraft = { recorded: '', source: '', quote: '', tag: '' };

const toDraft = (e: WitnessEntry): EntryDraft => ({
  recorded: str(e.recorded),
  source: str(e.source),
  quote: str(e.quote),
  tag: str(e.tag),
});

export function WitnessPanel() {
  const [entries, setEntries] = useState<WitnessEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await adminFetch<WitnessEntry[]>('/api/admin/witness'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The quotes could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="apnl">
      <PanelHead
        title="A witness through time"
        description={
          <>
            A chronological chorus of quotes, era by era. Saving updates the site straight away.{' '}
            <a href="/?view=timeline" target="_blank" rel="noreferrer">
              View the live page
            </a>
          </>
        }
      />

      <SiteTextsForm
        title="Intro"
        fields={[
          {
            key: 'witness_intro',
            label: 'Beside the title',
            rows: 2,
            help: 'A line break here is a line break on the page.',
          },
        ]}
      />

      {error && <Alert>{error}</Alert>}
      {!entries && !error && <Note>Loading...</Note>}
      {entries &&
        ERAS.map((era) => (
          <Section key={era} title={era}>
            <ListPanel<WitnessEntry, EntryDraft>
              items={entries.filter((e) => e.era === era)}
              singular="quote"
              collection="witness_entries"
              createPath="/api/admin/witness_entries"
              fixedBody={{ era }}
              fields={FIELDS}
              toDraft={toDraft}
              blank={BLANK}
              nameKey="source"
              onSaved={load}
              reorderable
              emptyText="No quotes in this era yet. On the site it says so."
            />
          </Section>
        ))}
    </div>
  );
}
