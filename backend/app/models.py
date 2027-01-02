from datetime import datetime
from sqlalchemy import JSON, Boolean, Column, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint, and_, or_
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import deferred, relationship

from app.database import Base

class Capsule(Base):
    """A monthly capsule.

    Publication model -- MANY capsules may be published at the same time. The
    public site lists every published capsule as a tab and treats the one with
    the greatest ``month`` (``YYYY-MM``, so lexical order is chronological) as
    the current one. There is no "exactly one live capsule" rule, and
    publishing a capsule never demotes its siblings.

    ``is_active`` therefore means **published**, not "the single live capsule".
    The column keeps its historical name to avoid a rename migration.

    Publication is DERIVED at read time -- no cron job, no background worker.
    See :attr:`is_published`.
    """

    __tablename__ = "capsules"

    id = Column(Integer, primary_key=True, index=True)
    month = Column(String, unique=True, index=True, nullable=False) # e.g. "2026-07"
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    # PUBLISHED flag. True => public right now. Many rows may have it set at
    # once; see the class docstring.
    is_active = Column(Boolean, default=True)
    # Scheduled go-live time, stored as NAIVE UTC to match created_at. NULL
    # means "never scheduled". Once it is in the past the capsule counts as
    # published even though is_active stays False -- nothing ever writes the
    # flag for it.
    publish_at = Column(DateTime, nullable=True)
    pre_watch_prompt = Column(String, nullable=True)
    pre_watch_supporting_text = Column(Text, nullable=True)
    # The story's Beyond the Screen link: the filmmaker's interview in LGN's
    # YouTube series (the "Beyond the Screen" button on Watch). The column keeps
    # its earlier name.
    spark_url = Column(Text, nullable=True)
    # Behind-the-scenes page (migrations/20261028130000_bts_page.sql). Credits
    # are one "Role: Name, Name" per line; a blank line starts a new group.
    bts_copyright = Column(Text, nullable=True)
    bts_credits = Column(Text, nullable=True)
    # Behind the film's three sections (migrations/20261129120000_bts_film_sections.sql):
    # the filmmaker, why the film exists, and how it was made.
    bts_filmmaker = Column(Text, nullable=True)
    bts_intention = Column(Text, nullable=True)
    bts_process = Column(Text, nullable=True)
    # Which version the story's own Reflect and Practice are (ai / lgn /
    # filmmaker; migrations/20261128130000_guide_versions.sql). Universal, the
    # site-wide version in guide_texts, is always offered beside them.
    reflect_tier = Column(String(16), nullable=False, default="filmmaker")
    practice_tier = Column(String(16), nullable=False, default="filmmaker")
    # The story's film on TMDB, if it is there: its Go Beyond page and search result are this
    # story (migrations/20261229120000_stories_and_films.sql).
    tmdb_id = Column(Integer, nullable=True, unique=True)
    # The story's own guide is off: the page shows the Universal guide only.
    guide_off = Column(Boolean, nullable=False, default=False)
    # A note of care at the top of the page: LGN's words, or the standard ones when empty.
    care_note_shown = Column(Boolean, nullable=False, default=False)
    care_note = Column(Text, nullable=True)
    # The card for this story on the home page before it goes live (with the
    # 'teaser' photo; migrations/20261208120000_story_poster_and_teaser.sql).
    teaser_title = Column(Text, nullable=True)
    teaser_text = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    @hybrid_property
    def is_published(self) -> bool:
        """The single definition of "is this capsule public?".

            published == is_active OR (publish_at IS NOT NULL AND publish_at <= utcnow())

        Evaluated in Python here and compiled to SQL by the ``.expression``
        below, so the row filter and the per-object answer cannot drift apart.
        """
        if self.is_active:
            return True
        return self.publish_at is not None and self.publish_at <= datetime.utcnow()

    @is_published.expression
    def is_published(cls):
        # utcnow() is captured when the query is built, i.e. once per request.
        return or_(
            cls.is_active.is_(True),
            and_(cls.publish_at.isnot(None), cls.publish_at <= datetime.utcnow()),
        )

    # Relationships
    film = relationship("Film", back_populates="capsule", uselist=False, cascade="all, delete-orphan")
    reflections = relationship("Reflection", back_populates="capsule", cascade="all, delete-orphan", order_by="Reflection.id")
    practices = relationship("Practice", back_populates="capsule", cascade="all, delete-orphan", order_by="Practice.id")
    photos = relationship(
        "CapsulePhoto", back_populates="capsule", cascade="all, delete-orphan",
        order_by="(CapsulePhoto.position, CapsulePhoto.id)",
    )

    def _photo_refs(self, kind):
        return [
            {"id": p.id, "url": f"/api/capsule-photos/{p.id}", "caption": p.caption, "position": p.position,
             "crop": {"x": p.crop_x, "y": p.crop_y, "zoom": p.crop_zoom}}
            for p in self.photos
            if p.kind == kind
        ]

    @property
    def bts_photos(self):
        """The behind-the-scenes gallery by reference, for CapsuleDetail. The
        image bytes are deferred on the rows, so this never loads them."""
        return self._photo_refs("bts")

    @property
    def bts_hero(self):
        """The large picture at the top of the behind-the-scenes page."""
        return next(iter(self._photo_refs("hero")), None)

    @property
    def bts_logo(self):
        """The distributor / production company logo on that page."""
        return next(iter(self._photo_refs("logo")), None)

    @property
    def poster(self):
        """The picture on the home page's card, in place of the video's frame."""
        return next(iter(self._photo_refs("poster")), None)

    @property
    def still(self):
        """The picture on the Watch tab's player, in place of the video's frame."""
        return next(iter(self._photo_refs("still")), None)

    @property
    def teaser_image(self):
        """The picture on the home page's card before the story goes live."""
        return next(iter(self._photo_refs("teaser")), None)

