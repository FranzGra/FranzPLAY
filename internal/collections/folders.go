package collections

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/FranzGra/FranzPLAY/internal/natural"
)

// A course made from a folder follows the folder (decision 0026): every
// video under it is in the course, the ones directly in it before the
// sections, the ones in a folder inside it in the section of that folder.
// What the scan finds new goes at the end of its section, or in the
// natural order of the names when the course keeps that order (Auto).
// A video moved out of the folder leaves the course and goes back to its
// category. The videos uploaded by people never enter one: they are
// their owners'.

// under is the condition "the video v is under the folder ?1".
const under = `substr(v.path, 1, length(?1) + 1) = ?1 || '/'`

// markFolder makes a course of a folder and fills it. name "" takes the
// name of the folder.
func (s store) markFolder(ctx context.Context, folder, name string, owner int64, now time.Time) (id int64, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("make a course of %s: %w", folder, err)
	}
	defer func() { err = finish(tx, err) }()
	var taken bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM collections WHERE source_folder = ?1
		OR substr(source_folder, 1, length(?1) + 1) = ?1 || '/'
		OR substr(?1, 1, length(source_folder) + 1) = source_folder || '/')`, folder).Scan(&taken); err != nil {
		return 0, fmt.Errorf("make a course of %s: %w", folder, err)
	}
	if taken {
		return 0, errFolderTaken
	}
	var has bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM videos v WHERE `+under+`)`, folder).Scan(&has); err != nil {
		return 0, fmt.Errorf("make a course of %s: %w", folder, err)
	}
	if !has {
		return 0, errBadFolder
	}
	if name == "" {
		if name, err = cleanText(path.Base(folder), maxNameLen, errBadName); err != nil {
			name = "Corso"
		}
	}
	id, err = createIn(ctx, tx, newCollection{kind: Course, owner: owner, name: name, folder: folder}, now)
	if err != nil {
		return 0, err
	}
	if _, err := syncFolder(ctx, tx, id, folder, true, now); err != nil {
		return 0, err
	}
	return id, nil
}

// SyncFolders keeps every course made from a folder in line with its
// folder; the scan calls it after each scan. changed says whether a video
// entered or left one.
func SyncFolders(ctx context.Context, db *sql.DB, now time.Time) (changed bool, err error) {
	return store{db: db}.syncFolders(ctx, now)
}

func (s store) syncFolders(ctx context.Context, now time.Time) (changed bool, err error) {
	type course struct {
		id     int64
		folder string
	}
	var courses []course
	rows, err := s.db.QueryContext(ctx, `SELECT id, source_folder FROM collections WHERE source_folder IS NOT NULL ORDER BY id`)
	if err != nil {
		return false, fmt.Errorf("list courses of folders: %w", err)
	}
	for rows.Next() {
		var c course
		if err := rows.Scan(&c.id, &c.folder); err != nil {
			return false, errors.Join(fmt.Errorf("list courses of folders: %w", err), rows.Close())
		}
		courses = append(courses, c)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return false, fmt.Errorf("list courses of folders: %w", err)
	}
	for _, c := range courses {
		one, err := s.syncOne(ctx, c.id, c.folder, now)
		if err != nil {
			return changed, err
		}
		changed = changed || one
	}
	return changed, nil
}

func (s store) syncOne(ctx context.Context, id int64, folder string, now time.Time) (changed bool, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}
	defer func() { err = finish(tx, err) }()
	return syncFolder(ctx, tx, id, folder, false, now)
}

