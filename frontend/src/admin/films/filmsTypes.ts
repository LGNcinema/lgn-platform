import type { Dimension } from '../../types';
import type { AiStatus, FilmDetail, PromptKind } from '../../components/beyond/beyond';

export type Handling = 'normal' | 'universal_only' | 'held';

/** Where a film's AI-started guide is (the doc's states, plus none/generating/failed). */
export type GuideStatus =
  | 'none' | 'generating' | 'published' | 'universal_only' | 'awaiting_review'
  | 'held' | 'confirmed_harmful' | 'kept_held' | 'excluded' | 'failed';

export interface AdminPrompt {
  id: number;
  source: 'universal' | 'lgn' | 'ai';
  kind: PromptKind;
  dimension: Dimension;
  position: number;
  title: string | null;
  content: string | null;
  steps: string | null;
  tips: string | null;
}

export interface AdminFilmRow {
  id: number;
  tmdb_id: number;
  title: string | null;
  year: number | null;
  handling: Handling;
  has_care_note: boolean;
  ai_status: AiStatus;
  guide_status: GuideStatus;
  tags: string[];
  lgn_prompt_count: number;
}

export interface AdminFilmDetail {
  id: number;
  tmdb_id: number;
  film: FilmDetail | null;
  handling: Handling;
  care_note: string | null;
  logline: string | null;
  ai_status: AiStatus;
  ai_model: string | null;
  lgn: AdminPrompt[];
  ai: AdminPrompt[];
  guide: AdminGuide | null;
}

export interface FeedbackItem {
  id: number;
  tmdb_id: number | null;
  film_title: string | null;
  type: 'suggestion' | 'something_off' | 'not_found';
  kind: PromptKind | null;
  dimension: Dimension | null;
  message: string | null;
  suggested_text: string | null;
  film_year_typed: string | null;
  email: string | null;
  status: 'new' | 'reviewed' | 'resolved';
  created_at: string | null;
}

export const HANDLING_LABEL: Record<Handling, string> = {
  normal: 'Normal',
  universal_only: 'Universal questions only',
  held: 'Hidden (no page)',
};

export const STATUS_LABEL: Record<GuideStatus, string> = {
  none: 'No guide yet',
  generating: 'Being written',
  published: 'AI-started guide live',
  universal_only: 'Universal only',
  awaiting_review: 'Waiting for review',
  held: 'Held',
  confirmed_harmful: 'Confirmed harmful',
  kept_held: 'Kept held',
  excluded: 'Excluded',
  failed: 'Failed, will retry',
};

/** Why a film is where it is, in words (the server records a short reason). */
export const REASON_LABEL: Record<string, string> = {
  harmful_by_design_candidate: 'The research thinks it may be harmful by design.',
  production_harm: 'The research found documented harm during its making.',
  beyond_r: 'The research found explicit content beyond what an R allows.',
  rating: 'Rated NC-17 or X (or marked adult by TMDB).',
  insufficient_research: 'The research couldn’t confirm the film or find enough about it.',
  needs_human_review: 'The research or the review asked for a person to look.',
  failed_review_twice: 'Two drafts failed review, so a person should look.',
  edited_by_lgn: 'LGN edited this guide by hand.',
  technical_failure: 'The model kept failing, so it stayed on Universal.',
};

export interface GuideCircle {
  anchor: string;
  reflect: string;
  practice: string;
  examples: string[];
}

export interface GuideJson {
  generate: boolean;
  content_note: string;
  show_content_note: boolean;
  elevate_support: boolean;
  needs_human_review: boolean;
  circles: Record<Dimension, GuideCircle>;
}

/** One film's pipeline state, in full, for the review queue. */
export interface AdminGuide {
  status: GuideStatus;
  stage: string;
  held_reason: string | null;
  tags: string[];
  prompt_versions: Record<string, number> | null;
  brief: Record<string, unknown> | null;
  guide: GuideJson | { generate: false; reason: string } | null;
  review: { pass: boolean; issues: { item: string; problem: string; fix: string }[]; needs_human_review: boolean; attempt: number } | null;
  lgn_cleared: string[];
  guide_edited_at: string | null;
  rating_override: string | null;
  stand_taking_note: string | null;
  watch_note: string | null;
  storyboard_enabled: boolean;
  reports: FeedbackItem[];
  runs: number;
  cost_usd: number | null;
}

export interface ReviewItem {
  tmdb_id: number;
  title: string | null;
  year: number | null;
  status: GuideStatus;
  held_reason: string | null;
  tags: string[];
  reports: number;
  updated_at: string | null;
}

export interface AiPromptVersion {
  name: 'research' | 'writing' | 'review';
  version: number;
  body: string;
  note: string | null;
  active: boolean;
  created_at: string | null;
}

export interface AiRunStep {
  step: string;
  model: string;
  ms?: number;
  usage?: { input_tokens: number; output_tokens: number; searches: number };
  cost_usd?: number | null;
  error?: string;
}

export interface AiRun {
  id: number;
  tmdb_id: number | null;
  triggered_by: string;
  started_at: string | null;
  finished_at: string | null;
  outcome: string | null;
  tokens_in: number;
  tokens_out: number;
  searches: number;
  cost_usd: number | null;
  error: string | null;
  steps: AiRunStep[] | null;
}

export interface CostTotals {
  runs: number;
  tokens_in: number;
  tokens_out: number;
  searches: number;
  cost_usd: number | null;
  without_cost: number;
  average_cost_usd: number | null;
}

export interface CostSummary {
  today: CostTotals;
  last_7_days: CostTotals;
  all_time: CostTotals;
  daily_cap: number;
  started_today: number;
}