class Film(Base):
    __tablename__ = "films"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id"), unique=True, nullable=False)
    title = Column(String, nullable=False)
    director = Column(String, nullable=False)
    duration = Column(String, nullable=True)
    # The year it came out, shown on the film page (V3 frames: "2012").
    release_year = Column(String, nullable=True)
    # Legacy / `file` provider playback URL. Nullable: a Vimeo-hosted film is
    # fully described by video_provider + video_id + video_hash.
    video_url = Column(String, nullable=True)
    # Provider-tagged video source. video_provider is one of
    # "vimeo" | "mux" | "youtube" | "file"; NULL means "infer from video_url".
    video_provider = Column(String, nullable=True)
    video_id = Column(String, nullable=True)
    video_hash = Column(String, nullable=True)  # Vimeo private/unlisted `h=` param
    video_aspect_ratio = Column(String, nullable=True)  # e.g. "16 / 9"
    video_duration_seconds = Column(Integer, nullable=True)
    captions_url = Column(String, nullable=True)  # future WebVTT track
    thumbnail_url = Column(String, nullable=True)
    description = Column(Text, nullable=True)
    theme = Column(String, nullable=True)
    # films.bts_text and films.screenplay_text were dropped in
    # 20261028140000 (the text moved to bts_sections in 20261028130000).

    capsule = relationship("Capsule", back_populates="film")

class Reflection(Base):
    __tablename__ = "reflections"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id"), nullable=False)
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False) # Supports markdown (e.g. questions)
    author = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    # self / neighbor / world. Several questions may share one; the first is
    # the featured question.
    dimension = Column(String(16), nullable=True)

    capsule = relationship("Capsule", back_populates="reflections")

class Practice(Base):
    __tablename__ = "practices"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id"), nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    steps = Column(Text, nullable=False) # Can be list of steps or markdown
    dimension = Column(String(16), nullable=True)  # self / neighbor / world
    tips = Column(Text, nullable=True)

    capsule = relationship("Capsule", back_populates="practices")

