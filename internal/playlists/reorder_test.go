package playlists

import (
	"fmt"
	"net/http"
	"testing"
)

func TestReorderAList(t *testing.T) {
	s := newSite(t)
	p := s.create(t, giulia, "Ordine")
	a, b, c := s.addVideo(t, "a"), s.addVideo(t, "b"), s.addVideo(t, "c")
	for _, v := range []int64{a, b, c} {
		s.must(t, s.do(t, giulia, http.MethodPut, fmt.Sprintf("%s/videos/%d", path(p.ID), v), ""), http.StatusNoContent)
	}
	// b goes missing: the person does not see it, and it keeps its place.
	s.exec(t, `UPDATE videos SET missing_since = 1 WHERE id = ?`, b)
	s.must(t, s.do(t, giulia, http.MethodPut, path(p.ID)+"/videos/order", fmt.Sprintf(`{"videos": [%d, %d]}`, c, a)), http.StatusNoContent)
	if got := s.ids(t, giulia, p.ID); !sameIDs(got, []int64{c, a}) {
		t.Errorf("order = %v", got)
	}
	s.exec(t, `UPDATE videos SET missing_since = NULL WHERE id = ?`, b)
	if got := s.ids(t, giulia, p.ID); !sameIDs(got, []int64{c, b, a}) {
		t.Errorf("order with b back = %v", got)
	}
	for _, body := range []string{`{"videos": []}`, fmt.Sprintf(`{"videos": [%d, %d]}`, a, a), `{"videos": [99999]}`} {
		if rec := s.do(t, giulia, http.MethodPut, path(p.ID)+"/videos/order", body); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s, want 400", body, rec.Code, rec.Body)
		}
	}
	if rec := s.do(t, marco, http.MethodPut, path(p.ID)+"/videos/order", fmt.Sprintf(`{"videos": [%d]}`, a)); rec.Code != http.StatusForbidden && rec.Code != http.StatusNotFound {
		t.Errorf("Marco orders Giulia's list: %d", rec.Code)
	}
}
