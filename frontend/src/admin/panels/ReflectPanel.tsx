/**
 * ReflectPanel -- a story's or film's Reflect tab: its version (AI-started,
 * LGN or Filmmaker), then Self / Neighbor / World, each holding as many
 * questions as you add; Universal (Site pages) is always offered beside it.
 * The first question in each is the featured one. Visitors write their
 * answers privately on the site.
 */
import type { Dimension } from '../../types';
import { DIMENSIONS } from '../../components/campfire/campfire';
import { ListPanel, Note, PanelHead, Section } from './Fields';
import type { ListFieldSpec, PanelProps } from './Fields';
import { str } from './formState';
import { GuideVersionField } from './GuideVersionField';
import type { GuideOwner, GuideRow } from './guideOwner';

type QuestionDraft = { content: string };

const FIELDS: ListFieldSpec<QuestionDraft>[] = [
  {
    key: 'content',
    label: 'Question',
    kind: 'textarea',
    rows: 3,
    required: true,
  },
];

const BLANK: QuestionDraft = { content: '' };

const toDraft = (item: GuideRow): QuestionDraft => ({ content: str(item.content) });

export function ReflectPanel({ owner, onSaved }: { owner: GuideOwner; onSaved: PanelProps['onSaved'] }) {
  const inGroup = (key: Dimension) => owner.reflections.filter((r) => r.dimension === key);
  // Written before Self / Neighbor / World existed and never tagged: shown so
  // nothing is lost, until it is moved or deleted.
  const untagged = owner.reflections.filter((r) => !r.dimension);

  return (
    <div className="apnl">
      <PanelHead
        title="Reflect"
        description="What visitors are asked after the film. Their answers stay private, on their own device."
      />

      <Section>
        <GuideVersionField owner={owner} section="reflect" onSaved={onSaved} />
      </Section>

      {DIMENSIONS.map(({ key, label }) => (
        <Section key={key} title={label}>
          <ListPanel<GuideRow, QuestionDraft>
            createPath={owner.createPath('reflect')}
            items={inGroup(key)}
            singular={`${label} question`}
            collection={owner.collection('reflect')}
            fields={FIELDS}
            toDraft={toDraft}
            blank={BLANK}
            nameKey="content"
            onSaved={onSaved}
            fixedBody={{ dimension: key, title: `${label} question` }}
            emptyText={`No ${label} question yet. The first one you add is the featured question.`}
          />
        </Section>
      ))}

      {untagged.length > 0 && (
        <Note>
          {untagged.length} older question{untagged.length === 1 ? '' : 's'} on this story {untagged.length === 1 ? "isn't" : "aren't"} in
          Self, Neighbor or World yet, so the site places {untagged.length === 1 ? 'it' : 'them'} by order. Re-add{' '}
          {untagged.length === 1 ? 'it' : 'them'} in the right section to place {untagged.length === 1 ? 'it' : 'them'} yourself.
        </Note>
      )}
    </div>
  );
}
