from datetime import datetime
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# Film schemas
class FilmBase(BaseModel):
    title: str
    director: str
    duration: Optional[str] = None
    release_year: Optional[str] = Field(None, max_length=10)
    # Legacy / `file` provider URL. May also be a raw Vimeo link or a pasted
    # <iframe> embed snippet on create — the API parses it into the fields below.
    video_url: Optional[str] = None
    # Provider-tagged video source.
    video_provider: Optional[str] = None  # "vimeo" | "mux" | "youtube" | "file"
    video_id: Optional[str] = None
    video_hash: Optional[str] = None
    video_aspect_ratio: Optional[str] = None  # e.g. "16 / 9"
    video_duration_seconds: Optional[int] = None
    captions_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    description: Optional[str] = None
    theme: Optional[str] = None

class FilmCreate(FilmBase):
    pass

# Admin PATCH body. Every field optional; the API applies it with
# `model_dump(exclude_unset=True)`, so an omitted field is left untouched while
# an explicit `null` clears a nullable column.
class FilmUpdate(BaseModel):
    title: Optional[str] = None
    director: Optional[str] = None
    duration: Optional[str] = None
    release_year: Optional[str] = Field(None, max_length=10)
    video_url: Optional[str] = None
    video_provider: Optional[str] = None
    video_id: Optional[str] = None
    video_hash: Optional[str] = None
    video_aspect_ratio: Optional[str] = None
    video_duration_seconds: Optional[int] = None
    captions_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    description: Optional[str] = None
    theme: Optional[str] = None

class Film(FilmBase):
    id: int
    capsule_id: int

    model_config = ConfigDict(from_attributes=True)

# Reflection schemas
Dimension = Literal["self", "neighbor", "world"]


class ReflectionBase(BaseModel):
    title: str
    content: str
    author: Optional[str] = None
    dimension: Optional[Dimension] = None

class ReflectionCreate(ReflectionBase):
    pass

class ReflectionUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    author: Optional[str] = None
    dimension: Optional[Dimension] = None

class Reflection(ReflectionBase):
    id: int
    capsule_id: int
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)

# Practice schemas
class PracticeBase(BaseModel):
    title: str
    description: Optional[str] = None
    steps: str
    dimension: Optional[Dimension] = None
    tips: Optional[str] = None

class PracticeCreate(PracticeBase):
    pass

class PracticeUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    steps: Optional[str] = None
    dimension: Optional[Dimension] = None
    tips: Optional[str] = None

class Practice(PracticeBase):
    id: int
    capsule_id: int

    model_config = ConfigDict(from_attributes=True)

# Capsule schemas
#
# PUBLICATION MODEL. Many capsules may be published at once; the "current" one
# is simply the published capsule with the greatest `month`. Two writable
# fields drive it, and one read-only field reports the result:
#
#   is_active   -- means PUBLISHED (historical column name, kept to avoid a
#                  rename migration). Setting it on one capsule does NOT
#                  unpublish any other.
#   publish_at  -- optional scheduled go-live time, NAIVE UTC. Nullable; send
#                  an explicit null to clear a schedule.
#   is_published -- derived, read-only, server-computed:
#                     is_active OR (publish_at IS NOT NULL AND publish_at <= utcnow())
#                  Clients must not re-implement this comparison: the server's
#                  clock is the only one that decides, so a browser with skewed
#                  time cannot disagree with what the public API actually
#                  serves. The three admin states are:
#                     draft     -> is_published false, publish_at null
#                     scheduled -> is_published false, publish_at in the future
#                     published -> is_published true
# The version of a story's own Reflect or Practice. "universal" (the
# site-wide version) is never stored on a story: it is always offered.
GuideTier = Literal["ai", "lgn", "filmmaker"]


class CapsuleBase(BaseModel):
    month: str
    title: str
    description: Optional[str] = None
    # Published-now flag. See the note above: this is not exclusive.
    is_active: bool = True
    # Scheduled go-live, naive UTC (ISO-8601 in JSON). Null = not scheduled.
    publish_at: Optional[datetime] = None
    pre_watch_prompt: Optional[str] = None
    pre_watch_supporting_text: Optional[str] = None
    # The story's Beyond the Screen link (the filmmaker's YouTube interview),
    # shown as the "Beyond the Screen" button on Watch.
    spark_url: Optional[str] = Field(None, max_length=500)
    bts_copyright: Optional[str] = None
    bts_credits: Optional[str] = None
    bts_filmmaker: Optional[str] = None
    bts_intention: Optional[str] = None
    bts_process: Optional[str] = None
    reflect_tier: GuideTier = "filmmaker"
    practice_tier: GuideTier = "filmmaker"
    # The story's film on TMDB (its Go Beyond page and search result are this story); the
    # switch that takes its own guide off (Universal only); and its note of care.
    tmdb_id: Optional[int] = None
    guide_off: bool = False
    care_note_shown: bool = False
    care_note: Optional[str] = None
    # The home page's card for it before it goes live (with the teaser photo).
    teaser_title: Optional[str] = None
    teaser_text: Optional[str] = None

class CapsuleCreate(CapsuleBase):
    pass