class StoryboardSubmission(Base):
    __tablename__ = "storyboard_submissions"

    id = Column(Integer, primary_key=True, index=True)
    # The story's LGN film, or NULL for a story about another film, named in
    # film_title / film_year (migrations/20261204120000_storyboard_any_film_and_reports.sql).
    capsule_id = Column(Integer, ForeignKey("capsules.id"), nullable=True)
    film_title = Column(Text, nullable=True)
    film_year = Column(String(10), nullable=True)
    # The film's TMDB id, when it isn't LGN's: that film's page shows the story.
    tmdb_id = Column(Integer, nullable=True, index=True)
    content = Column(Text, nullable=True) # reflection, story, or link
    media_url = Column(String, nullable=True)
    author_name = Column(String, nullable=True)
    # migrations/20261213120000_storyboard_last_name.sql: only seen by LGN
    # (the admin, and Givebutter for the monthly email); never public.
    author_last_name = Column(String(60), nullable=True)
    author_location = Column(String, nullable=True)
    author_age = Column(String, nullable=True)
    is_anonymous = Column(Boolean, default=False)
    is_approved = Column(Boolean, default=False) # Requires review before public collage
    # The visitor's explicit yes to publication. Separate from is_approved on
    # purpose: consent is theirs, approval is LGN's, and the public storyboard
    # needs both. See migrations/20260928120000_storyboard_consent.sql.
    consent_to_share = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    # NULL until an admin approves or declines it -- what tells "pending" from
    # "declined" (both have is_approved False). See `review_status`.
    reviewed_at = Column(DateTime, nullable=True)
    # The author's optional photo: a ~20 KB JPEG the browser already shrank.
    # Deferred, so loading a submission never pulls the image unless asked;
    # it is served only from the photo endpoints.
    photo = deferred(Column(LargeBinary, nullable=True))
    # Secret handed back to the author on submit, for checking on their own
    # submission without an account. Never returned by any list or admin read.
    owner_token = Column(String(64), nullable=True)
    # migrations/20261006120000_storyboard_review_and_photos.sql
    # Set by the reviewer (self / neighbor / world), and the author's optional
    # email for questions about edits -- never public.
    dimension = Column(String(16), nullable=True)
    author_email = Column(String(254), nullable=True)
    # migrations/20261118160000_storyboard_tags.sql
    # The author's optional engagement tag (watch / reflect / practice), and
    # any other films they tagged: a JSON list of {"title", "year",
    # "capsule_id"} -- typed titles have no capsule_id until reviewed.
    engagement = Column(String(16), nullable=True)
    extra_films = Column(Text, nullable=True)

    @property
    def review_status(self) -> str:
        if self.is_approved:
            return "approved"
        return "pending" if self.reviewed_at is None else "declined"


class CapsulePhoto(Base):
    """A story's behind-the-scenes photo. The admin's browser shrinks it before
    upload, so the image lives in the row (deferred: list reads never load it)
    and is served from its own endpoint."""
    __tablename__ = "capsule_photos"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(16), nullable=False, default="bts")
    position = Column(Integer, nullable=False, default=0)
    image = deferred(Column(LargeBinary, nullable=False))
    caption = Column(Text, nullable=True)
    # Where it sits in its frame on the page (see schemas.PhotoCrop).
    crop_x = Column(Float, nullable=False, default=0.5, server_default="0.5")
    crop_y = Column(Float, nullable=False, default=0.5, server_default="0.5")
    crop_zoom = Column(Float, nullable=False, default=1.0, server_default="1")
    created_at = Column(DateTime, default=datetime.utcnow)

    capsule = relationship("Capsule", back_populates="photos")


