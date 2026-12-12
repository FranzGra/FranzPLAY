-- Courses and sets (decision 0026): videos put together in an order.
--
-- A course is videos in a set order, in sections; a set is videos and
-- other sets. Everybody sees them, as part of the library and on the
-- channel of who made them. They are made by an administrator, or by a
-- person with videos of their own, who puts in them only those.
--
-- A video is in at most one course or set (collection_items has one row
-- per video): there, it leaves its category, the Home and the list of
-- single videos of its channel. Searching still finds it.
--
-- source_folder marks a course made from a folder of the video folders,
-- by the administrator: its path inside the library ("Corsi/Docker"),
-- whatever the library. The scan keeps it in line with the folder.
CREATE TABLE collections (
    id            INTEGER PRIMARY KEY,
    kind          TEXT    NOT NULL CHECK (kind IN ('course', 'set')),
    -- Who made it; NULL = the site's own (a folder) or a person who left.
    owner_id      INTEGER REFERENCES users (id) ON DELETE SET NULL,
    parent_id     INTEGER REFERENCES collections (id) ON DELETE CASCADE, -- only a set inside a set
    name          TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    description   TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
    source_folder TEXT    UNIQUE CHECK (source_folder IS NULL OR source_folder != ''),
    -- auto: sections and videos in the natural order of their names, at
    -- every scan; manual: as people put them, the new ones at the end.
    sort_mode     TEXT    NOT NULL DEFAULT 'manual' CHECK (sort_mode IN ('auto', 'manual')),
    position      INTEGER NOT NULL DEFAULT 0, -- among its brothers; gaps are fine
    created_at    INTEGER NOT NULL,           -- Unix seconds
    updated_at    INTEGER NOT NULL,           -- Unix seconds
    CHECK (parent_id IS NULL OR kind = 'set'),
    CHECK (source_folder IS NULL OR kind = 'course')
) STRICT;

CREATE INDEX collections_parent ON collections (parent_id, position);
CREATE INDEX collections_owner ON collections (owner_id);

-- What a collection is never changes.
CREATE TRIGGER collections_kind_fixed BEFORE UPDATE OF kind ON collections
WHEN old.kind IS NOT new.kind
BEGIN
    SELECT RAISE(ABORT, 'the kind of a collection never changes');
END;

-- The sections of a course. source_folder is the folder of a course made
-- from a folder, inside it ("Modulo 1"): the scan puts its videos there.
CREATE TABLE collection_sections (
    id            INTEGER PRIMARY KEY,
    collection_id INTEGER NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    title         TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    position      INTEGER NOT NULL, -- 1, 2, 3…; gaps are fine
    source_folder TEXT    CHECK (source_folder IS NULL OR source_folder != ''),
    UNIQUE (collection_id, source_folder)
) STRICT;

CREATE INDEX collection_sections_order ON collection_sections (collection_id, position);

-- Where each video is: one row per video, so it is in one place only.
CREATE TABLE collection_items (
    video_id      INTEGER NOT NULL PRIMARY KEY REFERENCES videos (id) ON DELETE CASCADE,
    collection_id INTEGER NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    section_id    INTEGER REFERENCES collection_sections (id) ON DELETE SET NULL, -- NULL = before the sections
    position      INTEGER NOT NULL, -- in its section; 1, 2, 3…; gaps are fine
    added_at      INTEGER NOT NULL  -- Unix seconds
) STRICT, WITHOUT ROWID;

CREATE INDEX collection_items_order ON collection_items (collection_id, section_id, position);
CREATE INDEX collection_items_section ON collection_items (section_id);

-- A video entering or leaving a collection changes what the categories
-- and the Home show: videos_version says so to the copies kept in memory
-- (migration 0048).
CREATE TRIGGER collection_items_version_insert AFTER INSERT ON collection_items
BEGIN
    UPDATE videos_version SET n = n + 1 WHERE id = 1;
END;

CREATE TRIGGER collection_items_version_delete AFTER DELETE ON collection_items
BEGIN
    UPDATE videos_version SET n = n + 1 WHERE id = 1;
END;