class CapsuleUpdate(BaseModel):
    month: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None
    # Explicit null clears the schedule and returns the capsule to draft
    # (assuming is_active is false); an omitted field is left untouched.
    publish_at: Optional[datetime] = None
    pre_watch_prompt: Optional[str] = None
    pre_watch_supporting_text: Optional[str] = None
    spark_url: Optional[str] = Field(None, max_length=500)
    bts_copyright: Optional[str] = None
    bts_credits: Optional[str] = None
    bts_filmmaker: Optional[str] = None
    bts_intention: Optional[str] = None
    bts_process: Optional[str] = None
    reflect_tier: Optional[GuideTier] = None
    practice_tier: Optional[GuideTier] = None
    # Explicit null unlinks the story from TMDB.
    tmdb_id: Optional[int] = Field(None, gt=0)
    guide_off: Optional[bool] = None
    care_note_shown: Optional[bool] = None
    care_note: Optional[str] = Field(None, max_length=1000)
    teaser_title: Optional[str] = Field(None, max_length=200)
    teaser_text: Optional[str] = Field(None, max_length=500)

class Capsule(CapsuleBase):
    id: int
    created_at: Optional[datetime] = None
    # Derived and read-only -- computed server-side from is_active/publish_at
    # by Capsule.is_published in app/models.py. Present on responses only
    # (CapsuleCreate/CapsuleUpdate do not accept it), so it can never be set
    # by a client.
    is_published: bool

    model_config = ConfigDict(from_attributes=True)

# Detailed Capsule with all relation models loaded (useful for frontend homepage)
class PhotoCrop(BaseModel):
    """Where a picture sits in its frame on the page, chosen in the admin by
    dragging and zooming: x / y across what spills over (0..1, 0.5 the
    centre) and the zoom past filling the frame (1..3). The file is whole."""
    x: float = Field(0.5, ge=0, le=1)
    y: float = Field(0.5, ge=0, le=1)
    zoom: float = Field(1.0, ge=1, le=3)


class CapsulePhoto(BaseModel):
    """A behind-the-scenes photo, by reference: `url` is API-relative."""
    id: int
    url: str
    caption: Optional[str] = None
    position: int = 0
    crop: PhotoCrop = PhotoCrop()


class CapsulePhotoUpdate(BaseModel):
    caption: Optional[str] = None
    position: Optional[int] = None
    crop: Optional[PhotoCrop] = None


PhotoKind = Literal["bts", "hero", "logo", "poster", "teaser", "still"]


class CapsulePhotoCreate(BaseModel):
    # data:image/jpeg;base64,... from the admin's browser (already shrunk).
    image: str = Field(..., max_length=3_000_000)
    caption: Optional[str] = None
    # 'bts' adds to the gallery; the others replace the story's one.
    kind: PhotoKind = "bts"


class CapsuleDetail(Capsule):
    film: Optional[Film] = None
    reflections: List[Reflection] = []
    practices: List[Practice] = []
    # Filled in by the endpoint (the rows' bytes are never serialised).
    bts_photos: List[CapsulePhoto] = []
    bts_hero: Optional[CapsulePhoto] = None
    bts_logo: Optional[CapsulePhoto] = None
    # The home page card's picture, and its picture before release.
    poster: Optional[CapsulePhoto] = None
    # The Watch tab's picture on the player, in place of the video's frame.
    still: Optional[CapsulePhoto] = None
    teaser_image: Optional[CapsulePhoto] = None

    model_config = ConfigDict(from_attributes=True)


class UpcomingTeaser(BaseModel):
    """The home page's card for the next scheduled story, before it goes live:
    only what the admin wrote for it, so nothing else about the story leaks."""
    month: str
    title: Optional[str] = None
    text: Optional[str] = None
    image_url: Optional[str] = None
    image_crop: Optional[PhotoCrop] = None

# Geme chat schemas (Practice -> Keep Exploring -> Take It Inward)
class GemeTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)

class GemeTuning(BaseModel):
    """Draft settings from the dev tuning panel, for one conversation only.

    Every field is optional and falls back to the server's own value. Honoured
    only when GEME_DEBUG is on -- otherwise the whole object is ignored.
    """
    persona: Optional[str] = Field(default=None, max_length=20000)
    opening_turn: Optional[str] = Field(default=None, max_length=2000)
    model: Optional[str] = Field(default=None, max_length=100)
    effort: Optional[Literal["low", "medium", "high", "xhigh", "max"]] = None
    max_tokens: Optional[int] = Field(default=None, ge=64, le=8192)
    max_turns: Optional[int] = Field(default=None, ge=2, le=60)
    max_chars_per_turn: Optional[int] = Field(default=None, ge=100, le=8000)

class GemeChatRequest(BaseModel):
    capsule_id: Optional[int] = None
    # The full visible transcript. The conversation is not stored server-side,
    # so the frontend replays it on every turn; an empty list opens the chat.
    messages: List[GemeTurn] = Field(default_factory=list, max_length=60)
    tuning: Optional[GemeTuning] = None

class GemeChatResponse(BaseModel):
    reply: str
    # Set only on the closing turn, once Geme has named a step with the visitor.
    next_step: Optional[str] = None

class GemeStatus(BaseModel):
    enabled: bool
    # Whether this server accepts tuning overrides and will serve /api/geme/config.
    debug: bool = False

class GemeConfig(BaseModel):
    """Geme's current settings, for the tuning panel to load and edit."""
    persona: str
    opening_turn: str
    model: str
    effort: str
    max_tokens: int
    max_turns: int
    max_chars_per_turn: int
    # The persona with this capsule's context appended -- what Geme actually receives.
    assembled_system_prompt: str

# Storyboard Submission schemas
# Storyboard
#
# A visitor agrees to the storyboard terms, then submits a story -- optionally
# with a first name, a city, and a small photo of themselves. Every submission
# waits for an admin to approve it before anyone else can see it.

StoryboardStatus = Literal["pending", "approved", "declined"]

