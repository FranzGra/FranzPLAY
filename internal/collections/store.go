package collections

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/FranzGra/FranzPLAY/internal/catalog"
)

// row is a course or set as stored, with what its card shows.
type row struct {
	id          int64
	kind        Kind
	owner       int64 // 0 = nobody: the site's own, or a person who left
	ownerName   string
	parent      int64 // 0 = at the top
	name        string
	description string
	folder      string // "" = not made from a folder
	sortMode    SortMode
	position    int64
	updatedAt   time.Time
	videos      int   // visible videos in it
	children    int   // sets inside it
	first       int64 // its first visible video, for the cover; 0 = none
}

type store struct {
	db *sql.DB
}

// itemOrder is the order of the videos of a collection, i for
// collection_items and s for its section: first the ones in no section,
// then section by section.
const itemOrder = catalog.ItemOrder

const selectRow = `SELECT c.id, c.kind, coalesce(c.owner_id, 0), coalesce(u.name, ''), coalesce(c.parent_id, 0),
	c.name, c.description, coalesce(c.source_folder, ''), c.sort_mode, c.position, c.updated_at,
	(SELECT count(*) FROM collection_items i JOIN videos v ON v.id = i.video_id AND v.visible WHERE i.collection_id = c.id),
	(SELECT count(*) FROM collections k WHERE k.parent_id = c.id),
	coalesce((SELECT i.video_id FROM collection_items i JOIN videos v ON v.id = i.video_id AND v.visible
		LEFT JOIN collection_sections s ON s.id = i.section_id
		WHERE i.collection_id = c.id ORDER BY ` + itemOrder + ` LIMIT 1), 0)
	FROM collections c LEFT JOIN users u ON u.id = c.owner_id`

func scanRow(sc interface{ Scan(...any) error }) (row, error) {
	var r row
	var updated int64
	if err := sc.Scan(&r.id, &r.kind, &r.owner, &r.ownerName, &r.parent, &r.name, &r.description, &r.folder,
		&r.sortMode, &r.position, &updated, &r.videos, &r.children, &r.first); err != nil {
		return row{}, err
	}
	r.updatedAt = time.Unix(updated, 0).UTC()
	return r, nil
}

// get returns one collection.
func (s store) get(ctx context.Context, id int64) (row, error) {
	r, err := scanRow(s.db.QueryRowContext(ctx, selectRow+` WHERE c.id = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return row{}, errNotFound
	}
	if err != nil {
		return row{}, fmt.Errorf("read collection %d: %w", id, err)
	}
	return r, nil
}

// filter says which collections a list wants.
type filter struct {
	kind   Kind  // "" = both
	parent int64 // the set they are in; 0 = the ones at the top
	owner  int64 // only this person's, at any place; 0 = everybody's
	folder bool  // only the courses made from a folder
	// anywhere drops the place: inside sets too (with owner, only theirs).
	anywhere bool
}

// list returns the collections that match f, in their order.
func (s store) list(ctx context.Context, f filter) (list []row, err error) {
	where, args := []string{"1"}, []any{}
	switch {
	case f.folder:
		where = append(where, `c.source_folder IS NOT NULL`)
	case f.owner != 0:
		where = append(where, `c.owner_id = ?`)
		args = append(args, f.owner)
	case f.anywhere:
	case f.parent != 0:
		where = append(where, `c.parent_id = ?`)
		args = append(args, f.parent)
	default:
		where = append(where, `c.parent_id IS NULL`)
	}
	if f.kind != "" {
		where = append(where, `c.kind = ?`)
		args = append(args, f.kind)
	}
	rows, err := s.db.QueryContext(ctx, selectRow+` WHERE `+strings.Join(where, " AND ")+
		` ORDER BY c.position, c.id`, args...)
	if err != nil {
		return nil, fmt.Errorf("list collections: %w", err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		r, err := scanRow(rows)
		if err != nil {
			return nil, fmt.Errorf("read collection: %w", err)
		}
		list = append(list, r)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list collections: %w", err)
	}
	return list, nil
}

// ancestors returns the sets around a collection, from the top down.
func (s store) ancestors(ctx context.Context, id int64) (out []Crumb, err error) {
	rows, err := s.db.QueryContext(ctx, `WITH RECURSIVE up(id, parent, name, depth) AS (
			SELECT p.id, p.parent_id, p.name, 1 FROM collections c JOIN collections p ON p.id = c.parent_id WHERE c.id = ?
			UNION ALL
			SELECT p.id, p.parent_id, p.name, up.depth + 1 FROM up JOIN collections p ON p.id = up.parent WHERE up.depth < 64
		) SELECT id, name FROM up ORDER BY depth DESC`, id)
	if err != nil {
		return nil, fmt.Errorf("read the sets around %d: %w", id, err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	out = []Crumb{}
	for rows.Next() {
		var c Crumb
		if err := rows.Scan(&c.ID, &c.Name); err != nil {
			return nil, fmt.Errorf("read the sets around %d: %w", id, err)
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// hasVideos reports whether a person uploaded videos of their own, still
// in the library: only they make courses and sets, besides administrators.
func (s store) hasVideos(ctx context.Context, userID int64) (bool, error) {
	var has bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM videos WHERE uploaded_by = ?)`, userID).Scan(&has); err != nil {
		return false, fmt.Errorf("read videos of user %d: %w", userID, err)
	}
	return has, nil
}

// newCollection is what create needs.
type newCollection struct {
	kind        Kind
	owner       int64 // 0 = nobody
	parent      int64 // 0 = at the top
	name        string
	description string
	folder      string // "" = not from a folder
	sortMode    SortMode
}

// create makes a collection, at the end of its brothers.
func (s store) create(ctx context.Context, n newCollection, now time.Time) (id int64, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("create collection: %w", err)
	}
	defer func() { err = finish(tx, err) }()
	if id, err = createIn(ctx, tx, n, now); err != nil {
		return 0, err
	}
	return id, nil
}

