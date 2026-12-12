// Package natural puts names in the order people expect: "Lezione 2"
// before "Lezione 10", "01 - Intro" before "02 - Setup", and "Èra" next
// to "era". Capital letters and accents do not change the order.
package natural

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Compare returns -1 when a goes before b, 1 when after, 0 when they are
// the same text. Runs of digits compare as numbers ("9" < "10"); the rest
// compares letter by letter, without case and accents. Two names equal
// in that way ("a1" and "A01") are put in a fixed order all the same, so
// sorting never depends on the order things came in.
func Compare(a, b string) int {
	if c := compareKeys(a, b); c != 0 {
		return c
	}
	return strings.Compare(a, b)
}

// Less reports whether a goes before b.
func Less(a, b string) bool { return Compare(a, b) < 0 }

// HasNumber reports whether a name has a digit: names with numbers tell
// their order by themselves ("Lezione 3").
func HasNumber(name string) bool {
	return strings.IndexFunc(name, unicode.IsDigit) >= 0
}

func compareKeys(a, b string) int {
	for a != "" && b != "" {
		ra, _ := utf8.DecodeRuneInString(a)
		rb, _ := utf8.DecodeRuneInString(b)
		da, db := isDigit(ra), isDigit(rb)
		switch {
		case da && db:
			na, restA := digits(a)
			nb, restB := digits(b)
			if c := compareNumbers(na, nb); c != 0 {
				return c
			}
			a, b = restA, restB
		case da != db:
			// A number goes before letters: "2 Setup" before "Appendice".
			if da {
				return -1
			}
			return 1
		default:
			fa, fb := fold(ra), fold(rb)
			if fa != fb {
				if fa < fb {
					return -1
				}
				return 1
			}
			a, b = a[utf8.RuneLen(ra):], b[utf8.RuneLen(rb):]
		}
	}
	switch {
	case a == "" && b == "":
		return 0
	case a == "":
		return -1
	default:
		return 1
	}
}

// isDigit is true for 0 to 9 only: other scripts' digits are letters here.
func isDigit(r rune) bool { return r >= '0' && r <= '9' }

// digits splits s into its leading run of digits and the rest.
func digits(s string) (number, rest string) {
	i := 0
	for i < len(s) && isDigit(rune(s[i])) {
		i++
	}
	return s[:i], s[i:]
}

// compareNumbers compares two runs of digits as numbers, of any length.
func compareNumbers(a, b string) int {
	a, b = strings.TrimLeft(a, "0"), strings.TrimLeft(b, "0")
	if len(a) != len(b) {
		if len(a) < len(b) {
			return -1
		}
		return 1
	}
	return strings.Compare(a, b)
}

// fold turns a letter into its small letter without accents: "À" → "a".
func fold(r rune) rune {
	r = unicode.ToLower(r)
	if f, ok := accents[r]; ok {
		return f
	}
	return r
}

// accents are the letters with accents of the languages of Western
// Europe, and their plain letter.
var accents = func() map[rune]rune {
	m := map[rune]rune{}
	for plain, with := range map[rune]string{
		'a': "àáâãäåāăą",
		'c': "çćĉċč",
		'd': "ď",
		'e': "èéêëēĕėęě",
		'g': "ĝğġģ",
		'h': "ĥ",
		'i': "ìíîïĩīĭįı",
		'j': "ĵ",
		'k': "ķ",
		'l': "ĺļľł",
		'n': "ñńņň",
		'o': "òóôõöøōŏő",
		'r': "ŕŗř",
		's': "śŝşšß",
		't': "ţť",
		'u': "ùúûüũūŭůűų",
		'w': "ŵ",
		'y': "ýÿŷ",
		'z': "źżž",
	} {
		for _, r := range with {
			m[r] = plain
		}
	}
	return m
}()
