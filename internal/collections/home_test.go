package collections

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/FranzGra/FranzPLAY/internal/catalog"
	"github.com/FranzGra/FranzPLAY/internal/users"
)

// home returns the videos of /api/videos?home=1&… as user sees them: the
// catalog knows who asks from users.FromContext.
func (s *site) home(t *testing.T, user int64, query string) []catalog.Video {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/videos?home=1"+query, nil)
	ctx := context.WithValue(req.Context(), userKey{}, user)
	req = req.WithContext(users.NewContext(ctx, users.Account{ID: user, Name: fmt.Sprint(user)}))
	rec := httptest.NewRecorder()
	s.mux.ServeHTTP(rec, req)
	return decode[struct {
		Videos []catalog.Video `json:"videos"`
	}](t, must(t, rec, http.StatusOK)).Videos
}

func videoIDs(videos []catalog.Video) []int64 {
	out := []int64{}
	for _, v := range videos {
		out = append(out, v.ID)
	}
	return out
}

func (s *site) watched(t *testing.T, user, video int64, position int64, finished bool, at int64) {
	t.Helper()
	if _, err := s.db.Exec(`INSERT INTO watch_progress (user_id, video_id, position, finished, updated_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (user_id, video_id) DO UPDATE SET position = excluded.position, finished = excluded.finished, updated_at = excluded.updated_at`,
		user, video, position, finished, at); err != nil {
		t.Fatal(err)
	}
}

func (s *site) upNext(t *testing.T, user int64) []UpNext {
	t.Helper()
	return decode[[]UpNext](t, must(t, s.do(t, user, http.MethodGet, "/api/collections/up-next", ""), http.StatusOK))
}

