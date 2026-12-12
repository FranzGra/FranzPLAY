package natural

import (
	"slices"
	"testing"
)

func TestSortsNamesAsPeopleDo(t *testing.T) {
	for _, tc := range []struct {
		name string
		in   []string
		want []string
	}{
		{"numbers as numbers", []string{"Lezione 10", "Lezione 2", "Lezione 1"},
			[]string{"Lezione 1", "Lezione 2", "Lezione 10"}},
		{"leading zeros", []string{"10 - Fine", "02 - Setup", "01 - Intro"},
			[]string{"01 - Intro", "02 - Setup", "10 - Fine"}},
		{"case does not matter", []string{"beta", "Alfa", "Gamma"},
			[]string{"Alfa", "beta", "Gamma"}},
		{"accents next to their letter", []string{"Etica", "Èra", "Fine", "era"},
			[]string{"era", "Èra", "Etica", "Fine"}},
		{"words then numbers", []string{"Modulo 3/Parte 10", "Modulo 3/Parte 9", "Modulo 12/Parte 1"},
			[]string{"Modulo 3/Parte 9", "Modulo 3/Parte 10", "Modulo 12/Parte 1"}},
		{"numbers before letters", []string{"Appendice", "2 Setup", "1 Intro"},
			[]string{"1 Intro", "2 Setup", "Appendice"}},
		{"shorter first", []string{"Corso parte", "Corso"}, []string{"Corso", "Corso parte"}},
		{"huge numbers", []string{"x 100000000000000000000001", "x 99999999999999999999999"},
			[]string{"x 99999999999999999999999", "x 100000000000000000000001"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := slices.Clone(tc.in)
			slices.SortFunc(got, Compare)
			if !slices.Equal(got, tc.want) {
				t.Errorf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestEqualNamesHaveAFixedOrder(t *testing.T) {
	a, b := slices.Clone([]string{"a1", "A01", "a01"}), []string{"a01", "A01", "a1"}
	slices.SortFunc(a, Compare)
	slices.SortFunc(b, Compare)
	if !slices.Equal(a, b) {
		t.Errorf("%q and %q: the order depends on the input", a, b)
	}
	if Compare("x", "x") != 0 || !Less("a", "b") || Less("b", "a") {
		t.Error("Compare and Less disagree")
	}
}

func TestHasNumber(t *testing.T) {
	if !HasNumber("Lezione 3") || HasNumber("Introduzione") {
		t.Error("HasNumber is wrong")
	}
}
