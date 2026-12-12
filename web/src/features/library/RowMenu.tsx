import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../components/Icon";
import styles from "./Editor.module.css";

export type MenuItem = {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  danger?: boolean;
  // A choice that opens more choices (the sections to move to) in the
  // same menu, with a way back.
  more?: MenuItem[];
  onSelect?: () => void;
};

type Place = { top?: number; bottom?: number; right: number };

// RowMenu is the "⋯" button of a row and its little menu: moving the row,
// taking it out. It opens under the button (or over it, near the bottom
// of the window), at the end of the page so no box cuts it. The arrows
// move among the choices, Esc closes it and gives the focus back.
export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<MenuItem | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = sub?.more ?? items;

  const close = (focus: boolean) => {
    setOpen(false);
    setPlace(null);
    setSub(null);
    if (focus) button.current?.focus();
  };

  // place puts the menu by its button; false when the button left the
  // window (the page scrolled away), and the menu closes.
  const measure = (): boolean => {
    if (!button.current) return false;
    const box = button.current.getBoundingClientRect();
    if (box.bottom < 0 || box.top > window.innerHeight) return false;
    const right = Math.max(8, window.innerWidth - box.right);
    const below = window.innerHeight - box.bottom;
    setPlace(
      below < 260 && box.top > below
        ? { bottom: window.innerHeight - box.top + 4, right }
        : { top: box.bottom + 4, right },
    );
    return true;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: measured on opening
  useLayoutEffect(() => {
    if (open) measure();
  }, [open]);

  // The first choice takes the focus, and again after going in or out.
  const placed = place !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: on opening and on changing list
  useEffect(() => {
    if (!open || !placed) return;
    menu.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [open, placed, sub]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || button.current?.contains(t)) return;
      close(false);
    };
    // The page scrolls (or the window changes size): the menu follows its
    // button, and closes once the button is out of sight.
    const follow = () => {
      if (!measure()) close(false);
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  });

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const by = e.key === "ArrowDown" ? 1 : -1;
      buttons[(at + by + buttons.length) % buttons.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      (e.key === "Home" ? buttons[0] : buttons[buttons.length - 1])?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (sub) setSub(null);
      else close(true);
    } else if (e.key === "ArrowLeft" && sub) {
      e.preventDefault();
      setSub(null);
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.iconButton}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title="Altre azioni"
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <Icon name="more" size={18} />
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-label={sub ? sub.label : label}
            className={styles.menu}
            style={{
              ...place,
              transformOrigin: place.bottom !== undefined ? "bottom right" : "top right",
            }}
            onKeyDown={onKey}
          >
            {sub && (
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                data-back
                onClick={() => setSub(null)}
              >
                <Icon name="chevronLeft" size={16} />
                {sub.label}
              </button>
            )}
            {shown.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={styles.menuItem}
                data-danger={item.danger || undefined}
                disabled={item.disabled}
                aria-haspopup={item.more ? "menu" : undefined}
                onClick={() => {
                  if (item.more) {
                    setSub(item);
                    return;
                  }
                  close(true);
                  item.onSelect?.();
                }}
              >
                {item.icon && <Icon name={item.icon} size={16} />}
                <span className={styles.menuLabel}>{item.label}</span>
                {item.more && <Icon name="chevronRight" size={16} />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