# The browser sends the author's crop as a 1260x600 WebP (JPEG where it can't
# make WebP), ~60-250 K of base64 (it lowers the quality to stay under this);
# the cap keeps a public endpoint from accepting arbitrary payloads.
MAX_PHOTO_BASE64_CHARS = 300_000


Engagement = Literal["watch", "reflect", "practice"]


class TaggedFilm(BaseModel):
    """Another film a Storyboard story refers to: one of LGN's (capsule_id)
    or a title the author typed."""
    title: str = Field(min_length=1, max_length=200)
    year: Optional[str] = Field(None, max_length=10)
    capsule_id: Optional[int] = None


class StoryboardSubmissionCreate(BaseModel):
    """What an anonymous visitor may send.

    Moderation fields are server-controlled and simply absent, so every
    submission lands pending. (An earlier version derived this from a schema
    with `is_approved`, which let anyone approve their own story.)

    `consent_to_share` must be true: the page only offers the form after the
    visitor agrees to the storyboard terms, and the API holds the same line.
    Lengths are bounded because this endpoint is public.
    """
    # The story's film: one of LGN's (capsule_id), or any other film by
    # title and year (Karson, 2026-12). One or the other is required.
    capsule_id: Optional[int] = None
    film_title: Optional[str] = Field(None, max_length=200)
    film_year: Optional[str] = Field(None, max_length=10)
    # The other film's TMDB id, when it was chosen from the film search: its Go Beyond page shows the story.
    tmdb_id: Optional[int] = Field(None, gt=0)
    content: str = Field(..., min_length=1, max_length=5000)
    # Optional tags the author may add (Figma "Add to the Storyboard"): the
    # level of engagement, the focus (Self / Neighbor / World; the reviewer
    # can still change it) and up to four more films.
    engagement: Optional[Engagement] = None
    dimension: Optional[Dimension] = None
    extra_films: List["TaggedFilm"] = Field(default_factory=list, max_length=4)
    # author_name is the first name, shown with the story unless `anonymous`;
    # the last name is only seen by LGN. Both required (checked in the
    # endpoint, for a friendly message): Givebutter needs them.
    author_name: Optional[str] = Field(None, max_length=60)
    author_last_name: Optional[str] = Field(None, max_length=60)
    # "Share without my name": the story shows as "A neighbor", without the
    # name or city (is_anonymous).
    anonymous: bool = False
    author_location: Optional[str] = Field(None, max_length=80)
    # Required (checked in the endpoint, for a friendly message), only for
    # asking the author about edits; never shown publicly.
    author_email: Optional[str] = Field(None, max_length=254)
    # "Email me when each month's film arrives": adds author_email to
    # Givebutter's contacts (app/givebutter.py). Not stored here.
    monthly_email: bool = False
    consent_to_share: Literal[True]
    # data:image/jpeg;base64,... (or bare base64). Decoded and checked server-side.
    photo: Optional[str] = Field(None, max_length=MAX_PHOTO_BASE64_CHARS)


class NewsletterSignup(BaseModel):
    """The footer's newsletter form. All three are required (checked in the
    endpoint, for a friendly message)."""
    first_name: str = Field("", max_length=60)
    last_name: str = Field("", max_length=60)
    email: str = Field("", max_length=254)


class StoryboardSubmitted(BaseModel):
    """The author's receipt. `token` lets their browser check on this
    submission later (see StoryboardOwnStatus); it is shown only here."""
    id: int
    token: str
    status: StoryboardStatus
    created_at: Optional[datetime] = None


class StoryboardOwnStatus(BaseModel):
    id: int
    status: StoryboardStatus


class StoryboardStory(BaseModel):
    """One story as the public sees it. No moderation state, no token, no age.
    `photo_url` is set only when the author added a photo. `film_title` /
    `film_year` name the film of a story about a film that isn't LGN's."""
    id: int
    content: str
    film_title: Optional[str] = None
    film_year: Optional[str] = None
    author_name: Optional[str] = None
    author_location: Optional[str] = None
    photo_url: Optional[str] = None
    created_at: Optional[datetime] = None
    dimension: Optional[Dimension] = None
    engagement: Optional[Engagement] = None
    extra_films: List[TaggedFilm] = []


class StoryboardOtherFilmsResponse(BaseModel):
    """Approved stories about films that aren't LGN's, oldest first."""
    stories: List[StoryboardStory] = []


class StoryboardResponse(BaseModel):
    """A campfire's approved, consented stories, oldest first.

    There is no month-end reveal any more: the page shows these to a visitor
    once they have submitted a story of their own (a soft, browser-side gate).
    """
    capsule_id: int
    month: str
    stories: List[StoryboardStory] = []


class StoryboardAdminItem(BaseModel):
    """One submission in the admin review queue. Never carries the photo bytes
    (fetched separately, only when shown) or the owner token."""
    id: int
    capsule_id: Optional[int] = None
    film_title: Optional[str] = None
    film_year: Optional[str] = None
    tmdb_id: Optional[int] = None
    content: Optional[str] = None
    author_name: Optional[str] = None
    author_location: Optional[str] = None
    is_anonymous: bool = False
    consent_to_share: bool = False
    status: StoryboardStatus
    has_photo: bool = False
    created_at: Optional[datetime] = None
    reviewed_at: Optional[datetime] = None
    dimension: Optional[Dimension] = None
    engagement: Optional[Engagement] = None
    extra_films: List[TaggedFilm] = []
    author_last_name: Optional[str] = None
    author_email: Optional[str] = None
    # Plain-language reasons it might be spam (links, repeats, ...). Empty when
    # nothing looks off. A hint for the reviewer, never an automatic decline.
    spam_reasons: List[str] = []


