import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import {
  type Collection,
  type CollectionPage,
  fetchCollections,
  placeVideo,
  takeVideo,
} from "../../api/collections";
import { Icon } from "../../components/Icon";
import styles from "./Library.module.css";

// PlaceButton puts a video in one of my courses or sets, from the video's
// page. Only who may put it somewhere sees it: the administrator, or the
// person who uploaded it. A video stands in one place only, so the window
// says where it is now and lets me take it out.
export function PlaceButton({
  video,
  place,
  onChanged,
}: {
  video: number;
  place: CollectionPage | null;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`glass ${styles.action}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name={place ? "check" : "library"} size={18} />
        Corso o set
      </button>
      {open && (
        <PlaceWindow
          video={video}
          place={place}
          onChanged={onChanged}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

type List = { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: Collection[] };

function PlaceWindow({
  video,
  place,
  onChanged,
  onClose,
}: {
  video: number;
  place: CollectionPage | null;
  onChanged: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [list, setList] = useState<List>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const here = place?.collection ?? null;

  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchCollections({ editable: true }, controller.signal)
      .then((all) => setList({ kind: "ready", list: all.filter((c) => c.folder === null) }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setList({ kind: "error" });
      });
    return () => controller.abort();
  }, []);

  const act = (work: () => Promise<void>) => {
    setBusy(true);
    setProblem("");
    work()
      .then(() => {
        onChanged();
        onClose();
      })
      .catch((error: unknown) => {
        console.error(error);
        setProblem(
          error instanceof ApiError && error.status === 409
            ? "Questo video segue la sua cartella, oppure non c'è più posto."
            : error instanceof ApiError && error.status === 403
              ? "Puoi mettere solo i tuoi video."
              : "Non ci sono riuscito. Riprova.",
        );
      })
      .finally(() => setBusy(false));
  };

  // A video moves from one place to another in two steps: out, then in.
  const putIn = (c: Collection) =>
    act(async () => {
      if (here && here.id !== c.id) await takeVideo(here.id, video);
      await placeVideo(c.id, video);
    });

  const courses = list.kind === "ready" ? list.list.filter((c) => c.kind === "course") : [];
  const sets = list.kind === "ready" ? list.list.filter((c) => c.kind === "set") : [];

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={onClose}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className={styles.dialogHead}>
        <h2 id={titleId} className={styles.dialogTitle}>
          Metti in un corso o set
        </h2>
        <button type="button" className={styles.close} aria-label="Chiudi" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className={styles.dialogBody}>
        <p className={styles.manageHint}>
          Un video sta in un solo corso o set. Sceglierne un altro lo sposta.
        </p>
        {here && (
          <div className={styles.confirm} data-quiet="">
            <p>
              Ora è in «{here.name}»{here.folder !== null ? ", che segue la sua cartella" : ""}.
            </p>
            {here.canEdit && here.folder === null && (
              <button
                type="button"
                className={`${styles.action} ${styles.small}`}
                disabled={busy}
                onClick={() => act(() => takeVideo(here.id, video))}
              >
                <Icon name="close" size={16} />
                Togli
              </button>
            )}
          </div>
        )}
        {problem && (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        )}
        {list.kind === "loading" && <p className={styles.manageHint}>Carico…</p>}
        {list.kind === "error" && (
          <p role="alert" className={styles.problem}>
            Il server non ha risposto. Riprova tra poco.
          </p>
        )}
        {list.kind === "ready" && list.list.length === 0 && (
          <p className={styles.manageHint}>
            Non hai ancora corsi o set. Creane uno dalla Libreria, poi torna qui.
          </p>
        )}
        {[
          { title: "Corsi", items: courses, icon: "course" as const },
          { title: "Set", items: sets, icon: "set" as const },
        ]
          .filter((g) => g.items.length > 0)
          .map((g) => (
            <div key={g.title}>
              <h3 className={styles.sectionTitle}>{g.title}</h3>
              <ul className={styles.picks}>
                {g.items.map((c) => {
                  const inside = here?.id === c.id;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={styles.pick}
                        data-done={inside || undefined}
                        disabled={busy || inside || (here !== null && here.folder !== null)}
                        onClick={() => putIn(c)}
                      >
                        <span className={styles.thumb}>
                          {c.cover && <img src={c.cover} alt="" loading="lazy" decoding="async" />}
                        </span>
                        <span className={styles.pickText}>
                          <span className={styles.pickTitle}>{c.name}</span>
                          <span className={styles.pickMeta}>
                            {c.kind === "course" ? `${c.videos} lezioni` : `${c.videos} video`}
                          </span>
                        </span>
                        <span className={styles.pickState}>
                          {inside ? (
                            <>
                              <Icon name="check" size={16} />
                              Qui
                            </>
                          ) : (
                            <>
                              <Icon name={g.icon} size={16} />
                              Metti qui
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
      </div>
    </dialog>
  );
}
