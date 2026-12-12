import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { fetchAdminCategories } from "../../api/adminCategories";
import {
  collectionPath,
  type FolderCourse,
  fetchFolderCourses,
  markFolder,
  unmarkFolder,
} from "../../api/collections";
import { Icon } from "../../components/Icon";
import { Card, ui } from "./ui";

type Folder = { path: string; videos: number };

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; courses: FolderCourse[]; folders: Folder[] };

// foldersOf lists the folders that could become a course: each category's
// folder and the folders around it ("Corsi/Docker" gives "Corsi" too),
// with the videos inside, sub-folders included.
export function foldersOf(categories: { name: string; videos: number }[]): Folder[] {
  const count = new Map<string, number>();
  for (const c of categories) {
    const parts = c.name.split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join("/");
      count.set(path, (count.get(path) ?? 0) + c.videos);
    }
  }
  return [...count]
    .map(([path, videos]) => ({ path, videos }))
    .sort((a, b) => a.path.localeCompare(b.path, "it"));
}

// free leaves out the folders that cannot become a course: one already is,
// or one inside or around it is (the server would refuse them).
export function free(folders: Folder[], courses: FolderCourse[]): Folder[] {
  const taken = courses.map((c) => c.folder);
  return folders.filter(
    (f) =>
      !taken.some((t) => t === f.path || f.path.startsWith(`${t}/`) || t.startsWith(`${f.path}/`)),
  );
}

