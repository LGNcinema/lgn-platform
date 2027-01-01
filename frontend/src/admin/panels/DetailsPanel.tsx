/** DetailsPanel -- the story's identity (and its film on TMDB), publishing /
 *  scheduling, whether its own guide shows, its note of care, and its home
 *  page card (poster, and the teaser before release). Each card saves on
 *  its own. ("Before the film" and the Beyond the Screen link are on the Watch
 *  tab: see StoryFieldsForm.) */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CapsuleDetail, CapsuleSummary } from '../../types';
import { adminFetch, formatMonth } from '../adminClient';
import {
  currentCapsuleId,
  defaultScheduleValue,
  formatLocal,
  formatRelative,
  fromDatetimeLocalValue,
  inputToPublishAt,
  isPublished,
  localTimeLabel,
  parseNaiveUtc,
  publicationState,
  publishAtToInput,
} from '../publishing';
import type { PublishMode } from '../publishing';
import { StatusPill } from '../StatusPill';
import {
  DateTimeField,
  FormRow,
  Note,
  PanelHead,
  ReadOnlyValue,
  SaveBar,
  Section,
  TextArea,
  TextField,
} from './Fields';
import type { PanelProps } from './Fields';
import { BtsPhotos } from './BtsPhotos';
import { CareNoteSection, GuideSwitch, TmdbLinkSection } from './SharedSettings';
import { StoryFieldsForm } from './StoryFieldsForm';
import { orNull, str, useEditState, useSaveState } from './formState';

/** The subset of the capsule this panel's two forms own -- and what PATCH returns. */
type CapsuleFields = Pick<CapsuleDetail, 'month' | 'title' | 'description' | 'is_active' | 'publish_at'>;

type IdentityDraft = {
  month: string;
  title: string;
  description: string;
};

type PublishDraft = {
  is_active: boolean;
  /**
   * A `datetime-local` value in the editor's own zone, or `''` for "no schedule".
   * The naive-UTC string the API wants is produced at save time, and only there.
   */
  publish_at: string;
};

const MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/;

function toIdentity(capsule: Pick<CapsuleFields, 'month' | 'title' | 'description'>): IdentityDraft {
  return { month: str(capsule.month), title: str(capsule.title), description: str(capsule.description) };
}

function toPublish(capsule: Pick<CapsuleFields, 'is_active' | 'publish_at'>): PublishDraft {
  return { is_active: capsule.is_active === true, publish_at: publishAtToInput(capsule.publish_at) };
}

/** The publication the *draft* describes -- i.e. what saving would leave behind. */
function draftMode(draft: PublishDraft): PublishMode {
  if (draft.is_active) return 'published';
  return draft.publish_at ? 'scheduled' : 'draft';
}