class AboutSection(Base):
    """One section of an About page: a heading and its paragraphs, edited in
    the admin's About pages. `page` is one of AboutPage (schemas.py); on
    FAQs the heading is the question and the body its answer."""
    __tablename__ = "about_sections"

    id = Column(Integer, primary_key=True, index=True)
    page = Column(String, nullable=False)
    heading = Column(Text, nullable=True)
    body = Column(Text, nullable=True)
    position = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)


class Person(Base):
    """Someone on the About page's People list: the team, the board or the
    advisory council (`category`), with an optional bio and "A film that moved
    them" line."""
    __tablename__ = "people"

    id = Column(Integer, primary_key=True, index=True)
    category = Column(String, nullable=False)
    name = Column(Text, nullable=False)
    role = Column(Text, nullable=True)
    bio = Column(Text, nullable=True)
    film_lead = Column(Text, nullable=True)
    film_title = Column(Text, nullable=True)
    film_year = Column(Text, nullable=True)
    film_why = Column(Text, nullable=True)
    film_url = Column(Text, nullable=True)
    position = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)


class FilmmakerRequest(Base):
    """A request from the For Filmmakers page: someone who worked on a film
    asking to claim its guide (director / writer / producer, with a link to
    their work) or to share how it was made (cast or crew, with a message).
    Reviewed in the admin's Filmmaker requests; nothing changes on the site
    until LGN has confirmed who they are."""
    __tablename__ = "filmmaker_requests"

    id = Column(Integer, primary_key=True, index=True)
    film_title = Column(Text, nullable=False)
    film_year = Column(Text, nullable=True)
    # The published story they picked from the search, when it was one; else the TMDB film.
    capsule_id = Column(Integer, ForeignKey("capsules.id", ondelete="SET NULL"), nullable=True)
    tmdb_id = Column(Integer, nullable=True)
    role = Column(String, nullable=False)
    name = Column(Text, nullable=False)
    email = Column(Text, nullable=False)
    work_link = Column(Text, nullable=True)
    message = Column(Text, nullable=True)
    # new -> replied -> closed
    status = Column(String, nullable=False, default="new")
    admin_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class StoryboardReport(Base):
    """"Report this story" on a public Storyboard story: why (reasons) and an
    optional note. Reviewed in the admin's Feedback and requests > Story
    reports, where the story itself can be hidden."""
    __tablename__ = "storyboard_reports"

    id = Column(Integer, primary_key=True, index=True)
    submission_id = Column(Integer, ForeignKey("storyboard_submissions.id", ondelete="CASCADE"), nullable=False)
    # Comma-separated: spam, offensive, private, other.
    reasons = Column(Text, nullable=True)
    note = Column(Text, nullable=True)
    # new -> reviewed -> resolved
    status = Column(String(16), nullable=False, default="new")
    admin_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class QuestionFeedback(Base):
    """"Improve this question" on a story's Reflect or Practice: what a visitor
    found wrong with one question (reasons) and, optionally, a better one and a
    name to credit. Reviewed in the admin's Site pages > Question feedback.
    The question is kept as it read then, since the guide can change."""
    __tablename__ = "question_feedback"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id", ondelete="SET NULL"), nullable=True)
    # Set instead of capsule_id for a film that is not one of our stories (Beyond the Screen).
    tmdb_id = Column(Integer, nullable=True)
    film_title = Column(Text, nullable=True)
    section = Column(String(16), nullable=False)    # reflect / practice
    dimension = Column(String(16), nullable=False)  # self / neighbor / world
    version = Column(String(16), nullable=False)    # universal / ai / lgn / filmmaker
    question = Column(Text, nullable=False)
    # Comma-separated: generic, confusing, insensitive, spoilers, inaccurate.
    reasons = Column(Text, nullable=True)
    suggestion = Column(Text, nullable=True)
    credit_name = Column(Text, nullable=True)
    # new -> reviewed -> resolved
    status = Column(String(16), nullable=False, default="new")
    admin_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class SectionFeedback(Base):
    """"Improve this section" on a story's Behind the film page: something to
    add to or correct in one section (Filmmaker, Intention or Process), where
    the visitor learned it, and an email to follow up (required since
    2026-12; older notes may have none). Reviewed with question feedback in the admin's Site
    pages > Feedback."""
    __tablename__ = "section_feedback"

    id = Column(Integer, primary_key=True, index=True)
    capsule_id = Column(Integer, ForeignKey("capsules.id", ondelete="SET NULL"), nullable=True)
    # Any other film (Beyond the Screen), by its TMDB id; capsule_id is then empty.
    tmdb_id = Column(Integer, nullable=True)
    film_title = Column(Text, nullable=True)
    section = Column(String(16), nullable=False)  # filmmaker / intention / process
    message = Column(Text, nullable=False)
    # Where the visitor learned it (optional).
    source = Column(Text, nullable=True)
    email = Column(Text, nullable=True)
    # new -> reviewed -> resolved
    status = Column(String(16), nullable=False, default="new")
    admin_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class WitnessEntry(Base):
    """One quote on "A witness through time": its era (one of the page's eight,
    see WITNESS_ERAS in schemas.py), when it was recorded, its source, the
    quote and its tag ("Life > Money"), in `position` order within the era.
    Edited in the admin's Site pages > A witness through time."""
    __tablename__ = "witness_entries"

    id = Column(Integer, primary_key=True, index=True)
    era = Column(String(64), nullable=False)
    recorded = Column(Text, nullable=True)
    source = Column(Text, nullable=False)
    quote = Column(Text, nullable=False)
    tag = Column(Text, nullable=True)
    position = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)


