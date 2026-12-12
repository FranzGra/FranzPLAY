package collections

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/FranzGra/FranzPLAY/internal/catalog"
	"github.com/FranzGra/FranzPLAY/internal/content"
	"github.com/FranzGra/FranzPLAY/internal/database"
	"github.com/FranzGra/FranzPLAY/internal/users"
)

const (
	admin  int64 = 1 // Giulia, the administrator
	marco  int64 = 2 // has videos of his own
	luca   int64 = 3 // only watches
	donata int64 = 4 // has videos of her own too
)

type userKey struct{}

type site struct {
	db      *sql.DB
	mux     *http.ServeMux
	now     time.Time
	changed int
}

func newSite(t *testing.T) *site {
	t.Helper()
	db, err := database.Open(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	for _, q := range []string{
		`INSERT INTO libraries (id, path) VALUES (1, '/video')`,
		`INSERT INTO users (id, name, password_hash, role, created_at) VALUES
			(1, 'Giulia', 'x', 'admin', 1), (2, 'Marco', 'x', 'user', 1), (3, 'Luca', 'x', 'user', 1), (4, 'Donata', 'x', 'user', 1)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	s := &site{db: db, mux: http.NewServeMux(), now: time.Unix(1_000_000, 0)}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	account := func(ctx context.Context) (users.Account, bool) {
		id, ok := ctx.Value(userKey{}).(int64)
		role := users.Role("user")
		if id == admin {
			role = users.Admin
		}
		return users.Account{ID: id, Name: fmt.Sprint(id), Role: role}, ok
	}
	handlers{
		store: store{db: db}, videos: catalog.NewLookup(db), logger: logger,
		now: func() time.Time { return s.now }, account: account, changed: func() { s.changed++ },
	}.routes(s.mux)
	catalog.Routes(db, content.Root(t.TempDir()), logger)(s.mux)
	return s
}

// addVideo adds a video at path, uploaded by owner (0 = from a folder).
func (s *site) addVideo(t *testing.T, path string, owner int64) int64 {
	t.Helper()
	dir := path[:max(strings.LastIndex(path, "/"), 0)]
	var by any
	if owner != 0 {
		by = owner
	}
	res, err := s.db.Exec(`INSERT INTO videos (fingerprint, library_id, path, size, mod_time, title, folder_category, added_at, cover, uploaded_by)
		VALUES (?, 1, ?, 1, 1, ?, ?, 1, ?, ?)`, "fp-"+path, path, path, dir, path+".jpg", by)
	if err != nil {
		t.Fatal(err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		t.Fatal(err)
	}
	return id
}

// do sends a request as user (0 = nobody) a second after the last one.
func (s *site) do(t *testing.T, user int64, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	s.now = s.now.Add(time.Second)
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if user != 0 {
		req = req.WithContext(context.WithValue(req.Context(), userKey{}, user))
	}
	rec := httptest.NewRecorder()
	s.mux.ServeHTTP(rec, req)
	return rec
}

func must(t *testing.T, rec *httptest.ResponseRecorder, want int) *httptest.ResponseRecorder {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("answer %d %s, want %d", rec.Code, rec.Body, want)
	}
	return rec
}

func decode[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.NewDecoder(rec.Body).Decode(&v); err != nil {
		t.Fatalf("decode %q: %v", rec.Body.String(), err)
	}
	return v
}

func (s *site) create(t *testing.T, user int64, kind Kind, name string, parent int64) Collection {
	t.Helper()
	body := fmt.Sprintf(`{"kind": %q, "name": %q, "parent": %d}`, kind, name, parent)
	return decode[Collection](t, must(t, s.do(t, user, http.MethodPost, "/api/collections", body), http.StatusCreated))
}

func (s *site) page(t *testing.T, user, id int64) Page {
	t.Helper()
	return decode[Page](t, must(t, s.do(t, user, http.MethodGet, fmt.Sprintf("/api/collections/%d", id), ""), http.StatusOK))
}

func (s *site) put(t *testing.T, user, id, video int64, body string) *httptest.ResponseRecorder {
	t.Helper()
	return s.do(t, user, http.MethodPut, fmt.Sprintf("/api/collections/%d/videos/%d", id, video), body)
}

// listed returns the ids of /api/videos with query.
func (s *site) listed(t *testing.T, query string) []int64 {
	t.Helper()
	got := decode[struct {
		Videos []catalog.Video `json:"videos"`
	}](t, must(t, s.do(t, admin, http.MethodGet, "/api/videos"+query, ""), http.StatusOK))
	var ids []int64
	for _, v := range got.Videos {
		ids = append(ids, v.ID)
	}
	return ids
}

func ids(items []Item) []int64 {
	var out []int64
	for _, it := range items {
		out = append(out, it.ID)
	}
	return out
}

func TestOnlyWhoHasVideosMakesCoursesAndSets(t *testing.T) {
	s := newSite(t)
	s.addVideo(t, "upload/marco.mp4", marco)
	if rec := s.do(t, luca, http.MethodPost, "/api/collections", `{"kind": "set", "name": "Miei"}`); rec.Code != http.StatusForbidden {
		t.Errorf("a person with no videos: %d %s, want 403", rec.Code, rec.Body)
	}
	if rec := s.do(t, 0, http.MethodPost, "/api/collections", `{"kind": "set", "name": "Miei"}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("nobody: %d, want 401", rec.Code)
	}
	c := s.create(t, marco, Course, "Il mio corso", 0)
	if c.Owner == nil || c.Owner.ID != marco || !c.CanEdit || c.Progress == nil {
		t.Errorf("Marco's course = %+v", c)
	}
	s.create(t, admin, Set, "Tecnologia", 0)
	for _, body := range []string{`{"kind": "film", "name": "x"}`, `{"kind": "set", "name": ""}`, `{"kind": "course", "name": "x", "parent": 1}`} {
		if rec := s.do(t, admin, http.MethodPost, "/api/collections", body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s, want 400", body, rec.Code, rec.Body)
		}
	}
}

func TestAPersonPutsInOnlyTheirOwnVideos(t *testing.T) {
	s := newSite(t)
	mine := s.addVideo(t, "upload/marco.mp4", marco)
	folder := s.addVideo(t, "Viaggi/mare.mp4", 0)
	others := s.addVideo(t, "upload/donata.mp4", donata)
	c := s.create(t, marco, Set, "Miei", 0)
	for _, v := range []int64{folder, others} {
		if rec := s.put(t, marco, c.ID, v, ""); rec.Code != http.StatusForbidden {
			t.Errorf("video %d not his: %d %s, want 403", v, rec.Code, rec.Body)
		}
	}
	must(t, s.put(t, marco, c.ID, mine, ""), http.StatusNoContent)
	// The administrator puts any video anywhere.
	must(t, s.put(t, admin, c.ID, folder, ""), http.StatusNoContent)
	must(t, s.put(t, admin, c.ID, others, `{"index": 0}`), http.StatusNoContent)
	if got := ids(s.page(t, luca, c.ID).Videos); !slices.Equal(got, []int64{others, mine, folder}) {
		t.Errorf("videos = %v", got)
	}
	if rec := s.put(t, admin, c.ID, 99999, ""); rec.Code != http.StatusNotFound {
		t.Errorf("unknown video: %d, want 404", rec.Code)
	}
	// Marco takes out of his set any video, his or not; moving one that
	// is not his inside it is fine too. Donata, not its owner, cannot.
	take := func(user, v int64) *httptest.ResponseRecorder {
		return s.do(t, user, http.MethodDelete, fmt.Sprintf("/api/collections/%d/videos/%d", c.ID, v), "")
	}
	if rec := take(donata, others); rec.Code != http.StatusForbidden {
		t.Errorf("Donata takes out of Marco's set: %d, want 403", rec.Code)
	}
	must(t, s.put(t, marco, c.ID, others, `{"index": 2}`), http.StatusNoContent)
	if got := ids(s.page(t, luca, c.ID).Videos); !slices.Equal(got, []int64{mine, folder, others}) {
		t.Errorf("videos after Marco moved Donata's = %v", got)
	}
	must(t, take(marco, others), http.StatusNoContent)
	must(t, take(marco, folder), http.StatusNoContent)
	if got := ids(s.page(t, luca, c.ID).Videos); !slices.Equal(got, []int64{mine}) {
		t.Errorf("videos after Marco took two out = %v", got)
	}
	// Taken out, a video that is not his is not his to put back.
	if rec := s.put(t, marco, c.ID, folder, ""); rec.Code != http.StatusForbidden {
		t.Errorf("Marco puts back a video not his: %d, want 403", rec.Code)
	}
}

func TestOnlyTheOwnerOrTheAdministratorChanges(t *testing.T) {
	s := newSite(t)
	s.addVideo(t, "upload/marco.mp4", marco)
	s.addVideo(t, "upload/donata.mp4", donata)
	ofAdmin := s.create(t, admin, Course, "Della casa", 0)
	ofMarco := s.create(t, marco, Set, "Di Marco", 0)
	for _, who := range []int64{marco, donata, luca} {
		for _, req := range [][2]string{
			{http.MethodPut, fmt.Sprintf("/api/collections/%d", ofAdmin.ID)},
			{http.MethodDelete, fmt.Sprintf("/api/collections/%d", ofAdmin.ID)},
			{http.MethodPost, fmt.Sprintf("/api/collections/%d/sections", ofAdmin.ID)},
		} {
			if rec := s.do(t, who, req[0], req[1], `{"name": "x", "title": "x"}`); rec.Code != http.StatusForbidden {
				t.Errorf("%d %s %s: %d %s, want 403", who, req[0], req[1], rec.Code, rec.Body)
			}
		}
	}
	if rec := s.do(t, donata, http.MethodPut, fmt.Sprintf("/api/collections/%d", ofMarco.ID), `{"name": "mio"}`); rec.Code != http.StatusForbidden {
		t.Errorf("Donata renames Marco's: %d, want 403", rec.Code)
	}
	if rec := s.do(t, donata, http.MethodPost, "/api/collections", fmt.Sprintf(`{"kind": "set", "name": "dentro", "parent": %d}`, ofMarco.ID)); rec.Code != http.StatusForbidden {
		t.Errorf("Donata puts a set in Marco's: %d, want 403", rec.Code)
	}
	if rec := s.do(t, marco, http.MethodPut, "/api/collections/order", fmt.Sprintf(`{"ids": [%d, %d]}`, ofMarco.ID, ofAdmin.ID)); rec.Code != http.StatusBadRequest && rec.Code != http.StatusForbidden {
		t.Errorf("Marco orders the top: %d, want a refusal", rec.Code)
	}
	if got := s.page(t, luca, ofMarco.ID).Collection; got.CanEdit {
		t.Error("Luca is told he can change Marco's set")
	}
	must(t, s.do(t, marco, http.MethodPut, fmt.Sprintf("/api/collections/%d", ofMarco.ID), `{"name": "Rinominato"}`), http.StatusNoContent)
	must(t, s.do(t, admin, http.MethodDelete, fmt.Sprintf("/api/collections/%d", ofMarco.ID), ""), http.StatusNoContent)
	must(t, s.do(t, admin, http.MethodGet, fmt.Sprintf("/api/collections/%d", ofMarco.ID), ""), http.StatusNotFound)
}

func TestAVideoInACourseOrSetLeavesTheListsButNotTheSearch(t *testing.T) {
	s := newSite(t)
	a := s.addVideo(t, "Viaggi/mare.mp4", 0)
	b := s.addVideo(t, "Viaggi/monti.mp4", 0)
	m := s.addVideo(t, "upload/marco lezione.mp4", marco)
	var before int64
	if err := s.db.QueryRow(`SELECT n FROM videos_version`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	set := s.create(t, admin, Set, "Estate", 0)
	course := s.create(t, marco, Course, "Corso di Marco", 0)
	must(t, s.put(t, admin, set.ID, a, ""), http.StatusNoContent)
	must(t, s.put(t, marco, course.ID, m, ""), http.StatusNoContent)

	if got := s.listed(t, ""); !slices.Equal(got, []int64{b}) {
		t.Errorf("Home = %v, want only %d", got, b)
	}
	if got := s.listed(t, "?category=Viaggi"); !slices.Equal(got, []int64{b}) {
		t.Errorf("category = %v, want only %d", got, b)
	}
	if got := s.listed(t, fmt.Sprintf("?uploader=%d", marco)); len(got) != 0 {
		t.Errorf("Marco's channel shows %v alone", got)
	}
	if got := s.listed(t, "?q=mare"); !slices.Equal(got, []int64{a}) {
		t.Errorf("search = %v, want %d", got, a)
	}
	if got := s.listed(t, "?order=random&seed=7"); !slices.Equal(got, []int64{b}) {
		t.Errorf("random = %v", got)
	}
	cats := decode[[]catalog.Category](t, must(t, s.do(t, luca, http.MethodGet, "/api/categories", ""), http.StatusOK))
	for _, c := range cats {
		if c.Name == "upload" || (c.Name == "Viaggi" && c.Videos != 1) {
			t.Errorf("category %+v counts videos of courses and sets", c)
		}
	}
	var after int64
	if err := s.db.QueryRow(`SELECT n FROM videos_version`).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if after <= before {
		t.Error("videos_version did not change: the copies in memory would stay old")
	}

	// In one place only.
	other := s.create(t, admin, Set, "Altro", 0)
	if rec := s.put(t, admin, other.ID, a, ""); rec.Code != http.StatusConflict {
		t.Errorf("a video in two sets: %d %s, want 409", rec.Code, rec.Body)
	}
	// Taken out, it is back in its category.
	must(t, s.do(t, admin, http.MethodDelete, fmt.Sprintf("/api/collections/%d/videos/%d", set.ID, a), ""), http.StatusNoContent)
	if got := s.listed(t, "?category=Viaggi"); len(got) != 2 {
		t.Errorf("category after taking out = %v", got)
	}
	must(t, s.put(t, admin, other.ID, a, ""), http.StatusNoContent)
	// Deleting the course gives the videos back.
	must(t, s.do(t, marco, http.MethodDelete, fmt.Sprintf("/api/collections/%d", course.ID), ""), http.StatusNoContent)
	if got := s.listed(t, fmt.Sprintf("?uploader=%d", marco)); !slices.Equal(got, []int64{m}) {
		t.Errorf("channel after deleting the course = %v", got)
	}
	ov := decode[Overview](t, must(t, s.do(t, luca, http.MethodGet, "/api/collections/overview", ""), http.StatusOK))
	if len(ov.Sets) != 2 || len(ov.Courses) != 0 || len(ov.Categories) == 0 {
		t.Errorf("overview = %+v", ov)
	}
}

func TestACourseHasSectionsOrderAndProgress(t *testing.T) {
	s := newSite(t)
	v := make([]int64, 5)
	for i := range v {
		v[i] = s.addVideo(t, fmt.Sprintf("Corso/%d.mp4", i), 0)
	}
	c := s.create(t, admin, Course, "Docker", 0)
	base := fmt.Sprintf("/api/collections/%d", c.ID)
	s1 := decode[Section](t, must(t, s.do(t, admin, http.MethodPost, base+"/sections", `{"title": "Basi"}`), http.StatusCreated))
	s2 := decode[Section](t, must(t, s.do(t, admin, http.MethodPost, base+"/sections", `{"title": "Avanzato"}`), http.StatusCreated))
	must(t, s.put(t, admin, c.ID, v[0], ""), http.StatusNoContent)
	must(t, s.put(t, admin, c.ID, v[1], fmt.Sprintf(`{"section": %d}`, s1.ID)), http.StatusNoContent)
	must(t, s.put(t, admin, c.ID, v[2], fmt.Sprintf(`{"section": %d}`, s1.ID)), http.StatusNoContent)
	must(t, s.put(t, admin, c.ID, v[3], fmt.Sprintf(`{"section": %d}`, s2.ID)), http.StatusNoContent)
	must(t, s.put(t, admin, c.ID, v[4], fmt.Sprintf(`{"section": %d, "index": 0}`, s2.ID)), http.StatusNoContent)
	if rec := s.put(t, admin, c.ID, v[0], `{"section": 99999}`); rec.Code != http.StatusNotFound {
		t.Errorf("unknown section: %d, want 404", rec.Code)
	}

	p := s.page(t, luca, c.ID)
	if !slices.Equal(ids(p.Videos), []int64{v[0]}) || len(p.Sections) != 2 ||
		!slices.Equal(ids(p.Sections[0].Videos), []int64{v[1], v[2]}) ||
		!slices.Equal(ids(p.Sections[1].Videos), []int64{v[4], v[3]}) {
		t.Fatalf("page = %+v", p)
	}
	if pr := p.Collection.Progress; pr.Total != 5 || pr.Finished != 0 || *pr.Next != v[0] || pr.Last != nil {
		t.Errorf("progress before = %+v", pr)
	}
	// Luca watched the first two and stopped in the third.
	for _, w := range []struct {
		video    int64
		finished int
		at       int64
	}{{v[0], 1, 10}, {v[1], 1, 20}, {v[2], 0, 30}} {
		if _, err := s.db.Exec(`INSERT INTO watch_progress (user_id, video_id, position, finished, updated_at) VALUES (?, ?, 42, ?, ?)`,
			luca, w.video, w.finished, w.at); err != nil {
			t.Fatal(err)
		}
	}
	p = s.page(t, luca, c.ID)
	if pr := p.Collection.Progress; pr.Total != 5 || pr.Finished != 2 || *pr.Next != v[2] || *pr.Last != v[2] {
		t.Errorf("progress after = %+v", pr)
	}
	if it := p.Sections[0].Videos[1]; it.Watched != 42 || it.Finished || it.Section == nil || *it.Section != s1.ID {
		t.Errorf("item = %+v", it)
	}
	if pr := s.page(t, marco, c.ID).Collection.Progress; pr.Finished != 0 {
		t.Errorf("Marco sees Luca's progress: %+v", pr)
	}

	// The order by hand: sections, then the videos of one.
	must(t, s.do(t, admin, http.MethodPut, base+"/sections/order", fmt.Sprintf(`{"ids": [%d, %d]}`, s2.ID, s1.ID)), http.StatusNoContent)
	must(t, s.do(t, admin, http.MethodPut, base+"/videos/order", fmt.Sprintf(`{"section": %d, "videos": [%d, %d]}`, s1.ID, v[2], v[1])), http.StatusNoContent)
	if rec := s.do(t, admin, http.MethodPut, base+"/videos/order", fmt.Sprintf(`{"section": %d, "videos": [%d]}`, s1.ID, v[3])); rec.Code != http.StatusBadRequest {
		t.Errorf("ordering a video of another section: %d, want 400", rec.Code)
	}
	p = s.page(t, luca, c.ID)
	if p.Sections[0].ID != s2.ID || !slices.Equal(ids(p.Sections[1].Videos), []int64{v[2], v[1]}) || p.Collection.SortMode != Manual {
		t.Errorf("after ordering = %+v", p)
	}
	// Moving a video to another section.
	must(t, s.put(t, admin, c.ID, v[0], fmt.Sprintf(`{"section": %d, "index": 1}`, s2.ID)), http.StatusNoContent)
	p = s.page(t, luca, c.ID)
	if len(p.Videos) != 0 || !slices.Equal(ids(p.Sections[0].Videos), []int64{v[4], v[0], v[3]}) {
		t.Errorf("after moving = %+v", p)
	}
	// A section deleted keeps its videos, before the sections.
	must(t, s.do(t, admin, http.MethodDelete, fmt.Sprintf("%s/sections/%d", base, s1.ID), ""), http.StatusNoContent)
	if p = s.page(t, luca, c.ID); len(p.Sections) != 1 || len(p.Videos) != 2 {
		t.Errorf("after deleting a section = %+v", p)
	}
	must(t, s.do(t, admin, http.MethodPut, fmt.Sprintf("%s/sections/%d", base, s2.ID), `{"title": "Tutto"}`), http.StatusNoContent)
	if p = s.page(t, luca, c.ID); p.Sections[0].Title != "Tutto" {
		t.Errorf("section title = %q", p.Sections[0].Title)
	}
}

func TestSetsGoInsideSets(t *testing.T) {
	s := newSite(t)
	tech := s.create(t, admin, Set, "Video di Tecnologia", 0)
	docker := s.create(t, admin, Set, "Docker", tech.ID)
	linux := s.create(t, admin, Set, "Linux", tech.ID)
	deep := s.create(t, admin, Set, "Dentro Docker", docker.ID)
	p := s.page(t, luca, tech.ID)
	if len(p.Children) != 2 || p.Children[0].ID != docker.ID || p.Collection.Children != 2 {
		t.Fatalf("children = %+v", p.Children)
	}
	if got := s.page(t, luca, deep.ID).Path; len(got) != 2 || got[0].ID != tech.ID || got[1].ID != docker.ID {
		t.Errorf("path = %+v", got)
	}
	must(t, s.do(t, admin, http.MethodPut, "/api/collections/order", fmt.Sprintf(`{"ids": [%d, %d]}`, linux.ID, docker.ID)), http.StatusNoContent)
	if p = s.page(t, luca, tech.ID); p.Children[0].ID != linux.ID {
		t.Errorf("after ordering = %+v", p.Children)
	}
	// Never inside itself.
	if rec := s.do(t, admin, http.MethodPut, fmt.Sprintf("/api/collections/%d/parent", tech.ID), fmt.Sprintf(`{"parent": %d}`, deep.ID)); rec.Code != http.StatusBadRequest {
		t.Errorf("a set inside its own set: %d %s, want 400", rec.Code, rec.Body)
	}
	must(t, s.do(t, admin, http.MethodPut, fmt.Sprintf("/api/collections/%d/parent", linux.ID), fmt.Sprintf(`{"parent": %d}`, docker.ID)), http.StatusNoContent)
	must(t, s.do(t, admin, http.MethodPut, fmt.Sprintf("/api/collections/%d/parent", deep.ID), `{"parent": 0}`), http.StatusNoContent)
	roots := decode[[]Collection](t, must(t, s.do(t, luca, http.MethodGet, "/api/collections?kind=set", ""), http.StatusOK))
	if len(roots) != 2 {
		t.Errorf("sets at the top = %+v", roots)
	}
	// Deleting a set deletes the ones inside.
	must(t, s.do(t, admin, http.MethodDelete, fmt.Sprintf("/api/collections/%d", tech.ID), ""), http.StatusNoContent)
	must(t, s.do(t, admin, http.MethodGet, fmt.Sprintf("/api/collections/%d", linux.ID), ""), http.StatusNotFound)
}

func TestAFolderBecomesACourseAndFollowsTheScan(t *testing.T) {
	s := newSite(t)
	v := map[string]int64{}
	for _, p := range []string{
		"Corsi/Docker/01 Intro.mp4",
		"Corsi/Docker/Modulo 10/1 fine.mp4",
		"Corsi/Docker/Modulo 2/10 rete.mp4",
		"Corsi/Docker/Modulo 2/2 immagini.mp4",
		"Corsi/Altro/x.mp4",
		"Viaggi/mare.mp4",
	} {
		v[p] = s.addVideo(t, p, 0)
	}
	uploaded := s.addVideo(t, "Corsi/Docker/di marco.mp4", marco)

	if rec := s.do(t, marco, http.MethodPost, "/api/admin/course-folders", `{"folder": "Corsi/Docker"}`); rec.Code != http.StatusForbidden {
		t.Errorf("a person marks a folder: %d, want 403", rec.Code)
	}
	for _, body := range []string{`{"folder": "/Corsi"}`, `{"folder": "Corsi/../x"}`, `{"folder": "Nessuna"}`} {
		if rec := s.do(t, admin, http.MethodPost, "/api/admin/course-folders", body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s, want 400", body, rec.Code, rec.Body)
		}
	}
	c := decode[Collection](t, must(t, s.do(t, admin, http.MethodPost, "/api/admin/course-folders", `{"folder": "Corsi/Docker"}`), http.StatusCreated))
	if c.Name != "Docker" || c.Folder == nil || *c.Folder != "Corsi/Docker" || c.SortMode != Auto || c.Kind != Course {
		t.Errorf("course = %+v", c)
	}
	for _, body := range []string{`{"folder": "Corsi"}`, `{"folder": "Corsi/Docker/Modulo 2"}`, `{"folder": "Corsi/Docker"}`} {
		if rec := s.do(t, admin, http.MethodPost, "/api/admin/course-folders", body); rec.Code != http.StatusConflict {
			t.Errorf("%s overlaps: %d %s, want 409", body, rec.Code, rec.Body)
		}
	}
	check := func(wantSections []string, want [][]int64) {
		t.Helper()
		p := s.page(t, luca, c.ID)
		var titles []string
		for _, sec := range p.Sections {
			titles = append(titles, sec.Title)
		}
		if !slices.Equal(titles, wantSections) {
			t.Errorf("sections = %q, want %q", titles, wantSections)
		}
		if !slices.Equal(ids(p.Videos), want[0]) {
			t.Errorf("videos before the sections = %v, want %v", ids(p.Videos), want[0])
		}
		for i, sec := range p.Sections {
			if i+1 < len(want) && !slices.Equal(ids(sec.Videos), want[i+1]) {
				t.Errorf("section %q = %v, want %v", sec.Title, ids(sec.Videos), want[i+1])
			}
		}
	}
	check([]string{"Modulo 2", "Modulo 10"}, [][]int64{
		{v["Corsi/Docker/01 Intro.mp4"]},
		{v["Corsi/Docker/Modulo 2/2 immagini.mp4"], v["Corsi/Docker/Modulo 2/10 rete.mp4"]},
		{v["Corsi/Docker/Modulo 10/1 fine.mp4"]},
	})
	if got := s.listed(t, ""); slices.Contains(got, v["Corsi/Docker/01 Intro.mp4"]) || !slices.Contains(got, uploaded) {
		t.Errorf("Home = %v: the course's videos must leave it, Marco's upload stays his", got)
	}

	// New files: in their place, a new folder becomes a new section.
	v["3"] = s.addVideo(t, "Corsi/Docker/Modulo 2/3 volumi.mp4", 0)
	v["m3"] = s.addVideo(t, "Corsi/Docker/Modulo 3/1 compose.mp4", 0)
	if changed, err := SyncFolders(context.Background(), s.db, s.now); err != nil || !changed {
		t.Fatalf("sync = %v, %v", changed, err)
	}
	check([]string{"Modulo 2", "Modulo 3", "Modulo 10"}, [][]int64{
		{v["Corsi/Docker/01 Intro.mp4"]},
		{v["Corsi/Docker/Modulo 2/2 immagini.mp4"], v["3"], v["Corsi/Docker/Modulo 2/10 rete.mp4"]},
		{v["m3"]},
		{v["Corsi/Docker/Modulo 10/1 fine.mp4"]},
	})
	if changed, err := SyncFolders(context.Background(), s.db, s.now); err != nil || changed {
		t.Errorf("a second sync = %v, %v: nothing changed", changed, err)
	}

	// The order by hand wins: a new video then goes at the end of its section.
	sec := s.page(t, luca, c.ID).Sections[0]
	must(t, s.do(t, admin, http.MethodPut, fmt.Sprintf("/api/collections/%d/videos/order", c.ID),
		fmt.Sprintf(`{"section": %d, "videos": [%d, %d, %d]}`, sec.ID, v["Corsi/Docker/Modulo 2/10 rete.mp4"], v["3"], v["Corsi/Docker/Modulo 2/2 immagini.mp4"])),
		http.StatusNoContent)
	v["1"] = s.addVideo(t, "Corsi/Docker/Modulo 2/1 primo.mp4", 0)
	if _, err := SyncFolders(context.Background(), s.db, s.now); err != nil {
		t.Fatal(err)
	}
	if got := ids(s.page(t, luca, c.ID).Sections[0].Videos); !slices.Equal(got, []int64{v["Corsi/Docker/Modulo 2/10 rete.mp4"], v["3"], v["Corsi/Docker/Modulo 2/2 immagini.mp4"], v["1"]}) {
		t.Errorf("manual order = %v", got)
	}
	// Back to the natural order.
	must(t, s.do(t, admin, http.MethodPut, fmt.Sprintf("/api/collections/%d", c.ID), `{"sortMode": "auto"}`), http.StatusNoContent)
	if got := ids(s.page(t, luca, c.ID).Sections[0].Videos); !slices.Equal(got, []int64{v["1"], v["Corsi/Docker/Modulo 2/2 immagini.mp4"], v["3"], v["Corsi/Docker/Modulo 2/10 rete.mp4"]}) {
		t.Errorf("natural order again = %v", got)
	}

	// By hand, nothing goes in or out: the folder decides.
	if rec := s.put(t, admin, c.ID, v["Viaggi/mare.mp4"], ""); rec.Code != http.StatusConflict {
		t.Errorf("a video put in by hand: %d, want 409", rec.Code)
	}
	if rec := s.do(t, admin, http.MethodDelete, fmt.Sprintf("/api/collections/%d/videos/%d", c.ID, v["1"]), ""); rec.Code != http.StatusConflict {
		t.Errorf("a video taken out by hand: %d, want 409", rec.Code)
	}

	// A file moved out of the folder leaves the course; a missing one waits.
	if _, err := s.db.Exec(`UPDATE videos SET path = 'Viaggi/intro.mp4', folder_category = 'Viaggi' WHERE id = ?`, v["Corsi/Docker/01 Intro.mp4"]); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec(`UPDATE videos SET path = 'Altrove/fine.mp4', missing_since = 5 WHERE id = ?`, v["Corsi/Docker/Modulo 10/1 fine.mp4"]); err != nil {
		t.Fatal(err)
	}
	if _, err := SyncFolders(context.Background(), s.db, s.now); err != nil {
		t.Fatal(err)
	}
	p := s.page(t, admin, c.ID)
	if len(p.Videos) != 0 {
		t.Errorf("the video moved out is still in: %v", ids(p.Videos))
	}
	var still bool
	if err := s.db.QueryRow(`SELECT EXISTS (SELECT 1 FROM collection_items WHERE video_id = ?)`, v["Corsi/Docker/Modulo 10/1 fine.mp4"]).Scan(&still); err != nil || !still {
		t.Errorf("the missing video left the course: %v %v", still, err)
	}
	if got := s.listed(t, "?category=Viaggi"); !slices.Contains(got, v["Corsi/Docker/01 Intro.mp4"]) {
		t.Errorf("the video moved out is not back in its category: %v", got)
	}

	folders := decode[[]FolderCourse](t, must(t, s.do(t, admin, http.MethodGet, "/api/admin/course-folders", ""), http.StatusOK))
	if len(folders) != 1 || folders[0].Folder != "Corsi/Docker" || folders[0].Course.ID != c.ID {
		t.Errorf("course folders = %+v", folders)
	}
	// The folder is a category again.
	must(t, s.do(t, admin, http.MethodDelete, fmt.Sprintf("/api/admin/course-folders/%d", c.ID), ""), http.StatusNoContent)
	if got := s.listed(t, "?category="+url.QueryEscape("Corsi/Docker/Modulo 2")); len(got) != 4 {
		t.Errorf("category after unmarking = %v", got)
	}
}

func TestFolderNamesWithoutNumbersKeepTheOrderByHand(t *testing.T) {
	s := newSite(t)
	s.addVideo(t, "Ricette/pasta.mp4", 0)
	s.addVideo(t, "Ricette/brodo.mp4", 0)
	c := decode[Collection](t, must(t, s.do(t, admin, http.MethodPost, "/api/admin/course-folders",
		`{"folder": "Ricette", "name": "Cucina"}`), http.StatusCreated))
	if c.Name != "Cucina" || c.SortMode != Manual || c.Videos != 2 {
		t.Errorf("course = %+v", c)
	}
}

// The video's page learns the course or set around it, with the lessons;
// a video the person may not open is in none, as far as they learn.
func TestTheCourseAroundAVideo(t *testing.T) {
	s := newSite(t)
	a := s.addVideo(t, "Corsi/uno.mp4", 0)
	b := s.addVideo(t, "Corsi/due.mp4", 0)
	alone := s.addVideo(t, "Viaggi/mare.mp4", 0)
	course := s.create(t, admin, Course, "Corso", 0)
	must(t, s.put(t, admin, course.ID, a, ""), http.StatusNoContent)
	must(t, s.put(t, admin, course.ID, b, ""), http.StatusNoContent)

	place := func(user, video int64) Place {
		return decode[Place](t, must(t, s.do(t, user, http.MethodGet, fmt.Sprintf("/api/videos/%d/collection", video), ""), http.StatusOK))
	}
	got := place(luca, b)
	if got.Page == nil || got.Page.Collection.ID != course.ID || !slices.Equal(ids(got.Page.Videos), []int64{a, b}) {
		t.Fatalf("place of a lesson = %+v", got.Page)
	}
	if p := got.Page.Collection.Progress; p == nil || p.Total != 2 || p.Next == nil || *p.Next != a {
		t.Errorf("progress = %+v", p)
	}
	if got := place(luca, alone); got.Page != nil {
		t.Errorf("a video in no course: %+v", got.Page)
	}
	// Hidden from Luca: as if it were in nothing.
	if _, err := s.db.Exec(`UPDATE videos SET hidden_at = 1 WHERE id = ?`, a); err != nil {
		t.Fatal(err)
	}
	if got := place(luca, a); got.Page != nil {
		t.Errorf("a video Luca may not open: %+v", got.Page)
	}
	if rec := s.do(t, 0, http.MethodGet, fmt.Sprintf("/api/videos/%d/collection", b), ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("nobody: %d, want 401", rec.Code)
	}
}

// The Libreria says who may make courses and sets, and lists for the
// "add to" choice every one the person may change, at any place.
func TestWhoMayMakeAndWhereTheyMayPut(t *testing.T) {
	s := newSite(t)
	s.addVideo(t, "upload/marco.mp4", marco)
	for user, want := range map[int64]bool{admin: true, marco: true, luca: false} {
		ov := decode[Overview](t, must(t, s.do(t, user, http.MethodGet, "/api/collections/overview", ""), http.StatusOK))
		if ov.CanCreate != want {
			t.Errorf("user %d canCreate = %v, want %v", user, ov.CanCreate, want)
		}
	}
	top := s.create(t, marco, Set, "Di Marco", 0)
	inner := s.create(t, marco, Set, "Dentro", top.ID)
	house := s.create(t, admin, Set, "Della casa", 0)
	editable := func(user int64) []int64 {
		list := decode[[]Collection](t, must(t, s.do(t, user, http.MethodGet, "/api/collections?editable=1", ""), http.StatusOK))
		var out []int64
		for _, c := range list {
			out = append(out, c.ID)
		}
		slices.Sort(out)
		return out
	}
	if got := editable(marco); !slices.Equal(got, []int64{top.ID, inner.ID}) {
		t.Errorf("Marco may change %v", got)
	}
	if got := editable(admin); !slices.Equal(got, []int64{top.ID, inner.ID, house.ID}) {
		t.Errorf("the administrator may change %v", got)
	}
	if got := editable(luca); len(got) != 0 {
		t.Errorf("Luca may change %v", got)
	}
}
