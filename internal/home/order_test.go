package home

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func (s *site) full(t *testing.T, rec *httptest.ResponseRecorder) Layout {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("got %d %s", rec.Code, rec.Body)
	}
	var l Layout
	if err := json.NewDecoder(rec.Body).Decode(&l); err != nil {
		t.Fatal(err)
	}
	return l
}

func TestNewPersonHasTheUsualOrder(t *testing.T) {
	s := newSite(t)
	l := s.full(t, s.do(giulia, http.MethodGet, "/api/home", ""))
	if !slices.Equal(l.Order, rows) || l.Hidden == nil || len(l.Hidden) != 0 {
		t.Errorf("order %v hidden %v, want %v and none hidden", l.Order, l.Hidden, rows)
	}
}

func TestOrderAndHiddenAreKeptForEachPerson(t *testing.T) {
	s := newSite(t)
	// Rows left out go after the others, in the usual order.
	l := s.full(t, s.do(giulia, http.MethodPut, "/api/home/order",
		`{"order":["courses","latest","continue"],"hidden":["recommended","liked"]}`))
	want := []Row{Courses, Latest, Continue, Saved, Liked, Recommended}
	if !slices.Equal(l.Order, want) {
		t.Errorf("order %v, want %v", l.Order, want)
	}
	if !slices.Equal(l.Hidden, []Row{Liked, Recommended}) {
		t.Errorf("hidden %v, want [liked recommended] in the order of the rows", l.Hidden)
	}
	if got := s.full(t, s.do(giulia, http.MethodGet, "/api/home", "")); !slices.Equal(got.Order, want) {
		t.Errorf("read again: %v, want %v", got.Order, want)
	}
	if got := s.full(t, s.do(marco, http.MethodGet, "/api/home", "")); !slices.Equal(got.Order, rows) || len(got.Hidden) != 0 {
		t.Errorf("Marco: %v %v, want his own usual Home", got.Order, got.Hidden)
	}
	// Saving again replaces everything.
	l = s.full(t, s.do(giulia, http.MethodPut, "/api/home/order", `{"order":[],"hidden":[]}`))
	if !slices.Equal(l.Order, rows) || len(l.Hidden) != 0 {
		t.Errorf("after an empty order: %v %v, want the usual", l.Order, l.Hidden)
	}
}

func TestCoursesCanBeClosed(t *testing.T) {
	s := newSite(t)
	l := s.full(t, s.do(giulia, http.MethodPut, "/api/home/rows/courses", `{"open":false}`))
	if !slices.Equal(l.Closed, []Row{Courses}) {
		t.Errorf("closed %v, want [courses]", l.Closed)
	}
}

// A row the database still has but FranzPLAY no longer shows is left out;
// one FranzPLAY has but the person never placed comes last, in sight.
func TestUnknownAndNewRows(t *testing.T) {
	s := newSite(t)
	if _, err := s.db.Exec(`INSERT INTO home_row_order (user_id, row, position, hidden) VALUES
		(1, 'latest', 0, 0), (1, 'continue', 1, 1)`); err != nil {
		t.Fatal(err)
	}
	l := s.full(t, s.do(giulia, http.MethodGet, "/api/home", ""))
	want := []Row{Latest, Continue, Saved, Liked, Courses, Recommended}
	if !slices.Equal(l.Order, want) || !slices.Equal(l.Hidden, []Row{Continue}) {
		t.Errorf("order %v hidden %v, want %v and [continue]", l.Order, l.Hidden, want)
	}
	if _, err := s.db.Exec(`INSERT INTO home_row_order (user_id, row, position) VALUES (1, 'other', 9)`); err == nil {
		t.Error("the database accepted a row that does not exist")
	}
}

func TestOrderIsCheckedAtTheEdge(t *testing.T) {
	s := newSite(t)
	tests := []struct {
		name string
		user int64
		body string
		want int
	}{
		{"nobody logged in", 0, `{"order":[],"hidden":[]}`, http.StatusUnauthorized},
		{"unknown row", giulia, `{"order":["other"],"hidden":[]}`, http.StatusBadRequest},
		{"unknown hidden row", giulia, `{"order":[],"hidden":["other"]}`, http.StatusBadRequest},
		{"twice", giulia, `{"order":["liked","liked"],"hidden":[]}`, http.StatusBadRequest},
		{"no hidden", giulia, `{"order":[]}`, http.StatusBadRequest},
		{"no order", giulia, `{"hidden":[]}`, http.StatusBadRequest},
		{"other fields", giulia, `{"order":[],"hidden":[],"x":1}`, http.StatusBadRequest},
		{"not a list", giulia, `{"order":"liked","hidden":[]}`, http.StatusBadRequest},
	}
	for _, tt := range tests {
		if rec := s.do(tt.user, http.MethodPut, "/api/home/order", tt.body); rec.Code != tt.want {
			t.Errorf("%s: %d %s, want %d", tt.name, rec.Code, rec.Body, tt.want)
		}
	}
	if got := s.full(t, s.do(giulia, http.MethodGet, "/api/home", "")); !slices.Equal(got.Order, rows) {
		t.Errorf("after refusals: %v, want the usual order", got.Order)
	}
}

func TestResetGivesBackTheUsualHome(t *testing.T) {
	s := newSite(t)
	s.do(giulia, http.MethodPut, "/api/home/order", `{"order":["latest"],"hidden":["liked"]}`)
	s.do(giulia, http.MethodPut, "/api/home/rows/saved", `{"open":false}`)
	s.do(giulia, http.MethodPut, "/api/home/look", `{"columns":4,"size":3,"sections":"two"}`)
	s.do(marco, http.MethodPut, "/api/home/rows/saved", `{"open":false}`)

	l := s.full(t, s.do(giulia, http.MethodDelete, "/api/home", ""))
	if !slices.Equal(l.Order, rows) || len(l.Hidden) != 0 || len(l.Closed) != 0 || l.Look != DefaultLook {
		t.Errorf("after reset: %+v, want the usual Home", l)
	}
	if got := s.full(t, s.do(marco, http.MethodGet, "/api/home", "")); !slices.Equal(got.Closed, []Row{Saved}) {
		t.Errorf("Marco: closed %v, want his own [saved] untouched", got.Closed)
	}
}

func TestOrderGoesWithThePerson(t *testing.T) {
	s := newSite(t)
	s.full(t, s.do(giulia, http.MethodPut, "/api/home/order", `{"order":["liked"],"hidden":[]}`))
	if _, err := s.db.Exec(`DELETE FROM users WHERE id = 1`); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := s.db.QueryRow(`SELECT count(*) FROM home_row_order`).Scan(&n); err != nil || n != 0 {
		t.Errorf("rows left = %d (%v), want 0", n, err)
	}
}