// createIn is create inside a transaction.
func createIn(ctx context.Context, tx *sql.Tx, n newCollection, now time.Time) (int64, error) {
	if n.owner != 0 {
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM collections WHERE owner_id = ?`, n.owner).Scan(&count); err != nil {
			return 0, fmt.Errorf("count collections of user %d: %w", n.owner, err)
		}
		if count >= maxCollections {
			return 0, errTooMany
		}
	}
	if n.parent != 0 {
		if err := checkParent(ctx, tx, 0, n.parent); err != nil {
			return 0, err
		}
	}
	var last int64
	if err := tx.QueryRowContext(ctx, `SELECT coalesce(max(position), 0) FROM collections
		WHERE parent_id IS ?`, nullID(n.parent)).Scan(&last); err != nil {
		return 0, fmt.Errorf("create collection: %w", err)
	}
	if n.sortMode == "" {
		n.sortMode = Manual
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO collections
		(kind, owner_id, parent_id, name, description, source_folder, sort_mode, position, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		n.kind, nullID(n.owner), nullID(n.parent), n.name, n.description, nullText(n.folder), n.sortMode,
		last+1, now.Unix(), now.Unix())
	if err != nil {
		return 0, fmt.Errorf("create collection: %w", err)
	}
	return res.LastInsertId()
}

// checkParent checks that parent can hold the set id (0 = a new one): a
// set, not id itself nor one inside it, and not too deep.
func checkParent(ctx context.Context, tx *sql.Tx, id, parent int64) error {
	var kind Kind
	err := tx.QueryRowContext(ctx, `SELECT kind FROM collections WHERE id = ?`, parent).Scan(&kind)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && kind != Set) {
		return errBadParent
	}
	if err != nil {
		return fmt.Errorf("read collection %d: %w", parent, err)
	}
	// Walk up from parent: meeting id would make a circle.
	depth := 1
	for at := parent; at != 0; depth++ {
		if at == id {
			return errBadParent
		}
		if depth > maxDepth {
			return errTooDeep
		}
		var up sql.NullInt64
		if err := tx.QueryRowContext(ctx, `SELECT parent_id FROM collections WHERE id = ?`, at).Scan(&up); err != nil {
			return fmt.Errorf("read collection %d: %w", at, err)
		}
		at = up.Int64
	}
	if id != 0 {
		// The sets inside id go down with it.
		var below int
		if err := tx.QueryRowContext(ctx, `WITH RECURSIVE down(id, depth) AS (
				SELECT id, 1 FROM collections WHERE parent_id = ?
				UNION ALL SELECT c.id, down.depth + 1 FROM collections c JOIN down ON c.parent_id = down.id WHERE down.depth < 64
			) SELECT coalesce(max(depth), 0) FROM down`, id).Scan(&below); err != nil {
			return fmt.Errorf("read the sets inside %d: %w", id, err)
		}
		if depth+below > maxDepth+1 {
			return errTooDeep
		}
	}
	return nil
}

// change is what update changes; nil stays.
type change struct {
	name        *string
	description *string
	sortMode    *SortMode
}

// update changes a collection. A course put back to the natural order is
// put in that order at once.
func (s store) update(ctx context.Context, id int64, c change, now time.Time) (err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("change collection %d: %w", id, err)
	}
	defer func() { err = finish(tx, err) }()
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET name = coalesce(?, name),
		description = coalesce(?, description), sort_mode = coalesce(?, sort_mode), updated_at = ? WHERE id = ?`,
		c.name, c.description, c.sortMode, now.Unix(), id); err != nil {
		return fmt.Errorf("change collection %d: %w", id, err)
	}
	if c.sortMode != nil && *c.sortMode == Auto {
		return sortNaturally(ctx, tx, id)
	}
	return nil
}

