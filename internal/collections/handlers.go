package collections

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/FranzGra/FranzPLAY/internal/catalog"
	"github.com/FranzGra/FranzPLAY/internal/respond"
	"github.com/FranzGra/FranzPLAY/internal/users"
)

// videos is what this feature needs from the catalog.
type videos interface {
	ByIDs(ctx context.Context, ids []int64) ([]catalog.Video, error)
	ByIDsFor(ctx context.Context, ids []int64, viewer int64) ([]catalog.Video, error)
	Categories(ctx context.Context) ([]catalog.Category, error)
	CanOpen(ctx context.Context, videoID, viewer int64) (bool, error)
}

// Owner is the person who made a course or set.
type Owner struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// Progress is how far the person asking got in a course.
type Progress struct {
	Finished int    `json:"finished"` // videos watched to the end
	Total    int    `json:"total"`    // videos they may open
	Next     *int64 `json:"next"`     // the first video not finished; null = all finished (or none)
	Last     *int64 `json:"last"`     // the video watched most recently; null = none yet
}

// Collection is a course or a set as the API shows it.
type Collection struct {
	ID          int64    `json:"id"`
	Kind        Kind     `json:"kind"` // "course" or "set"
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Owner       *Owner   `json:"owner"`  // null = the site's own (a folder), or its maker left
	Parent      *int64   `json:"parent"` // the set it is in; null = at the top
	Folder      *string  `json:"folder"` // the folder it follows; null = made by hand
	SortMode    SortMode `json:"sortMode"`
	Videos      int      `json:"videos"`   // visible videos in it
	Children    int      `json:"children"` // sets inside it
	Cover       *string  `json:"cover"`    // the cover of its first video; null = none
	// Progress is only for a course: how far the person asking got.
	Progress  *Progress `json:"progress,omitempty"`
	CanEdit   bool      `json:"canEdit"` // the person asking may change it
	UpdatedAt time.Time `json:"updatedAt"`
}

// Crumb is a set around a collection.
type Crumb struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// Item is a video in a collection, with how far the person asking got.
type Item struct {
	catalog.Video
	Section  *int64 `json:"section"`  // null = before the sections
	Watched  int64  `json:"watched"`  // seconds where they stopped
	Finished bool   `json:"finished"` // watched to the end
}

// Section is a part of a course, with its videos in order.
type Section struct {
	ID     int64   `json:"id"`
	Title  string  `json:"title"`
	Folder *string `json:"folder"` // the folder inside the course it comes from; null = made by hand
	Videos []Item  `json:"videos"`
}

// Page is a course or a set with what is inside, in order.
type Page struct {
	Collection Collection   `json:"collection"`
	Path       []Crumb      `json:"path"`     // the sets around it, from the top
	Videos     []Item       `json:"videos"`   // the videos in no section (all of a set's)
	Sections   []Section    `json:"sections"` // a course's sections; [] for a set
	Children   []Collection `json:"children"` // the sets inside a set
}

// Overview is the page "Libreria": every video, by category, course and set.
type Overview struct {
	Categories []catalog.Category `json:"categories"` // the videos in no course or set
	Courses    []Collection       `json:"courses"`    // at the top, in order
	Sets       []Collection       `json:"sets"`       // at the top, in order
	// CanCreate says the person asking may make courses and sets: an
	// administrator, or a person with videos of their own.
	CanCreate bool `json:"canCreate"`
}

// Place is where a video is, for its page: the course or set around it,
// with what is inside; null when it is in none.
type Place struct {
	Page *Page `json:"page"`
}

// UpNext is a course the person started and did not finish, with the
// lesson to watch next: the Home's row "Corsi in corso" (decision 0028).
type UpNext struct {
	Course Collection    `json:"course"`
	Video  catalog.Video `json:"video"` // with its collection and lesson number
}

// FolderCourse is a folder the administrator made a course.
type FolderCourse struct {
	Folder string     `json:"folder"`
	Course Collection `json:"course"`
}

