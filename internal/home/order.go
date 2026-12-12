package home

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/FranzGra/FranzPLAY/internal/respond"
)

type orderRequest struct {
	Order  []string `json:"order"`
	Hidden []string `json:"hidden"`
}

// setOrder keeps the order of the rows and which are hidden. A row left
// out of order goes after the others, as a new row does.
func (h handlers) setOrder(w http.ResponseWriter, r *http.Request) {
	a, logged := h.account(r.Context())
	if !logged {
		respond.Error(w, r, h.logger, http.StatusUnauthorized, "login required")
		return
	}
	var req orderRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil || req.Order == nil || req.Hidden == nil {
		respond.Error(w, r, h.logger, http.StatusBadRequest, `the request must be {"order": [row…], "hidden": [row…]}`)
		return
	}
	order, err := parseRows(req.Order)
	if err != nil {
		respond.Error(w, r, h.logger, http.StatusBadRequest, "order: "+err.Error())
		return
	}
	hidden, err := parseRows(req.Hidden)
	if err != nil {
		respond.Error(w, r, h.logger, http.StatusBadRequest, "hidden: "+err.Error())
		return
	}
	if err := h.saveOrder(r.Context(), a.ID, complete(order), hidden); err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	h.answer(w, r, a.ID)
}

// parseRows checks a list of rows sent by the browser, once, at the edge:
// every row must exist, and be there only once.
func parseRows(names []string) ([]Row, error) {
	out := make([]Row, 0, len(names))
	for _, name := range names {
		row, ok := parseRow(name)
		if !ok {
			return nil, fmt.Errorf("there is no row %q on the Home", name)
		}
		if slices.Contains(out, row) {
			return nil, fmt.Errorf("the row %q is there twice", name)
		}
		out = append(out, row)
	}
	return out, nil
}

// complete adds after order the rows it leaves out, in the usual order.
func complete(order []Row) []Row {
	out := slices.Clone(order)
	for _, row := range rows {
		if !slices.Contains(out, row) {
			out = append(out, row)
		}
	}
	return out
}

func (h handlers) saveOrder(ctx context.Context, userID int64, order, hidden []Row) (err error) {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("save home order: %w", err)
	}
	defer func() {
		if err != nil {
			if rb := tx.Rollback(); rb != nil && !errors.Is(rb, sql.ErrTxDone) {
				err = errors.Join(err, rb)
			}
		}
	}()
	if _, err := tx.ExecContext(ctx, `DELETE FROM home_row_order WHERE user_id = ?`, userID); err != nil {
		return fmt.Errorf("save home order: %w", err)
	}
	for i, row := range order {
		if _, err := tx.ExecContext(ctx, `INSERT INTO home_row_order (user_id, row, position, hidden)
			VALUES (?, ?, ?, ?)`, userID, row, i, slices.Contains(hidden, row)); err != nil {
			return fmt.Errorf("save home order: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("save home order: %w", err)
	}
	return nil
}

// reset gives the person back the usual Home: every row in its place, in
// sight and open, and the usual cards. All or nothing.
func (h handlers) reset(w http.ResponseWriter, r *http.Request) {
	a, logged := h.account(r.Context())
	if !logged {
		respond.Error(w, r, h.logger, http.StatusUnauthorized, "login required")
		return
	}
	if err := h.forget(r.Context(), a.ID); err != nil {
		respond.InternalError(w, r, h.logger, err)
		return
	}
	h.answer(w, r, a.ID)
}

func (h handlers) forget(ctx context.Context, userID int64) (err error) {
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("reset home: %w", err)
	}
	defer func() {
		if err != nil {
			if rb := tx.Rollback(); rb != nil && !errors.Is(rb, sql.ErrTxDone) {
				err = errors.Join(err, rb)
			}
		}
	}()
	for _, q := range []string{
		`DELETE FROM home_row_order WHERE user_id = ?`,
		`DELETE FROM closed_home_rows WHERE user_id = ?`,
		`DELETE FROM home_look WHERE user_id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, q, userID); err != nil {
			return fmt.Errorf("reset home: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("reset home: %w", err)
	}
	return nil
}

// order reads the order of a person's rows and which they hid. A row the
// database knows but this FranzPLAY no longer shows is left out; a row it
// does not know yet comes after the others, in sight.
func (h handlers) order(ctx context.Context, userID int64) (order, hidden []Row, err error) {
	q, err := h.db.QueryContext(ctx, `SELECT row, hidden FROM home_row_order
		WHERE user_id = ? ORDER BY position, row`, userID)
	if err != nil {
		return nil, nil, fmt.Errorf("read home order: %w", err)
	}
	defer func() { err = errors.Join(err, q.Close()) }()
	hidden = []Row{}
	for q.Next() {
		var name string
		var off bool
		if err := q.Scan(&name, &off); err != nil {
			return nil, nil, fmt.Errorf("read home order: %w", err)
		}
		row, ok := parseRow(name)
		if !ok {
			continue
		}
		order = append(order, row)
		if off {
			hidden = append(hidden, row)
		}
	}
	if err := q.Err(); err != nil {
		return nil, nil, fmt.Errorf("read home order: %w", err)
	}
	return complete(order), hidden, nil
}
