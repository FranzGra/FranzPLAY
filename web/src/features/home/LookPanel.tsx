import { type RefObject, useEffect, useId, useRef } from "react";
import type { HomeLayout, HomeLook, HomeRow, HomeSections } from "../../api/home";
import { Icon } from "../../components/Icon";
import { SortableList } from "../../components/SortableList";
import styles from "./LookPanel.module.css";
import { rowInfo } from "./rows";

const columnChoices = [0, 2, 3, 4, 5, 6] as const;

const sectionChoices: { value: HomeSections; label: string }[] = [
  { value: "one", label: "Una riga" },
  { value: "two", label: "Due righe" },
  { value: "scroll", label: "Scorri di lato" },
];

const sizeNames = ["molto piccole", "piccole", "medie", "grandi", "molto grandi"];

type LookPanelProps = {
  id: string;
  layout: HomeLayout;
  // wide is a computer or tablet: only there the cards can be chosen.
  wide: boolean;
  onLook: (look: HomeLook) => void;
  onArrange: (order: HomeRow[], hidden: HomeRow[]) => void;
  onOpen: (row: HomeRow, open: boolean) => void;
  onReset: () => void;
  open: boolean;
  onClose: () => void;
  // perLine is how many cards are in a line now, when the size decides.
  perLine: number | null;
  // opener is the Personalizza button: it gets the focus back on closing.
  opener: RefObject<HTMLButtonElement | null>;
};

// LookPanel is Personalizza: a panel that slides in from the right, where
// the person arranges their Home. First the sections: dragged by their
// handle (or moved with the arrow keys on it) into a new order, shown or hidden,
// open or closed ("Ridotta"); then, on a computer or tablet, how the cards
// look. Every change shows at once in the Home behind it.
//
// On a wide computer the Home narrows to make room for it, so all of it
// stays in sight; on a smaller screen it lies over the Home on a light
// veil, and on a phone it takes the whole screen. Esc, the X or a click
// outside close it; while open, Tab goes round inside it.
export function LookPanel(props: LookPanelProps) {
  const { id, layout, wide, onArrange, onOpen, onReset, open, onClose, opener } = props;
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);

  // Opening brings the focus into the panel; Esc closes it, Tab stays in
  // it, a press outside it (not on Personalizza) closes it.
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "Tab") {
        keepFocusIn(panel.current, event);
      }
    };
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || panel.current?.contains(target) || opener.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open, onClose, opener]);

  useEffect(() => {
    if (open) return;
    const element = panel.current;
    if (element?.contains(document.activeElement)) opener.current?.focus({ preventScroll: true });
  }, [open, opener]);

  const toggleHidden = (row: HomeRow) =>
    onArrange(
      layout.order,
      layout.hidden.includes(row)
        ? layout.hidden.filter((r) => r !== row)
        : [...layout.hidden, row],
    );

  return (
    <>
      {/* The veil under the panel on a smaller screen: light, so the Home
          stays in sight. A press on it closes the panel. */}
      <div className={styles.backdrop} hidden={!open} aria-hidden="true" />
      <section
        ref={panel}
        id={id}
        role="dialog"
        aria-modal="true"
        className={styles.panel}
        aria-labelledby={titleId}
        hidden={!open}
        tabIndex={-1}
        data-side-panel={open ? "open" : "closed"}
      >
        <header className={styles.top}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>
              Personalizza la Home
            </h2>
            <p className={styles.sub}>Le modifiche si vedono subito.</p>
          </div>
          <button type="button" className={styles.close} aria-label="Chiudi" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className={styles.body}>
          <div className={styles.group}>
            <div className={styles.labelRow}>
              <h3 className={styles.label}>Sezioni</h3>
              <span className={styles.count}>
                {layout.order.length - layout.hidden.length} di {layout.order.length} in vista
              </span>
            </div>
            <p className={styles.hint}>Trascina per cambiare l'ordine.</p>
            <SortableList
              items={layout.order}
              getKey={(row) => row}
              name={(row) => rowInfo[row].title}
              label="Ordine delle sezioni"
              arrows={false}
              onReorder={(order) => onArrange(order, layout.hidden)}
              className={styles.rows}
              render={(row) => (
                <SectionRow
                  row={row}
                  shown={!layout.hidden.includes(row)}
                  open={!layout.closed.includes(row)}
                  onShown={() => toggleHidden(row)}
                  onOpen={(o) => onOpen(row, o)}
                />
              )}
            />
          </div>

          {wide && <CardChoices {...props} />}
        </div>

        <footer className={styles.bottom}>
          <button type="button" className={styles.reset} onClick={onReset}>
            <Icon name="refresh" size={16} />
            Ripristina predefinite
          </button>
        </footer>
      </section>
    </>
  );
}

