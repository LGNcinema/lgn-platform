from typing import Optional

from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    # Default to local SQLite for easy local development without Docker running.
    # In docker-compose, this is overridden to use PostgreSQL.
    DATABASE_URL: str = "sqlite:///./lgn_platform.db"
    ENV: str = "development"

    # Whether startup creates tables from the models and seeds a sample capsule.
    #
    # On by default: it is what makes a fresh SQLite file or a just-created
    # docker-compose database usable with no extra step, and it is already
    # confined to ENV=development and off on Vercel (app/main.py).
    #
    # Turn it OFF to drive the local schema from the SQL migrations instead
    # (`migrate.py up`), which is what actually runs against the deployed
    # database. The two cannot both run: create_all() builds the tables from
    # app/models.py, and migration 20260720165715 is not idempotent -- plain
    # ALTER TABLE ADD COLUMN -- so it fails against a database the models have
    # already built.
    DB_BOOTSTRAP: bool = True

    # Browser origins allowed to call this API.
    #
    # On Vercel the site and the API are one deployment behind one domain --
    # `/api/*` is rewritten to this service -- so the browser makes same-origin
    # requests and CORS never comes into it. These defaults exist for local
    # development, where Vite (5173) and uvicorn (8000) are genuinely different
    # origins, and as the escape hatch if the API is ever fronted separately.
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # --- Admin portal ------------------------------------------------------
    # A single shared password, held server-side in .env, gates the internal
    # content editor. Deliberately not tied to a database vendor's auth
    # product -- the platform has already outlived one (Supabase) -- and
    # staff-only editing does not yet warrant per-user accounts.
    #
    # SECURITY: an empty ADMIN_PASSWORD means the admin portal is NOT
    # CONFIGURED, and every admin endpoint answers 503. It must never be read
    # as "no auth required" -- see app/auth.py.
    ADMIN_PASSWORD: str = ""
    # Optional, independent token-signing secret. When empty, the signing
    # secret is derived deterministically from ADMIN_PASSWORD (app/auth.py).
    ADMIN_SECRET: str = ""
    # How long an issued admin token stays valid.
    ADMIN_TOKEN_TTL_HOURS: int = 12

    # --- Pre-launch gate (app/site_gate.py) ---------------------------------
    # One shared password for the whole public site until the public launch
    # (site_gate.PUBLIC_LAUNCH), when it opens by itself. Empty: no gate.
    SITE_PASSWORD: str = ""

    # --- Givebutter (app/givebutter.py) -------------------------------------
    # For the footer's newsletter form and the Storyboard form's monthly-email
    # box. Empty: the newsletter form says it couldn't sign them up, and the
    # box does nothing.
    GIVEBUTTER_API_KEY: str = ""

    # --- Vercel's cache (app/edge_cache.py) ---------------------------------
    # An access token for this project only: an admin's save clears the edge's
    # copy of the content. Empty: the site catches up in about a minute.
    VERCEL_PURGE_TOKEN: str = ""
    VERCEL_TEAM_SLUG: str = "lgn4"

    # --- Geme ---------------------------------------------------------------
    # Geme, the Practice "Take It Inward" chat companion. Without an API key the
    # /api/geme endpoints report themselves as unavailable and the frontend
    # hides the entry point -- the rest of the platform runs unaffected.
    ANTHROPIC_API_KEY: str = ""
    GEME_MODEL: str = "claude-opus-5"
    GEME_MAX_TOKENS: int = 1024
    GEME_EFFORT: str = "low"

    # Live prompt tuning (Practice -> Geme -> the "Geme Tuning" dev panel). Lets a
    # client read the persona and send its own persona/parameters for a single
    # conversation, so the wording can be iterated on without a redeploy.
    #
    # Defaults OFF and must be switched on deliberately -- with it on, whoever can
    # reach the API can replace Geme's system prompt and spend tokens against this
    # server's key. docker-compose enables it for local development only.
    GEME_DEBUG: bool = False

    # --- Beyond the Screen (any film) ---------------------------------------
    # TMDB supplies search, details and posters. With no key, a development
    # server answers from a small built-in sample so the feature can be tried
    # locally; anywhere else the film endpoints answer 503.
    #
    # TMDB's terms need its written approval to use its data with AI; LGN has it,
    # for every use here.
    TMDB_API_KEY: str = ""
    # TMDB's "API Read Access Token" (the long one). Either credential works; if
    # both are set the token is used.
    TMDB_READ_ACCESS_TOKEN: str = ""
    # The feature's on/off switch FOR VISITORS: search, film pages and their
    # endpoints. This is only the DEFAULT -- the admin portal's switch (stored in
    # the database) overrides it. Off unless set, so a forgotten variable fails
    # closed. Set true on a staging server to have it on there while production
    # stays off.
    BEYOND_THE_SCREEN_ENABLED: bool = False
    # AI-written questions per film -- the kill switch. Unset means ON in
    # development (it writes clearly-marked [Sample] questions and calls no model,
    # so the whole flow, including the AI toggle, can be tried) and OFF everywhere
    # else. Set it explicitly to override either way.
    FILM_AI_ENABLED: Optional[bool] = None
    # New guides visitors may start in a month, failures included. It is handed out a share each
    # day with unused days rolling over, and starts again on the 1st (film_pipeline.cap_reached);
    # past it, new films stay on Universal until the next day's share. Stops a bot or a surge from
    # running up a bill, and keeps the month inside the credits. 0 starts none.
    FILM_AI_MONTHLY_CAP: int = 1500
    # Empty = use GEME_MODEL.
    FILM_AI_MODEL: str = ""

    # --- the AI-started guide pipeline (research -> writing -> review) ---
    # Models are Claude, through Anthropic's SDK with the same ANTHROPIC_API_KEY Geme uses.
    # With no key, development answers with clearly-marked sample guides.
    # Which model runs each step ("claude-haiku-5-5"; the command-line tool's `models` lists them).
    # Empty falls back to FILM_AI_MODEL, then GEME_MODEL. Review can be a cheaper model.
    FILM_AI_RESEARCH_MODEL: str = ""
    FILM_AI_WRITING_MODEL: str = ""
    FILM_AI_REVIEW_MODEL: str = ""
    # Writing and review on a heavy film (weight significant or heavy, tagged horror, or arguing one side), where
    # a stronger model catches what a small one misses. Empty: the same models as any other film.
    FILM_AI_HEAVY_MODEL: str = ""
    # How many web searches one research turn may run. Each is billed ($0.01) on top of the tokens.
    FILM_AI_MAX_SEARCHES: int = 10
    # Development only, and only when set: the server running on THIS machine signs in with the
    # developer's own `ant auth login` instead of ANTHROPIC_API_KEY, so film pages can be tried end to
    # end with no key. Docker can't see that login, and it does nothing on Vercel.
    FILM_AI_USE_LOGIN: bool = False
    # Who is emailed when a film is held, a guide fails review, the model keeps failing, or a page
    # is reported, and (without the alert) for each "Improve this" suggestion. Comma separated.
    # With no recipient or no RESEND_API_KEY the email is only logged.
    FILM_ALERT_EMAILS: str = ""
    FILM_ALERT_FROM: str = ""
    RESEND_API_KEY: str = ""

    class Config:
        env_file = ".env"

settings = Settings()