// move puts the set id inside parent (0 = at the top), at the end.
func (s store) move(ctx context.Context, id, parent int64, now time.Time) (err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("move collection %d: %w", id, err)
	}
	defer func() { err = finish(tx, err) }()
	if parent != 0 {
		if err := checkParent(ctx, tx, id, parent); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET parent_id = ?, updated_at = ?,
		position = (SELECT coalesce(max(position), 0) + 1 FROM collections WHERE parent_id IS ?) WHERE id = ?`,
		nullID(parent), now.Unix(), nullID(parent), id); err != nil {
		return fmt.Errorf("move collection %d: %w", id, err)
	}
	return nil
}

// orderBrothers puts collections with the same parent and kind in the
// order of ids. Each must be there once.
func (s store) orderBrothers(ctx context.Context, ids []int64) (err error) {
	if len(ids) == 0 {
		return errBadOrder
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("order collections: %w", err)
	}
	defer func() { err = finish(tx, err) }()
	var parent sql.NullInt64
	var kind Kind
	if err := tx.QueryRowContext(ctx, `SELECT parent_id, kind FROM collections WHERE id = ?`, ids[0]).Scan(&parent, &kind); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return errBadOrder
		}
		return fmt.Errorf("order collections: %w", err)
	}
	places, err := intMap(ctx, tx, `SELECT id, position FROM collections WHERE parent_id IS ? AND kind = ?`, parent, kind)
	if err != nil {
		return err
	}
	return applySlots(ctx, tx, places, ids, `UPDATE collections SET position = ? WHERE id = ?`)
}

// remove deletes a collection, with the sets inside it. Their videos go
// back to their categories.
func (s store) remove(ctx context.Context, id int64) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM collections WHERE id = ?`, id); err != nil {
		return fmt.Errorf("delete collection %d: %w", id, err)
	}
	return nil
}

// Sections.

// addSection adds a section at the end of a course.
func (s store) addSection(ctx context.Context, id int64, title string) (sectionID int64, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("add section to %d: %w", id, err)
	}
	defer func() { err = finish(tx, err) }()
	var n, last int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*), coalesce(max(position), 0) FROM collection_sections
		WHERE collection_id = ?`, id).Scan(&n, &last); err != nil {
		return 0, fmt.Errorf("add section to %d: %w", id, err)
	}
	if n >= maxSections {
		return 0, errFull
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO collection_sections (collection_id, title, position) VALUES (?, ?, ?)`,
		id, title, last+1)
	if err != nil {
		return 0, fmt.Errorf("add section to %d: %w", id, err)
	}
	return res.LastInsertId()
}