class GuideText(Base):
    """The Universal guide and the text every story's Reflect and Practice
    share, edited in the admin's Site pages > Universal guide. One row per key
    in schemas.GUIDE_TEXT_KEYS."""
    __tablename__ = "guide_texts"

    key = Column(String(32), primary_key=True)
    value = Column(Text, nullable=False, default="")
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class AboutPublished(Base):
    """What the public About pages show: a snapshot of `about_sections` and
    `people` (schemas.AboutContent as JSON), taken when an admin presses
    Publish. Edits change those tables only -- the working copy the admin
    previews -- until the next publish. One row (id 1)."""
    __tablename__ = "about_published"

    id = Column(Integer, primary_key=True)
    content = Column(Text, nullable=False)
    published_at = Column(DateTime, nullable=False, default=datetime.utcnow)


# ---------------------------------------------------------------------------
# Beyond the Screen: any film, not just the monthly capsule.
#
# POC: no SQL migration yet. These tables are created by the dev bootstrap's
# create_all (ENV=development, DB_BOOTSTRAP=true). No TMDB data is stored here --
# only LGN's own settings and writing, keyed by the film's TMDB id.
# ---------------------------------------------------------------------------

class ExternalFilm(Base):
    """LGN's settings for one outside film, keyed by its TMDB id. Created on
    the film's first page view, or when LGN adds it in admin."""
    __tablename__ = "external_films"

    id = Column(Integer, primary_key=True, index=True)
    tmdb_id = Column(Integer, unique=True, nullable=False, index=True)
    # TMDB's title and year, so the admin's lists need no TMDB call per film. Refreshed as the film is
    # visited and listed (title_checked_at), never kept longer than TMDB's terms allow.
    title = Column(Text, nullable=True)
    year = Column(Integer, nullable=True)
    title_checked_at = Column(DateTime, nullable=True)
    # The film's own guide is off: Universal only, and no AI-started guide is generated.
    guide_off = Column(Boolean, nullable=False, default=False)
    # The note of care at the top of the page: True / False, or None for automatic (a heavy film).
    # The wording is LGN's (care_note) or the standard note.
    care_note_shown = Column(Boolean, nullable=True)
    care_note = Column(Text, nullable=True)
    # LGN-written only: TMDB's overview can spoil the film.
    logline = Column(Text, nullable=True)
    # Beyond the Screen: the filmmaker's interview (a link to LGN's YouTube series), added by LGN.
    # None: the Watch tab doesn't offer the section.
    interview_url = Column(Text, nullable=True)
    # Behind the film, written by LGN. Empty: TMDB's director, and "in progress".
    bts_filmmaker = Column(Text, nullable=True)
    bts_intention = Column(Text, nullable=True)
    bts_process = Column(Text, nullable=True)
    # Which version the film's own Reflect and Practice are (ai / lgn / filmmaker), as a story's
    # (capsules.reflect_tier). The pipeline's guide starts as ai; LGN moves it up as it edits.
    reflect_tier = Column(String(16), nullable=False, default="ai")
    practice_tier = Column(String(16), nullable=False, default="ai")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    prompts = relationship("FilmPrompt", back_populates="film", cascade="all, delete-orphan")


