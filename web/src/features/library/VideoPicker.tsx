import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../../api/client";
import { fetchVideos, type Video } from "../../api/videos";
import { useAccount } from "../../app/auth";
import { Icon } from "../../components/Icon";
import { formatDuration } from "../../lib/format";
import styles from "./Library.module.css";

type Props = {
  title: string; // "Aggiungi lezioni a Docker"
  inside: ReadonlySet<number>; // the videos already in it
  // onPick puts a video in; it fails with the server's answer.
  onPick: (video: Video) => Promise<void>;
  onClose: () => void;
};

type Found = { kind: "loading" } | { kind: "error" } | { kind: "ready"; videos: Video[] };

// VideoPicker is the window to put videos in a course or set: a search
// among the videos I may put there (mine; every video for the
// administrator), each one added with a click. It stays open, so many
// videos go in one after the other.
export function VideoPicker({ title, inside, onPick, onClose }: Props) {
  const account = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found>({ kind: "loading" });
  const [added, setAdded] = useState<Map<number, "adding" | "added" | string>>(new Map());
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchVideos(
        {
          q: q.trim() || undefined,
          uploader: account.role === "admin" ? undefined : account.id,
          limit: 40,
        },
        controller.signal,
      )
        .then((list) => setFound({ kind: "ready", videos: list.videos }))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          console.error(error);
          setFound({ kind: "error" });
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, account]);

  const pick = (video: Video) => {
    setAdded((m) => new Map(m).set(video.id, "adding"));
    onPick(video)
      .then(() => setAdded((m) => new Map(m).set(video.id, "added")))
      .catch((error: unknown) => {
        console.error(error);
        const why =
          error instanceof ApiError && error.status === 409
            ? "È già in un altro corso o set"
            : error instanceof ApiError && error.status === 403
              ? "Non è un tuo video"
              : "Non riuscito, riprova";
        setAdded((m) => new Map(m).set(video.id, why));
      });
  };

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
          {title}
        </h2>
        <button type="button" className={styles.close} aria-label="Chiudi" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </div>
      <div className={styles.dialogBody}>
        <label className={styles.search}>
          <Icon name="search" size={18} />
          <span className="visually-hidden">Cerca tra i video</span>
          <input
            type="search"
            placeholder={account.role === "admin" ? "Cerca un video" : "Cerca tra i tuoi video"}
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        {found.kind === "loading" && <p className={styles.manageHint}>Cerco…</p>}
        {found.kind === "error" && (
          <p role="alert" className={styles.problem}>
            Il server non ha risposto. Riprova tra poco.
          </p>
        )}
        {found.kind === "ready" && found.videos.length === 0 && (
          <p className={styles.manageHint}>
            {q.trim()
              ? "Nessun video con queste parole."
              : account.role === "admin"
                ? "Nessun video da aggiungere: gli altri sono già in un corso o in un set."
                : "Nessun tuo video da aggiungere. Quelli già in un corso o in un set non compaiono qui."}
          </p>
        )}
        {found.kind === "ready" && found.videos.length > 0 && (
          <ul className={styles.picks} aria-label="Video trovati">
            {found.videos.map((video) => {
              const state = inside.has(video.id) ? "added" : added.get(video.id);
              const done = state === "added";
              return (
                <li key={video.id}>
                  <button
                    type="button"
                    className={styles.pick}
                    data-done={done || undefined}
                    disabled={done || state === "adding"}
                    onClick={() => pick(video)}
                  >
                    <span className={styles.thumb}>
                      {video.cover && (
                        <img src={video.cover} alt="" loading="lazy" decoding="async" />
                      )}
                    </span>
                    <span className={styles.pickText}>
                      <span className={styles.pickTitle}>{video.title}</span>
                      <span className={styles.pickMeta}>
                        {[video.category, video.duration ? formatDuration(video.duration) : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className={styles.pickState}>
                      {done ? (
                        <>
                          <Icon name="check" size={16} />
                          Aggiunto
                        </>
                      ) : state === "adding" ? (
                        "Aggiungo…"
                      ) : state ? (
                        state
                      ) : (
                        <>
                          <Icon name="plus" size={16} />
                          Aggiungi
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}