// renameSection gives a section of a course a new title.
func (s store) renameSection(ctx context.Context, id, section int64, title string) error {
	res, err := s.db.ExecContext(ctx, `UPDATE collection_sections SET title = ? WHERE id = ? AND collection_id = ?`,
		title, section, id)
	if err != nil {
		return fmt.Errorf("rename section %d: %w", section, err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return errors.Join(errSectionMissing, err)
	}
	return nil
}

// removeSection deletes a section: its videos stay in the course, before
// the sections.
func (s store) removeSection(ctx context.Context, id, section int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM collection_sections WHERE id = ? AND collection_id = ?`, section, id)
	if err != nil {
		return fmt.Errorf("delete section %d: %w", section, err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return errors.Join(errSectionMissing, err)
	}
	return nil
}

// orderSections puts the sections of a course in the order of ids; the
// course then keeps the order people gave it.
func (s store) orderSections(ctx context.Context, id int64, ids []int64) (err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("order sections of %d: %w", id, err)
	}
	defer func() { err = finish(tx, err) }()
	places, err := intMap(ctx, tx, `SELECT id, position FROM collection_sections WHERE collection_id = ?`, id)
	if err != nil {
		return err
	}
	if err := applySlots(ctx, tx, places, ids, `UPDATE collection_sections SET position = ? WHERE id = ?`); err != nil {
		return err
	}
	return manual(ctx, tx, id)
}

// Videos.

// item is a video in a collection, in order.
type item struct {
	video   int64
	section int64 // 0 = before the sections
}

// items returns the videos of a collection in order, missing ones too.
func (s store) items(ctx context.Context, id int64) (out []item, err error) {
	rows, err := s.db.QueryContext(ctx, `SELECT i.video_id, coalesce(i.section_id, 0) FROM collection_items i
		LEFT JOIN collection_sections s ON s.id = i.section_id
		WHERE i.collection_id = ? ORDER BY `+itemOrder, id)
	if err != nil {
		return nil, fmt.Errorf("read videos of %d: %w", id, err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.video, &it.section); err != nil {
			return nil, fmt.Errorf("read videos of %d: %w", id, err)
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// sectionRow is a section as stored.
type sectionRow struct {
	id     int64
	title  string
	folder string
}

// sections returns the sections of a course, in order.
func (s store) sections(ctx context.Context, id int64) (out []sectionRow, err error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, title, coalesce(source_folder, '') FROM collection_sections
		WHERE collection_id = ? ORDER BY position, id`, id)
	if err != nil {
		return nil, fmt.Errorf("read sections of %d: %w", id, err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var sr sectionRow
		if err := rows.Scan(&sr.id, &sr.title, &sr.folder); err != nil {
			return nil, fmt.Errorf("read sections of %d: %w", id, err)
		}
		out = append(out, sr)
	}
	return out, rows.Err()
}

// watched is how far a person got in a video.
type watched struct {
	seconds  int64
	finished bool
	at       int64 // Unix seconds; 0 = never
}

// progress returns how far viewer got in the videos ids.
func (s store) progress(ctx context.Context, viewer int64, ids []int64) (_ map[int64]watched, err error) {
	out := make(map[int64]watched, len(ids))
	if len(ids) == 0 || viewer == 0 {
		return out, nil
	}
	args := []any{viewer}
	for _, id := range ids {
		args = append(args, id)
	}
	rows, err := s.db.QueryContext(ctx, `SELECT video_id, position, finished, updated_at FROM watch_progress
		WHERE user_id = ? AND video_id IN (`+strings.Repeat(",?", len(ids))[1:]+`)`, args...)
	if err != nil {
		return nil, fmt.Errorf("read progress of user %d: %w", viewer, err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var id int64
		var w watched
		if err := rows.Scan(&id, &w.seconds, &w.finished, &w.at); err != nil {
			return nil, fmt.Errorf("read progress of user %d: %w", viewer, err)
		}
		out[id] = w
	}
	return out, rows.Err()
}

// openable returns, among the videos of a collection, the ones viewer may
// open, in order (catalog.Watchable).
func (s store) openable(ctx context.Context, id, viewer int64) (ids []int64, err error) {
	rows, err := s.db.QueryContext(ctx, `SELECT i.video_id FROM collection_items i
		JOIN videos v ON v.id = i.video_id AND `+catalog.Watchable+`
		LEFT JOIN collection_sections s ON s.id = i.section_id
		WHERE i.collection_id = ? ORDER BY `+itemOrder, viewer, id)
	if err != nil {
		return nil, fmt.Errorf("read videos of %d: %w", id, err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var v int64
		if err := rows.Scan(&v); err != nil {
			return nil, fmt.Errorf("read videos of %d: %w", id, err)
		}
		ids = append(ids, v)
	}
	return ids, rows.Err()
}

// videoOwner returns who uploaded a video (0 = from a video folder), and
// whether it is there at all.
func (s store) videoOwner(ctx context.Context, videoID int64) (owner int64, found bool, err error) {
	var by sql.NullInt64
	err = s.db.QueryRowContext(ctx, `SELECT uploaded_by FROM videos WHERE id = ? AND missing_since IS NULL`, videoID).Scan(&by)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, fmt.Errorf("read video %d: %w", videoID, err)
	}
	return by.Int64, true, nil
}

// collectionOf returns the collection a video is in; 0 = none.
func (s store) collectionOf(ctx context.Context, videoID int64) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx, `SELECT collection_id FROM collection_items WHERE video_id = ?`, videoID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("read where video %d is: %w", videoID, err)
	}
	return id, nil
}

