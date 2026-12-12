// Package collections keeps the courses and the sets of the library
// (decision 0026). A course is videos in a set order, in sections, with
// how far each person got; a set is videos and other sets, put together
// by hand. A video is in at most one of them: there it leaves its
// category, the Home and the single videos of its channel.
//
// The administrator makes and changes any of them, and can mark a folder
// of the video folders as a course, which the scan then keeps in line. A
// person with videos of their own makes courses and sets of those videos
// only, and changes only their own.
package collections

import (
	"errors"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// lessonUpNext picks the lesson to watch next in a course, from its videos
// in order and how far the person got in each (decision 0028): the first
// one not finished after the one watched last (opened, left halfway or
// finished), else the first one not finished from the start. 0 when the
// person has not started the course, or finished it: then the Home shows
// its first lesson, or nothing. A lesson left halfway is in "Continua a
// guardare": never this one too, so the same card is not in two rows.
func lessonUpNext(ids []int64, seen map[int64]watched) int64 {
	last, lastAt := -1, int64(0)
	for i, id := range ids {
		if w, ok := seen[id]; ok && (last < 0 || w.at >= lastAt) {
			last, lastAt = i, w.at
		}
	}
	if last < 0 {
		return 0
	}
	halfway := seen[ids[last]].seconds > 0 && !seen[ids[last]].finished
	for _, id := range append(slices.Clone(ids[last+1:]), ids[:last+1]...) {
		if !seen[id].finished && !(halfway && id == ids[last]) {
			return id
		}
	}
	return 0
}

// Kind tells a course from a set.
type Kind string

// The kinds of collection.
const (
	Course Kind = "course" // videos in a set order, in sections
	Set    Kind = "set"    // videos and other sets
)

// SortMode says who decides the order of a course.
type SortMode string

// The ways a course is ordered.
const (
	Auto   SortMode = "auto"   // the natural order of the names, kept at every scan
	Manual SortMode = "manual" // as people put it; the new videos at the end
)

// Limits: far more than a family needs, few enough to stay light.
const (
	maxNameLen        = 100  // characters of a name
	maxDescriptionLen = 2000 // characters of a description
	maxTitleLen       = 200  // characters of a section title
	maxCollections    = 500  // courses and sets per person
	maxVideos         = 5000 // videos per collection
	maxSections       = 300  // sections per course
	maxDepth          = 8    // sets inside sets
)

// Refusals.
var (
	errBadName        = errors.New("a name must have from 1 to 100 characters")
	errBadDescription = errors.New("a description must have at most 2000 characters")
	errBadTitle       = errors.New("a section title must have from 1 to 200 characters")
	errBadKind        = errors.New(`kind must be "course" or "set"`)
	errBadSortMode    = errors.New(`sortMode must be "auto" or "manual"`)
	errNotFound       = errors.New("course or set not found")
	errSectionMissing = errors.New("section not found")
	errVideoNotFound  = errors.New("video not found")
	errNoVideos       = errors.New("only people with videos of their own make courses and sets")
	errNotYours       = errors.New("only its owner or an administrator can change this")
	errNotYourVideo   = errors.New("you can put in only your own videos")
	errRootsAdmin     = errors.New("only an administrator orders the courses and sets of the library")
	errPlaced         = errors.New("the video is already in another course or set: take it out of there first")
	errFromFolder     = errors.New("the videos of a course made from a folder follow the folder: move the file instead")
	errBadParent      = errors.New("a set goes only inside another set of its owner, never inside itself")
	errTooDeep        = errors.New("too many sets one inside the other")
	errNoSections     = errors.New("only a course has sections")
	errBadOrder       = errors.New("the order must name each item once, all of the same place")
	errTooMany        = errors.New("too many courses and sets: delete one first")
	errFull           = errors.New("this is full: take something out first")
	errBadFolder      = errors.New("folder must be the path of a folder with videos, like \"Corsi/Docker\"")
	errFolderTaken    = errors.New("this folder, one inside it or one around it is already a course")
)

// cleanText checks a text typed by a person, once, on the way in: it must
// be valid text of 1 to most characters; control characters and repeated
// spaces go away.
func cleanText(text string, most int, bad error) (string, error) {
	if !utf8.ValidString(text) {
		return "", bad
	}
	clean := strings.Join(strings.FieldsFunc(text, func(r rune) bool {
		return unicode.IsSpace(r) || unicode.IsControl(r)
	}), " ")
	if n := utf8.RuneCountInString(clean); n < 1 || n > most {
		return "", bad
	}
	return clean, nil
}

// cleanDescription checks a description: it may be empty and keep its
// lines, but no other control character.
func cleanDescription(text string) (string, error) {
	if !utf8.ValidString(text) {
		return "", errBadDescription
	}
	clean := strings.Map(func(r rune) rune {
		if r == '\n' || !unicode.IsControl(r) {
			return r
		}
		return -1
	}, strings.ReplaceAll(text, "\r\n", "\n"))
	clean = strings.TrimSpace(clean)
	if utf8.RuneCountInString(clean) > maxDescriptionLen {
		return "", errBadDescription
	}
	return clean, nil
}

// cleanFolder checks the path of a folder inside the video folders, as
// the categories name them: "Corsi/Docker", never "/x", "a//b" or "..".
func cleanFolder(folder string) (string, error) {
	if !utf8.ValidString(folder) || folder == "" || len(folder) > 1000 {
		return "", errBadFolder
	}
	for part := range strings.SplitSeq(folder, "/") {
		if part == "" || part == "." || part == ".." || strings.TrimSpace(part) != part {
			return "", errBadFolder
		}
		for _, r := range part {
			if unicode.IsControl(r) || r == '\\' {
				return "", errBadFolder
			}
		}
	}
	return folder, nil
}

// slots puts ids in the order asked using the places they already hold:
// the first id asked takes the smallest place among them, and so on. What
// is not asked (a missing video the person does not see) stays where it is.
func slots(places map[int64]int64, order []int64) (map[int64]int64, bool) {
	seen := make(map[int64]bool, len(order))
	held := make([]int64, 0, len(order))
	for _, id := range order {
		p, ok := places[id]
		if !ok || seen[id] {
			return nil, false
		}
		seen[id] = true
		held = append(held, p)
	}
	slices.Sort(held)
	out := make(map[int64]int64, len(order))
	for i, id := range order {
		out[id] = held[i]
	}
	return out, true
}