// SectionRow is one section in Personalizza: its name and two switches,
// to show it and to keep it closed.
function SectionRow({
  row,
  shown,
  open,
  onShown,
  onOpen,
}: {
  row: HomeRow;
  shown: boolean;
  open: boolean;
  onShown: () => void;
  onOpen: (open: boolean) => void;
}) {
  const info = rowInfo[row];
  const shownId = useId();
  const closedId = useId();
  return (
    <div className={styles.section} data-off={!shown || undefined}>
      <div className={styles.sectionName}>
        <span className={styles.sectionIcon} aria-hidden="true">
          <Icon name={info.icon} size={16} />
        </span>
        <span className={styles.sectionTitle}>{info.title}</span>
      </div>
      <div className={styles.switches}>
        <label className={styles.switchLabel} htmlFor={shownId}>
          <input
            id={shownId}
            type="checkbox"
            role="switch"
            className={styles.switch}
            checked={shown}
            aria-checked={shown}
            aria-label={`Mostra ${info.title}`}
            onChange={onShown}
          />
          <span aria-hidden="true">Mostra</span>
        </label>
        <label
          className={styles.switchLabel}
          htmlFor={closedId}
          data-disabled={!shown || undefined}
        >
          <input
            id={closedId}
            type="checkbox"
            role="switch"
            className={styles.switch}
            checked={!open}
            aria-checked={!open}
            disabled={!shown}
            aria-label={`Ridotta: ${info.title}`}
            onChange={(e) => onOpen(!e.target.checked)}
          />
          <span aria-hidden="true">Ridotta</span>
        </label>
      </div>
    </div>
  );
}

// CardChoices are how the cards look, on a computer or tablet.
//
// One choice leads: how many cards in a line. "Auto" lets the size decide
// (the smallest width of a card, so more or fewer fit); a fixed number
// keeps that many in a line and the cards take the width they have, so
// the size has nothing to say and is put aside.
function CardChoices({ layout, onLook, perLine }: LookPanelProps) {
  const sizeId = useId();
  const look = layout.look;
  const change = (part: Partial<HomeLook>) => onLook({ ...look, ...part });
  const auto = look.columns === 0;
  return (
    <>
      <fieldset className={styles.group}>
        <legend className={styles.label}>Card per riga</legend>
        <div className={styles.columns}>
          {columnChoices.map((n) => (
            <button
              key={n}
              type="button"
              className={styles.choice}
              aria-pressed={look.columns === n}
              onClick={() => change({ columns: n })}
            >
              {n === 0 ? "Auto" : n}
            </button>
          ))}
        </div>
        <p className={styles.hint}>
          {auto
            ? "Auto: decide la grandezza qui sotto."
            : `Sempre ${look.columns} per riga, larghe quanto c'è posto.`}
        </p>
      </fieldset>

      <div className={styles.group}>
        <div className={styles.labelRow}>
          {auto ? (
            <label className={styles.label} htmlFor={sizeId}>
              Grandezza delle card
            </label>
          ) : (
            <span className={styles.label}>Grandezza delle card</span>
          )}
          {auto && perLine !== null && (
            <output className={styles.now} htmlFor={sizeId} aria-live="polite">
              Ora: {perLine} per riga
            </output>
          )}
        </div>
        {auto ? (
          <>
            <input
              id={sizeId}
              className={styles.range}
              type="range"
              min={1}
              max={5}
              step={1}
              value={look.size}
              aria-valuetext={sizeNames[look.size - 1]}
              onChange={(e) => change({ size: Number(e.target.value) })}
            />
            <div className={styles.ends} aria-hidden="true">
              <span>Piccole</span>
              <span>Grandi</span>
            </div>
          </>
        ) : (
          <p className={styles.note}>
            Con un numero fisso la grandezza si adatta da sola. Per sceglierla tu, scegli Auto.
          </p>
        )}
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.label}>Video in ogni sezione</legend>
        <div className={styles.list}>
          {sectionChoices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              className={styles.option}
              aria-pressed={look.sections === choice.value}
              onClick={() => change({ sections: choice.value })}
            >
              <span className={styles.dot} aria-hidden="true" />
              {choice.label}
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

// keepFocusIn makes Tab go round inside box: from the last thing that
// takes the focus back to the first, and the other way with Shift.
export function keepFocusIn(box: HTMLElement | null, event: KeyboardEvent) {
  if (!box) return;
  const all = [
    ...box.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => !el.closest("[hidden]"));
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === box)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !box.contains(active))) {
    event.preventDefault();
    first.focus();
  }
}