class FilmPrompt(Base):
    """The film's own guide, as a story's: its questions (kind=reflect) and practices (kind=practice),
    by circle. A published AI-started guide is copied in here, and LGN edits it from there. (Universal
    is the site-wide guide.) Fields mirror Reflection / Practice so the display components are shared."""
    __tablename__ = "film_prompts"

    id = Column(Integer, primary_key=True, index=True)
    external_film_id = Column(Integer, ForeignKey("external_films.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(16), nullable=False)        # reflect | practice
    dimension = Column(String(16), nullable=False)   # self | neighbor | world
    position = Column(Integer, nullable=False, default=0)
    title = Column(Text, nullable=True)
    content = Column(Text, nullable=True)            # reflect: the question
    steps = Column(Text, nullable=True)              # practice: one step per line
    tips = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    film = relationship("ExternalFilm", back_populates="prompts")


class FilmFeedback(Base):
    """What a visitor tells LGN about a film: "Report a problem" on its page, or "Can't find it?" in
    the search. (A better question goes through "Improve this", to question_feedback.) Never sent to
    the AI and never shown publicly."""
    __tablename__ = "film_feedback"

    id = Column(Integer, primary_key=True, index=True)
    external_film_id = Column(Integer, ForeignKey("external_films.id", ondelete="SET NULL"), nullable=True)
    tmdb_id = Column(Integer, nullable=True)
    film_title = Column(String, nullable=True)       # as shown, or as typed for not_found
    type = Column(String(16), nullable=False)        # something_off | not_found
    message = Column(Text, nullable=True)
    film_year_typed = Column(String(16), nullable=True)
    email = Column(String(254), nullable=True)
    status = Column(String(16), nullable=False, default="new")  # new | reviewed | resolved
    created_at = Column(DateTime, default=datetime.utcnow)


class AdminLoginAttempt(Base):
    """A recent try at the admin password (app/login_limit.py). `address` is a
    keyed hash, and rows go after 15 minutes.
    See migrations/20270102120000_admin_login_attempts.sql."""
    __tablename__ = "admin_login_attempts"

    id = Column(Integer, primary_key=True)
    address = Column(String(64), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class SiteSetting(Base):
    """A site-wide switch LGN can flip in the admin (feature flags). One row per
    key; no row means "use the server's default". Lives in the database, so each
    environment's own database holds its own value."""
    __tablename__ = "site_settings"

    key = Column(String(64), primary_key=True)
    value = Column(Text, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# ---------------------------------------------------------------------------
# The AI-started guide pipeline ("LGN Library: AI-Started Guide Pipeline", Nov 2026).
# Research -> writing -> review, each step saved before the next begins, so a
# timeout resumes instead of starting over. See app/film_pipeline.py.
# ---------------------------------------------------------------------------

class FilmGuide(Base):
    """Where the pipeline is for one outside film, what each step produced, and
    what LGN decided about it. One row per external film."""
    __tablename__ = "film_guides"

    id = Column(Integer, primary_key=True, index=True)
    external_film_id = Column(
        Integer, ForeignKey("external_films.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    # none | generating | published | universal_only | held | confirmed_harmful | excluded |
    # failed (a technical failure the job retries; not one of the doc's states, which has none for errors)
    status = Column(String(24), nullable=False, default="none")
    # What the job runs next: research | writing | review | rewrite | review2 | done
    stage = Column(String(12), nullable=False, default="research")
    # One job per film at a time: whoever holds the lease runs; it lapses if they die.
    lease_until = Column(DateTime, nullable=True)
    attempted_at = Column(DateTime, nullable=True)
    failures = Column(Integer, nullable=False, default=0)   # consecutive technical failures at this stage
    run_id = Column(Integer, nullable=True)                 # the open row in film_ai_runs
    brief = Column(JSON, nullable=True)                     # step 1 (internal; nobody sees it)
    guide = Column(JSON, nullable=True)                     # step 2; LGN can edit the text
    review = Column(JSON, nullable=True)                    # step 3
    prompt_versions = Column(JSON, nullable=True)           # {"research": 1, "writing": 1, "review": 1}
    tags = Column(JSON, nullable=True)                      # LGN's tags (format, family, contested, ...): searchable, never shown
    # Why the film is where it is: harmful_by_design (held), beyond_r / rating / lgn (excluded),
    # insufficient_research / failed_review / technical_failure (universal_only)
    held_reason = Column(String(40), nullable=True)
    # LGN's decisions. Each lets the pipeline carry on past a flag it would otherwise stop on.
    lgn_cleared = Column(JSON, nullable=True)               # ["harmful_by_design", "beyond_r"]
    guide_edited_at = Column(DateTime, nullable=True)       # LGN edited the AI-started text: never thrown away
    rating_override = Column(String(16), nullable=True)     # set when LGN restores an excluded film
    stand_taking_note = Column(Text, nullable=True)
    watch_note = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class FilmAiRun(Base):
    """One generation's log: when it ran, the model used for each step, each step's
    input and output, any draft that failed review with the review's reasons, token
    usage and cost per step, and any errors. Only saves what each call already
    returned (no extra AI calls). The pages the research read are NOT stored: the
    sources list in the brief is enough."""
    __tablename__ = "film_ai_runs"

    id = Column(Integer, primary_key=True, index=True)
    external_film_id = Column(Integer, ForeignKey("external_films.id", ondelete="SET NULL"), nullable=True, index=True)
    tmdb_id = Column(Integer, nullable=True, index=True)
    triggered_by = Column(String(16), nullable=False, default="visit")   # visit | restore | clear | cli | admin
    started_at = Column(DateTime, default=datetime.utcnow, index=True)
    finished_at = Column(DateTime, nullable=True)
    outcome = Column(String(24), nullable=True)             # the status the run ended on
    steps = Column(JSON, nullable=True)                     # [{step, model, ms, input, output, usage, cost_usd, error}]
    tokens_in = Column(Integer, nullable=False, default=0)
    tokens_out = Column(Integer, nullable=False, default=0)
    searches = Column(Integer, nullable=False, default=0)
    cost_usd = Column(Float, nullable=True)                 # None when nothing reported a cost
    error = Column(Text, nullable=True)


class FilmAiPrompt(Base):
    """One version of one of the three prompts (research, writing, review). The
    prompts are an editable setting, not code, so LGN can refine the wording
    without a deploy. Versions are never changed or deleted; `active` is the one
    new generations use. Each guide records the versions that made it."""
    __tablename__ = "film_ai_prompts"
    __table_args__ = (UniqueConstraint("name", "version", name="uq_film_ai_prompts_name_version"),)

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(16), nullable=False, index=True)   # research | writing | review
    version = Column(Integer, nullable=False)
    body = Column(Text, nullable=False)
    note = Column(Text, nullable=True)                      # what changed, in the editor's words
    active = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)
