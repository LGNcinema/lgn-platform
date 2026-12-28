import type { Dimension, StoryGuideTier } from '../../types';
import type { FilmDetail, FilmPrompt, GuideStatus } from '../../components/beyond/beyond';

export type { GuideStatus };

export interface AdminFilmRow {
  id: number;
  tmdb_id: number;
  /** TMDB's, stored (refreshed as the film is visited and listed); null until first fetched. */
  title: string | null;
  year: number | null;
  /** The film's own guide is off: Universal only, and none is generated. */
  guide_off: boolean;
  guide_status: GuideStatus;
  tags: string[];
  /** The most specific version of the film's own guide; null while it has none. */
  version: StoryGuideTier | null;
}

/** One page of the film list, with how many films each filter holds (for the search, across every page). */
export interface AdminFilmList {
  films: AdminFilmRow[];
  total: number;
  counts: Record<FilmFilter, number>;
}

/** By the version of the film's own guide; none: it has no guide of its own. */
export type FilmFilter = 'all' | 'ai' | 'lgn' | 'filmmaker' | 'none';

export interface AdminFilmDetail {
  id: number;
  tmdb_id: number;
  /** The stored title, for when TMDB can't be asked. */
  title: string | null;
  year: number | null;
  film: FilmDetail | null;
  guide_off: boolean;
  /** null: automatic (shown on a heavy film). */
  care_note_shown: boolean | null;
  care_note: string | null;
  logline: string | null;
  interview_url: string | null;
  bts_filmmaker: string | null;
  bts_intention: string | null;
  bts_process: string | null;
  /** The film's own guide, edited as a story's. */
  reflections: FilmPrompt[];
  practices: FilmPrompt[];
  reflect_tier: StoryGuideTier;
  practice_tier: StoryGuideTier;
  guide: AdminGuide | null;
}

export interface FeedbackItem {
  id: number;
  tmdb_id: number | null;
  film_title: string | null;
  type: 'something_off' | 'not_found';
  message: string | null;
  film_year_typed: string | null;
  email: string | null;
  status: 'new' | 'reviewed' | 'resolved';
  created_at: string | null;
}

export const STATUS_LABEL: Record<GuideStatus, string> = {
  none: 'No guide yet',
  generating: 'Being written',
  published: 'AI-started guide live',
  universal_only: 'Universal only',
  held: 'Held',
  confirmed_harmful: 'Confirmed harmful',
  excluded: 'Excluded',
  failed: 'Failed, will retry',
};

/** Why a film is where it is, in words (the server records a short reason). */
export const REASON_LABEL: Record<string, string> = {
  harmful_by_design: 'The research found it widely documented as harmful by design.',
  beyond_r: 'The research found explicit content beyond what an R allows.',
  rating: 'Rated NC-17 or X (or marked adult by TMDB).',
  lgn: 'LGN took it out of the Library.',
  insufficient_research: 'The research couldn’t confirm the film or find enough about it.',
  failed_review: 'Every draft broke a rule that stops a guide. The last draft is kept below to edit and publish.',
  technical_failure: 'The model kept failing, so it stayed on Universal.',
};

/** Every tag research can give a film, for the review list's search (plus "language: ..." for a film not in
 *  English, which the list adds from what it has seen). Tags are for LGN only: a viewer never sees one. */
export const TAGS = [
  'narrative', 'documentary', 'non-narrative format', 'family', 'faith-based', 'light tone', 'horror', 'contested',
  'real events', 'dated portrayals', 'production harm', 'maker conduct',
];

/** One thing a review found, filed under the check it breaks. `blocks` says whether it stopped the guide:
 *  false is a polish note the writer was asked to fix. */
export interface ReviewIssue {
  check: string;
  where: string;
  problem: string;
  fix: string;
  blocks: boolean;
}

/** The check an issue was filed under, in words. The first four stop a guide; the rest are polish. */
export const REVIEW_CHECK_LABEL: Record<string, string> = {
  naming: 'Names someone or something unverified',
  common_ground: 'Common ground',
  safety: 'Safety',
  examples: 'Examples',
  accuracy: 'A detail not in the research',
  verdict: 'A verdict on the viewer',
  heart: 'Heart',
  pairs: 'Pairs',
  shapes: 'Shapes',
  circles: 'Circles',
  language: 'Language',
  freshness: 'Freshness',
  other: 'Something else',
};

interface GuideExample {
  slot: string;
  text: string;
}

interface GuideCircle {
  anchor: string;
  shape: string;
  reflect: string;
  practice: string;
  /** Exactly three, one for each of the circle's slots. */
  examples: GuideExample[];
}

export interface GuideJson {
  generate: boolean;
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
  review: { pass: boolean; issues: ReviewIssue[]; attempt: number } | null;
  lgn_cleared: string[];
  guide_edited_at: string | null;
  rating_override: string | null;
  stand_taking_note: string | null;
  watch_note: string | null;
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

/** Does the film wait on a person? A held film to confirm or clear, a guide that failed review to edit and
 *  publish, or a page a viewer reported. (Excluded films are listed, but wait on no one.) */
export const needsPerson = (i: Pick<ReviewItem, 'status' | 'held_reason' | 'reports'>): boolean =>
  i.reports > 0 || i.status === 'held' || (i.status === 'universal_only' && i.held_reason === 'failed_review');

export interface AiPromptVersion {
  name: 'research' | 'writing' | 'review';
  version: number;
  body: string;
  note: string | null;
  active: boolean;
  created_at: string | null;
}

interface AiRunStep {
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
  monthly_cap: number;
  /** The server's FILM_AI_MONTHLY_CAP, and whether the cap in use is the admin's or that one. */
  monthly_cap_default: number;
  monthly_cap_source: 'admin' | 'default';
  started_this_month: number;
  /** How many may have been started by now: each day adds a share, and unused days roll over. */
  allowed_so_far: number;
}

/** One step's model and effort. An empty model or effort means the server's default. */
export interface ModelPick {
  model: string;
  effort: string | null;
}

export type ModelSlot = 'research' | 'writing' | 'review' | 'heavy_writing' | 'heavy_review';

export interface ModelsView {
  /** Each slot: what was picked here (null: nothing), the server's default, and what a call uses now. */
  slots: Record<ModelSlot, { picked: ModelPick | null; default: ModelPick; model: string; effort: string | null }>;
  efforts: string[];
  /** Cheapest first. Dollars per million tokens; null when we have no price for it. */
  available: { id: string; input: number | null; output: number | null; offered: boolean }[];
  /** Whether Anthropic's own list could be read (else: the models we have prices for). */
  listed: boolean;
}

export interface DryRunStep {
  step: string;
  model: string;
  effort?: string | null;
  heavy_models?: boolean;
  ms?: number;
  usage?: { input_tokens: number; output_tokens: number; searches: number };
  thinking_tokens?: number | null;
  cost_usd?: number | null;
  error?: string;
}

export interface DryRunResult {
  film: { tmdb_id: number; title: string; year: number | null };
  status: GuideStatus;
  held_reason: string | null;
  tags: string[];
  guide: GuideJson | { generate: false; reason: string } | null;
  review: AdminGuide['review'];
  steps: DryRunStep[];
  seconds: number;
  cost_usd: number | null;
  error: string | null;
}
