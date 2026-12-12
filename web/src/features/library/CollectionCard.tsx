import { Link } from "react-router";
import { type Collection, collectionPath } from "../../api/collections";
import { Icon } from "../../components/Icon";
import { formatVideos } from "../../lib/format";
import { Pile } from "../playlists/PlaylistCard";
import { progressPercent, progressText } from "./course";
import styles from "./Library.module.css";

// CollectionCard is a course or a set in a grid. Like a playlist it lies
// on a small pile of covers, with a dark band that says what is inside: the
// lessons of a course, the videos (and sets) of a set. A course I started
// shows how far I got along the bottom of its cover.
export function CollectionCard({ collection: c }: { collection: Collection }) {
  const course = c.kind === "course";
  const icon = course ? "course" : "set";
  const p = c.progress;
  const started = p !== null && p.total > 0 && (p.finished > 0 || p.last !== null);
  return (
    <Link to={collectionPath(c)} className={`glow ${styles.card}`}>
      <Pile />
      <span className={styles.cover}>
        {c.cover ? (
          <img src={c.cover} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={styles.noCover}>
            <Icon name={icon} size={36} />
          </span>
        )}
        <span className={styles.band}>
          <strong>{course ? c.videos : c.videos + c.children}</strong>
          <Icon name={icon} size={20} />
        </span>
        {started && p && (
          <span className={styles.coverBar}>
            <span style={{ width: `${progressPercent(p)}%` }} />
          </span>
        )}
      </span>
      <span className={styles.cardName}>{c.name}</span>
      <span className={styles.cardMeta}>{meta(c, started)}</span>
    </Link>
  );
}

function meta(c: Collection, started: boolean): string {
  if (c.kind === "course") {
    const lessons = c.videos === 1 ? "1 lezione" : `${c.videos} lezioni`;
    const owner = c.owner ? ` · di ${c.owner.name}` : "";
    if (started && c.progress) return `Corso · ${progressText(c.progress)}${owner}`;
    return `Corso · ${lessons}${owner}`;
  }
  const parts = ["Set", formatVideos(c.videos)];
  if (c.children > 0) parts.push(c.children === 1 ? "1 set" : `${c.children} set`);
  if (c.owner) parts.push(`di ${c.owner.name}`);
  return parts.join(" · ");
}