// placement says where a video goes: a section (0 = before the sections)
// and its place there among the videos people see (nil = at the end).
type placement struct {
	section int64
	index   *int
	viewer  int64 // who asked: index counts the videos they see
}

// place puts a video in a collection, or moves it inside it. A video in
// another collection is refused: it must leave that one first.
func (s store) place(ctx context.Context, c row, videoID int64, p placement, now time.Time) (err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("put video %d in %d: %w", videoID, c.id, err)
	}
	defer func() { err = finish(tx, err) }()
	var where int64
	err = tx.QueryRowContext(ctx, `SELECT collection_id FROM collection_items WHERE video_id = ?`, videoID).Scan(&where)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if c.folder != "" {
			return errFromFolder
		}
		var n int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM collection_items WHERE collection_id = ?`, c.id).Scan(&n); err != nil {
			return fmt.Errorf("count videos of %d: %w", c.id, err)
		}
		if n >= maxVideos {
			return errFull
		}
	case err != nil:
		return fmt.Errorf("read video %d: %w", videoID, err)
	case where != c.id:
		return errPlaced
	}
	if p.section != 0 {
		if c.kind != Course {
			return errNoSections
		}
		var one int
		err := tx.QueryRowContext(ctx, `SELECT 1 FROM collection_sections WHERE id = ? AND collection_id = ?`,
			p.section, c.id).Scan(&one)
		if errors.Is(err, sql.ErrNoRows) {
			return errSectionMissing
		}
		if err != nil {
			return fmt.Errorf("read section %d: %w", p.section, err)
		}
	}
	// The videos of the section, in order, without the one placed.
	rows, err := tx.QueryContext(ctx, `SELECT i.video_id, `+catalog.Watchable+` FROM collection_items i
		JOIN videos v ON v.id = i.video_id
		WHERE i.collection_id = ? AND i.section_id IS ? AND i.video_id != ?
		ORDER BY i.position, i.added_at, i.video_id`, p.viewer, c.id, nullID(p.section), videoID)
	if err != nil {
		return fmt.Errorf("read section of %d: %w", c.id, err)
	}
	var order []int64
	at := -1 // where it goes in order; -1 = at the end
	seen := 0
	for rows.Next() {
		var id int64
		var shown bool
		if err := rows.Scan(&id, &shown); err != nil {
			return errors.Join(fmt.Errorf("read section of %d: %w", c.id, err), rows.Close())
		}
		if shown && p.index != nil && at < 0 && seen == *p.index {
			at = len(order)
		}
		if shown {
			seen++
		}
		order = append(order, id)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return fmt.Errorf("read section of %d: %w", c.id, err)
	}
	if at < 0 {
		order = append(order, videoID)
	} else {
		order = append(order[:at], append([]int64{videoID}, order[at:]...)...)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO collection_items (video_id, collection_id, section_id, position, added_at)
		VALUES (?, ?, ?, 0, ?) ON CONFLICT (video_id) DO UPDATE SET section_id = excluded.section_id`,
		videoID, c.id, nullID(p.section), now.Unix()); err != nil {
		return fmt.Errorf("put video %d in %d: %w", videoID, c.id, err)
	}
	for i, id := range order {
		if _, err := tx.ExecContext(ctx, `UPDATE collection_items SET position = ? WHERE video_id = ?`, i+1, id); err != nil {
			return fmt.Errorf("put video %d in %d: %w", videoID, c.id, err)
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET updated_at = ? WHERE id = ?`, now.Unix(), c.id); err != nil {
		return fmt.Errorf("put video %d in %d: %w", videoID, c.id, err)
	}
	if p.index != nil && c.kind == Course {
		return manual(ctx, tx, c.id)
	}
	return nil
}

// take takes a video out of a collection: it goes back to its category.
func (s store) take(ctx context.Context, c row, videoID int64) error {
	if c.folder != "" {
		return errFromFolder
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM collection_items WHERE collection_id = ? AND video_id = ?`,
		c.id, videoID); err != nil {
		return fmt.Errorf("take video %d out of %d: %w", videoID, c.id, err)
	}
	return nil
}