type handlers struct {
	store  store
	videos videos
	logger *slog.Logger
	now    func() time.Time
	// account returns the logged-in person: users.FromContext, replaced
	// only in tests.
	account func(context.Context) (users.Account, bool)
	// changed is called when videos enter or leave the categories.
	changed func()
}

// Routes adds the courses and sets API to mux. Everybody logged in sees
// them all; the administrator changes any, a person with videos of their
// own makes and changes their own, with only their videos in them:
//
//	GET    /api/collections/overview                     the page "Libreria": {categories, courses, sets}
//	GET    /api/collections/up-next                      the courses I started and did not finish, each with
//	                                                     the lesson to watch next: [UpNext], in order
//	GET    /api/collections                              ?kind=course|set &parent=ID (default: the top) &owner=ID
//	                                                     (all of a person's, for their channel) &editable=1 (all
//	                                                     the ones the person asking may change, at any place): [Collection]
//	POST   /api/collections                              {kind, name, description?, parent?}: 201 Collection
//	GET    /api/collections/{id}                         Page: the collection, its sets around, videos, sections, sets inside
//	PUT    /api/collections/{id}                         {name?, description?, sortMode?}: 204
//	DELETE /api/collections/{id}                         with the sets inside; the videos go back to their categories: 204
//	PUT    /api/collections/{id}/parent                  {parent: ID or 0 for the top}: move a set: 204
//	PUT    /api/collections/order                        {ids}: order collections of the same place and kind: 204
//	POST   /api/collections/{id}/sections                {title}: 201 Section
//	PUT    /api/collections/{id}/sections/order          {ids}: 204
//	PUT    /api/collections/{id}/sections/{section}      {title}: 204
//	DELETE /api/collections/{id}/sections/{section}      its videos stay, before the sections: 204
//	PUT    /api/collections/{id}/videos/order            {section: ID or 0, videos: [ids]}: 204
//	PUT    /api/collections/{id}/videos/{video}          {section?: ID or 0, index?: n} (or no body): put in or move: 204
//	GET    /api/videos/{id}/collection                   {page: Page or null}: the course or set a video is in
//	DELETE /api/collections/{id}/videos/{video}          take out (any video, even not the owner's); it goes back to its category: 204
//	GET    /api/admin/course-folders                     [FolderCourse]
//	POST   /api/admin/course-folders                     {folder, name?}: make a course of a folder: 201 Collection
//	POST   /api/admin/course-folders/sync                follow the folders now: 204
//	DELETE /api/admin/course-folders/{id}                the folder is a category again: 204
func Routes(db *sql.DB, lookup videos, changed func(), logger *slog.Logger) func(mux *http.ServeMux) {
	return handlers{store: store{db: db}, videos: lookup, logger: logger, now: time.Now,
		account: users.FromContext, changed: changed}.routes
}

func (h handlers) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/collections/overview", h.overview)
	mux.HandleFunc("GET /api/collections/up-next", h.upNext)
	mux.HandleFunc("GET /api/collections", h.list)
	mux.HandleFunc("POST /api/collections", h.create)
	mux.HandleFunc("PUT /api/collections/order", h.orderBrothers)
	mux.HandleFunc("GET /api/collections/{id}", h.page)
	mux.HandleFunc("PUT /api/collections/{id}", h.change)
	mux.HandleFunc("DELETE /api/collections/{id}", h.remove)
	mux.HandleFunc("PUT /api/collections/{id}/parent", h.move)
	mux.HandleFunc("POST /api/collections/{id}/sections", h.addSection)
	mux.HandleFunc("PUT /api/collections/{id}/sections/order", h.orderSections)
	mux.HandleFunc("PUT /api/collections/{id}/sections/{section}", h.renameSection)
	mux.HandleFunc("DELETE /api/collections/{id}/sections/{section}", h.removeSection)
	mux.HandleFunc("PUT /api/collections/{id}/videos/order", h.orderVideos)
	mux.HandleFunc("PUT /api/collections/{id}/videos/{video}", h.place)
	mux.HandleFunc("DELETE /api/collections/{id}/videos/{video}", h.take)
	mux.HandleFunc("GET /api/videos/{id}/collection", h.placeOf)
	mux.HandleFunc("GET /api/admin/course-folders", h.only(h.folders))
	mux.HandleFunc("POST /api/admin/course-folders", h.only(h.markFolder))
	mux.HandleFunc("POST /api/admin/course-folders/sync", h.only(h.syncFolders))
	mux.HandleFunc("DELETE /api/admin/course-folders/{id}", h.only(h.unmarkFolder))
}

