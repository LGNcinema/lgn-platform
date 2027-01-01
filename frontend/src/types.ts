export type Dimension = 'self' | 'neighbor' | 'world';

/** A guide's version, least to most curated. A story's own Reflect and
 *  Practice are one of the last three; Universal is site-wide. */
export type GuideVersion = 'universal' | 'ai' | 'lgn' | 'filmmaker';
export type StoryGuideTier = Exclude<GuideVersion, 'universal'>;

/** The Universal guide and the text every story's Reflect and Practice share
 *  (GET /api/guide). practice_*: the instruction, then one example per line;
 *  world_links: "Label | URL" per line. */
export interface GuideTexts {
  reflect_intro: string;
  reflect_self: string;
  reflect_neighbor: string;
  reflect_world: string;
  practice_intro: string;
  practice_self: string;
  practice_neighbor: string;
  practice_world: string;
  world_links: string;
  /** The button under Behind the film's Intention / Process on every film,
   *  "Label | URL" (hidden while empty). */
  bts_intention_button: string;
  bts_process_button: string;
  /** For filmmakers: above the form, and the left column under the title. */
  filmmakers_intro: string;
  filmmakers_side: string;
  /** A witness through time: the line beside the title. */
  witness_intro: string;
  /** Invest: the intro, each row's text, the giving details, the small print. */
  invest_intro: string;
  invest_build: string;
  invest_share: string;
  invest_give: string;
  invest_side: string;
  invest_small: string;
  /** The Givebutter campaign the giving form opens (empty: none yet). */
  give_url: string;
  /** The home page's "i" demo video: a Vimeo or YouTube link (empty: none yet). */
  demo_video_url: string;
  /** "off": the home cards' loglines as typed; otherwise in capitals. */
  logline_caps: string;
  /** The popups' text (admin Site pages > Popups). */
  popup_wrp_lead: string;
  popup_wrp_steps: string;
  popup_presents_lead: string;
  popup_presents_body: string;
  popup_guides_intro: string;
  popup_guides_universal: string;
  popup_guides_ai: string;
  popup_guides_lgn: string;
  popup_guides_filmmaker: string;
  popup_guides_outro: string;
  popup_support: string;
  popup_share: string;
  popup_go_further_note: string;
  popup_storyboard_terms: string;
  storyboard_tagline: string;
}

/** One quote on "A witness through time" (GET /api/witness). */
export interface WitnessEntry {
  id: number;
  era: string;
  recorded?: string | null;
  source: string;
  quote: string;
  tag?: string | null;
  position: number;
}

export type VideoProvider = 'vimeo' | 'mux' | 'youtube' | 'file';

export interface Film {
  id: number;
  capsule_id: number;
  title: string;
  director: string;
  duration?: string;
  /** The year it came out, e.g. "2012". */
  release_year?: string | null;
  thumbnail_url?: string;
  description?: string;
  theme?: string;

  /** Raw source field. May hold a bare URL or a full `<iframe>` embed snippet. */
  video_url?: string;
  /** Explicit provider. When null/undefined the provider is inferred from `video_url`. */
  video_provider?: VideoProvider;
  /** Provider-native id, e.g. the Vimeo numeric id `1052574030`. */
  video_id?: string;
  /** Vimeo private-link hash, e.g. `53c90178cb`. */
  video_hash?: string;
  /** CSS aspect-ratio string, e.g. `16 / 9`. Defaults to `16 / 9`. */
  video_aspect_ratio?: string;
  video_duration_seconds?: number;
  captions_url?: string;
}

export interface Reflection {
  id: number;
  capsule_id: number;
  title: string;
  content: string;
  author?: string;
  created_at: string;
  /** Self / Neighbor / World. Null on reflections written before V3. */
  dimension?: Dimension | null;
}

/** Where a picture sits in its frame: x / y across what spills over (0..1,
 *  0.5 the centre) and how far it is zoomed past filling the frame (1..3).
 *  The Storyboard cuts its photos to this; a story's pictures keep it
 *  (chosen in the admin) and the page shows that part. */
export interface PhotoCrop {
  x: number;
  y: number;
  zoom: number;
}

export interface CapsulePhoto {
  id: number;
  url: string;
  caption?: string | null;
  position: number;
  crop?: PhotoCrop;
}

export interface Practice {
  id: number;
  capsule_id: number;
  title: string;
  description?: string;
  steps: string;
  /** Self / Neighbor / World. Null on practices written before V3. */
  dimension?: Dimension | null;
  /** Optional tips shown with the practice (V3). */
  tips?: string | null;
}

