#!/usr/bin/env python
"""`migrate.py status / up --neon <branch>`, over HTTPS.

For environments that can reach Neon's HTTPS API but not Postgres on port 5432
(Claude Code cloud sessions). Same files, same `schema_migrations` table, same
order: each pending file's statements and its `schema_migrations` row go in one
transaction (a Neon SQL-over-HTTP batch), stopping at the first failure.

    uv run python neon_migrate.py status --branch preview/ui-v3
    uv run python neon_migrate.py up --branch preview/ui-v3
    uv run python neon_migrate.py up --branch main --production     # PRODUCTION

Production (the default, protected or `main` branch) needs --production as well,
and only on Justin's say-so (CLAUDE.md). `up` lists what it will apply first.

Auth and network as pull_neon.py: NEON_API_KEY, or the cloud environment's
network secret for console.neon.tech. The connection string is fetched at run
time and never written or printed.

Files are split into statements here (Neon's batch takes one statement per
query): semicolons inside '...', E'...', "..." and comments don't count, and a
file with dollar-quoted bodies is refused rather than guessed at.
"""

import argparse
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pull_neon

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
DOLLAR_TAG = re.compile(r"\$[A-Za-z_]*\$")


def split_statements(sql: str) -> list[str]:
    out, buf, i, n = [], [], 0, len(sql)
    while i < n:
        c = sql[i]
        if sql.startswith("--", i):
            j = sql.find("\n", i)
            i = n if j < 0 else j
            continue
        if sql.startswith("/*", i):
            j = sql.find("*/", i + 2)
            if j < 0:
                raise ValueError("unclosed /* comment")
            i = j + 2
            continue
        if c == "$" and DOLLAR_TAG.match(sql, i):
            raise ValueError("dollar-quoted body: apply this file another way")
        if c == "'":
            # E'...' takes backslash escapes; '' is a quote in either kind.
            escapes = i > 0 and sql[i - 1] in "eE" and (i < 2 or not (sql[i - 2].isalnum() or sql[i - 2] == "_"))
            j = i + 1
            while True:
                if j >= n:
                    raise ValueError("unclosed string")
                if escapes and sql[j] == "\\":
                    j += 2
                    continue
                if sql[j] == "'":
                    if j + 1 < n and sql[j + 1] == "'":
                        j += 2
                        continue
                    break
                j += 1
            buf.append(sql[i:j + 1])
            i = j + 1
            continue
        if c == '"':
            j = sql.index('"', i + 1)
            buf.append(sql[i:j + 1])
            i = j + 1
            continue
        if c == ";":
            stmt = "".join(buf).strip()
            if stmt:
                out.append(stmt)
            buf = []
            i += 1
            continue
        buf.append(c)
        i += 1
    stmt = "".join(buf).strip()
    if stmt:
        out.append(stmt)
    return out


def branch_uri(project: str, name: str, production: bool) -> str:
    branches = pull_neon.api(f"/projects/{project}/branches")["branches"]
    match = [b for b in branches if b["name"] == name]
    if not match:
        sys.exit(f"No Neon branch named {name!r}. Have: {', '.join(b['name'] for b in branches)}")
    branch = match[0]
    if (branch.get("default") or branch.get("protected") or name == "main") and not production:
        sys.exit(f"{name!r} is PRODUCTION. Add --production, and only when Justin has asked.")
    qs = urllib.parse.urlencode({"branch_id": branch["id"], "database_name": pull_neon.DATABASE,
                                 "role_name": pull_neon.ROLE, "pooled": "true"})
    return pull_neon.api(f"/projects/{project}/connection_uri?{qs}")["uri"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("command", choices=["status", "up"])
    ap.add_argument("--branch", required=True)
    ap.add_argument("--project", default=pull_neon.DEFAULT_PROJECT)
    ap.add_argument("--production", action="store_true")
    args = ap.parse_args()

    uri = branch_uri(args.project, args.branch, args.production)
    host = uri.split("@", 1)[1].split("/", 1)[0]

    def post(body, batch=False):
        headers = {"Neon-Connection-String": uri, "Content-Type": "application/json"}
        if batch:
            headers.update({"Neon-Batch-Isolation-Level": "ReadCommitted", "Neon-Batch-Read-Only": "false"})
        req = urllib.request.Request(f"https://{host}/sql", data=json.dumps(body).encode(), headers=headers)
        try:
            return json.load(urllib.request.urlopen(req, timeout=180))
        except urllib.error.HTTPError as e:
            sys.exit(f"Neon said HTTP {e.code}: {e.read().decode()[:600]}")

    applied = {r["version"] for r in post({"query": "select version from schema_migrations", "params": []})["rows"]}
    files = sorted(p.name for p in MIGRATIONS_DIR.glob("*.sql"))
    pending = [f for f in files if f not in applied]
    print(f"{args.branch}: {len(applied)} applied, {len(pending)} pending")
    for name in pending:
        print(f"  pending  {name}")
    if args.command == "status" or not pending:
        return

    for name in pending:
        statements = split_statements((MIGRATIONS_DIR / name).read_text(encoding="utf-8"))
        queries = [{"query": s, "params": []} for s in statements]
        queries.append({"query": "INSERT INTO schema_migrations (version) VALUES ($1)", "params": [name]})
        post({"queries": queries}, batch=True)
        print(f"  applied  {name}  ({len(statements)} statements)")
    print("done")


if __name__ == "__main__":
    main()
