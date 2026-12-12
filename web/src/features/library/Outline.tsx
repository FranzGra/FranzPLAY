import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  addSection,
  type CollectionPage,
  deleteSection,
  type Item,
  orderSections,
  orderVideos,
  placeVideo,
  renameSection,
  type Section,
  takeVideo,
} from "../../api/collections";
import { Icon } from "../../components/Icon";
import { middleOf, startDrag } from "../../lib/drag";
import { formatDuration } from "../../lib/format";
import { collapse } from "../../lib/motion";
import { dropIndex } from "../../lib/reorder";
import { useFlip } from "../../lib/useFlip";
import {
  change,
  dropTarget,
  groups,
  moveSection,
  moveVideo,
  numbers,
  type Place,
  placeOf,
  step,
} from "./arrange";
import styles from "./Editor.module.css";
import { InlineName } from "./InlineName";
import { type MenuItem, RowMenu } from "./RowMenu";
import { VideoPicker } from "./VideoPicker";

// Apply shows a change at once (next; null = wait for the server), saves it
// with work, and reads the page again; on failure it puts the page back,
// says why and answers false.
export type Apply = (
  next: CollectionPage | null,
  work: () => Promise<unknown>,
  failure: string,
) => Promise<boolean>;

type Drag = { kind: "lesson"; id: number; to: Place } | { kind: "section"; id: number; to: number };

type Props = {
  page: CollectionPage;
  apply: Apply;
  reload: () => Promise<void>;
  say: (text: string) => void; // for screen readers: where a thing went
};

