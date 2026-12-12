import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError } from "../../api/client";
import {
  type Collection,
  type CollectionPage,
  changeCollection,
  collectionPath,
  deleteCollection,
} from "../../api/collections";
import { useAccount } from "../../app/auth";
import { Icon } from "../../components/Icon";
import editor from "./Editor.module.css";
import styles from "./Library.module.css";
import { type Apply, Outline } from "./Outline";
import { SetChildren } from "./SetChildren";

type Props = {
  page: CollectionPage;
  // onPage shows a change at once (a new order), before the server says yes.
  onPage: (page: CollectionPage) => void;
  // reload reads the course or set again from the server.
  reload: () => Promise<void>;
};

// CollectionEditor is the part of a course or set's page where its owner
// (or the administrator) arranges it, in one list as the page shows it:
// the sections with their lessons (or a set's sets and videos), each
// thing changed on its own row. Every change shows at once and is saved
// straight away; if the server says no, the list goes back as it was.
export function CollectionEditor({ page, onPage, reload }: Props) {
  const c = page.collection;
  const course = c.kind === "course";
  const fromFolder = c.folder !== null;
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");
  const latest = useRef(page);
  latest.current = page;
  // Changes go to the server one after the other, in the order made.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  // What the person sees of the saving: nothing, "Salvo…", then "Salvato".
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  useEffect(() => {
    if (saving !== "saved") return;
    const t = window.setTimeout(() => setSaving("idle"), 2400);
    return () => window.clearTimeout(t);
  }, [saving]);

  const apply: Apply = useCallback(
    (next, work, failure) => {
      const before = latest.current;
      setProblem("");
      if (next) onPage(next);
      pending.current++;
      setSaving("saving");
      const done = queue.current.then(async () => {
        let ok = true;
        try {
          await work();
        } catch (error) {
          console.error(error);
          ok = false;
          if (next) onPage(before);
          setProblem(explain(error, failure));
        }
        pending.current--;
        // Once the last change is saved, the page is read again: the
        // server has the last word (numbers, covers, the order).
        if (pending.current === 0) {
          setSaving(ok ? "saved" : "idle");
          await reload().catch(() => {});
        }
        return ok;
      });
      queue.current = done;
      return done;
    },
    [onPage, reload],
  );

  return (
    <section
      className={`glass ${styles.manage}`}
      aria-label={course ? "Gestisci il corso" : "Gestisci il set"}
    >
      <div className={editor.top}>
        <div className={editor.topText}>
          <div className={editor.titleRow}>
            <h2 className={styles.manageTitle}>
              {course ? "Gestisci il corso" : "Gestisci il set"}
            </h2>
            <output className={editor.status} data-state={saving} aria-live="off">
              {saving === "saving" && (
                <>
                  <span className={editor.statusDot} aria-hidden="true" />
                  Salvo…
                </>
              )}
              {saving === "saved" && (
                <>
                  <Icon name="check" size={16} />
                  Salvato
                </>
              )}
            </output>
          </div>
          <p className={editor.hint}>
            Trascina la maniglia <Icon name="grip" size={14} /> o usa <Icon name="more" size={14} />{" "}
            per spostare. Tutto si salva da solo.
          </p>
        </div>
        {course && fromFolder && c.sortMode === "manual" && (
          <button
            type="button"
            className={editor.quietButton}
            title="Rimette lezioni e sezioni nell'ordine dei nomi dei file e delle sottocartelle"
            onClick={() =>
              apply(
                null,
                () => changeCollection(c.id, { sortMode: "auto" }),
                "Non sono riuscito a ripristinare l'ordine. Riprova.",
              )
            }
          >
            <Icon name="refresh" size={16} />
            Ripristina l'ordine della cartella
          </button>
        )}
      </div>
      {course && fromFolder && (
        <p className={editor.hint}>
          Segue la cartella <strong>«{c.folder}»</strong>: le lezioni nuove arrivano da sole
          {c.sortMode === "manual" ? ", in fondo alla loro sezione." : ", in ordine di nome."}
        </p>
      )}
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}

      <details className={editor.details}>
        <summary>
          <Icon name="edit" size={16} />
          Nome e descrizione
        </summary>
        <Details collection={c} onSaved={reload} />
      </details>

      <div className={editor.stack}>
        {!course && <SetChildren page={page} apply={apply} say={setSaid} />}
        <Outline page={page} apply={apply} reload={reload} say={setSaid} />
      </div>

      <div className={editor.footer}>
        <Delete collection={c} />
      </div>
      <p className="visually-hidden" aria-live="polite">
        {said}
      </p>
    </section>
  );
}

