package collections

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/FranzGra/FranzPLAY/internal/database"
	"github.com/FranzGra/FranzPLAY/internal/library"
)

// TestTheScanFillsTheCourseOfAFolder runs the real scan: a file copied in
// the folder of a course enters it, one moved out leaves it.
func TestTheScanFillsTheCourseOfAFolder(t *testing.T) {
	lib := t.TempDir()
	write := func(name, body string) {
		t.Helper()
		full := filepath.Join(lib, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		old := time.Now().Add(-time.Hour) // not a file still being copied
		if err := os.Chtimes(full, old, old); err != nil {
			t.Fatal(err)
		}
	}
	write("Corso/Lezione 1.mp4", "uno")
	write("Corso/Parte 2/Lezione 2.mp4", "due")
	db, err := database.Open(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	scanner := library.NewScanner(db, []string{lib}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	scanner.FollowFolders(func(ctx context.Context, now time.Time) (bool, error) { return SyncFolders(ctx, db, now) })
	changed := 0
	scanner.OnChange(func() { changed++ })
	scan := func() {
		t.Helper()
		if _, err := scanner.Scan(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	scan()
	id, err := store{db: db}.markFolder(context.Background(), "Corso", "", 0, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	count := func() (n int) {
		t.Helper()
		if err := db.QueryRow(`SELECT count(*) FROM collection_items WHERE collection_id = ?`, id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := count(); n != 2 {
		t.Fatalf("course has %d videos, want 2", n)
	}
	write("Corso/Parte 3/Lezione 3.mp4", "tre")
	changed = 0
	scan()
	if n := count(); n != 3 || changed == 0 {
		t.Errorf("after a new file: %d videos, pages told %d times", n, changed)
	}
	var section sql.NullString
	if err := db.QueryRow(`SELECT s.source_folder FROM collection_items i JOIN videos v ON v.id = i.video_id
		LEFT JOIN collection_sections s ON s.id = i.section_id WHERE v.path = 'Corso/Parte 3/Lezione 3.mp4'`).Scan(&section); err != nil {
		t.Fatal(err)
	}
	if section.String != "Parte 3" {
		t.Errorf("new video in section %v, want Parte 3", section)
	}
	if err := os.MkdirAll(filepath.Join(lib, "Altro"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(lib, "Corso", "Lezione 1.mp4"), filepath.Join(lib, "Altro", "Lezione 1.mp4")); err != nil {
		t.Fatal(err)
	}
	scan()
	if n := count(); n != 2 {
		t.Errorf("after moving a file out: %d videos, want 2", n)
	}
}