// syncFolder brings the course id in line with folder. first is true when
// the course was just made: it starts in the natural order, and keeps it
// when the names have numbers to tell it (Auto).
func syncFolder(ctx context.Context, tx *sql.Tx, id int64, folder string, first bool, now time.Time) (changed bool, err error) {
	// Out: the videos found elsewhere. A missing one waits: its disk may come back.
	res, err := tx.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id = ?2 AND video_id IN (
		SELECT v.id FROM videos v WHERE v.missing_since IS NULL AND NOT (`+under+`))`, folder, id)
	if err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}
	gone, err := res.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}

	// In: the videos of the folder in no collection yet.
	type newVideo struct {
		id   int64
		path string
	}
	var news []newVideo
	rows, err := tx.QueryContext(ctx, `SELECT v.id, v.path FROM videos v WHERE `+under+`
		AND v.uploaded_by IS NULL AND v.id NOT IN (SELECT video_id FROM collection_items)`, folder)
	if err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}
	for rows.Next() {
		var n newVideo
		if err := rows.Scan(&n.id, &n.path); err != nil {
			return false, errors.Join(fmt.Errorf("follow the folder of course %d: %w", id, err), rows.Close())
		}
		news = append(news, n)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}
	slices.SortFunc(news, func(a, b newVideo) int { return natural.Compare(a.path, b.path) })

	sections := map[string]int64{} // folder inside the course → section
	numbered := false
	for _, n := range news {
		rel := strings.TrimPrefix(n.path, folder+"/")
		dir := path.Dir(rel)
		numbered = numbered || natural.HasNumber(strings.TrimSuffix(rel, path.Ext(rel))) // not the 4 of ".mp4"
		section := int64(0)
		if dir != "." {
			var ok bool
			if section, ok = sections[dir]; !ok {
				if section, err = folderSection(ctx, tx, id, dir); err != nil {
					return false, err
				}
				sections[dir] = section
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO collection_items (video_id, collection_id, section_id, position, added_at)
			VALUES (?1, ?2, ?3, (SELECT coalesce(max(position), 0) + 1 FROM collection_items
				WHERE collection_id = ?2 AND section_id IS ?3), ?4)`,
			n.id, id, nullID(section), now.Unix()); err != nil {
			return false, fmt.Errorf("put video %d in course %d: %w", n.id, id, err)
		}
	}

	var mode SortMode
	if err := tx.QueryRowContext(ctx, `SELECT sort_mode FROM collections WHERE id = ?`, id).Scan(&mode); err != nil {
		return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
	}
	if first {
		mode = Manual
		if numbered {
			mode = Auto
		}
		if _, err := tx.ExecContext(ctx, `UPDATE collections SET sort_mode = ? WHERE id = ?`, mode, id); err != nil {
			return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
		}
	}
	if first || (mode == Auto && len(news) > 0) {
		if err := sortNaturally(ctx, tx, id); err != nil {
			return false, err
		}
	}
	if len(news) > 0 || gone > 0 {
		if _, err := tx.ExecContext(ctx, `UPDATE collections SET updated_at = ? WHERE id = ?`, now.Unix(), id); err != nil {
			return false, fmt.Errorf("follow the folder of course %d: %w", id, err)
		}
	}
	return len(news) > 0 || gone > 0, nil
}

// folderSection returns the section of the folder dir inside a course,
// made at the end when it is not there yet: "Modulo 1/Parte A" becomes
// "Modulo 1 › Parte A".
func folderSection(ctx context.Context, tx *sql.Tx, id int64, dir string) (int64, error) {
	var section int64
	err := tx.QueryRowContext(ctx, `SELECT id FROM collection_sections WHERE collection_id = ? AND source_folder = ?`,
		id, dir).Scan(&section)
	if err == nil {
		return section, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, fmt.Errorf("read section %s of course %d: %w", dir, id, err)
	}
	title, err := cleanText(strings.ReplaceAll(dir, "/", " › "), maxTitleLen, errBadTitle)
	if err != nil {
		title = "Sezione"
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO collection_sections (collection_id, title, position, source_folder)
		VALUES (?1, ?2, (SELECT coalesce(max(position), 0) + 1 FROM collection_sections WHERE collection_id = ?1), ?3)`,
		id, title, dir)
	if err != nil {
		return 0, fmt.Errorf("add section %s to course %d: %w", dir, id, err)
	}
	return res.LastInsertId()
}

// sortNaturally puts the sections and the videos of a course in the
// natural order of their names: the folders and files for a course made
// from a folder, the titles otherwise.
func sortNaturally(ctx context.Context, tx *sql.Tx, id int64) error {
	type named struct {
		id      int64
		group   int64
		name    string
		current int64
	}
	read := func(query string) (out []named, err error) {
		rows, err := tx.QueryContext(ctx, query, id)
		if err != nil {
			return nil, fmt.Errorf("sort course %d: %w", id, err)
		}
		defer func() { err = errors.Join(err, rows.Close()) }()
		for rows.Next() {
			var n named
			if err := rows.Scan(&n.id, &n.group, &n.name, &n.current); err != nil {
				return nil, fmt.Errorf("sort course %d: %w", id, err)
			}
			out = append(out, n)
		}
		return out, rows.Err()
	}
	write := func(list []named, update string) error {
		slices.SortStableFunc(list, func(a, b named) int {
			if a.group != b.group {
				if a.group < b.group {
					return -1
				}
				return 1
			}
			return natural.Compare(a.name, b.name)
		})
		place, group := int64(0), int64(-1)
		for _, n := range list {
			if n.group != group {
				place, group = 0, n.group
			}
			place++
			if place == n.current {
				continue
			}
			if _, err := tx.ExecContext(ctx, update, place, n.id); err != nil {
				return fmt.Errorf("sort course %d: %w", id, err)
			}
		}
		return nil
	}
	sections, err := read(`SELECT id, 0, coalesce(source_folder, title), position FROM collection_sections WHERE collection_id = ?`)
	if err != nil {
		return err
	}
	if err := write(sections, `UPDATE collection_sections SET position = ? WHERE id = ?`); err != nil {
		return err
	}
	videos, err := read(`SELECT i.video_id, coalesce(i.section_id, 0),
			iif(c.source_folder IS NULL, v.shown_title, v.path), i.position
		FROM collection_items i JOIN videos v ON v.id = i.video_id JOIN collections c ON c.id = i.collection_id
		WHERE i.collection_id = ?`)
	if err != nil {
		return err
	}
	return write(videos, `UPDATE collection_items SET position = ? WHERE video_id = ?`)
}
