import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { middleOf, startDrag } from "../lib/drag";
import { dropIndex, moveItem, sameOrder } from "../lib/reorder";
import { useFlip } from "../lib/useFlip";
import { Icon } from "./Icon";
import styles from "./SortableList.module.css";

type SortableListProps<T> = {
  items: readonly T[];
  getKey: (item: T) => number | string;
  // name says what an item is, for the buttons: "Lezione 3", a title.
  name: (item: T) => string;
  // onReorder hears the new order, once the item is dropped or moved by
  // a button: the page saves it.
  onReorder: (items: T[]) => void;
  // render draws an item; the handle (to drag, and the up and down
  // buttons) stands at its left.
  render: (item: T, index: number) => ReactNode;
  label: string; // names the list for screen readers
  // arrows: the up and down buttons beside the handle (default). Off, the
  // handle alone moves an item: dragged, or with the arrow keys.
  arrows?: boolean;
  className?: string;
};

// SortableList is a list put in order by hand. An item moves by dragging
// its handle, with the mouse or a finger (resting a moment on it), or with
// the buttons up and down beside it (on a phone, and for whoever does not
// drag). On the handle the arrow keys move it too. Dragged, it lifts above
// the page and the others slide aside (lib/drag.ts, lib/useFlip.ts).
// Nothing is saved while dragging: the new order goes to onReorder once
// the item is dropped.
export function SortableList<T>({
  items,
  getKey,
  name,
  onReorder,
  render,
  label,
  arrows = true,
  className,
}: SortableListProps<T>) {
  // While dragging, the list shows the order under the finger.
  const [drag, setDrag] = useState<{ key: number | string; order: T[] } | null>(null);
  const [said, setSaid] = useState("");
  const rows = useRef(new Map<number | string, HTMLLIElement>());
  const list = useRef<HTMLOListElement>(null);
  useFlip(list);
  // After a move by keyboard or button, the focus goes back to the same
  // button of the item moved: moving it in the page lost it.
  const refocus = useRef<{ key: number | string; part: string } | null>(null);
  const shown = drag ? drag.order : items;

  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = null;
    // At the top or bottom its arrow is off: the handle takes the focus.
    const row = rows.current.get(r.key);
    const button = row?.querySelector<HTMLButtonElement>(`[data-part="${r.part}"]`);
    (button && !button.disabled
      ? button
      : row?.querySelector<HTMLElement>('[data-part="grip"]')
    )?.focus();
  });

  const announce = (item: T, index: number, total: number) =>
    setSaid(`${name(item)}: posizione ${index + 1} di ${total}`);

  const moveBy = (index: number, by: number, part: string) => {
    const to = index + by;
    if (to < 0 || to >= items.length) return;
    const item = items[index] as T;
    refocus.current = { key: getKey(item), part };
    announce(item, to, items.length);
    onReorder(moveItem(items, index, to));
  };

  const start = (event: PointerEvent<HTMLButtonElement>, item: T) => {
    const key = getKey(item);
    const before = items.map(getKey);
    let order = [...items];
    startDrag(event, {
      onStart: () => setDrag({ key, order }),
      onMove: (y) => {
        // The middles of the other items, where they stand now.
        const middles: number[] = [];
        for (const it of order) {
          const k = getKey(it);
          const row = rows.current.get(k);
          if (k !== key && row) middles.push(middleOf(row));
        }
        const from = order.findIndex((it) => getKey(it) === key);
        const to = dropIndex(middles, y);
        if (to !== from) {
          order = moveItem(order, from, to);
          setDrag({ key, order });
        }
      },
      onEnd: (dropped) => {
        setDrag(null);
        if (dropped && !sameOrder(before, order.map(getKey))) {
          const at = order.findIndex((it) => getKey(it) === key);
          announce(order[at] as T, at, order.length);
          onReorder(order);
        }
      },
      source: () => rows.current.get(key) ?? null,
      target: () => rows.current.get(key) ?? null,
    });
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      moveBy(index, event.key === "ArrowUp" ? -1 : 1, "grip");
    }
  };

  return (
    <>
      <ol
        ref={list}
        className={[styles.list, className].filter(Boolean).join(" ")}
        aria-label={label}
      >
        {shown.map((item, index) => {
          const key = getKey(item);
          return (
            <li
              key={key}
              ref={(el) => {
                if (el) rows.current.set(key, el);
                else rows.current.delete(key);
              }}
              className={styles.item}
              data-flip
              data-sortable={key}
              data-dragging={drag?.key === key || undefined}
            >
              <div className={styles.handle}>
                <button
                  type="button"
                  className={styles.grip}
                  data-part="grip"
                  data-grip
                  aria-label={`Sposta ${name(item)}: trascina, o usa le frecce su e giù`}
                  title="Trascina per spostare"
                  onPointerDown={(event) => start(event, item)}
                  onKeyDown={(event) => onKey(event, index)}
                >
                  <Icon name="grip" size={18} />
                </button>
                {arrows && (
                  <div className={styles.arrows}>
                    <button
                      type="button"
                      className={styles.arrow}
                      data-part="up"
                      aria-label={`Sposta su ${name(item)}`}
                      title="Sposta su"
                      disabled={index === 0}
                      onClick={() => moveBy(index, -1, "up")}
                    >
                      <Icon name="chevronUp" size={16} />
                    </button>
                    <button
                      type="button"
                      className={styles.arrow}
                      data-part="down"
                      aria-label={`Sposta giù ${name(item)}`}
                      title="Sposta giù"
                      disabled={index === shown.length - 1}
                      onClick={() => moveBy(index, 1, "down")}
                    >
                      <Icon name="chevronDown" size={16} />
                    </button>
                  </div>
                )}
              </div>
              <div className={styles.body}>{render(item, index)}</div>
            </li>
          );
        })}
      </ol>
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
    </>
  );
}