export interface CapsuleDetail {
  id: number;
  month: string;
  title: string;
  description?: string;
  is_active: boolean;
  /** Scheduled go-live time, ISO-8601 **naive UTC** (no `Z`, no offset). */
  publish_at?: string | null;
  /** Server-derived, read-only: `is_active OR publish_at <= utcnow()`. */
  is_published?: boolean;
  pre_watch_prompt?: string;
  pre_watch_supporting_text?: string;
  /** The story's Beyond the Screen link: the filmmaker's YouTube interview,
   *  shown as the "Beyond the Screen" button on Watch. */
  spark_url?: string | null;
  /** The behind-the-scenes page ("How this film was made"). Photo `url`s are
   *  API-relative. */
  bts_photos?: CapsulePhoto[];
  bts_hero?: CapsulePhoto | null;
  bts_logo?: CapsulePhoto | null;
  /** The home page card's picture, in place of the video's frame. */
  poster?: CapsulePhoto | null;
  /** The Watch tab's picture on the player, in place of the video's frame. */
  still?: CapsulePhoto | null;
  /** The home page's card for the story before it goes live. */
  teaser_title?: string | null;
  teaser_text?: string | null;
  teaser_image?: CapsulePhoto | null;
  bts_copyright?: string | null;
  /** One "Role: Name, Name" per line; a blank line starts a new group. */
  bts_credits?: string | null;
  /** Behind the film's three sections. */
  bts_filmmaker?: string | null;
  bts_intention?: string | null;
  bts_process?: string | null;
  /** The version of the story's own Reflect and Practice. */
  reflect_tier?: StoryGuideTier;
  practice_tier?: StoryGuideTier;
  /** The story's film on TMDB, if it is there: that film's Go Beyond page and search result are this story. */
  tmdb_id?: number | null;
  /** Its own guide is off: the page shows the Universal guide only (the public API then sends no rows). */
  guide_off?: boolean;
  /** A note of care at the top of the page, in LGN's words or the standard ones. */
  care_note_shown?: boolean;
  care_note?: string | null;
  film?: Film;
  reflections: Reflection[];
  practices: Practice[];
}

// One turn of a Geme conversation. The transcript lives only in component state --
// it is replayed to the backend on each turn and never stored on either side.
export interface GemeTurn {
  role: 'user' | 'assistant';
  content: string;
}

// Draft settings from the dev tuning panel, sent with each chat request. The
// server honours them only when GEME_DEBUG is on; every field is optional and
// falls back to the server's own value.
export interface GemeTuning {
  persona?: string;
  opening_turn?: string;
  model?: string;
  effort?: string;
  max_tokens?: number;
  max_turns?: number;
  max_chars_per_turn?: number;
}

// Geme's live settings as reported by GET /api/geme/config.
export interface GemeConfig {
  persona: string;
  opening_turn: string;
  model: string;
  effort: string;
  max_tokens: number;
  max_turns: number;
  max_chars_per_turn: number;
  assembled_system_prompt: string;
}

export interface CapsuleSummary {
  id: number;
  month: string;
  title: string;
  description?: string | null;
  is_active: boolean;
  /** Scheduled go-live time, ISO-8601 **naive UTC** (no `Z`, no offset). */
  publish_at?: string | null;
  /** Server-derived, read-only: `is_active OR publish_at <= utcnow()`. */
  is_published?: boolean;
}

/** About pages (admin-editable). */
export type AboutPageKey = 'life-numbers' | 'lgn-cinema' | 'faqs' | 'credits' | 'legal' | 'legal-contact' | 'legal-note';
export type PersonCategory = 'team' | 'board' | 'advisory';

export interface AboutSection {
  id: number;
  page: AboutPageKey;
  heading: string | null;
  body: string | null;
  position: number;
}

export interface Person {
  id: number;
  category: PersonCategory;
  name: string;
  role: string | null;
  bio: string | null;
  /** "A film that moved him" -- the words before the colon. */
  film_lead: string | null;
  film_title: string | null;
  film_year: string | null;
  film_why?: string | null;
  film_url: string | null;
  position: number;
}

export interface AboutContent {
  sections: AboutSection[];
  people: Person[];
  /** The legal page's "Last updated": when a publish last changed its text
   *  (naive UTC). */
  legal_updated_at?: string | null;
}

/** The About pages' working copy in the admin, and how it stands against
 *  what the site shows. */
export interface AdminAboutContent extends AboutContent {
  /** Null until the About pages are first published. */
  published_at: string | null;
  has_unpublished_changes: boolean;
}

/** The home page's card for the next scheduled story, before it goes live
 *  (`/api/capsules/upcoming`; null when there is none). */
export interface UpcomingTeaser {
  month: string;
  title?: string | null;
  text?: string | null;
  /** API-relative. */
  image_url?: string | null;
  image_crop?: PhotoCrop | null;
}