class StoryboardModeration(BaseModel):
    """Approve (true) or decline (false), tag Self / Neighbor / World, and/or
    correct the text, name, city or typed film (typos). Any may be sent alone.
    Consent and "Share without my name" are the visitor's, so they are not
    editable here. Lengths as in StoryboardSubmissionCreate."""
    is_approved: Optional[bool] = None
    dimension: Optional[Dimension] = None
    content: Optional[str] = Field(None, max_length=5000)
    author_name: Optional[str] = Field(None, max_length=60)
    author_last_name: Optional[str] = Field(None, max_length=60)
    author_location: Optional[str] = Field(None, max_length=80)
    film_title: Optional[str] = Field(None, max_length=200)
    film_year: Optional[str] = Field(None, max_length=10)


# Admin portal auth schemas
class SiteAccessRequest(BaseModel):
    password: str

class SiteAccessStatus(BaseModel):
    locked: bool
    public_launch: datetime

class AdminLoginRequest(BaseModel):
    password: str

class AdminLoginResponse(BaseModel):
    token: str
    expires_at: datetime

class AdminSessionResponse(BaseModel):
    valid: bool



# About pages (admin-editable). The four pages of the About menu; FAQs holds
# question/answer sections and "credits" the small print under them. The
# Privacy, Terms & Accessibility page: "legal" (a section without a heading is
# the intro; each headed one a dropdown), "legal-contact" (the left column)
# and "legal-note" (the grey small print under it).
AboutPage = Literal["life-numbers", "lgn-cinema", "faqs", "credits", "legal", "legal-contact", "legal-note"]
LEGAL_PAGES = ("legal", "legal-contact", "legal-note")
PersonCategory = Literal["team", "board", "advisory"]


class AboutSectionBase(BaseModel):
    heading: Optional[str] = Field(None, max_length=500)
    body: Optional[str] = Field(None, max_length=20000)

class AboutSectionCreate(AboutSectionBase):
    page: AboutPage

class AboutSectionUpdate(AboutSectionBase):
    position: Optional[int] = None

class AboutSection(AboutSectionBase):
    id: int
    page: AboutPage
    position: int = 0

    model_config = ConfigDict(from_attributes=True)


class PersonBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    role: Optional[str] = Field(None, max_length=200)
    bio: Optional[str] = Field(None, max_length=5000)
    film_lead: Optional[str] = Field(None, max_length=200)
    film_title: Optional[str] = Field(None, max_length=300)
    film_year: Optional[str] = Field(None, max_length=20)
    film_why: Optional[str] = Field(None, max_length=1000)
    film_url: Optional[str] = Field(None, max_length=500)

class PersonCreate(PersonBase):
    category: PersonCategory

class PersonUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    role: Optional[str] = Field(None, max_length=200)
    bio: Optional[str] = Field(None, max_length=5000)
    film_lead: Optional[str] = Field(None, max_length=200)
    film_title: Optional[str] = Field(None, max_length=300)
    film_year: Optional[str] = Field(None, max_length=20)
    film_why: Optional[str] = Field(None, max_length=1000)
    film_url: Optional[str] = Field(None, max_length=500)
    position: Optional[int] = None

class Person(PersonBase):
    id: int
    category: PersonCategory
    position: int = 0

    model_config = ConfigDict(from_attributes=True)


class AboutContent(BaseModel):
    sections: List[AboutSection] = []
    people: List[Person] = []
    # The legal page's "Last updated": when a publish last changed its text
    # (naive UTC). Null until it is first published.
    legal_updated_at: Optional[datetime] = None


class AdminAboutContent(AboutContent):
    """The working copy, and how it stands against what the site shows."""
    # Null until the About pages are first published.
    published_at: Optional[datetime] = None
    # The working copy differs from the published snapshot.
    has_unpublished_changes: bool = False


# The Universal guide and the shared Reflect / Practice text (guide_texts).
# Intros: above Self / Neighbor / World on every story, whichever version is
# shown. reflect_*: one question. practice_*: the instruction, then one example
# per line. world_links: the buttons in place of "Add to calendar" on every
# World practice, one "Label | https://..." per line. bts_*_button: the button
# under Behind the film's Intention / Process on every film, "Label | URL"
# (hidden while empty).
GUIDE_TEXT_KEYS = (
    "reflect_intro", "reflect_self", "reflect_neighbor", "reflect_world",
    "practice_intro", "practice_self", "practice_neighbor", "practice_world",
    "world_links", "bts_intention_button", "bts_process_button",
    "filmmakers_intro", "filmmakers_side", "witness_intro",
    "invest_intro", "invest_build", "invest_share", "invest_give", "invest_side", "invest_small", "give_url",
    "demo_video_url", "logline_caps",
    "popup_wrp_lead", "popup_wrp_steps", "popup_presents_lead", "popup_presents_body",
    "popup_guides_intro", "popup_guides_universal", "popup_guides_ai", "popup_guides_lgn",
    "popup_guides_filmmaker", "popup_guides_outro", "popup_support", "popup_share",
    "popup_go_further_note", "popup_storyboard_terms", "storyboard_tagline",
)


