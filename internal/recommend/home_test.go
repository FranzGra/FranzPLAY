package recommend

import (
	"fmt"
	"slices"
	"testing"
)

// Of a course "Potrebbe piacerti" suggests only the first lesson, one
// card for the course, while the person has not started it; and not when
// "Ultimi arrivati" already shows it (decision 0028).
func TestRecommendedSuggestsTheFirstLessonOfACourseNotStarted(t *testing.T) {
	s := newSite(t)
	seen := s.addVideo(t, "Mare", "Vacanze", 1)
	first := s.addVideo(t, "Lezione uno", "Vacanze", 2)
	second := s.addVideo(t, "Lezione due", "Vacanze", 3)
	// Twelve newer videos fill "Ultimi arrivati": the lesson is not there.
	for i := range latestRow {
		s.addVideo(t, fmt.Sprintf("Nuovo %d", i), "Altro", int64(100+i))
	}
	s.like(t, giulia, seen)
	s.exec(t, `INSERT INTO collections (id, kind, name, created_at, updated_at) VALUES (1, 'course', 'Corso', 1, 1)`)
	s.exec(t, `INSERT INTO collection_items (video_id, collection_id, position, added_at) VALUES (?, 1, 2, 1), (?, 1, 1, 1)`, second, first)

	got := s.picks(t, giulia, "/api/recommended")
	want := []answered{{first, YourCategory}}
	if !slices.Equal(got, want) {
		t.Errorf("recommended = %v, want only the first lesson %v", got, want)
	}

	// Started (any lesson watched), the course goes in "Corsi in corso".
	s.watch(t, giulia, second, false)
	if got := s.picks(t, giulia, "/api/recommended"); len(got) != 0 {
		t.Errorf("recommended once started = %v, want none", got)
	}
	// Marco did not start it: he may still be told about it.
	s.like(t, marco, seen)
	if got := s.picks(t, marco, "/api/recommended"); !slices.Contains(got, answered{first, YourCategory}) || slices.Contains(got, answered{second, YourCategory}) {
		t.Errorf("recommended for Marco = %v, want the first lesson only", got)
	}
}

func TestTheFirstLessonAmongTheNewestIsNotSuggestedTwice(t *testing.T) {
	s := newSite(t)
	seen := s.addVideo(t, "Mare", "Vacanze", 1)
	first := s.addVideo(t, "Lezione uno", "Vacanze", 50)
	s.like(t, giulia, seen)
	s.exec(t, `INSERT INTO collections (id, kind, name, created_at, updated_at) VALUES (1, 'course', 'Corso', 1, 1)`)
	s.exec(t, `INSERT INTO collection_items (video_id, collection_id, position, added_at) VALUES (?, 1, 1, 1)`, first)
	if got := s.picks(t, giulia, "/api/recommended"); len(got) != 0 {
		t.Errorf("recommended = %v, want none: the lesson is in Ultimi arrivati", got)
	}
}

func TestNewestOnHome(t *testing.T) {
	all := []Video{
		{ID: 1, AddedAt: 10},
		{ID: 2, AddedAt: 40, InCourse: true, Collection: 7}, // a lesson after the first
		{ID: 3, AddedAt: 30, InCourse: true, FirstLesson: true, Collection: 7},
		{ID: 4, AddedAt: 20, InCourse: true, FirstLesson: true, Collection: 8}, // started
		{ID: 5, AddedAt: 5},
	}
	got := newestOnHome(all, map[int64]bool{8: true}, 2)
	if len(got) != 2 || !got[3] || !got[1] {
		t.Errorf("newest on the Home = %v, want 3 and 1", got)
	}
}
