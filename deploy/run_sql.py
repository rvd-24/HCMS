"""Runs a SQL script on the app's own database (PRESCRIPT_DATABASE_URL, else the one in .env).

    uv run python deploy/run_sql.py deploy/sql/<file>.sql

Use this, not the Supabase SQL editor: the editor only works on the database named
"postgres", and the app's tables are in one named "hcms".
"""
import os
import sys
from pathlib import Path

import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    script = Path(sys.argv[1])
    sql = script.read_text(encoding="utf-8")
    url = os.environ.get("PRESCRIPT_DATABASE_URL") or dotenv_values(ROOT / ".env").get("PRESCRIPT_DATABASE_URL")
    if not url:
        sys.exit("PRESCRIPT_DATABASE_URL is not set")
    if not url.startswith("postgres"):
        sys.exit("This is for Postgres only")
    url = "postgresql://" + url.split("://", 1)[1]

    with psycopg.connect(url, autocommit=True, connect_timeout=20) as db:
        print(f"Database: {db.info.dbname} on {db.info.host}\nScript:   {script}")
        if input("Run it? (y/N) ").strip().lower() != "y":
            sys.exit("Cancelled, nothing was changed.")
        # Give up instead of holding up the live app if a table is busy.
        db.execute("set lock_timeout = '10s'")
        try:
            result = db.execute(sql)
        except psycopg.Error as error:
            sys.exit(f"Failed, nothing was changed: {error}")
        while result.nextset():
            pass
        print("Done.")
        if result.description:
            names = [column.name for column in result.description]
            for row in result.fetchall():
                print("  " + ", ".join(f"{name}: {value}" for name, value in zip(names, row)))


if __name__ == "__main__":
    main()