// user returns the logged-in person; it answers itself when nobody is.
func (h handlers) user(w http.ResponseWriter, r *http.Request) (users.Account, bool) {
	a, logged := h.account(r.Context())
	if !logged {
		respond.Error(w, r, h.logger, http.StatusUnauthorized, "login required")
		return users.Account{}, false
	}
	return a, true
}

// only lets only administrators through.
func (h handlers) only(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		who, ok := h.user(w, r)
		if !ok {
			return
		}
		if who.Role != users.Admin {
			respond.Error(w, r, h.logger, http.StatusForbidden, "administrators only")
			return
		}
		next(w, r)
	}
}

// canEdit says whether a person may change a collection: its owner, or an
// administrator.
func canEdit(a users.Account, c row) bool {
	return a.Role == users.Admin || (c.owner != 0 && c.owner == a.ID)
}

// parseID reads a positive id.
func parseID(s string) (int64, bool) {
	id, err := strconv.ParseInt(s, 10, 64)
	return id, err == nil && id > 0
}

// visible returns the collection of the address; it answers itself when
// there is none.
func (h handlers) visible(w http.ResponseWriter, r *http.Request) (users.Account, row, bool) {
	a, ok := h.user(w, r)
	if !ok {
		return a, row{}, false
	}
	id, ok := parseID(r.PathValue("id"))
	if !ok {
		h.fail(w, r, errNotFound)
		return a, row{}, false
	}
	c, err := h.store.get(r.Context(), id)
	if err != nil {
		h.fail(w, r, err)
		return a, row{}, false
	}
	return a, c, true
}

// editable returns the collection of the address if the person may change
// it; it answers itself otherwise.
func (h handlers) editable(w http.ResponseWriter, r *http.Request) (users.Account, row, bool) {
	a, c, ok := h.visible(w, r)
	if !ok {
		return a, row{}, false
	}
	if !canEdit(a, c) {
		h.fail(w, r, errNotYours)
		return a, row{}, false
	}
	return a, c, true
}

// fail answers an error: a refusal the person can understand, or an
// internal error.
func (h handlers) fail(w http.ResponseWriter, r *http.Request, err error) {
	status := 0
	switch {
	case errors.Is(err, errNotFound), errors.Is(err, errVideoNotFound), errors.Is(err, errSectionMissing):
		status = http.StatusNotFound
	case errors.Is(err, errBadName), errors.Is(err, errBadDescription), errors.Is(err, errBadTitle),
		errors.Is(err, errBadKind), errors.Is(err, errBadSortMode), errors.Is(err, errBadParent),
		errors.Is(err, errTooDeep), errors.Is(err, errNoSections), errors.Is(err, errBadOrder),
		errors.Is(err, errBadFolder):
		status = http.StatusBadRequest
	case errors.Is(err, errNotYours), errors.Is(err, errNoVideos), errors.Is(err, errNotYourVideo),
		errors.Is(err, errRootsAdmin):
		status = http.StatusForbidden
	case errors.Is(err, errPlaced), errors.Is(err, errFromFolder), errors.Is(err, errTooMany),
		errors.Is(err, errFull), errors.Is(err, errFolderTaken):
		status = http.StatusConflict
	default:
		respond.InternalError(w, r, h.logger, err)
		return
	}
	respond.Error(w, r, h.logger, status, err.Error())
}

// readJSON reads a small JSON body into v. Unknown fields are refused, so
// a typo in the interface is caught at once.
func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}

// bad answers a body that is not what the address takes.
func (h handlers) bad(w http.ResponseWriter, r *http.Request, shape string) {
	respond.Error(w, r, h.logger, http.StatusBadRequest, "the request must be "+shape)
}