class GuideTexts(BaseModel):
    reflect_intro: str = Field("", max_length=5000)
    reflect_self: str = Field("", max_length=5000)
    reflect_neighbor: str = Field("", max_length=5000)
    reflect_world: str = Field("", max_length=5000)
    practice_intro: str = Field("", max_length=5000)
    practice_self: str = Field("", max_length=5000)
    practice_neighbor: str = Field("", max_length=5000)
    practice_world: str = Field("", max_length=5000)
    world_links: str = Field("", max_length=5000)
    bts_intention_button: str = Field("", max_length=1000)
    bts_process_button: str = Field("", max_length=1000)
    # For filmmakers: the paragraph above the form, and the left column under
    # the title. A witness through time: the line beside the title.
    filmmakers_intro: str = Field("", max_length=5000)
    filmmakers_side: str = Field("", max_length=5000)
    witness_intro: str = Field("", max_length=2000)
    # Invest: the intro, each row's text (Build / Share / Give), the giving
    # details and the small print (migrations/20261204140000_invest_texts.sql).
    invest_intro: str = Field("", max_length=5000)
    invest_build: str = Field("", max_length=5000)
    invest_share: str = Field("", max_length=5000)
    invest_give: str = Field("", max_length=5000)
    invest_side: str = Field("", max_length=5000)
    invest_small: str = Field("", max_length=5000)
    # The Givebutter campaign that "Continue" on the giving form opens (the
    # form says online giving is on its way while this is empty).
    give_url: str = Field("", max_length=1000)
    # The home page's "i" button: a Vimeo or YouTube link to the demo video
    # (the button's popup says it is on its way while this is empty).
    demo_video_url: str = Field("", max_length=1000)
    # The home page's film cards: "off" shows loglines as typed, anything else
    # in capitals.
    logline_caps: str = Field("", max_length=10)
    # The popups' text (Site pages > Popups;
    # migrations/20261210120000_popup_texts.sql).
    popup_wrp_lead: str = Field("", max_length=5000)
    popup_wrp_steps: str = Field("", max_length=5000)
    popup_presents_lead: str = Field("", max_length=5000)
    popup_presents_body: str = Field("", max_length=5000)
    popup_guides_intro: str = Field("", max_length=5000)
    popup_guides_universal: str = Field("", max_length=5000)
    popup_guides_ai: str = Field("", max_length=5000)
    popup_guides_lgn: str = Field("", max_length=5000)
    popup_guides_filmmaker: str = Field("", max_length=5000)
    popup_guides_outro: str = Field("", max_length=5000)
    popup_support: str = Field("", max_length=5000)
    popup_share: str = Field("", max_length=5000)
    popup_go_further_note: str = Field("", max_length=5000)
    popup_storyboard_terms: str = Field("", max_length=5000)
    storyboard_tagline: str = Field("", max_length=5000)


# "Improve this question" (question_feedback).
# A question's reasons, then a practice's own (ImproveQuestion.tsx).
QuestionFeedbackReason = Literal[
    "generic", "confusing", "leading", "insensitive", "inaccurate", "hard", "unsafe",
]
QuestionFeedbackStatus = Literal["new", "reviewed", "resolved"]
GuideVersion = Literal["universal", "ai", "lgn", "filmmaker"]


StoryReportReason = Literal["spam", "offensive", "private", "other"]


class StoryReportCreate(BaseModel):
    submission_id: int
    reasons: List[StoryReportReason] = Field(default_factory=list, max_length=4)
    note: Optional[str] = Field(None, max_length=2000)
    # Bot trap: a hidden field people never fill in.
    website: Optional[str] = None


class StoryReportUpdate(BaseModel):
    status: Optional[Literal["new", "reviewed", "resolved"]] = None
    admin_note: Optional[str] = Field(None, max_length=5000)


class StoryReport(BaseModel):
    """A report, with the story as it reads now, for the reviewer."""
    id: int
    submission_id: int
    reasons: List[str] = []
    note: Optional[str] = None
    status: Literal["new", "reviewed", "resolved"] = "new"
    admin_note: Optional[str] = None
    created_at: Optional[datetime] = None
    story_content: Optional[str] = None
    story_author: Optional[str] = None
    story_film: Optional[str] = None
    story_capsule_id: Optional[int] = None
    story_status: Optional[StoryboardStatus] = None


class QuestionFeedbackCreate(BaseModel):
    # A monthly story...
    capsule_id: Optional[int] = None
    # ...or any other film (Beyond the Screen): its TMDB id and its title as shown.
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = Field(None, max_length=300)
    section: Literal["reflect", "practice"]
    dimension: Dimension
    version: GuideVersion
    question: str = Field(min_length=1, max_length=5000)
    reasons: List[QuestionFeedbackReason] = Field(default_factory=list, max_length=5)
    suggestion: Optional[str] = Field(None, max_length=2000)
    credit_name: Optional[str] = Field(None, max_length=200)
    # Bot trap: a hidden field people never fill in.
    website: Optional[str] = None

    @model_validator(mode="after")
    def _exactly_one_film(self):
        if (self.capsule_id is None) == (self.tmdb_id is None):
            raise ValueError("Say which film: a story (capsule_id) or another film (tmdb_id), not both.")
        return self


class QuestionFeedbackUpdate(BaseModel):
    status: Optional[QuestionFeedbackStatus] = None
    admin_note: Optional[str] = Field(None, max_length=5000)


class QuestionFeedback(BaseModel):
    id: int
    capsule_id: Optional[int] = None
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = None
    section: str
    dimension: str
    version: str
    question: str
    reasons: List[str] = []
    suggestion: Optional[str] = None
    credit_name: Optional[str] = None
    status: QuestionFeedbackStatus = "new"
    admin_note: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)

    @field_validator("reasons", mode="before")
    @classmethod
    def _split_reasons(cls, value):
        if isinstance(value, str):
            return [r for r in value.split(",") if r]
        return value or []