// Outline arranges a course in one list, as the course page shows it:
// each section's heading, then its lessons, numbered across the course.
// Everything happens on the row: a section is renamed on its title, a
// lesson is dragged by its handle inside its section or into another
// one (or moved with the arrow keys on the handle, or its "⋯" menu), and
// the dashed buttons add lessons at the end of a section or a section
// after the last one. A set's videos use the same list, with no sections.
export function Outline({ page, apply, reload, say }: Props) {
  const c = page.collection;
  const course = c.kind === "course";
  const fromFolder = c.folder !== null;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [renaming, setRenaming] = useState(0);
  const [deleting, setDeleting] = useState(0);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<number | null>(null);
  const groupEls = useRef(new Map<number, HTMLElement>());
  const rowEls = useRef(new Map<number, HTMLElement>());
  const outline = useRef<HTMLDivElement>(null);
  // After a move by keyboard or menu, the focus goes back to the row moved.
  const refocus = useRef<string | null>(null);
  // While a section is dragged the lessons fold away; this keeps its
  // heading under the finger as the page around it shrinks and grows.
  const anchor = useRef<{ id: number; top: number } | null>(null);

  const shown =
    drag === null
      ? page
      : drag.kind === "lesson"
        ? moveVideo(page, drag.id, drag.to)
        : { ...page, sections: moveSection(page.sections, drag.id, drag.to) };
  const parts = groups(shown);
  const number = numbers(shown);
  const all = [...page.videos, ...page.sections.flatMap((s) => s.videos)];
  const word = course ? "lezione" : "video";

  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = null;
    document.querySelector<HTMLElement>(`[data-focus="${r}"]`)?.focus();
  });

  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a) return;
    anchor.current = null;
    const el = groupEls.current.get(a.id);
    if (el) window.scrollBy(0, el.getBoundingClientRect().top - a.top);
  });
  // After the anchor above: the rows glide from where they were.
  useFlip(outline);

  const sectionTitle = (p: CollectionPage, id: number) =>
    p.sections.find((s) => s.id === id)?.title ?? "";

  // ---------- Lessons ----------

  const moveLesson = (v: Item, to: Place, focus?: string) => {
    const after = moveVideo(page, v.id, to);
    const ch = change(page, after, v.id);
    if (ch.kind === "none") return;
    if (focus) refocus.current = focus;
    const n = numbers(after).get(v.id);
    say(
      `${v.title}: ${word} ${n}${to.section ? `, sezione ${sectionTitle(after, to.section)}` : ""}`,
    );
    void apply(
      after,
      () =>
        ch.kind === "order"
          ? orderVideos(c.id, ch.section, ch.videos)
          : placeVideo(c.id, v.id, { section: ch.section, index: ch.index }),
      course
        ? "Non sono riuscito a spostare la lezione. Riprova."
        : "Non sono riuscito a spostare il video. Riprova.",
    );
  };

  const takeOut = async (v: Item) => {
    say(`${v.title}: tolto`);
    // The row folds away first, so the ones below move up softly.
    const back = await collapse(rowEls.current.get(v.id) ?? null);
    const ok = await apply(
      {
        ...page,
        videos: page.videos.filter((x) => x.id !== v.id),
        sections: page.sections.map((s) => ({
          ...s,
          videos: s.videos.filter((x) => x.id !== v.id),
        })),
      },
      () => takeVideo(c.id, v.id),
      course
        ? "Non sono riuscito a togliere la lezione. Riprova."
        : "Non sono riuscito a togliere il video. Riprova.",
    );
    if (!ok) back();
  };

  const startLesson = (event: PointerEvent<HTMLButtonElement>, v: Item) => {
    const from = placeOf(page, v.id);
    if (!from) return;
    const begin = page;
    let to = from;
    const row = () => rowEls.current.get(v.id) ?? null;
    startDrag(event, {
      onStart: () => setDrag({ kind: "lesson", id: v.id, to }),
      onMove: (y) => {
        const now = groups(moveVideo(begin, v.id, to));
        const measured = now.flatMap((g) => {
          const el = groupEls.current.get(g.id);
          if (!el) return [];
          const middles = g.videos.flatMap((x) => {
            const r = x.id === v.id ? undefined : rowEls.current.get(x.id);
            return r ? [middleOf(r)] : [];
          });
          return [{ id: g.id, top: el.getBoundingClientRect().top, middles }];
        });
        const t = dropTarget(measured, y);
        if (t && (t.section !== to.section || t.index !== to.index)) {
          to = t;
          setDrag({ kind: "lesson", id: v.id, to });
        }
      },
      onEnd: (dropped) => {
        setDrag(null);
        if (dropped) moveLesson(v, to);
      },
      source: row,
      target: row,
    });
  };

  const lessonKey = (event: KeyboardEvent<HTMLButtonElement>, v: Item) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const to = step(page, v.id, event.key === "ArrowUp" ? -1 : 1);
    if (to) moveLesson(v, to, `lesson-${v.id}`);
  };

  const lessonMenu = (v: Item, here: number): MenuItem[] => {
    const up = step(page, v.id, -1);
    const down = step(page, v.id, 1);
    const items: MenuItem[] = [
      {
        label: "Sposta su",
        icon: "chevronUp",
        disabled: !up,
        onSelect: () => up && moveLesson(v, up, `lesson-${v.id}`),
      },
      {
        label: "Sposta giù",
        icon: "chevronDown",
        disabled: !down,
        onSelect: () => down && moveLesson(v, down, `lesson-${v.id}`),
      },
    ];
    const others = groups(page).filter((g) => g.id !== here);
    if (course && page.sections.length > 0 && others.length > 0) {
      items.push({
        label: "Sposta in sezione",
        icon: "layers",
        more: others.map((g) => ({
          label:
            g.id === 0
              ? "Senza sezione"
              : `${page.sections.findIndex((s) => s.id === g.id) + 1}. ${g.title}`,
          onSelect: () =>
            moveLesson(v, { section: g.id, index: g.videos.length }, `lesson-${v.id}`),
        })),
      });
    }
    if (!fromFolder) {
      items.push({
        label: course ? "Togli dal corso" : "Togli dal set",
        icon: "trash",
        danger: true,
        onSelect: () => void takeOut(v),
      });
    }
    return items;
  };

  // ---------- Sections ----------

  const moveSectionTo = (s: Section, to: number, focus?: string) => {
    const sections = moveSection(page.sections, s.id, to);
    if (sections.every((x, i) => x.id === page.sections[i]?.id)) return;
    if (focus) refocus.current = focus;
    say(`Sezione ${s.title}: posizione ${to + 1} di ${sections.length}`);
    void apply(
      { ...page, sections },
      () =>
        orderSections(
          c.id,
          sections.map((x) => x.id),
        ),
      "Non sono riuscito a spostare la sezione. Riprova.",
    );
  };

  const startSection = (event: PointerEvent<HTMLButtonElement>, s: Section) => {
    const begin = page;
    const from = begin.sections.findIndex((x) => x.id === s.id);
    let to = from;
    const group = () => groupEls.current.get(s.id) ?? null;
    // The lessons fold away and back: the heading stays under the pointer.
    const keep = () => {
      const box = group();
      if (box) anchor.current = { id: s.id, top: box.getBoundingClientRect().top };
    };
    startDrag(event, {
      onStart: () => {
        keep();
        setDrag({ kind: "section", id: s.id, to });
      },
      onMove: (y) => {
        const order = moveSection(begin.sections, s.id, to);
        const middles = order.flatMap((x) => {
          const box = x.id === s.id ? undefined : groupEls.current.get(x.id);
          return box ? [middleOf(box)] : [];
        });
        const t = dropIndex(middles, y);
        if (t !== to) {
          to = t;
          setDrag({ kind: "section", id: s.id, to });
        }
      },
      onEnd: (dropped) => {
        keep();
        setDrag(null);
        if (dropped) moveSectionTo(s, to);
      },
      source: group,
      // It lands on its heading: the lessons unfold around it.
      target: () => (group()?.firstElementChild as HTMLElement | null) ?? null,
    });
  };

  const sectionKey = (event: KeyboardEvent<HTMLButtonElement>, s: Section, index: number) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const to = index + (event.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= page.sections.length) return;
    moveSectionTo(s, to, `section-${s.id}`);
  };

  const rename = (s: Section, title: string) =>
    apply(
      {
        ...page,
        sections: page.sections.map((x) => (x.id === s.id ? { ...x, title } : x)),
      },
      () => renameSection(c.id, s.id, title),
      "Non sono riuscito a rinominare la sezione. Riprova.",
    ).then((ok) => {
      if (ok) {
        setRenaming(0);
        refocus.current = `title-${s.id}`;
      }
      return ok;
    });

  const remove = (s: Section) => {
    setDeleting(0);
    say(`Sezione ${s.title} eliminata`);
    void apply(
      {
        ...page,
        videos: [...page.videos, ...s.videos.map((v) => ({ ...v, section: null }))],
        sections: page.sections.filter((x) => x.id !== s.id),
      },
      () => deleteSection(c.id, s.id),
      "Non sono riuscito a eliminare la sezione. Riprova.",
    );
  };

  const create = (title: string) =>
    apply(
      null,
      () => addSection(c.id, title),
      "Non sono riuscito a creare la sezione. Riprova.",
    ).then((ok) => {
      if (ok) {
        setAdding(false);
        say(`Sezione ${title} creata`);
        refocus.current = "new-section";
      }
      return ok;
    });

  const sectionsShown = course && shown.sections.length > 0;

  return (
    <div
      ref={outline}
      className={styles.outline}
      data-folding={drag?.kind === "section" || undefined}
    >
      {parts.map((g) => {
        const s = shown.sections.find((x) => x.id === g.id);
        const index = s ? shown.sections.indexOf(s) : -1;
        const count =
          g.videos.length === 0
            ? course
              ? "nessuna lezione"
              : "nessun video"
            : g.videos.length === 1
              ? `1 ${word}`
              : `${g.videos.length} ${course ? "lezioni" : "video"}`;
        const target = drag?.kind === "lesson" && drag.to.section === g.id;
        return (
          <section
            key={g.id}
            ref={(el) => {
              if (el) groupEls.current.set(g.id, el);
              else groupEls.current.delete(g.id);
            }}
            className={styles.group}
            data-sortable={`group-${g.id}`}
            data-loose={g.id === 0 || undefined}
            data-target={(target && sectionsShown) || undefined}
            data-dragging={(drag?.kind === "section" && drag.id === g.id) || undefined}
            aria-label={s ? `Sezione ${index + 1}: ${s.title}` : course ? "Lezioni" : "Video"}
          >
            {s ? (
              deleting === s.id ? (
                <div className={styles.confirm}>
                  <p>
                    Eliminare la sezione «{s.title}»?
                    {s.videos.length > 0 &&
                      ` ${s.videos.length === 1 ? "La sua lezione resta" : `Le sue ${s.videos.length} lezioni restano`} nel corso, senza sezione.`}
                  </p>
                  <div className={styles.confirmButtons}>
                    <button
                      type="button"
                      className={styles.dangerButton}
                      // biome-ignore lint/a11y/noAutofocus: the question was just asked
                      autoFocus
                      onClick={() => remove(s)}
                    >
                      Elimina
                    </button>
                    <button
                      type="button"
                      className={styles.quietButton}
                      onClick={() => {
                        setDeleting(0);
                        refocus.current = `delete-${s.id}`;
                      }}
                    >
                      Annulla
                    </button>
                  </div>
                </div>
              ) : (
                <div className={styles.head}>
                  <button
                    type="button"
                    className={styles.grip}
                    data-grip
                    data-focus={`section-${s.id}`}
                    aria-label={`Sposta la sezione ${s.title}: trascina, o usa le frecce su e giù`}
                    title="Trascina per spostare la sezione"
                    onPointerDown={(e) => startSection(e, s)}
                    onKeyDown={(e) => sectionKey(e, s, index)}
                  >
                    <Icon name="grip" size={18} />
                  </button>
                  <div className={styles.headText}>
                    <span className={styles.kicker}>
                      Sezione {index + 1}
                      <span aria-hidden="true"> · </span>
                      {count}
                    </span>
                    {renaming === s.id ? (
                      <InlineName
                        initial={s.title}
                        label="Titolo della sezione"
                        onSave={(title) => rename(s, title)}
                        onCancel={() => {
                          setRenaming(0);
                          refocus.current = `title-${s.id}`;
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className={styles.headTitle}
                        data-focus={`title-${s.id}`}
                        title="Clicca per rinominare"
                        aria-label={`${s.title}: rinomina la sezione`}
                        onClick={() => setRenaming(s.id)}
                      >
                        {s.title}
                      </button>
                    )}
                  </div>
                  {renaming !== s.id && (
                    <div className={styles.headActions}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={`Rinomina la sezione ${s.title}`}
                        title="Rinomina"
                        onClick={() => setRenaming(s.id)}
                      >
                        <Icon name="edit" size={16} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconButton}
                        data-danger
                        data-focus={`delete-${s.id}`}
                        aria-label={`Elimina la sezione ${s.title}`}
                        title="Elimina la sezione"
                        onClick={() => setDeleting(s.id)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  )}
                </div>
              )
            ) : (
              (sectionsShown || !course) && (
                <div className={styles.looseHead}>
                  <h3 className={styles.looseTitle}>{course ? "Senza sezione" : "Video"}</h3>
                  <span className={styles.kicker}>{count}</span>
                </div>
              )
            )}

            <div className={styles.body}>
              {g.videos.length > 0 && (
                <ol className={styles.rows}>
                  {g.videos.map((v) => (
                    <li
                      key={v.id}
                      ref={(el) => {
                        if (el) rowEls.current.set(v.id, el);
                        else rowEls.current.delete(v.id);
                      }}
                      className={styles.row}
                      data-sortable={`lesson-${v.id}`}
                      data-dragging={(drag?.kind === "lesson" && drag.id === v.id) || undefined}
                    >
                      <button
                        type="button"
                        className={styles.grip}
                        data-grip
                        data-focus={`lesson-${v.id}`}
                        aria-label={`Sposta ${v.title}: trascina, o usa le frecce su e giù`}
                        title="Trascina per spostare"
                        onPointerDown={(e) => startLesson(e, v)}
                        onKeyDown={(e) => lessonKey(e, v)}
                      >
                        <Icon name="grip" size={18} />
                      </button>
                      <span
                        className={styles.number}
                        data-drag-hide
                        title={course ? `Lezione ${number.get(v.id)}` : undefined}
                      >
                        {number.get(v.id)}
                      </span>
                      <span className={styles.thumb}>
                        {v.cover && <img src={v.cover} alt="" loading="lazy" decoding="async" />}
                      </span>
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>
                          <span className="visually-hidden">
                            {course ? "Lezione" : "Video"} {number.get(v.id)}:{" "}
                          </span>
                          {v.title}
                        </span>
                        {v.duration ? (
                          <span className={styles.rowMeta}>{formatDuration(v.duration)}</span>
                        ) : null}
                      </span>
                      <RowMenu label={`Azioni per ${v.title}`} items={lessonMenu(v, g.id)} />
                    </li>
                  ))}
                </ol>
              )}
              {g.videos.length === 0 && (fromFolder || !course || g.id === 0) && (
                <p className={styles.emptyLine}>
                  {course
                    ? g.id === 0
                      ? "Il corso è ancora vuoto: aggiungi le lezioni, o dividilo prima in sezioni."
                      : "Nessuna lezione: trascinane una qui."
                    : "Nessun video, per ora."}
                </p>
              )}
              {!fromFolder && (g.id !== 0 || !sectionsShown) && (
                <button
                  type="button"
                  className={styles.add}
                  onClick={() => setPicking(g.id)}
                  aria-label={
                    s
                      ? `Aggiungi lezioni alla sezione ${s.title}`
                      : course
                        ? "Aggiungi lezioni"
                        : "Aggiungi video"
                  }
                >
                  <Icon name="plus" size={16} />
                  {course ? "Aggiungi lezioni" : "Aggiungi video"}
                  {s && g.videos.length === 0 && (
                    <span className={styles.addHint}>o trascinale qui</span>
                  )}
                </button>
              )}
            </div>
          </section>
        );
      })}

      {course &&
        (adding ? (
          <div className={styles.newSection}>
            <span className={styles.kicker}>Sezione {page.sections.length + 1}</span>
            <InlineName
              label="Titolo della nuova sezione"
              placeholder="Titolo della sezione, poi Invio"
              onSave={create}
              onCancel={() => {
                setAdding(false);
                refocus.current = "new-section";
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            className={`${styles.add} ${styles.addSection}`}
            data-focus="new-section"
            onClick={() => setAdding(true)}
          >
            <Icon name="plus" size={18} />
            Nuova sezione
          </button>
        ))}

      {picking !== null && (
        <VideoPicker
          title={
            picking !== 0
              ? `Aggiungi lezioni a «${sectionTitle(page, picking)}»`
              : course
                ? `Aggiungi lezioni a «${c.name}»`
                : `Aggiungi video a «${c.name}»`
          }
          inside={new Set(all.map((v) => v.id))}
          onPick={async (video) => {
            await placeVideo(c.id, video.id, picking ? { section: picking } : undefined);
            await reload();
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