// collections turns rows into the API's collections, as viewer sees them.
func (h handlers) collections(ctx context.Context, rows []row, viewer users.Account) ([]Collection, error) {
	var firsts []int64
	for _, c := range rows {
		if c.first != 0 {
			firsts = append(firsts, c.first)
		}
	}
	found, err := h.videos.ByIDs(ctx, firsts)
	if err != nil {
		return nil, err
	}
	covers := make(map[int64]*string, len(found))
	for _, v := range found {
		covers[v.ID] = v.Cover
	}
	out := make([]Collection, 0, len(rows))
	for _, c := range rows {
		col := Collection{
			ID: c.id, Kind: c.kind, Name: c.name, Description: c.description, SortMode: c.sortMode,
			Videos: c.videos, Children: c.children, Cover: covers[c.first], CanEdit: canEdit(viewer, c), UpdatedAt: c.updatedAt,
		}
		if c.owner != 0 {
			col.Owner = &Owner{ID: c.owner, Name: c.ownerName}
		}
		if c.parent != 0 {
			col.Parent = new(c.parent)
		}
		if c.folder != "" {
			col.Folder = new(c.folder)
		}
		if c.kind == Course {
			p, _, err := h.progressOf(ctx, c.id, viewer.ID)
			if err != nil {
				return nil, err
			}
			col.Progress = &p
		}
		out = append(out, col)
	}
	return out, nil
}

// progressOf returns how far viewer got in a course, with the videos they
// may open in order.
func (h handlers) progressOf(ctx context.Context, id, viewer int64) (Progress, []int64, error) {
	p, ids, _, err := h.progressSeen(ctx, id, viewer)
	return p, ids, err
}

// progressSeen is progressOf with how far viewer got in each video.
func (h handlers) progressSeen(ctx context.Context, id, viewer int64) (Progress, []int64, map[int64]watched, error) {
	ids, err := h.store.openable(ctx, id, viewer)
	if err != nil {
		return Progress{}, nil, nil, err
	}
	seen, err := h.store.progress(ctx, viewer, ids)
	if err != nil {
		return Progress{}, nil, nil, err
	}
	p := Progress{Total: len(ids)}
	var lastAt int64
	for _, v := range ids {
		w := seen[v]
		if w.finished {
			p.Finished++
		} else if p.Next == nil {
			p.Next = new(v)
		}
		if w.at > lastAt {
			lastAt, p.Last = w.at, new(v)
		}
	}
	return p, ids, seen, nil
}

// upNext answers the courses the person started and did not finish, in
// the order of the Libreria, each with the lesson to watch next.
func (h handlers) upNext(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	rows, err := h.store.list(ctx, filter{kind: Course})
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	var started []row
	var next []int64
	for _, c := range rows {
		_, ids, seen, err := h.progressSeen(ctx, c.id, a.ID)
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
		if v := lessonUpNext(ids, seen); v != 0 {
			started, next = append(started, c), append(next, v)
		}
	}
	courses, err := h.collections(ctx, started, a)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	found, err := h.videos.ByIDsFor(ctx, next, a.ID)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	byID := make(map[int64]catalog.Video, len(found))
	for _, v := range found {
		byID[v.ID] = v
	}
	out := []UpNext{}
	for i, c := range courses {
		if v, ok := byID[next[i]]; ok {
			out = append(out, UpNext{Course: c, Video: v})
		}
	}
	respond.JSON(w, r, h.logger, http.StatusOK, out)
}

func (h handlers) overview(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	cats, err := h.videos.Categories(r.Context())
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	o := Overview{Categories: cats, CanCreate: a.Role == users.Admin}
	if !o.CanCreate {
		if o.CanCreate, err = h.store.hasVideos(r.Context(), a.ID); err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
	}
	for kind, into := range map[Kind]*[]Collection{Course: &o.Courses, Set: &o.Sets} {
		rows, err := h.store.list(r.Context(), filter{kind: kind})
		if err == nil {
			*into, err = h.collections(r.Context(), rows, a)
		}
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
	}
	respond.JSON(w, r, h.logger, http.StatusOK, o)
}