# "Improve this section" on Behind the film (section_feedback).
BtsSectionKey = Literal["filmmaker", "intention", "process"]


class SectionFeedbackCreate(BaseModel):
    # A monthly story's id, or (Beyond the Screen) any other film's TMDB id with its title as shown.
    capsule_id: Optional[int] = None
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = Field(None, max_length=300)
    section: BtsSectionKey
    message: str = Field(min_length=1, max_length=3000)
    source: Optional[str] = Field(None, max_length=1000)
    # Required; checked in the endpoint for a friendly message.
    email: Optional[str] = Field(None, max_length=320)
    # Bot trap: a hidden field people never fill in.
    website: Optional[str] = None

    @model_validator(mode="after")
    def _exactly_one_film(self):
        if (self.capsule_id is None) == (self.tmdb_id is None):
            raise ValueError("Say which film: a story (capsule_id) or another film (tmdb_id), not both.")
        return self


class SectionFeedback(BaseModel):
    id: int
    capsule_id: Optional[int] = None
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = None
    section: str
    message: str
    source: Optional[str] = None
    email: Optional[str] = None
    status: QuestionFeedbackStatus = "new"
    admin_note: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# "A witness through time" (witness_entries), oldest era first.
WITNESS_ERAS = (
    "Before The Common Era",
    "1st–6th Centuries",
    "Medieval & Early Renaissance",
    "17th–18th Centuries",
    "19th Century",
    "Early–Mid 20th Century",
    "Late 20th Century",
    "21st Century",
)
WitnessEra = Literal[WITNESS_ERAS]


class WitnessEntryBase(BaseModel):
    recorded: Optional[str] = Field(None, max_length=100)
    source: str = Field(min_length=1, max_length=300)
    quote: str = Field(min_length=1, max_length=3000)
    tag: Optional[str] = Field(None, max_length=100)


class WitnessEntryCreate(WitnessEntryBase):
    era: WitnessEra


class WitnessEntryUpdate(BaseModel):
    era: Optional[WitnessEra] = None
    recorded: Optional[str] = Field(None, max_length=100)
    source: Optional[str] = Field(None, min_length=1, max_length=300)
    quote: Optional[str] = Field(None, min_length=1, max_length=3000)
    tag: Optional[str] = Field(None, max_length=100)
    position: Optional[int] = None


class WitnessEntry(WitnessEntryBase):
    id: int
    era: str
    position: int = 0

    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Beyond the Screen: any film
# ---------------------------------------------------------------------------
PromptKind = Literal["reflect", "practice"]
# The AI-started guide pipeline's states (the doc's six, plus none, plus failed: a technical failure
# the job retries).
GuideStatus = Literal["none", "generating", "published", "universal_only", "held", "confirmed_harmful",
                      "excluded", "failed"]
# Which page copy a held film shows: the neutral hold note, or the stand-taking note (after LGN
# confirms).
GuideHold = Literal["hold", "stand"]
FeedbackType = Literal["something_off", "not_found"]  # "Report a problem", "Can't find it?"
FeedbackStatus = Literal["new", "reviewed", "resolved"]


class FilmSearchResult(BaseModel):
    tmdb_id: Optional[int] = None  # None for an LGN film that is not on TMDB
    title: str
    year: Optional[int] = None
    poster_url: Optional[str] = None
    # "lgn": one of our own stories (open capsule_id); "tmdb": any other film.
    source: Literal["lgn", "tmdb"]
    capsule_id: Optional[int] = None


class FilmSearchResponse(BaseModel):
    results: List[FilmSearchResult]
    # Set when TMDB could not be asked (busy, down); LGN's own films still list.
    notice: Optional[str] = None


class FilmDetail(BaseModel):
    tmdb_id: int
    title: str
    year: Optional[int] = None
    runtime: Optional[int] = None
    director: Optional[str] = None
    cast: List[str] = []
    genres: List[str] = []
    poster_url: Optional[str] = None
    # The Watch tab's picture: a still from TMDB. None means use the poster.
    still_url: Optional[str] = None
    # The note of care: shown (True / False, or None: automatically, on a heavy film), in LGN's words or
    # the standard ones.
    care_note_shown: Optional[bool] = None
    care_note: Optional[str] = None
    logline: Optional[str] = None
    # Beyond the Screen: the filmmaker's interview, if LGN added one. None: the Watch tab leaves the section out.
    interview_url: Optional[str] = None
    # Behind the film, as LGN wrote it. None: the director from TMDB, and "in progress".
    bts_filmmaker: Optional[str] = None
    bts_intention: Optional[str] = None
    bts_process: Optional[str] = None
    # An LGN story for this film: the page sends the visitor there instead.
    lgn_capsule_id: Optional[int] = None


class WatchProvider(BaseModel):
    name: str
    # The platform's own search for the film; TMDB's page for a platform we
    # have no search address for (see app/watch_links.py).
    url: str


class WatchGroup(BaseModel):
    kind: Literal["stream", "free", "ads", "rent", "buy"]
    label: str
    providers: List[WatchProvider]


class FilmWatch(BaseModel):
    """Where a film can be watched in one region. TMDB's data, sourced from
    JustWatch: anything that shows it must credit JustWatch."""
    region: str
    available: bool
    # TMDB's own page for the film in this region: the fallback for a platform
    # with no link of its own, and "more options" for the visitor.
    link: str
    groups: List[WatchGroup] = []