// FolderCourses lets the administrator make a folder a course: its videos
// become lessons in the order of their names, its sub-folders sections.
// The folder leaves the Categorie and shows among the Corsi. "Torna
// categoria" undoes it; the files are never touched.
export function FolderCourses() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [asking, setAsking] = useState<string | null>(null);
  const [undoing, setUndoing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [filter, setFilter] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    const [courses, categories] = await Promise.all([
      fetchFolderCourses(signal),
      fetchAdminCategories(signal),
    ]);
    setState({ kind: "ready", courses, folders: foldersOf(categories) });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error(error);
      setState({ kind: "error" });
    });
    return () => controller.abort();
  }, [load]);

  const act = (work: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setProblem("");
    work()
      .then(() => load())
      .then(() => {
        setAsking(null);
        setUndoing(null);
      })
      .catch((error: unknown) => {
        console.error(error);
        setProblem(failure);
      })
      .finally(() => setBusy(false));
  };

  const sub =
    state.kind === "ready"
      ? state.courses.length === 1
        ? "1 corso"
        : `${state.courses.length} corsi`
      : undefined;

  return (
    <Card title="Corsi dalle cartelle" icon="course" sub={sub}>
      <p className={ui.cardText}>
        Una cartella può diventare un <strong>corso</strong>: i suoi video diventano lezioni, in
        ordine di nome (01, 02…), e le sottocartelle diventano sezioni. La cartella sparisce dalle
        Categorie e compare in <Link to="/libreria/corsi">Libreria › Corsi</Link>, con l'avanzamento
        di ognuno. I file non vengono toccati e puoi tornare indietro quando vuoi.
      </p>
      {problem && (
        <p role="alert" className={ui.problem}>
          {problem}
        </p>
      )}
      {state.kind === "loading" && <p className={ui.hint}>Carico…</p>}
      {state.kind === "error" && (
        <p role="alert" className={ui.problem}>
          Non riesco a leggere le cartelle. Ricarica la pagina tra poco.
        </p>
      )}
      {state.kind === "ready" && (
        <div className={ui.stack}>
          {state.courses.length > 0 && (
            <ul className={ui.rows} aria-label="Cartelle che sono corsi">
              {state.courses.map(({ folder, course }) => (
                <li key={course.id}>
                  <div className={ui.row}>
                    <div className={ui.rowMain}>
                      <b>
                        <Link to={collectionPath(course)}>{course.name}</Link>
                      </b>
                      <span className={ui.mono}>{folder}</span>
                      <span>{course.videos === 1 ? "1 lezione" : `${course.videos} lezioni`}</span>
                      {undoing === course.id && (
                        <p className={ui.hint}>
                          Torna una categoria: i video tornano nelle Categorie. Si perdono l'ordine
                          fatto a mano, le sezioni e il corso; l'avanzamento di ogni video resta.
                        </p>
                      )}
                    </div>
                    <div className={ui.rowSide}>
                      {undoing === course.id ? (
                        <>
                          <button
                            type="button"
                            className={`${ui.btn} ${ui.dangerBtn}`}
                            disabled={busy}
                            onClick={() =>
                              act(
                                () => unmarkFolder(course.id),
                                "Non sono riuscito a farla tornare categoria. Riprova.",
                              )
                            }
                          >
                            Sì, torna categoria
                          </button>
                          <button type="button" className={ui.btn} onClick={() => setUndoing(null)}>
                            Annulla
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={ui.btn}
                          aria-label={`Fai tornare categoria ${folder}`}
                          onClick={() => {
                            setAsking(null);
                            setUndoing(course.id);
                          }}
                        >
                          <Icon name="categories" size={16} />
                          Torna categoria
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <label className={ui.field}>
            <span>Cerca una cartella</span>
            <input
              className={ui.input}
              type="search"
              placeholder="Per esempio: Corsi"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          <FolderList
            folders={free(state.folders, state.courses).filter((f) =>
              f.path.toLowerCase().includes(filter.trim().toLowerCase()),
            )}
            asking={asking}
            busy={busy}
            onAsk={(path) => {
              setUndoing(null);
              setAsking(path);
            }}
            onCancel={() => setAsking(null)}
            onMark={(path) =>
              act(
                () => markFolder(path),
                "Non sono riuscito a farne un corso. Forse una cartella dentro o intorno è già un corso.",
              )
            }
          />
        </div>
      )}
    </Card>
  );
}

// shown is how many folders the list shows before "Mostra tutte".
const shown = 12;

function FolderList({
  folders,
  asking,
  busy,
  onAsk,
  onCancel,
  onMark,
}: {
  folders: Folder[];
  asking: string | null;
  busy: boolean;
  onAsk: (path: string) => void;
  onCancel: () => void;
  onMark: (path: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (folders.length === 0) {
    return <p className={ui.hint}>Nessuna cartella con questo nome.</p>;
  }
  const list = all ? folders : folders.slice(0, shown);
  return (
    <>
      <ul className={ui.rows} aria-label="Cartelle">
        {list.map((f) => (
          <li key={f.path}>
            <div className={ui.row}>
              <div className={ui.rowMain}>
                <b className={ui.mono}>{f.path}</b>
                <span>{f.videos === 1 ? "1 video" : `${f.videos} video`}</span>
                {asking === f.path && (
                  <p className={ui.hint}>
                    I {f.videos} video diventano lezioni in ordine di nome, le sottocartelle
                    sezioni. La cartella sparisce dalle Categorie.
                  </p>
                )}
              </div>
              <div className={ui.rowSide}>
                {asking === f.path ? (
                  <>
                    <button
                      type="button"
                      className={`${ui.btn} ${ui.primary}`}
                      disabled={busy}
                      onClick={() => onMark(f.path)}
                    >
                      Sì, fanne un corso
                    </button>
                    <button type="button" className={ui.btn} onClick={onCancel}>
                      Annulla
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={ui.btn}
                    aria-label={`Segna come corso ${f.path}`}
                    onClick={() => onAsk(f.path)}
                  >
                    <Icon name="course" size={16} />
                    Segna come corso
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {folders.length > shown && (
        <button type="button" className={ui.btn} onClick={() => setAll(!all)}>
          {all ? "Mostra meno" : `Mostra tutte (${folders.length})`}
        </button>
      )}
    </>
  );
}
