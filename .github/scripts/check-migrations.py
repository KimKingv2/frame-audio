#!/usr/bin/env python3
"""Apply FRAME Audio D1 migrations in order using SQLite and verify additive 139 schema."""

from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = [
    "0001_catalog.sql",
    "0002_podcasts.sql",
    "0003_listening.sql",
    "0004_connection_settings.sql",
    "0005_catalog_meta.sql",
    "0006_139_source.sql",
]


def main() -> None:
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys = ON")

    for filename in MIGRATIONS[:4]:
        db.executescript((ROOT / "migrations" / filename).read_text(encoding="utf-8"))

    # Seed existing Music and Podcast catalogues before the metadata migration.
    db.execute(
        "INSERT INTO tracks(id,path,title,data_json,indexed_at) VALUES(?,?,?,?,?)",
        ("track-1", "/Music/track.flac", "Track", "{}", "2026-12-09T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO folders(id,path,name,data_json,indexed_at) VALUES(?,?,?,?,?)",
        ("folder-1", "/Music", "Music", "{}", "2026-12-09T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO podcast_shows(id,folder_path,title,data_json,indexed_at) VALUES(?,?,?,?,?)",
        ("show-1", "/Podcasts/Show", "Show", "{}", "2026-12-09T00:00:00Z"),
    )
    db.execute(
        "INSERT INTO podcast_episodes(id,show_id,path,title,data_json,indexed_at) VALUES(?,?,?,?,?,?)",
        ("episode-1", "show-1", "/Podcasts/Show/episode.mp3", "Episode", "{}", "2026-12-09T00:00:00Z"),
    )

    for filename in MIGRATIONS[4:]:
        db.executescript((ROOT / "migrations" / filename).read_text(encoding="utf-8"))

    expected_tables = {
        "tracks",
        "folders",
        "podcast_shows",
        "podcast_episodes",
        "listening_progress",
        "listening_events",
        "catalog_meta",
        "source_139_credential",
        "source_139_file_refs",
        "source_139_page_cursors",
    }
    actual_tables = {
        row[0]
        for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
    }
    missing = expected_tables - actual_tables
    if missing:
        raise AssertionError(f"Missing migration tables: {sorted(missing)}")

    counts = {
        "tracks": 1,
        "folders": 1,
        "shows": 1,
        "episodes": 1,
    }
    for kind, expected in counts.items():
        row = db.execute(
            "SELECT item_count FROM catalog_meta WHERE kind = ?", (kind,)
        ).fetchone()
        if row is None or row[0] != expected:
            raise AssertionError(f"Unexpected catalog_meta count for {kind}: {row}")

    # A 139 link writes an encrypted envelope, never a plaintext token column.
    db.execute(
        """INSERT INTO source_139_credential
           (id, credential_envelope, display_label, personal_cloud_host, expires_at, status)
           VALUES (1, ?, ?, ?, ?, ?)""",
        ('{"v":1,"alg":"A256GCM","iv":"test","ciphertext":"test"}',
         "139 ****8000", "https://personal.example.139.com",
         1_797_000_000_000, "connected"),
    )
    db.execute(
        """INSERT INTO source_139_file_refs
           (path, parent_path, parent_file_id, file_id, file_type, name)
           VALUES (?, ?, ?, ?, ?, ?)""",
        ("/Music", "/", "/", "folder-id", "folder", "Music"),
    )
    db.execute(
        """INSERT INTO source_139_page_cursors
           (path, folder_file_id, page_number, cursor)
           VALUES (?, ?, ?, ?)""",
        ("/Music", "folder-id", 2, "cursor-2"),
    )

    # The additive 139 migration must not clear or rebuild the existing catalogue.
    for table in ("tracks", "folders", "podcast_shows", "podcast_episodes"):
        actual = db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        if actual != 1:
            raise AssertionError(f"Migration unexpectedly changed {table}: {actual} rows")

    db.execute(
        "INSERT INTO tracks(id,path,title,data_json,indexed_at) VALUES(?,?,?,?,?)",
        ("track-2", "/Music/second.flac", "Second", "{}", "2026-12-09T00:01:00Z"),
    )
    count = db.execute(
        "SELECT item_count FROM catalog_meta WHERE kind='tracks'"
    ).fetchone()[0]
    if count != 2:
        raise AssertionError(f"Existing catalogue triggers no longer work after 0006: {count}")

    print("PASS: migrations 0001-0006 apply in order")
    print("PASS: existing Music/Podcast rows survive 0006")
    print("PASS: 139 credential, file-reference and cursor tables accept test rows")
    print("PASS: existing catalog_meta triggers remain active")


if __name__ == "__main__":
    main()