class FilmPromptOut(BaseModel):
    id: int
    kind: PromptKind
    dimension: Dimension
    position: int = 0
    title: Optional[str] = None
    content: Optional[str] = None
    steps: Optional[str] = None
    tips: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


# For Filmmakers: claim a guide, or (cast and crew) share how a film was made.
FilmmakerRole = Literal["director", "writer", "producer", "cast-crew"]
FilmmakerRequestStatus = Literal["new", "replied", "closed"]


class FilmmakerRequestCreate(BaseModel):
    film_title: str = Field(min_length=1, max_length=300)
    film_year: Optional[str] = Field(None, max_length=10)
    # The film picked from the search: one of LGN's stories, or a TMDB film.
    capsule_id: Optional[int] = None
    tmdb_id: Optional[int] = Field(None, gt=0)
    role: FilmmakerRole
    name: str = Field(min_length=1, max_length=200)
    email: str = Field(min_length=3, max_length=320)
    work_link: Optional[str] = Field(None, max_length=1000)
    message: Optional[str] = Field(None, max_length=5000)
    # Bot trap: a hidden field people never fill in.
    website: Optional[str] = None


class FilmmakerRequestUpdate(BaseModel):
    status: Optional[FilmmakerRequestStatus] = None
    admin_note: Optional[str] = Field(None, max_length=5000)


class FilmmakerRequest(BaseModel):
    id: int
    film_title: str
    film_year: Optional[str] = None
    capsule_id: Optional[int] = None
    tmdb_id: Optional[int] = None
    role: FilmmakerRole
    name: str
    email: str
    work_link: Optional[str] = None
    message: Optional[str] = None
    status: FilmmakerRequestStatus = "new"
    admin_note: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class FilmGuideBuilding(BaseModel):
    """A guide being written, for the page's progress element: the step it is on, how long it has
    been going, and how long a guide usually takes. Nothing internal."""
    stage: Optional[Literal["research", "writing", "review"]] = None
    elapsed_seconds: int = 0
    estimate_seconds: int = 120


class FilmGuideInfo(BaseModel):
    """What a film page needs from the guide pipeline, and nothing internal: never the brief,
    the review, the tags or why a film was held. The flags a viewer can meet are in here: held (hold) and
    heavy; the guide being off is the response's guide_off, and excluded is a page of its own."""
    status: GuideStatus = "none"
    building: Optional[FilmGuideBuilding] = None   # a guide is being written: how far along
    hold: Optional[GuideHold] = None
    hold_note: Optional[str] = None            # the copy for a hold; Universal and Storyboard are hidden
    heavy: bool = False                        # research rated the weight significant or heavy: the heavy-film note
    not_enough_info: bool = False              # on Universal for want of a guide: the not-enough-information line
    experimental: bool = False                 # a film without a story: the experimental-films line
    watch_note: Optional[str] = None           # under "How this film was made", once LGN has reviewed it


class FilmPromptsResponse(BaseModel):
    """The film's own guide, as a story's: its rows and the version of each kind. Universal (read
    client-side from /api/guide) is always offered beside it; a kind with no rows is Universal only."""
    # The film's own guide is off: the Universal guide only, and none is generated.
    guide_off: bool = False
    # AI-started guides are off site-wide (the admin's flag): none is written, so the page doesn't ask for one,
    # and a kind still at AI-started isn't sent.
    ai_off: bool = False
    reflections: List[FilmPromptOut] = []
    practices: List[FilmPromptOut] = []
    reflect_tier: GuideTier = "ai"
    practice_tier: GuideTier = "ai"
    guide: FilmGuideInfo = FilmGuideInfo()


class FilmFeedbackCreate(BaseModel):
    type: FeedbackType
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = Field(None, max_length=300)
    message: Optional[str] = Field(None, max_length=2000)
    film_year_typed: Optional[str] = Field(None, max_length=16)
    email: Optional[str] = Field(None, max_length=254)
    # Honeypot: real visitors never see this field, so a value means a bot.
    website: Optional[str] = Field(None, max_length=200)


class FilmFeedbackOut(BaseModel):
    id: int
    tmdb_id: Optional[int] = None
    film_title: Optional[str] = None
    type: FeedbackType
    message: Optional[str] = None
    film_year_typed: Optional[str] = None
    email: Optional[str] = None
    status: FeedbackStatus
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class FilmFeedbackUpdate(BaseModel):
    status: FeedbackStatus


# --- admin ---
class AdminFilmRow(BaseModel):
    id: int
    tmdb_id: int
    title: Optional[str] = None  # fetched live; None if TMDB could not be asked
    year: Optional[int] = None
    guide_off: bool = False
    guide_status: GuideStatus = "none"
    tags: List[str] = []
    # The most specific version of the film's own guide; None while it has none.
    version: Optional[GuideTier] = None


class AdminFilmList(BaseModel):
    films: List[AdminFilmRow]
    total: int                 # films matching the search and filter, across every page
    counts: Dict[str, int]     # per filter (all, ai, lgn, filmmaker, none), for the search


class AdminFilmCreate(BaseModel):
    tmdb_id: int = Field(..., gt=0)


class AdminFilmUpdate(BaseModel):
    guide_off: Optional[bool] = None
    # Explicit null: automatic (shown on a heavy film).
    care_note_shown: Optional[bool] = None
    care_note: Optional[str] = Field(None, max_length=1000)
    bts_filmmaker: Optional[str] = Field(None, max_length=4000)
    bts_intention: Optional[str] = Field(None, max_length=4000)
    bts_process: Optional[str] = Field(None, max_length=6000)
    logline: Optional[str] = Field(None, max_length=1000)
    interview_url: Optional[str] = Field(None, max_length=500)
    reflect_tier: Optional[GuideTier] = None
    practice_tier: Optional[GuideTier] = None


