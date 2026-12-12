-- The rows of the Home can now be put in order and hidden, and the row
-- "Corsi in corso" (courses) can be closed like the others (decision 0027).
--
-- closed_home_rows is made again only to let the row 'courses' in: SQLite
-- cannot change a CHECK. Nothing points at it, so copying is enough.
CREATE TABLE closed_home_rows_new (
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    row     TEXT    NOT NULL CHECK (row IN ('continue', 'courses', 'saved', 'liked', 'recommended', 'latest')),
    PRIMARY KEY (user_id, row)
) STRICT;

INSERT INTO closed_home_rows_new (user_id, row) SELECT user_id, row FROM closed_home_rows;
DROP TABLE closed_home_rows;
ALTER TABLE closed_home_rows_new RENAME TO closed_home_rows;

-- home_row_order is the order each person put the rows of their Home in,
-- and which they hid. A person not listed has the usual order, every row
-- in sight. A row the person never placed (a row added later) comes
-- after the others, in sight.
CREATE TABLE home_row_order (
    user_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    row      TEXT    NOT NULL CHECK (row IN ('continue', 'courses', 'saved', 'liked', 'recommended', 'latest')),
    position INTEGER NOT NULL CHECK (position >= 0),
    hidden   INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
    PRIMARY KEY (user_id, row)
) STRICT;