// orderVideos puts videos of one section (0 = before the sections) in the
// order of ids; the course then keeps the order people gave it.
func (s store) orderVideos(ctx context.Context, c row, section int64, ids []int64) (err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("order videos of %d: %w", c.id, err)
	}
	defer func() { err = finish(tx, err) }()
	places, err := intMap(ctx, tx, `SELECT video_id, position FROM collection_items
		WHERE collection_id = ? AND section_id IS ?`, c.id, nullID(section))
	if err != nil {
		return err
	}
	if err := applySlots(ctx, tx, places, ids, `UPDATE collection_items SET position = ? WHERE video_id = ?`); err != nil {
		return err
	}
	if c.kind == Course {
		return manual(ctx, tx, c.id)
	}
	return nil
}

// manual says a course is now in the order people gave it.
func manual(ctx context.Context, tx *sql.Tx, id int64) error {
	if _, err := tx.ExecContext(ctx, `UPDATE collections SET sort_mode = 'manual' WHERE id = ? AND kind = 'course'`, id); err != nil {
		return fmt.Errorf("order of %d: %w", id, err)
	}
	return nil
}

// intMap reads a query of (id, number) pairs.
func intMap(ctx context.Context, tx *sql.Tx, query string, args ...any) (_ map[int64]int64, err error) {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("read order: %w", err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	out := map[int64]int64{}
	for rows.Next() {
		var id, n int64
		if err := rows.Scan(&id, &n); err != nil {
			return nil, fmt.Errorf("read order: %w", err)
		}
		out[id] = n
	}
	return out, rows.Err()
}

// applySlots writes the order of ids (slots) with update, which takes the
// new position and the id. Places that hold the same number are first
// spread out, so that every id gets a place of its own.
func applySlots(ctx context.Context, tx *sql.Tx, places map[int64]int64, ids []int64, update string) error {
	distinct := map[int64]bool{}
	for _, p := range places {
		distinct[p] = true
	}
	if len(distinct) != len(places) {
		// Positions taken twice (gaps are fine, ties are not): number
		// them again, in their order, before moving anything.
		type kv struct{ id, p int64 }
		all := make([]kv, 0, len(places))
		for id, p := range places {
			all = append(all, kv{id, p})
		}
		for i := 1; i < len(all); i++ {
			for j := i; j > 0 && (all[j].p < all[j-1].p || (all[j].p == all[j-1].p && all[j].id < all[j-1].id)); j-- {
				all[j], all[j-1] = all[j-1], all[j]
			}
		}
		for i, e := range all {
			places[e.id] = int64(i + 1)
		}
	}
	moved, ok := slots(places, ids)
	if !ok {
		return errBadOrder
	}
	for id, p := range places {
		if np, asked := moved[id]; asked {
			p = np
		}
		if _, err := tx.ExecContext(ctx, update, p, id); err != nil {
			return fmt.Errorf("write order: %w", err)
		}
	}
	return nil
}

// finish commits tx when err is nil and rolls it back otherwise.
func finish(tx *sql.Tx, err error) error {
	if err != nil {
		_ = tx.Rollback() // the error that matters is err
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("save: %w", err)
	}
	return nil
}

// nullID is NULL for 0, the id otherwise.
func nullID(id int64) any {
	if id == 0 {
		return nil
	}
	return id
}

// nullText is NULL for "", the text otherwise.
func nullText(s string) any {
	if s == "" {
		return nil
	}
	return s
}
