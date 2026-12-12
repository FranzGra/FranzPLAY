import { type FormEvent, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import styles from "./Editor.module.css";

// InlineName is a name written in place, on the row itself: the title of
// a section being renamed, the name of a new section or set. Enter (or the
// tick) saves, Esc (or the cross) gives up; leaving the field saves what
// was written, or gives up when nothing changed.
export function InlineName({
  initial = "",
  label,
  placeholder,
  max = 200,
  onSave,
  onCancel,
}: {
  initial?: string;
  label: string; // "Titolo della sezione"
  placeholder?: string;
  max?: number;
  // onSave saves the name; false when it failed, and the field stays.
  onSave: (name: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false); // saving, for the blur that comes with it
  const clean = name.trim();
  const changed = clean !== "" && clean !== initial.trim();

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy.current) return;
    if (!changed) {
      onCancel();
      return;
    }
    busy.current = true;
    setSaving(true);
    const ok = await onSave(clean);
    busy.current = false;
    // Saved, the row closes the field; failed, it stays to try again.
    if (!ok) setSaving(false);
  };

  return (
    <form className={styles.inline} onSubmit={save}>
      <input
        className={styles.inlineInput}
        aria-label={label}
        placeholder={placeholder}
        value={name}
        maxLength={max}
        disabled={saving}
        // biome-ignore lint/a11y/noAutofocus: the field opens because the person asked to write in it
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        onBlur={() => {
          void save();
        }}
      />
      <button
        type="submit"
        className={styles.iconButton}
        aria-label="Salva"
        title="Salva (Invio)"
        disabled={saving || clean === ""}
        // The field keeps the focus: leaving it would save or close first.
        onPointerDown={(e) => e.preventDefault()}
      >
        <Icon name="check" size={18} />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label="Annulla"
        title="Annulla (Esc)"
        disabled={saving}
        onPointerDown={(e) => e.preventDefault()}
        onClick={onCancel}
      >
        <Icon name="close" size={18} />
      </button>
    </form>
  );
}
