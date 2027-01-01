import { useEffect, useState } from 'react';
import './GuideProgress.css';
import { LgnDialog } from '../LgnDialog';
import type { GuideBuilding } from './beyond';

type Stage = NonNullable<GuideBuilding['stage']>;

/** What the visitor is told about each of the three steps. */
const STEP_TEXT: Record<Stage, string> = {
  research: 'Looking into the film',
  writing: 'Writing the questions',
  review: 'Checking them',
};

/** The line is never behind the step the server reports: research is about the first half. */
const STEP_FLOOR: Record<Stage, number> = { research: 0, writing: 0.55, review: 0.85 };

/** Past this many times the usual, say it is taking longer rather than keep promising. */
const SLOW = 1.5;

/** How far along to draw the line: time against the usual, eased so it keeps creeping, never behind
 *  the step the server reports and never full until the guide is there. */
function progressFraction(stage: Stage | null, elapsedSeconds: number, estimateSeconds: number): number {
  const byTime = 1 - Math.exp((-1.6 * Math.max(0, elapsedSeconds)) / Math.max(1, estimateSeconds));
  return Math.min(0.96, Math.max(0.04, byTime, stage ? STEP_FLOOR[stage] : 0));
}

/** "a minute", "2 minutes". */
function minutesText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
}

type Props = (
  | {
      state: 'building';
      stage: Stage | null;
      /** When the job started (epoch ms): the server's clock for it, so the time counts on between looks. */
      startedAt: number;
      estimateSeconds: number;
    }
  | {
      state: 'ready';
      /** "Read it": the visitor opens the guide themselves; it is never switched on for them. */
      onRead: () => void;
    }
) & {
  /** "[x]". */
  onClose: () => void;
};

/**
 * A film's AI-started guide on its way: a popup over the film's still on Watch (LgnDialog's inline panel, the
 * size of the other popups; under the still on phones). It says which of the three steps the guide is on and
 * how long it usually takes, fills a line as it goes, and tells them the Universal questions are there
 * meanwhile. When the guide arrives the same popup says "Your guide is ready", with a button to read it. The
 * box keeps one size whatever it says.
 */
export function GuideProgress(props: Props) {
  const [now, setNow] = useState(() => Date.now());
  const building = props.state === 'building';
  useEffect(() => {
    if (!building) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [building]);

  if (props.state === 'ready') {
    return (
      <LgnDialog open variant="inline" label="Your guide is ready" className="guide-popup" onClose={props.onClose}>
        <div className="guide-popup-body" role="status">
          <p className="guide-popup-text">The questions written for this film are ready to read.</p>
          <button type="button" className="lgn-btn guide-popup-read" onClick={props.onRead}>Read it</button>
        </div>
      </LgnDialog>
    );
  }

  const elapsed = Math.max(0, (now - props.startedAt) / 1000);
  const percent = Math.round(progressFraction(props.stage, elapsed, props.estimateSeconds) * 100);
  const slow = elapsed > props.estimateSeconds * SLOW;

  return (
    <LgnDialog open variant="inline" label="New film guide loading…" className="guide-popup" onClose={props.onClose}>
      <div className="guide-popup-body" role="status">
        <p className="guide-popup-text">
          {props.stage ? STEP_TEXT[props.stage] : 'Getting started'}
          {slow ? '. Taking a little longer than usual.' : `. Usually about ${minutesText(props.estimateSeconds)}.`}
        </p>
        <div
          className="guide-popup-track"
          role="progressbar"
          aria-label="How far along the guide is"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span className="guide-popup-fill" style={{ width: `${percent}%` }} />
        </div>
        <p className="guide-popup-note">
          The Universal questions work for any film, so you can begin with those. This page updates when your guide is ready.
        </p>
      </div>
    </LgnDialog>
  );
}