func (h handlers) list(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	var f filter
	switch k := Kind(q.Get("kind")); k {
	case "", Course, Set:
		f.kind = k
	default:
		h.fail(w, r, errBadKind)
		return
	}
	if q.Get("editable") != "" {
		f.anywhere = true
		if a.Role != users.Admin {
			f.owner = a.ID
		}
	}
	for name, into := range map[string]*int64{"parent": &f.parent, "owner": &f.owner} {
		if s := q.Get(name); s != "" {
			if *into, ok = parseID(s); !ok {
				respond.Error(w, r, h.logger, http.StatusBadRequest, name+" must be an id")
				return
			}
		}
	}
	rows, err := h.store.list(r.Context(), f)
	if err == nil {
		var list []Collection
		if list, err = h.collections(r.Context(), rows, a); err == nil {
			respond.JSON(w, r, h.logger, http.StatusOK, list)
			return
		}
	}
	respond.InternalError(w, r, h.logger, err)
}

type createRequest struct {
	Kind        Kind   `json:"kind"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Parent      int64  `json:"parent"` // 0 = at the top
}

func (h handlers) create(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	var req createRequest
	if err := readJSON(w, r, &req); err != nil {
		h.bad(w, r, `{"kind": "course" or "set", "name": text, "description": text, "parent": id}`)
		return
	}
	if a.Role != users.Admin {
		has, err := h.store.hasVideos(r.Context(), a.ID)
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
		if !has {
			h.fail(w, r, errNoVideos)
			return
		}
	}
	n := newCollection{kind: req.Kind, owner: a.ID, parent: req.Parent}
	var err error
	switch {
	case req.Kind != Course && req.Kind != Set:
		err = errBadKind
	case req.Parent < 0 || (req.Parent != 0 && req.Kind != Set):
		err = errBadParent
	}
	if err == nil {
		n.name, err = cleanText(req.Name, maxNameLen, errBadName)
	}
	if err == nil {
		n.description, err = cleanDescription(req.Description)
	}
	if err == nil && req.Parent != 0 {
		var parent row
		if parent, err = h.store.get(r.Context(), req.Parent); errors.Is(err, errNotFound) {
			err = errBadParent
		} else if err == nil && !canEdit(a, parent) {
			err = errNotYours
		}
	}
	var id int64
	if err == nil {
		id, err = h.store.create(r.Context(), n, h.now())
	}
	if err != nil {
		h.fail(w, r, err)
		return
	}
	h.answerOne(w, r, a, id, http.StatusCreated)
}

// answerOne answers with one collection.
func (h handlers) answerOne(w http.ResponseWriter, r *http.Request, a users.Account, id int64, status int) {
	c, err := h.store.get(r.Context(), id)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	list, err := h.collections(r.Context(), []row{c}, a)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	respond.JSON(w, r, h.logger, status, list[0])
}

func (h handlers) page(w http.ResponseWriter, r *http.Request) {
	a, c, ok := h.visible(w, r)
	if !ok {
		return
	}
	p, err := h.readPage(r.Context(), a, c)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	respond.JSON(w, r, h.logger, http.StatusOK, p)
}

func (h handlers) readPage(ctx context.Context, a users.Account, c row) (Page, error) {
	list, err := h.collections(ctx, []row{c}, a)
	if err != nil {
		return Page{}, err
	}
	p := Page{Collection: list[0], Videos: []Item{}, Sections: []Section{}, Children: []Collection{}}
	if p.Path, err = h.store.ancestors(ctx, c.id); err != nil {
		return Page{}, err
	}
	items, err := h.store.items(ctx, c.id)
	if err != nil {
		return Page{}, err
	}
	ids := make([]int64, 0, len(items))
	sectionOf := make(map[int64]int64, len(items))
	for _, it := range items {
		ids = append(ids, it.video)
		sectionOf[it.video] = it.section
	}
	found, err := h.videos.ByIDsFor(ctx, ids, a.ID)
	if err != nil {
		return Page{}, err
	}
	seen, err := h.store.progress(ctx, a.ID, ids)
	if err != nil {
		return Page{}, err
	}
	sections, err := h.store.sections(ctx, c.id)
	if err != nil {
		return Page{}, err
	}
	at := make(map[int64]int, len(sections))
	for i, s := range sections {
		sec := Section{ID: s.id, Title: s.title, Videos: []Item{}}
		if s.folder != "" {
			sec.Folder = new(s.folder)
		}
		p.Sections = append(p.Sections, sec)
		at[s.id] = i
	}
	for _, v := range found {
		it := Item{Video: v, Watched: seen[v.ID].seconds, Finished: seen[v.ID].finished}
		section := sectionOf[v.ID]
		if i, ok := at[section]; ok && section != 0 {
			it.Section = new(section)
			p.Sections[i].Videos = append(p.Sections[i].Videos, it)
			continue
		}
		p.Videos = append(p.Videos, it)
	}
	if c.kind == Set {
		rows, err := h.store.list(ctx, filter{parent: c.id})
		if err != nil {
			return Page{}, err
		}
		if p.Children, err = h.collections(ctx, rows, a); err != nil {
			return Page{}, err
		}
	}
	return p, nil
}

type changeRequest struct {
	Name        *string   `json:"name"`
	Description *string   `json:"description"`
	SortMode    *SortMode `json:"sortMode"`
}

func (h handlers) change(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	var req changeRequest
	if err := readJSON(w, r, &req); err != nil || (req.Name == nil && req.Description == nil && req.SortMode == nil) {
		h.bad(w, r, `{"name": text, "description": text, "sortMode": "auto" or "manual"}`)
		return
	}
	var ch change
	if req.Name != nil {
		name, err := cleanText(*req.Name, maxNameLen, errBadName)
		if err != nil {
			h.fail(w, r, err)
			return
		}
		ch.name = &name
	}
	if req.Description != nil {
		d, err := cleanDescription(*req.Description)
		if err != nil {
			h.fail(w, r, err)
			return
		}
		ch.description = &d
	}
	if req.SortMode != nil {
		if (*req.SortMode != Auto && *req.SortMode != Manual) || c.kind != Course {
			h.fail(w, r, errBadSortMode)
			return
		}
		ch.sortMode = req.SortMode
	}
	if err := h.store.update(r.Context(), c.id, ch, h.now()); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h handlers) remove(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	if err := h.store.remove(r.Context(), c.id); err != nil {
		h.fail(w, r, err)
		return
	}
	h.changed()
	w.WriteHeader(http.StatusNoContent)
}

type moveRequest struct {
	Parent *int64 `json:"parent"`
}

func (h handlers) move(w http.ResponseWriter, r *http.Request) {
	a, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	var req moveRequest
	if err := readJSON(w, r, &req); err != nil || req.Parent == nil || *req.Parent < 0 {
		h.bad(w, r, `{"parent": id, or 0 for the top}`)
		return
	}
	if c.kind != Set {
		h.fail(w, r, errBadParent)
		return
	}
	if *req.Parent != 0 {
		parent, err := h.store.get(r.Context(), *req.Parent)
		if errors.Is(err, errNotFound) {
			err = errBadParent
		} else if err == nil && !canEdit(a, parent) {
			err = errNotYours
		}
		if err != nil {
			h.fail(w, r, err)
			return
		}
	}
	if err := h.store.move(r.Context(), c.id, *req.Parent, h.now()); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type idsRequest struct {
	IDs []int64 `json:"ids"`
}

// orderBrothers orders collections in the same place: the ones at the top
// only an administrator, the ones in a set who may change that set.
func (h handlers) orderBrothers(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	var req idsRequest
	if err := readJSON(w, r, &req); err != nil || len(req.IDs) == 0 {
		h.bad(w, r, `{"ids": [ids]}`)
		return
	}
	first, err := h.store.get(r.Context(), req.IDs[0])
	if errors.Is(err, errNotFound) {
		err = errBadOrder
	}
	if err == nil {
		if first.parent == 0 && a.Role != users.Admin {
			err = errRootsAdmin
		} else if first.parent != 0 {
			var parent row
			if parent, err = h.store.get(r.Context(), first.parent); err == nil && !canEdit(a, parent) {
				err = errNotYours
			}
		}
	}
	if err == nil {
		err = h.store.orderBrothers(r.Context(), req.IDs)
	}
	if err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Sections.

type titleRequest struct {
	Title string `json:"title"`
}

func (h handlers) readTitle(w http.ResponseWriter, r *http.Request) (string, bool) {
	var req titleRequest
	if err := readJSON(w, r, &req); err != nil {
		h.bad(w, r, `{"title": text}`)
		return "", false
	}
	title, err := cleanText(req.Title, maxTitleLen, errBadTitle)
	if err != nil {
		h.fail(w, r, err)
		return "", false
	}
	return title, true
}

func (h handlers) addSection(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	title, ok := h.readTitle(w, r)
	if !ok {
		return
	}
	if c.kind != Course {
		h.fail(w, r, errNoSections)
		return
	}
	id, err := h.store.addSection(r.Context(), c.id, title)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	respond.JSON(w, r, h.logger, http.StatusCreated, Section{ID: id, Title: title, Videos: []Item{}})
}

func (h handlers) section(w http.ResponseWriter, r *http.Request) (row, int64, bool) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return row{}, 0, false
	}
	section, ok := parseID(r.PathValue("section"))
	if !ok {
		h.fail(w, r, errSectionMissing)
		return row{}, 0, false
	}
	return c, section, true
}

func (h handlers) renameSection(w http.ResponseWriter, r *http.Request) {
	c, section, ok := h.section(w, r)
	if !ok {
		return
	}
	title, ok := h.readTitle(w, r)
	if !ok {
		return
	}
	if err := h.store.renameSection(r.Context(), c.id, section, title); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h handlers) removeSection(w http.ResponseWriter, r *http.Request) {
	c, section, ok := h.section(w, r)
	if !ok {
		return
	}
	if err := h.store.removeSection(r.Context(), c.id, section); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h handlers) orderSections(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	var req idsRequest
	if err := readJSON(w, r, &req); err != nil || len(req.IDs) == 0 {
		h.bad(w, r, `{"ids": [section ids]}`)
		return
	}
	if err := h.store.orderSections(r.Context(), c.id, req.IDs); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Videos.

type placeRequest struct {
	Section int64 `json:"section"` // 0 = before the sections
	Index   *int  `json:"index"`   // place among the videos of the section; null = at the end
}

func (h handlers) place(w http.ResponseWriter, r *http.Request) {
	a, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	videoID, ok := parseID(r.PathValue("video"))
	if !ok {
		h.fail(w, r, errVideoNotFound)
		return
	}
	var req placeRequest
	if err := readJSON(w, r, &req); err != nil && !errors.Is(err, io.EOF) {
		h.bad(w, r, `{"section": id or 0, "index": a number from 0}, or nothing`)
		return
	}
	if req.Section < 0 || (req.Index != nil && *req.Index < 0) {
		h.bad(w, r, `{"section": id or 0, "index": a number from 0}, or nothing`)
		return
	}
	owner, found, err := h.store.videoOwner(r.Context(), videoID)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	if !found {
		h.fail(w, r, errVideoNotFound)
		return
	}
	if a.Role != users.Admin && owner != a.ID {
		// A video already in the collection only moves: its owner may
		// move (and take out) any video in it, even one not theirs.
		in, err := h.store.collectionOf(r.Context(), videoID)
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
		if in != c.id {
			h.fail(w, r, errNotYourVideo)
			return
		}
	}
	if err := h.store.place(r.Context(), c, videoID, placement{section: req.Section, index: req.Index, viewer: a.ID}, h.now()); err != nil {
		h.fail(w, r, err)
		return
	}
	h.changed()
	w.WriteHeader(http.StatusNoContent)
}

func (h handlers) take(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	videoID, ok := parseID(r.PathValue("video"))
	if !ok {
		h.fail(w, r, errVideoNotFound)
		return
	}
	if err := h.store.take(r.Context(), c, videoID); err != nil {
		h.fail(w, r, err)
		return
	}
	h.changed()
	w.WriteHeader(http.StatusNoContent)
}

type orderVideosRequest struct {
	Section int64   `json:"section"`
	Videos  []int64 `json:"videos"`
}

func (h handlers) orderVideos(w http.ResponseWriter, r *http.Request) {
	_, c, ok := h.editable(w, r)
	if !ok {
		return
	}
	var req orderVideosRequest
	if err := readJSON(w, r, &req); err != nil || len(req.Videos) == 0 || req.Section < 0 {
		h.bad(w, r, `{"section": id or 0, "videos": [ids]}`)
		return
	}
	if err := h.store.orderVideos(r.Context(), c, req.Section, req.Videos); err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// placeOf answers the course or set a video is in, for the video's page:
// the lessons beside the player. A video the person may not open is in
// none, as far as they learn.
func (h handlers) placeOf(w http.ResponseWriter, r *http.Request) {
	a, ok := h.user(w, r)
	if !ok {
		return
	}
	videoID, ok := parseID(r.PathValue("id"))
	if !ok {
		h.fail(w, r, errVideoNotFound)
		return
	}
	open, err := h.videos.CanOpen(r.Context(), videoID, a.ID)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	in := int64(0)
	if open {
		if in, err = h.store.collectionOf(r.Context(), videoID); err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
	}
	var out Place
	if in != 0 {
		c, err := h.store.get(r.Context(), in)
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
		p, err := h.readPage(r.Context(), a, c)
		if err != nil {
			respond.InternalError(w, r, h.logger, err)
			return
		}
		out.Page = &p
	}
	respond.JSON(w, r, h.logger, http.StatusOK, out)
}

// Courses made from folders, for the administrator.

func (h handlers) folders(w http.ResponseWriter, r *http.Request) {
	a, _ := h.account(r.Context())
	rows, err := h.store.list(r.Context(), filter{folder: true})
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	list, err := h.collections(r.Context(), rows, a)
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	out := make([]FolderCourse, 0, len(list))
	for i, c := range list {
		out = append(out, FolderCourse{Folder: rows[i].folder, Course: c})
	}
	respond.JSON(w, r, h.logger, http.StatusOK, out)
}

type folderRequest struct {
	Folder string `json:"folder"`
	Name   string `json:"name"` // "" = the name of the folder
}

func (h handlers) markFolder(w http.ResponseWriter, r *http.Request) {
	a, _ := h.account(r.Context())
	var req folderRequest
	if err := readJSON(w, r, &req); err != nil {
		h.bad(w, r, `{"folder": "path/of/the/folder", "name": text}`)
		return
	}
	folder, err := cleanFolder(req.Folder)
	name := ""
	if err == nil && req.Name != "" {
		name, err = cleanText(req.Name, maxNameLen, errBadName)
	}
	var id int64
	if err == nil {
		id, err = h.store.markFolder(r.Context(), folder, name, a.ID, h.now())
	}
	if err != nil {
		h.fail(w, r, err)
		return
	}
	h.logger.InfoContext(r.Context(), "folder made a course", "folder", folder, "by", a.Name)
	h.changed()
	h.answerOne(w, r, a, id, http.StatusCreated)
}

func (h handlers) syncFolders(w http.ResponseWriter, r *http.Request) {
	changed, err := h.store.syncFolders(r.Context(), h.now())
	if err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	if changed {
		h.changed()
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h handlers) unmarkFolder(w http.ResponseWriter, r *http.Request) {
	a, c, ok := h.visible(w, r)
	if !ok {
		return
	}
	if c.folder == "" {
		h.fail(w, r, errNotFound)
		return
	}
	if err := h.store.remove(r.Context(), c.id); err != nil {
		h.fail(w, r, err)
		return
	}
	h.logger.InfoContext(r.Context(), "folder is a category again", "folder", c.folder, "by", a.Name)
	h.changed()
	w.WriteHeader(http.StatusNoContent)
}