class AdminFilmDetail(BaseModel):
    id: int
    film: Optional[FilmDetail] = None  # live TMDB details; None if unavailable
    tmdb_id: int
    title: Optional[str] = None        # the stored title, for when TMDB can't be asked
    year: Optional[int] = None
    guide_off: bool = False
    care_note_shown: Optional[bool] = None
    care_note: Optional[str] = None
    logline: Optional[str] = None
    interview_url: Optional[str] = None
    bts_filmmaker: Optional[str] = None
    bts_intention: Optional[str] = None
    bts_process: Optional[str] = None
    # The film's own guide, edited as a story's (the admin's Reflect and Practice panels).
    reflections: List[FilmPromptOut] = []
    practices: List[FilmPromptOut] = []
    reflect_tier: GuideTier = "ai"
    practice_tier: GuideTier = "ai"
    guide: Optional["AdminGuide"] = None


class AdminFilmPromptCreate(BaseModel):
    """A question (Reflect) or a practice (Practice) added to the film's own guide."""
    dimension: Dimension
    title: Optional[str] = Field(None, max_length=300)
    content: Optional[str] = Field(None, max_length=2000)
    steps: Optional[str] = Field(None, max_length=4000)
    tips: Optional[str] = Field(None, max_length=2000)


class AdminFilmPromptUpdate(BaseModel):
    title: Optional[str] = Field(None, max_length=300)
    content: Optional[str] = Field(None, max_length=2000)
    steps: Optional[str] = Field(None, max_length=4000)
    tips: Optional[str] = Field(None, max_length=2000)
    position: Optional[int] = None


class AdminFlag(BaseModel):
    """A feature flag as the admin's Feature flags page shows it (app/features.py)."""
    key: str
    label: str
    description: str
    enabled: bool
    # "admin": set in the admin. "default": the server's settings apply.
    source: Literal["admin", "default"]
    default: bool


class AdminFlagUpdate(BaseModel):
    # null clears the admin's choice: back to the server's default.
    enabled: Optional[bool] = None


# --- the review queue, the prompts and the run log (admin) ---


class AdminGuide(BaseModel):
    """One film's pipeline state, in full, for the review queue."""
    status: GuideStatus
    stage: str
    held_reason: Optional[str] = None
    tags: List[str] = []
    prompt_versions: Optional[dict] = None
    brief: Optional[dict] = None       # step 1's JSON, sources included
    guide: Optional[dict] = None       # step 2's JSON, as written (published, it is copied into the rows)
    review: Optional[dict] = None      # step 3's JSON, with any issues
    lgn_cleared: List[str] = []
    guide_edited_at: Optional[datetime] = None  # LGN has edited the AI-started rows: Start over is off
    rating_override: Optional[str] = None
    stand_taking_note: Optional[str] = None
    watch_note: Optional[str] = None
    reports: List[FilmFeedbackOut] = []  # this film's page reports not yet resolved
    runs: int = 0
    cost_usd: Optional[float] = None


class AdminReviewItem(BaseModel):
    tmdb_id: int
    title: Optional[str] = None
    year: Optional[int] = None
    status: GuideStatus
    held_reason: Optional[str] = None
    tags: List[str] = []
    reports: int = 0
    updated_at: Optional[datetime] = None


class AdminGuideEdit(BaseModel):
    """LGN's own fields on a film's guide: the notes and the Storyboard switch. (The guide's text is the
    film's rows, edited on its Reflect and Practice tabs.)"""
    watch_note: Optional[str] = Field(None, max_length=2000)
    stand_taking_note: Optional[str] = Field(None, max_length=2000)


class AdminReviewAction(BaseModel):
    rating: Optional[str] = Field(None, max_length=16)  # restore: the rating LGN records


class AdminAiPrompt(BaseModel):
    name: str
    version: int
    body: str
    note: Optional[str] = None
    active: bool = False
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class AdminAiPromptSave(BaseModel):
    body: str = Field(min_length=1, max_length=60000)
    note: Optional[str] = Field(None, max_length=500)


class AdminMonthlyCap(BaseModel):
    # New films a month visitors may start a guide for. None: the server's FILM_AI_MONTHLY_CAP.
    monthly_cap: Optional[int] = None


class AdminModelPick(BaseModel):
    """One pipeline slot's model and effort. Empty means the server's default."""
    model: Optional[str] = Field(None, max_length=100)
    effort: Optional[Literal["low", "medium", "high", "xhigh", "max"]] = None


class AdminModelPicks(BaseModel):
    # research, writing, review, heavy_writing, heavy_review; a slot left out goes back to its default.
    slots: Dict[str, AdminModelPick] = {}


class AdminDryRun(BaseModel):
    tmdb_id: int = Field(..., gt=0)
    # Laid over the saved picks for this run only, so a model can be tried without changing what visitors get.
    slots: Dict[str, AdminModelPick] = {}


class AdminAiRun(BaseModel):
    id: int
    tmdb_id: Optional[int] = None
    title: Optional[str] = None
    triggered_by: str
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    outcome: Optional[str] = None
    tokens_in: int = 0
    tokens_out: int = 0
    searches: int = 0
    cost_usd: Optional[float] = None
    error: Optional[str] = None
    steps: Optional[list] = None

    model_config = ConfigDict(from_attributes=True)
