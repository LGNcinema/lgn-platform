-- Limit on admin password guesses (Justin, 2027-01): app/login_limit.py.
--
-- admin_login_attempts  Recent tries at the admin password, by address (a keyed
--                       hash, never the address itself). Rows are deleted once
--                       they are 15 minutes old, or on the right password.
--
-- Additive: run before the deploy that reads it (the admin login needs it).

CREATE TABLE IF NOT EXISTS admin_login_attempts (
    id SERIAL PRIMARY KEY,
    address VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_admin_login_attempts_address ON admin_login_attempts (address);
