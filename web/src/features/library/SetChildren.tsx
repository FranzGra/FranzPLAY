import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  type Collection,
  type CollectionPage,
  collectionPath,
  createCollection,
  orderCollections,
} from "../../api/collections";
import { Icon } from "../../components/Icon";
import { middleOf, startDrag } from "../../lib/drag";
import { dropIndex, moveItem } from "../../lib/reorder";
import { useFlip } from "../../lib/useFlip";
import styles from "./Editor.module.css";
import { InlineName } from "./InlineName";
import type { Apply } from "./Outline";
import { RowMenu } from "./RowMenu";

// SetChildren arranges the sets inside a set, the same way as a course's
// lessons: numbered rows dragged by their handle (or moved with the arrow
// keys on it, or the "⋯" menu), and a dashed button at the bottom that
// becomes the name of a new set.
export function SetChildren({
  page,
  apply,
  say,
}: {
  page: CollectionPage;
  apply: Apply;
  say: (text: string) => void;
}) {
  const c = page.collection;
  const [drag, setDrag] = useState<{ id: number; to: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const rowEls = useRef(new Map<number, HTMLElement>());
  const refocus = useRef<string | null>(null);
  const rows = useRef<HTMLOListElement>(null);
  useFlip(rows);
  const list = page.children;
  const shown = drag
    ? moveItem(
        list,
        list.findIndex((s) => s.id === drag.id),
        drag.to,
      )
    : list;

  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = null;
    document.querySelector<HTMLElement>(`[data-focus="${r}"]`)?.focus();
  });

  const moveTo = (s: Collection, to: number, focus?: string) => {
    const from = list.findIndex((x) => x.id === s.id);
    if (to === from || to < 0 || to >= list.length) return;
    const children = moveItem(list, from, to);
    if (focus) refocus.current = focus;
    say(`${s.name}: posizione ${to + 1} di ${children.length}`);
    void apply(
      { ...page, children },
      () => orderCollections(children.map((x) => x.id)),
      "Non sono riuscito a spostare il set. Riprova.",
    );
  };

  const start = (event: PointerEvent<HTMLButtonElement>, s: Collection) => {
    const from = list.findIndex((x) => x.id === s.id);
    let to = from;
    const row = () => rowEls.current.get(s.id) ?? null;
    startDrag(event, {
      onStart: () => setDrag({ id: s.id, to }),
      onMove: (y) => {
        const order = moveItem(list, from, to);
        const middles = order.flatMap((x) => {
          const r = x.id === s.id ? undefined : rowEls.current.get(x.id);
          return r ? [middleOf(r)] : [];
        });
        const t = dropIndex(middles, y);
        if (t !== to) {
          to = t;
          setDrag({ id: s.id, to });
        }
      },
      onEnd: (dropped) => {
        setDrag(null);
        if (dropped) moveTo(s, to);
      },
      source: row,
      target: row,
    });
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, s: Collection, index: number) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    moveTo(s, index + (event.key === "ArrowUp" ? -1 : 1), `child-${s.id}`);
  };

  const create = (name: string) =>
    apply(
      null,
      () => createCollection({ kind: "set", name, parent: c.id }),
      "Non sono riuscito a creare il set. Riprova.",
    ).then((ok) => {
      if (ok) {
        setAdding(false);
        say(`Set ${name} creato`);
        refocus.current = "new-set";
      }
      return ok;
    });

  return (
    <section className={styles.group} data-loose aria-label="Set qui dentro">
      <div className={styles.looseHead}>
        <h3 className={styles.looseTitle}>Set qui dentro</h3>
        <span className={styles.kicker}>{list.length === 1 ? "1 set" : `${list.length} set`}</span>
      </div>
      <div className={styles.body}>
        {shown.length > 0 && (
          <ol ref={rows} className={styles.rows}>
            {shown.map((s, index) => (
              <li
                key={s.id}
                ref={(el) => {
                  if (el) rowEls.current.set(s.id, el);
                  else rowEls.current.delete(s.id);
                }}
                className={styles.row}
                data-sortable={`child-${s.id}`}
                data-dragging={drag?.id === s.id || undefined}
              >
                <button
                  type="button"
                  className={styles.grip}
                  data-grip
                  data-focus={`child-${s.id}`}
                  aria-label={`Sposta il set ${s.name}: trascina, o usa le frecce su e giù`}
                  title="Trascina per spostare"
                  onPointerDown={(e) => start(e, s)}
                  onKeyDown={(e) => onKey(e, s, index)}
                >
                  <Icon name="grip" size={18} />
                </button>
                <span className={styles.number} data-drag-hide>
                  {index + 1}
                </span>
                <span className={styles.thumb} data-set>
                  {s.cover ? (
                    <img src={s.cover} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <Icon name="set" size={18} />
                  )}
                </span>
                <span className={styles.rowText}>
                  <Link className={styles.rowTitle} to={collectionPath(s)}>
                    {s.name}
                  </Link>
                  <span className={styles.rowMeta}>
                    {[
                      s.videos === 1 ? "1 video" : `${s.videos} video`,
                      s.children > 0 ? (s.children === 1 ? "1 set" : `${s.children} set`) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <RowMenu
                  label={`Azioni per il set ${s.name}`}
                  items={[
                    {
                      label: "Sposta su",
                      icon: "chevronUp",
                      disabled: index === 0,
                      onSelect: () => moveTo(s, index - 1, `child-${s.id}`),
                    },
                    {
                      label: "Sposta giù",
                      icon: "chevronDown",
                      disabled: index === list.length - 1,
                      onSelect: () => moveTo(s, index + 1, `child-${s.id}`),
                    },
                  ]}
                />
              </li>
            ))}
          </ol>
        )}
        {adding ? (
          <div className={styles.newSection}>
            <InlineName
              label="Nome del nuovo set"
              placeholder="Nome del set, poi Invio"
              max={100}
              onSave={create}
              onCancel={() => {
                setAdding(false);
                refocus.current = "new-set";
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            className={styles.add}
            data-focus="new-set"
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" size={16} />
            Nuovo set qui dentro
          </button>
        )}
      </div>
    </section>
  );
}
