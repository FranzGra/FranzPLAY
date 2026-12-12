import { Link } from "react-router";
import type { Item } from "../../api/collections";
import { Icon } from "../../components/Icon";
import { formatDuration } from "../../lib/format";
import styles from "./Library.module.css";

// LessonRow is a video of a course or set in its list: its number (a tick
// once watched to the end), its cover with how much was watched, its title.
// current marks the one playing.
export function LessonRow({
  item,
  number,
  current = false,
}: {
  item: Item;
  number?: number; // without one, a set's video: no number, only the tick
  current?: boolean;
}) {
  const watched =
    !item.finished && item.watched > 0 && item.duration
      ? Math.min(1, item.watched / item.duration)
      : null;
  const state = item.finished
    ? number === undefined
      ? "Visto"
      : "Completata"
    : watched !== null
      ? `Vista al ${Math.round(watched * 100)}%`
      : "";
  return (
    <Link
      to={`/video/${item.id}`}
      className={styles.lesson}
      data-finished={item.finished || undefined}
      aria-current={current ? "true" : undefined}
    >
      <span className={styles.number} aria-hidden="true">
        {item.finished ? <Icon name="check" size={16} /> : (number ?? "")}
      </span>
      <span className={styles.thumb}>
        {item.cover && <img src={item.cover} alt="" loading="lazy" decoding="async" />}
        {watched !== null && (
          <span className={styles.thumbBar}>
            <span style={{ width: `${watched * 100}%` }} />
          </span>
        )}
      </span>
      <span className={styles.lessonText}>
        <span className={styles.lessonTitle}>
          {number !== undefined && <span className="visually-hidden">Lezione {number}: </span>}
          {item.title}
        </span>
        {state && (
          <span className={styles.lessonMeta} data-done={item.finished || undefined}>
            {state}
          </span>
        )}
      </span>
      <span className={styles.lessonSide}>
        {item.duration ? formatDuration(item.duration) : ""}
      </span>
    </Link>
  );
}