// The Home (decision 0028) shows the videos of a set, labelled with it,
// and of a course the person has not started only the first lesson. Once
// started, the course is in "Corsi in corso" with the lesson to watch
// next; finished, it is nowhere on the Home. The categories do not change.
func TestTheHomeShowsSetsAndOneLessonOfEachCourse(t *testing.T) {
	s := newSite(t)
	single := s.addVideo(t, "Viaggi/mare.mp4", 0)
	inSet := s.addVideo(t, "Viaggi/monti.mp4", 0)
	l := []int64{s.addVideo(t, "Corso/a.mp4", 0), s.addVideo(t, "Corso/b.mp4", 0), s.addVideo(t, "Corso/c.mp4", 0)}
	set := s.create(t, admin, Set, "Estate", 0)
	must(t, s.put(t, admin, set.ID, inSet, ""), http.StatusNoContent)
	course := s.create(t, admin, Course, "Docker", 0)
	sec := decode[Section](t, must(t, s.do(t, admin, http.MethodPost, fmt.Sprintf("/api/collections/%d/sections", course.ID), `{"title": "Uno"}`), http.StatusCreated))
	// The first lesson is the first in order, not the first put in.
	must(t, s.put(t, admin, course.ID, l[1], fmt.Sprintf(`{"section": %d}`, sec.ID)), http.StatusNoContent)
	must(t, s.put(t, admin, course.ID, l[2], fmt.Sprintf(`{"section": %d}`, sec.ID)), http.StatusNoContent)
	must(t, s.put(t, admin, course.ID, l[0], ""), http.StatusNoContent)

	got := s.home(t, luca, "")
	if ids := videoIDs(got); len(ids) != 3 || !slices.Contains(ids, single) || !slices.Contains(ids, inSet) || !slices.Contains(ids, l[0]) {
		t.Fatalf("Home = %v, want %d, %d and the first lesson %d", ids, single, inSet, l[0])
	}
	for _, v := range got {
		switch v.ID {
		case single:
			if v.Collection != nil {
				t.Errorf("a single video says it is in %+v", v.Collection)
			}
		case inSet:
			if c := v.Collection; c == nil || c.Kind != "set" || c.Name != "Estate" || c.ID != set.ID || c.Lesson != nil {
				t.Errorf("video of the set: %+v", c)
			}
		case l[0]:
			if c := v.Collection; c == nil || c.Kind != "course" || c.Name != "Docker" || c.Lesson == nil || *c.Lesson != (catalog.Lesson{Number: 1, Total: 3}) {
				t.Errorf("first lesson: %+v", c)
			}
		}
	}
	if ids := videoIDs(s.home(t, luca, "&order=random&seed=9")); len(ids) != 3 {
		t.Errorf("Home in a mixed order = %v", ids)
	}
	// The categories and the plain list stay as decision 0026 says.
	if ids := s.listed(t, "?category=Viaggi"); !slices.Equal(ids, []int64{single}) {
		t.Errorf("category = %v, want only %d", ids, single)
	}
	if ids := s.listed(t, ""); !slices.Equal(ids, []int64{single}) {
		t.Errorf("plain list = %v, want only %d", ids, single)
	}
	for _, q := range []string{"&category=Viaggi", "&q=mare", "&shared=1", "&uploader=2"} {
		if rec := s.do(t, luca, http.MethodGet, "/api/videos?home=1"+q, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("home with %s: %d, want 400", q, rec.Code)
		}
	}
	if len(s.upNext(t, luca)) != 0 {
		t.Error("a course not started is in Corsi in corso")
	}

	// Luca opens the first lesson: the course is started. The Home leaves
	// the first lesson out, Corsi in corso has the second.
	s.watched(t, luca, l[0], 0, false, 10)
	if ids := videoIDs(s.home(t, luca, "")); slices.Contains(ids, l[0]) || len(ids) != 2 {
		t.Errorf("Home once started = %v", ids)
	}
	next := s.upNext(t, luca)
	if len(next) != 1 || next[0].Course.ID != course.ID || next[0].Video.ID != l[1] ||
		next[0].Video.Collection == nil || *next[0].Video.Collection.Lesson != (catalog.Lesson{Number: 2, Total: 3}) {
		t.Fatalf("up next = %+v, want lesson 2 of 3", next)
	}
	// Marco did not start it: he still sees the first lesson.
	if ids := videoIDs(s.home(t, marco, "")); !slices.Contains(ids, l[0]) {
		t.Errorf("Marco's Home = %v, want the first lesson", ids)
	}

	// Lesson 2 left halfway is in Continua a guardare: Corsi in corso has
	// the third one, never the same card twice.
	s.watched(t, luca, l[1], 42, false, 20)
	if next := s.upNext(t, luca); len(next) != 1 || next[0].Video.ID != l[2] {
		t.Errorf("up next after half of lesson 2 = %+v, want lesson 3", next)
	}
	// All finished: nothing on the Home.
	for i, v := range l {
		s.watched(t, luca, v, 0, true, int64(30+i))
	}
	if next := s.upNext(t, luca); len(next) != 0 {
		t.Errorf("up next of a finished course = %+v", next)
	}
	if ids := videoIDs(s.home(t, luca, "")); len(ids) != 2 {
		t.Errorf("Home once finished = %v", ids)
	}
	if rec := s.do(t, 0, http.MethodGet, "/api/collections/up-next", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("nobody: %d, want 401", rec.Code)
	}
}

func TestLessonUpNext(t *testing.T) {
	ids := []int64{1, 2, 3, 4}
	for _, c := range []struct {
		name string
		seen map[int64]watched
		want int64
	}{
		{"not started", map[int64]watched{}, 0},
		{"opened the first", map[int64]watched{1: {at: 5}}, 2},
		{"finished the first two", map[int64]watched{1: {finished: true, at: 5}, 2: {finished: true, at: 6}}, 3},
		{"half of the second", map[int64]watched{1: {finished: true, at: 5}, 2: {seconds: 40, at: 6}}, 3},
		{"skipped ahead to the last", map[int64]watched{4: {finished: true, at: 9}}, 1},
		{"back to the first, the rest done", map[int64]watched{1: {finished: true, at: 9}, 2: {finished: true, at: 1}, 3: {at: 2}, 4: {finished: true, at: 3}}, 3},
		{"only the one halfway left", map[int64]watched{1: {finished: true}, 2: {finished: true}, 3: {finished: true}, 4: {seconds: 40, at: 9}}, 0},
		{"all finished", map[int64]watched{1: {finished: true}, 2: {finished: true}, 3: {finished: true}, 4: {finished: true}}, 0},
	} {
		if got := lessonUpNext(ids, c.seen); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
}
