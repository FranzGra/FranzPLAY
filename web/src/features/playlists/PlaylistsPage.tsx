import { useEffect, useId, useState } from "react";
import { fetchLiked } from "../../api/likes";
import { createPlaylist, fetchPlaylists, type Playlist } from "../../api/playlists";
import { fetchVideos, type VideoList } from "../../api/videos";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { usePageTitle } from "../../components/PageTitle";
import { formatVideos } from "../../lib/format";
import { NameForm } from "./NameForm";
import { ListCard, PlaylistCard } from "./PlaylistCard";
import styles from "./Playlists.module.css";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; lists: Playlist[] };

// PlaylistsPage shows my lists in two parts. First the lists FranzPLAY
// keeps for me ("Di sistema"): "Guarda più tardi", the videos I like and
// what others shared with me. Then the lists I made ("Le tue playlist"),
// with the button to make a new one. Every list is drawn the same way: a
// cover from its videos, the band with how many and its icon.
export function PlaylistsPage() {
  usePageTitle("Playlist");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [making, setMaking] = useState(false);
  const systemId = useId();
  const mineId = useId();

  useEffect(() => {
    const controller = new AbortController();
    fetchPlaylists(undefined, controller.signal)
      .then((lists) => setState({ kind: "ready", lists }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setState({ kind: "error" });
      });
    return () => controller.abort();
  }, []);

  const make = async (name: string) => {
    const list = await createPlaylist(name);
    // A new list shows first among mine.
    setState((s) => (s.kind === "ready" ? { kind: "ready", lists: [list, ...s.lists] } : s));
    setMaking(false);
  };

  const later = state.kind === "ready" ? state.lists.filter((l) => l.kind === "later") : [];
  const mine = state.kind === "ready" ? state.lists.filter((l) => l.kind !== "later") : [];

  return (
    <>
      <div className={styles.top}>
        <h1 className={styles.heading}>
          <Icon name="playlist" size={26} />
          Playlist
        </h1>
      </div>
      {state.kind === "loading" && <div className={styles.placeholder} aria-busy="true" />}
      {state.kind === "error" && (
        <EmptyState title="Playlist non disponibili">
          Il server non ha risposto. Ricarica la pagina tra poco.
        </EmptyState>
      )}
      {state.kind === "ready" && (
        <>
          <section className={styles.part} aria-labelledby={systemId}>
            <div className={styles.partTop}>
              <h2 id={systemId} className={styles.partTitle}>
                Di sistema
              </h2>
            </div>
            <ul className={`stagger ${styles.grid}`}>
              {later.map((list) => (
                <li key={list.id}>
                  <PlaylistCard list={list} />
                </li>
              ))}
              <li>
                <SystemCard
                  to="/mi-piace"
                  name="Mi piace"
                  icon="like"
                  load={(signal) => fetchLiked({ limit: 1 }, signal)}
                />
              </li>
              <li>
                <SystemCard
                  to="/condivisi"
                  name="Condivisi con te"
                  icon="share"
                  load={(signal) => fetchVideos({ shared: true, limit: 1 }, signal)}
                />
              </li>
            </ul>
          </section>

          <section className={styles.part} aria-labelledby={mineId}>
            <div className={styles.partTop}>
              <h2 id={mineId} className={styles.partTitle}>
                Le tue playlist
              </h2>
              {!making && (
                <button
                  type="button"
                  className={`glass ${styles.action}`}
                  onClick={() => setMaking(true)}
                >
                  <Icon name="plus" size={18} />
                  Nuova playlist
                </button>
              )}
            </div>
            {making && (
              <NameForm
                submit="Crea"
                failure="Non sono riuscito a creare la playlist. Riprova."
                onSubmit={make}
                onCancel={() => setMaking(false)}
              />
            )}
            {mine.length > 0 ? (
              <ul className={`stagger ${styles.grid}`}>
                {mine.map((list) => (
                  <li key={list.id}>
                    <PlaylistCard list={list} markPublic />
                  </li>
                ))}
              </ul>
            ) : (
              !making && (
                <p className={styles.mineEmpty}>
                  <Icon name="playlist" size={20} />
                  <span>
                    Ancora nessuna playlist. Premi <strong>Nuova playlist</strong>, oppure{" "}
                    <strong>Salva</strong> sotto un video.
                  </span>
                </p>
              )
            )}
          </section>
        </>
      )}
    </>
  );
}

// SystemCard is "Mi piace" or "Condivisi con te", drawn like a playlist:
// its newest video as cover and how many videos it holds. Until they are
// known, or if they do not load, it shows a plain cover and no number.
function SystemCard({
  to,
  name,
  icon,
  load,
}: {
  to: string;
  name: string;
  icon: "like" | "share";
  load: (signal: AbortSignal) => Promise<VideoList>;
}) {
  const [list, setList] = useState<VideoList | null>(null);
  const [loader] = useState(() => load);
  useEffect(() => {
    const controller = new AbortController();
    loader(controller.signal)
      .then(setList)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort();
  }, [loader]);
  const videos = list?.total ?? 0;
  return (
    <ListCard
      to={to}
      name={name}
      icon={icon}
      videos={videos}
      cover={list?.videos[0]?.cover ?? null}
      meta={list ? `Playlist di sistema · ${formatVideos(videos)}` : "Playlist di sistema"}
    />
  );
}