// explain turns the server's answer into words for people.
function explain(error: unknown, failure: string): string {
  if (error instanceof ApiError) {
    if (error.status === 409 && /folder/.test(error.message)) {
      return "Le lezioni di un corso da cartella seguono la cartella: sposta il file nella cartella.";
    }
    if (error.status === 409 && /another course/.test(error.message)) {
      return "Il video è già in un altro corso o set: toglilo prima da lì.";
    }
    if (error.status === 409) return "Non c'è più posto: togli qualcosa prima.";
    if (error.status === 403) return "Non puoi cambiare questo.";
    if (error.status === 404) return "Non c'è più: ricarica la pagina.";
  }
  return failure;
}

// Details changes the name and the description.
function Details({
  collection: c,
  onSaved,
}: {
  collection: Collection;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(c.name);
  const [description, setDescription] = useState(c.description);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const changed = name.trim() !== c.name || description.trim() !== c.description.trim();

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!changed || name.trim() === "") return;
    setState("saving");
    changeCollection(c.id, { name: name.trim(), description: description.trim() })
      .then(onSaved)
      .then(() => setState("saved"))
      .catch((error: unknown) => {
        console.error(error);
        setState("failed");
      });
  };

  return (
    <form className={styles.form} onSubmit={save}>
      <label className={styles.field}>
        Nome
        <input
          value={name}
          maxLength={100}
          required
          onChange={(e) => {
            setName(e.target.value);
            setState("idle");
          }}
        />
      </label>
      <label className={styles.field}>
        Descrizione
        <textarea
          value={description}
          maxLength={2000}
          placeholder="Di cosa parla, a chi serve (facoltativa)"
          onChange={(e) => {
            setDescription(e.target.value);
            setState("idle");
          }}
        />
      </label>
      <div className={styles.buttons}>
        <button
          type="submit"
          className={editor.quietButton}
          disabled={!changed || name.trim() === "" || state === "saving"}
        >
          <Icon name="check" size={16} />
          Salva nome e descrizione
        </button>
        {state === "saved" && <span className={styles.sectionCount}>Salvato.</span>}
        {state === "failed" && (
          <span role="alert" className={styles.problem}>
            Non sono riuscito a salvare. Riprova.
          </span>
        )}
      </div>
    </form>
  );
}

// Delete deletes a course or set, after asking. A course made from a
// folder goes back to being a category from the administration instead.
function Delete({ collection: c }: { collection: Collection }) {
  const account = useAccount();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState("");
  const course = c.kind === "course";

  if (c.folder !== null) {
    return (
      <p className={editor.hint}>
        Per far tornare la cartella una categoria:{" "}
        {account.role === "admin" ? (
          <Link to="/admin/cartelle">Amministrazione › Cartelle</Link>
        ) : (
          "chiedi all'amministratore"
        )}
        . I video restano dove sono.
      </p>
    );
  }

  const remove = () => {
    setProblem("");
    deleteCollection(c.id)
      .then(() =>
        navigate(
          c.parent
            ? collectionPath({ id: c.parent, kind: "set" })
            : course
              ? "/libreria/corsi"
              : "/libreria/set",
        ),
      )
      .catch((error: unknown) => {
        console.error(error);
        setProblem("Non sono riuscito a eliminarlo. Riprova.");
      });
  };

  return asking ? (
    <div className={editor.confirm}>
      <p>
        {course
          ? `Eliminare il corso «${c.name}»? I video restano nella libreria, ma si perde l'ordine e le sezioni.`
          : `Eliminare il set «${c.name}»? Si eliminano anche i set dentro; i video restano nella libreria.`}
      </p>
      <div className={editor.confirmButtons}>
        <button type="button" className={editor.dangerButton} onClick={remove}>
          Elimina
        </button>
        <button type="button" className={editor.quietButton} onClick={() => setAsking(false)}>
          Annulla
        </button>
      </div>
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
    </div>
  ) : (
    <button
      type="button"
      className={editor.quietButton}
      data-danger
      onClick={() => setAsking(true)}
    >
      <Icon name="trash" size={16} />
      {course ? "Elimina il corso" : "Elimina il set"}
    </button>
  );
}
