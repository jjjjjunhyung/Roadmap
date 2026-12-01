-- Days they met without a course ("지원이 힘든날"): a line in the archive between the dates,
-- with an optional mood, note, place and up to four photos. Written by either of them after
-- signing in with the birthday; photos are re-encoded like the album's (no location kept).
CREATE TABLE moments (
    id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    date       TEXT NOT NULL,
    title      TEXT NOT NULL,
    mood       TEXT NOT NULL DEFAULT '',
    memo       TEXT NOT NULL DEFAULT '',
    place      TEXT NOT NULL DEFAULT '',
    map_url    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
) STRICT;
CREATE INDEX moments_date ON moments (date);
CREATE TABLE moment_photos (
    id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
    moment_id  TEXT NOT NULL REFERENCES moments(id),
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    full       BLOB NOT NULL,
    thumb      BLOB NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE INDEX moment_photos_moment ON moment_photos (moment_id);
