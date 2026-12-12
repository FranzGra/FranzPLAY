import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import {
  type Collection,
  type CollectionKind,
  collectionPath,
  createCollection,
  fetchOverview,
  orderCollections,
} from "../../api/collections";
import { useAccount } from "../../app/auth";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { usePageTitle } from "../../components/PageTitle";
import { SortableList } from "../../components/SortableList";
import { CategoriesView } from "../categories/CategoriesPage";
import { NameForm } from "../playlists/NameForm";
import { CollectionCard } from "./CollectionCard";
import styles from "./Library.module.css";
import { type LibraryView, libraryViews } from "./paths";

// LibraryPage is the Libreria: the categories (the folders), the courses
// and the sets, one view at a time, chosen with the pills at the top.
export function LibraryPage({ view }: { view: LibraryView }) {
  const shown = libraryViews.find((v) => v.view === view) ?? libraryViews[0];
  usePageTitle(view === "categorie" ? "Libreria" : `${shown?.label} · Libreria`);
  return (
    <>
      <h1 className={styles.heading}>
        <Icon name="library" />
        Libreria
      </h1>
      <nav className={styles.views} aria-label="Sezioni della libreria">
        {libraryViews.map((v) => (
          <NavLink key={v.view} to={v.to} end>
            <Icon name={v.icon} size={18} />
            {v.label}
          </NavLink>
        ))}
      </nav>
      {view === "categorie" ? (
        <CategoriesView />
      ) : (
        <CollectionsView kind={view === "corsi" ? "course" : "set"} />
      )}
    </>
  );
}

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; list: Collection[]; canCreate: boolean };

const words = {
  course: {
    lead: "Video da guardare in ordine, divisi in sezioni. FranzPLAY ricorda a che lezione sei arrivato.",
    create: "Nuovo corso",
    name: "Nome del corso",
    emptyTitle: "Ancora nessun corso",
    empty: "Un corso raccoglie delle lezioni in ordine, con l'avanzamento di ognuno.",
    list: "Corsi",
  },
  set: {
    lead: "Raccolte di video e di altri set, nell'ordine che sceglie chi li crea.",
    create: "Nuovo set",
    name: "Nome del set",
    emptyTitle: "Ancora nessun set",
    empty: "Un set raccoglie dei video, e anche altri set, come le cartelle di un archivio.",
    list: "Set",
  },
} as const;

// CollectionsView lists the courses or the sets at the top of the
// Libreria. Who has videos of their own may make one; the administrator
// may also put them in order.
function CollectionsView({ kind }: { kind: CollectionKind }) {
  const account = useAccount();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [mode, setMode] = useState<"view" | "create" | "order">("view");
  const [problem, setProblem] = useState("");
  const w = words[kind];
  const admin = account.role === "admin";

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    setMode("view");
    fetchOverview(controller.signal)
      .then((o) =>
        setState({
          kind: "ready",
          list: kind === "course" ? o.courses : o.sets,
          canCreate: o.canCreate,
        }),
      )
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [kind]);

  if (state.kind === "loading") return <div className={styles.placeholder} aria-busy="true" />;
  if (state.kind === "error") {
    return (
      <EmptyState title="Libreria non disponibile">
        Il server non ha risposto. Ricarica la pagina tra poco.
      </EmptyState>
    );
  }

  const create = async (name: string) => {
    const made = await createCollection({ kind, name });
    navigate(collectionPath(made), { state: { manage: true } });
  };

  const reorder = (list: Collection[]) => {
    const before = state.list;
    setState({ ...state, list });
    setProblem("");
    orderCollections(list.map((c) => c.id)).catch((error: unknown) => {
      console.error(error);
      setState((s) => (s.kind === "ready" ? { ...s, list: before } : s));
      setProblem("Non sono riuscito a salvare il nuovo ordine. Riprova.");
    });
  };

  return (
    <>
      <div className={styles.bar}>
        <p className={styles.lead}>{w.lead}</p>
        {mode !== "create" && (state.canCreate || admin) && (
          <div className={styles.buttons}>
            {admin && state.list.length > 1 && (
              <button
                type="button"
                className={`glass ${styles.action}`}
                aria-pressed={mode === "order"}
                onClick={() => setMode(mode === "order" ? "view" : "order")}
              >
                <Icon name="grip" size={18} />
                {mode === "order" ? "Fatto" : "Riordina"}
              </button>
            )}
            {state.canCreate && (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  setProblem("");
                  setMode("create");
                }}
              >
                <Icon name="plus" size={18} />
                {w.create}
              </button>
            )}
          </div>
        )}
      </div>
      {mode === "create" && (
        <NameForm
          label={w.name}
          submit="Crea"
          failure="Non sono riuscito a crearlo. Riprova."
          onSubmit={create}
          onCancel={() => setMode("view")}
        />
      )}
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
      {state.list.length === 0 ? (
        <EmptyState title={w.emptyTitle}>
          {w.empty}{" "}
          {kind === "course" && admin && (
            <>
              Anche una cartella può diventare un corso: da{" "}
              <Link to="/admin/cartelle">Amministrazione › Cartelle</Link>.
            </>
          )}
        </EmptyState>
      ) : mode === "order" ? (
        <SortableList
          items={state.list}
          getKey={(c) => c.id}
          name={(c) => c.name}
          label={`Ordine dei ${w.list.toLowerCase()}`}
          onReorder={reorder}
          render={(c) => (
            <div className={styles.editRow}>
              <div className={styles.editMain}>
                <span className={styles.thumb}>
                  {c.cover && <img src={c.cover} alt="" loading="lazy" decoding="async" />}
                </span>
                <span className={styles.editTitle}>{c.name}</span>
              </div>
            </div>
          )}
        />
      ) : (
        <ul className={`stagger ${styles.grid}`} aria-label={w.list}>
          {state.list.map((c) => (
            <li key={c.id}>
              <CollectionCard collection={c} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
