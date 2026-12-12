import { type FormEvent, useState } from "react";
import { maxNameLength } from "../../api/playlists";
import styles from "./Playlists.module.css";

// NameForm asks for a name, to make or rename something: a list, a
// course, a set, a section.
export function NameForm({
  initial = "",
  label = "Nome della playlist",
  max = maxNameLength,
  submit,
  failure,
  onSubmit,
  onCancel,
}: {
  initial?: string;
  label?: string; // what the name is: "Nome del corso"
  max?: number;
  submit: string;
  failure: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const empty = name.trim() === "";

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (empty || sending) return;
    setSending(true);
    setProblem("");
    onSubmit(name)
      .catch((error: unknown) => {
        console.error(error);
        setProblem(failure);
      })
      .finally(() => setSending(false));
  };

  return (
    <form className={styles.nameForm} onSubmit={send}>
      <input
        className={styles.nameInput}
        aria-label={label}
        placeholder={label}
        value={name}
        maxLength={max}
        // biome-ignore lint/a11y/noAutofocus: the person just asked to type a name
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      />
      <button type="button" className={`glass ${styles.action}`} onClick={onCancel}>
        Annulla
      </button>
      <button type="submit" className={styles.primary} disabled={empty || sending}>
        {submit}
      </button>
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
    </form>
  );
}
