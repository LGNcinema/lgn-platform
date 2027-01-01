/**
 * PracticePanel -- a story's or film's Practice tab: its version (AI-started,
 * LGN or Filmmaker), then one practice each for Self / Neighbor / World, with
 * optional tips. Universal (Site pages) is always offered beside it.
 */
import type { Dimension } from '../../types';
import { DIMENSIONS } from '../../components/campfire/campfire';
import { ListPanel, PanelHead, Section } from './Fields';
import type { ListFieldSpec, PanelProps } from './Fields';
import { str } from './formState';
import { GuideVersionField } from './GuideVersionField';
import type { GuideOwner, GuideRow } from './guideOwner';

type PracticeDraft = { steps: string; tips: string };

const FIELDS: ListFieldSpec<PracticeDraft>[] = [
  {
    key: 'steps',
    label: 'The practice',
    kind: 'textarea',
    rows: 8,
    required: true,
    help: 'First line: the practice (in black). Each line after it: an example (grey, bulleted, under "For example:").',
  },
  {
    key: 'tips',
    label: 'Tips',
    kind: 'textarea',
    rows: 3,
    help: 'Optional. Shown under the steps.',
  },
];

const BLANK: PracticeDraft = { steps: '', tips: '' };

const toDraft = (item: GuideRow): PracticeDraft => ({ steps: str(item.steps), tips: str(item.tips) });

export function PracticePanel({ owner, onSaved }: { owner: GuideOwner; onSaved: PanelProps['onSaved'] }) {
  const inGroup = (key: Dimension) => owner.practices.filter((p) => p.dimension === key);

  return (
    <div className="apnl">
      <PanelHead
        title="Practice"
        description="One practice for each of Self, Neighbor and World. On the site all three start closed."
      />

      <Section>
        <GuideVersionField owner={owner} section="practice" onSaved={onSaved} />
      </Section>

      {DIMENSIONS.map(({ key, label }) => (
        <Section key={key} title={label}>
          <ListPanel<GuideRow, PracticeDraft>
            createPath={owner.createPath('practice')}
            items={inGroup(key)}
            singular={`${label} practice`}
            collection={owner.collection('practice')}
            fields={FIELDS}
            toDraft={toDraft}
            blank={BLANK}
            nameKey="steps"
            onSaved={onSaved}
            fixedBody={{ dimension: key, title: `${label} practice` }}
            maxItems={1}
            emptyText={`No ${label} practice yet.`}
          />
        </Section>
      ))}
    </div>
  );
}