export function DetailsPanel({ capsule, onSaved }: PanelProps) {
  // Identity (month, title, description) and Publishing save separately.
  const identityIncoming = useMemo(
    () => toIdentity({ month: capsule.month, title: capsule.title, description: capsule.description }),
    [capsule.month, capsule.title, capsule.description],
  );
  const identity = useEditState<IdentityDraft>(identityIncoming);
  const identitySave = useSaveState();
  const identityErrorId = useId();

  const incoming = useMemo(
    () => toPublish({ is_active: capsule.is_active, publish_at: capsule.publish_at }),
    [capsule.is_active, capsule.publish_at],
  );
  const { draft, dirty, set, setMany, reset, commit } = useEditState<PublishDraft>(incoming);
  const save = useSaveState();
  const errorId = useId();
  const scheduleRef = useRef<HTMLInputElement | null>(null);
  // Focus follows the choice, but only when the user made one: an auto-focus on
  // mount would steal the caret every time the Details tab opens on a scheduled
  // capsule.
  const focusSchedule = useRef(false);

  /**
   * Publishing is no longer exclusive -- several capsules can be published at
   * once, and the public site simply opens on the published one with the newest
   * month. The list is fetched so we can name *that* capsule, which is the only
   * thing publishing this one might change for a visitor.
   */
  const [siblings, setSiblings] = useState<CapsuleSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all = await adminFetch<CapsuleSummary[]>('/api/admin/capsules');
        if (!cancelled) setSiblings(Array.isArray(all) ? all : []);
      } catch {
        // Purely advisory -- a failure here must not block editing.
        if (!cancelled) setSiblings([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [capsule.id, capsule.is_active, capsule.publish_at, capsule.is_published]);

  useEffect(() => {
    if (!focusSchedule.current) return;
    focusSchedule.current = false;
    scheduleRef.current?.focus();
  }, [draft.publish_at, draft.is_active]);

  /* ---- what the server currently says ---- */
  const serverState = publicationState(capsule);
  const serverScheduledAt = parseNaiveUtc(capsule.publish_at);

  const currentId = useMemo(() => currentCapsuleId(siblings), [siblings]);
  const currentCapsule = siblings.find((item) => item.id === currentId) ?? null;
  const isCurrent = currentId !== null && currentId === capsule.id;

  /** The newest month already published by some *other* capsule. */
  const newestOtherPublishedMonth = useMemo(() => {
    let newest = '';
    for (const item of siblings) {
      if (item.id === capsule.id || !isPublished(item)) continue;
      if ((item.month ?? '') > newest) newest = item.month ?? '';
    }
    return newest;
  }, [siblings, capsule.id]);

  const describeCapsule = (item: CapsuleSummary) =>
    `${formatMonth(item.month)}${item.title ? ` -- ${item.title}` : ''}`;

  /* ---- what the draft would do ---- */
  const mode = draftMode(draft);
  const scheduledDate = mode === 'scheduled' ? fromDatetimeLocalValue(draft.publish_at) : null;
  const scheduleInPast = scheduledDate !== null && scheduledDate.getTime() <= Date.now();
  const scheduleUnparseable = mode === 'scheduled' && draft.publish_at !== '' && scheduledDate === null;

  const publicationChanged =
    draft.is_active !== incoming.is_active || draft.publish_at !== incoming.publish_at;

  const chooseMode = useCallback(
    (next: PublishMode) => {
      save.clearError();
      if (next === 'published') {
        // Publishing now makes any pending schedule moot; clearing it keeps the
        // saved record honest instead of leaving a date that can never fire.
        setMany({ is_active: true, publish_at: '' });
        return;
      }
      if (next === 'scheduled') {
        // Only when the picker is actually about to appear: re-choosing the
        // mode it is already in changes nothing, so the focus effect above
        // would never fire and the flag would go off against some later edit.
        if (mode !== 'scheduled') focusSchedule.current = true;
        setMany({
          is_active: false,
          publish_at: draft.publish_at || publishAtToInput(capsule.publish_at) || defaultScheduleValue(),
        });
        return;
      }
      setMany({ is_active: false, publish_at: '' });
    },
    [capsule.publish_at, draft.publish_at, mode, save, setMany],
  );

  const monthValid = MONTH_PATTERN.test(identity.draft.month.trim());
  const invalid = {
    title: Boolean(identitySave.error) && identity.draft.title.trim() === '',
    month: Boolean(identitySave.error) && !monthValid,
    publishAt: Boolean(save.error) && mode === 'scheduled' && (draft.publish_at === '' || scheduledDate === null),
  };

  const handleIdentitySave = () => {
    if (identity.draft.title.trim() === '') {
      identitySave.fail('Title is required.');
      return;
    }
    if (!monthValid) {
      identitySave.fail('Month must look like 2026-09 (four-digit year, dash, two-digit month).');
      return;
    }
    return identitySave.run(async () => {
      // `month` is UNIQUE in the database. A clash comes back from the server as
      // an error, and useSaveState surfaces its detail inline rather than
      // swallowing it.
      const saved = await adminFetch<CapsuleFields>(`/api/admin/capsules/${capsule.id}`, {
        method: 'PATCH',
        body: {
          month: identity.draft.month.trim(),
          title: identity.draft.title,
          description: orNull(identity.draft.description),
        },
      });
      identity.commit(toIdentity(saved));
      await onSaved();
    });
  };

  const handleSave = () => {
    // Local wall clock in, naive UTC out. `undefined` means the picker holds
    // something that is not a date, which must never be saved as "no schedule".
    const publishAt = mode === 'scheduled' ? inputToPublishAt(draft.publish_at) : null;
    if (mode === 'scheduled' && (draft.publish_at === '' || publishAt === undefined)) {
      save.fail('Pick the date and time this story should go live, or choose Publish now instead.');
      return;
    }

    return save.run(async () => {
      const saved = await adminFetch<CapsuleFields>(`/api/admin/capsules/${capsule.id}`, {
        method: 'PATCH',
        body: { is_active: mode === 'published', publish_at: publishAt },
      });
      commit(toPublish(saved));
      await onSaved();
    });
  };

  /* ---- copy ---- */
  const currentStateLine = (() => {
    switch (serverState) {
      case 'published':
        if (isCurrent) {
          return 'Live on the site, and the newest published story -- this is the one the site opens on.';
        }
        return currentCapsule
          ? `Live on the site. Visitors land on the newest published story, currently ${describeCapsule(currentCapsule)}; this one is reachable from the month tabs.`
          : 'Live on the site.';
      case 'scheduled':
        return serverScheduledAt
          ? `Goes live ${formatLocal(serverScheduledAt)} -- ${localTimeLabel()}, ${formatRelative(serverScheduledAt)}. Nothing is visible on the site until then.`
          : 'Scheduled.';
      case 'due':
        return serverScheduledAt
          ? `Its scheduled time (${formatLocal(serverScheduledAt)} -- ${localTimeLabel()}) has passed, so the site is already serving it. Reload the portal to refresh this view.`
          : 'Its scheduled time has passed; the site is already serving it.';
      case 'draft':
      default:
        return 'Not visible on the public site. Publish it now, or schedule when it should appear.';
    }
  })();

  const unpublishLabel = serverState === 'draft' ? 'Keep as draft' : 'Unpublish';

  const pendingNote = (() => {
    if (!publicationChanged) return null;

    if (mode === 'published') {
      const overtaken =
        newestOtherPublishedMonth !== '' && newestOtherPublishedMonth > capsule.month;
      return (
        <Note>
          <strong>Not saved yet.</strong> Saving publishes this story immediately.{' '}
          {overtaken
            ? `${formatMonth(newestOtherPublishedMonth)} is a newer published month, so the site will still open on that one; this story joins the month tabs.`
            : 'It becomes the newest published story, so the site will open on it.'}{' '}
          No other story is unpublished by this.
        </Note>
      );
    }

    if (mode === 'scheduled') {
      if (!scheduledDate) {
        return (
          <Note>
            <strong>Not saved yet.</strong> Pick the date and time this story should go live.
          </Note>
        );
      }
      if (scheduleInPast) {
        return (
          <Note>
            <strong>Not saved yet -- and that time has already passed.</strong> Saving will publish
            this story straight away, because the server publishes anything whose scheduled time
            is in the past. Pick a future time, or use <em>Publish now</em>, if that is not what you
            want.
          </Note>
        );
      }
      return (
        <Note>
          <strong>Not saved yet.</strong> Saving schedules this story to go live{' '}
          <strong>{formatLocal(scheduledDate)}</strong> -- {localTimeLabel()},{' '}
          {formatRelative(scheduledDate)}. It stays invisible on the site until then.
        </Note>
      );
    }

    return (
      <Note>
        <strong>Not saved yet.</strong>{' '}
        {incoming.is_active
          ? 'Saving takes this story off the public site. Nothing is deleted, and no other story is affected.'
          : 'Saving clears the scheduled go-live time, leaving this story as a draft.'}
      </Note>
    );
  })();

  return (
    <div className="apnl">
      <PanelHead
        title="Story details"
        description="The month this story belongs to, how it is introduced, and when it appears on the public site."
      />

      <Section title="Identity">
        <FormRow>
          <TextField
            label="Month"
            value={identity.draft.month}
            required
            mono
            disabled={identitySave.saving}
            placeholder="2026-09"
            invalid={invalid.month}
            errorId={identityErrorId}
            onChange={(value) => identity.set('month', value)}
            help="Format YYYY-MM, e.g. 2026-09. One story per month: saving a month another story already uses will be rejected by the server."
          />
          <TextField
            label="Title"
            value={identity.draft.title}
            required
            disabled={identitySave.saving}
            invalid={invalid.title}
            errorId={identityErrorId}
            onChange={(value) => identity.set('title', value)}
          />
        </FormRow>
        <div className="apnl-resolved-grid">
          <ReadOnlyValue label="Story id" value={String(capsule.id)} />
          <ReadOnlyValue label="Film" value={capsule.film ? str(capsule.film.title) : ''} />
          <ReadOnlyValue
            label="Pathway entries"
            value={`${capsule.reflections.length} reflect / ${capsule.practices.length} practice`}
          />
        </div>
        <TextArea
          label="Description"
          value={identity.draft.description}
          rows={5}
          disabled={identitySave.saving}
          onChange={(value) => identity.set('description', value)}
          help="The story blurb. Line breaks are kept as typed."
        />
        <SaveBar
          dirty={identity.dirty}
          save={identitySave}
          onSave={handleIdentitySave}
          onReset={identity.reset}
          errorId={identityErrorId}
        />
      </Section>

      <TmdbLinkSection capsuleId={capsule.id} tmdbId={capsule.tmdb_id ?? null} onSaved={onSaved} />

      <Section title="Publishing">
        <div className="apnl-publish-state">
          <StatusPill state={serverState} />
          <p className="apnl-publish-state-text">{currentStateLine}</p>
        </div>

        {/* A radio group in behaviour, buttons in appearance: the three choices
            are mutually exclusive, and `aria-pressed` reports which one holds. */}
        <div className="apnl-publish-choices" role="group" aria-label="Publication">
          <button
            type="button"
            className={`apnl-btn apnl-publish-choice${mode === 'published' ? ' is-chosen' : ''}`}
            aria-pressed={mode === 'published'}
            disabled={save.saving}
            onClick={() => chooseMode('published')}
          >
            Publish now
          </button>
          <button
            type="button"
            className={`apnl-btn apnl-publish-choice${mode === 'scheduled' ? ' is-chosen' : ''}`}
            aria-pressed={mode === 'scheduled'}
            disabled={save.saving}
            onClick={() => chooseMode('scheduled')}
          >
            Schedule...
          </button>
          <button
            type="button"
            className={`apnl-btn apnl-publish-choice${mode === 'draft' ? ' is-chosen' : ''}`}
            aria-pressed={mode === 'draft'}
            disabled={save.saving}
            onClick={() => chooseMode('draft')}
          >
            {unpublishLabel}
          </button>
        </div>

        {mode === 'scheduled' ? (
          <DateTimeField
            label="Goes live at"
            value={draft.publish_at}
            required
            disabled={save.saving}
            invalid={invalid.publishAt || scheduleUnparseable}
            errorId={errorId}
            inputRef={scheduleRef}
            onChange={(value) => set('publish_at', value)}
            help={
              <>
                Entered and shown in {localTimeLabel()}; stored in UTC, so it fires at the same
                moment for everyone.{' '}
                {scheduledDate
                  ? `That is ${formatLocal(scheduledDate)} for you.`
                  : 'Pick a date and time.'}
              </>
            }
          />
        ) : null}

        {pendingNote}

        {!publicationChanged && serverState === 'published' && capsule.publish_at ? (
          <Note>
            This story is published outright, so the go-live time it still carries (
            {serverScheduledAt ? formatLocal(serverScheduledAt) : str(capsule.publish_at)}) has no
            further effect. Choosing <em>Publish now</em> and saving clears it.
          </Note>
        ) : null}

        <SaveBar dirty={dirty} save={save} onSave={handleSave} onReset={reset} errorId={errorId} />
      </Section>

      <GuideSwitch off={capsule.guide_off === true} path={`/api/admin/capsules/${capsule.id}`} noun="story" onSaved={onSaved} />
      <CareNoteSection
        shown={capsule.care_note_shown === true}
        words={capsule.care_note}
        path={`/api/admin/capsules/${capsule.id}`}
        onSaved={onSaved}
      />

      <BtsPhotos capsule={capsule} onSaved={onSaved} kind="poster" />

      <StoryFieldsForm
        capsule={capsule}
        onSaved={onSaved}
        title="Before release"
        fields={[
          {
            key: 'teaser_title',
            label: 'Title on the card',
            placeholder: 'Coming soon',
            help: 'While this story is scheduled (and the soonest to go live), the home page shows a card for it after the newest film, laid out like the others. With nothing here or below, that card says "Coming Soon" as before.',
          },
          { key: 'teaser_text', label: 'Description', placeholder: 'A film by ...' },
        ]}
      >
        <BtsPhotos capsule={capsule} onSaved={onSaved} kind="teaser" bare />
      </StoryFieldsForm>
    </div>
  );
}
