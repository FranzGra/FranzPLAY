import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  type Collection,
  type CollectionPage,
  collectionPath,
  fetchVideoPlace,
  type Item,
} from "../../api/collections";
import { Icon } from "../../components/Icon";
import { ProgressBar } from "../../components/ProgressBar";
import { formatDuration, formatVideos } from "../../lib/format";
import { lessMotion } from "../../lib/motion";
import { lessons, nextAfter, progressPercent, progressText } from "./course";
import styles from "./Panel.module.css";

// useVideoPlace reads the course or set a video is in; null when none.
// reload reads it again, after a lesson ends, for the ticks.
export function useVideoPlace(video: number) {
  const [place, setPlace] = useState<CollectionPage | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setPlace(null);
    fetchVideoPlace(video, controller.signal)
      .then(setPlace)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) console.error(error);
      });
    return () => controller.abort();
  }, [video]);
  const reload = useCallback(() => {
    fetchVideoPlace(video)
      .then(setPlace)
      .catch((error: unknown) => console.error(error));
  }, [video]);
  return { place, reload };
}

// CourseStrip stands under the title of a video in a course or set: where
// it is, which lesson, and the button to the next one. Once the video
// ends it lights up, so the next lesson is one tap away.
export function CourseStrip({
  place,
  video,
  ended,
}: {
  place: CollectionPage;
  video: number;
  ended: boolean;
}) {
  const c = place.collection;
  const course = c.kind === "course";
  const all = lessons(place);
  const here = all.find((l) => l.id === video);
  const next = nextAfter(all, video);
  const word = course ? "Lezione" : "Video";
  return (
    <div className={`glass ${styles.strip}`} data-ended={ended || undefined}>
      <div className={styles.stripText}>
        <Link to={collectionPath(c)} className={styles.stripName}>
          <Icon name={course ? "course" : "set"} size={18} />
          {c.name}
        </Link>
        <span className={styles.stripWhere}>
          {here ? `${word} ${here.number} di ${all.length}` : ""}
          {course && c.progress ? ` · ${progressText(c.progress)}` : ""}
        </span>
        {ended && (
          <span className={styles.stripEnded} role="status">
            {next
              ? `Finito. Prossima: ${next.title}`
              : course
                ? "Hai finito l'ultima lezione."
                : "Era l'ultimo video."}
          </span>
        )}
      </div>
      {next ? (
        <Link
          to={`/video/${next.id}`}
          className={styles.next}
          aria-label={`${course ? "Lezione successiva" : "Video successivo"}: ${next.title}`}
        >
          {course ? "Lezione successiva" : "Video successivo"}
          <Icon name="chevronRight" size={18} />
        </Link>
      ) : (
        <Link to={collectionPath(c)} className={styles.nextQuiet}>
          {course ? "Torna al corso" : "Torna al set"}
        </Link>
      )}
    </div>
  );
}

// CoursePanel is the course or set beside the player: what it is, how far
// I got, and its videos, the one playing marked. A course lists its
// lessons numbered, in sections, with ticks; a set is a plain playlist,
// its own videos, after the sets inside it, drawn as folders. The
// list scrolls inside the panel, as tall as the player, the video playing
// in view.
export function CoursePanel({ place, video }: { place: CollectionPage; video: number }) {
  const c = place.collection;
  const course = c.kind === "course";
  const all = lessons(place);
  const p = c.progress;
  const here = all.find((l) => l.id === video);
  const titles = new Map(place.sections.map((s) => [s.id, s.title]));
  const list = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ above: false, below: false });

  // The list says whether there is more above or below, for the fades.
  const measure = useCallback(() => {
    const l = list.current;
    if (!l) return;
    const above = l.scrollTop > 2;
    const below = l.scrollTop + l.clientHeight < l.scrollHeight - 2;
    setEdges((e) => (e.above === above && e.below === below ? e : { above, below }));
  }, []);

  // The video playing comes into view inside the list, without moving the
  // page: at once when the panel opens, softly when the lesson changes.
  const first = useRef(true);
  useLayoutEffect(() => {
    const l = list.current;
    const row = l?.querySelector<HTMLElement>(`a[href="/video/${video}"]`);
    if (l && row) {
      const top = row.getBoundingClientRect().top - l.getBoundingClientRect().top + l.scrollTop;
      const outside = top < l.scrollTop || top + row.offsetHeight > l.scrollTop + l.clientHeight;
      if (first.current || outside) {
        const target = Math.max(0, top - (l.clientHeight - row.offsetHeight) / 2);
        const soft = !first.current && !lessMotion();
        if (typeof l.scrollTo === "function") {
          l.scrollTo({ top: target, behavior: soft ? "smooth" : "auto" });
        } else {
          l.scrollTop = target;
        }
      }
    }
    first.current = false;
    measure();
  }, [video, measure]);

  useEffect(() => {
    const l = list.current;
    if (!l || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(l);
    return () => observer.disconnect();
  }, [measure]);

  const where = course
    ? here
      ? `Lezione ${here.number} di ${all.length}`
      : `${all.length} ${all.length === 1 ? "lezione" : "lezioni"}`
    : [
        formatVideos(all.length),
        ...(place.children.length > 0 ? [`${place.children.length} set`] : []),
      ].join(" · ");
  return (
    <section
      className={styles.panel}
      data-kind={c.kind}
      aria-label={course ? `Corso: ${c.name}` : `Set: ${c.name}`}
    >
      <Link to={collectionPath(c)} className={styles.panelHead}>
        <span className={styles.panelKind}>
          <Icon name={course ? "course" : "set"} size={14} />
          {course ? "Corso" : "Set"}
          <span className={styles.panelWhere}>· {where}</span>
        </span>
        <span className={styles.panelTitle}>{c.name}</span>
        {course && p && (
          <span className={styles.panelProgress}>
            <ProgressBar
              className={styles.panelBar}
              percent={progressPercent(p)}
              label={`Avanzamento del corso: ${progressText(p)}`}
              size="small"
              working={false}
              tone={p.total > 0 && p.finished === p.total ? "success" : "accent"}
            />
            <span>{progressText(p)}</span>
          </span>
        )}
        <span className={styles.panelGo} aria-hidden="true">
          <Icon name="chevronRight" size={18} />
        </span>
      </Link>
      <ol
        ref={list}
        className={styles.panelList}
        onScroll={measure}
        data-above={edges.above || undefined}
        data-below={edges.below || undefined}
      >
        {!course &&
          place.children.map((s) => (
            <li key={`set-${s.id}`}>
              <FolderRow set={s} />
            </li>
          ))}
        {all.map((l, i) => {
          const title =
            course && l.section !== null && l.section !== all[i - 1]?.section
              ? titles.get(l.section)
              : undefined;
          return (
            <li key={l.id}>
              {title && <p className={styles.panelSection}>{title}</p>}
              <PanelRow item={l} number={course ? l.number : undefined} current={l.id === video} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// FolderRow is a set inside the set, at the top of the panel's list: a
// folder, not a video. Its cover lies on a small pile, with the set's mark
// on it, as the sets of the set page (CollectionCard); beside it its name,
// what is inside, and an arrow: a tap opens the set.
function FolderRow({ set: s }: { set: Collection }) {
  const inside = [formatVideos(s.videos)];
  if (s.children > 0) inside.push(s.children === 1 ? "1 set" : `${s.children} set`);
  return (
    <Link
      to={collectionPath(s)}
      className={`${styles.row} ${styles.folder}`}
      aria-label={`Set: ${s.name}, ${inside.join(", ")}`}
    >
      <span className={styles.folderThumb}>
        <span className={styles.folderCover}>
          {s.cover ? (
            <img
              className={styles.folderImg}
              src={s.cover}
              alt=""
              loading="lazy"
              decoding="async"
            />
          ) : (
            <span className={styles.folderEmpty}>
              <Icon name="set" size={22} />
            </span>
          )}
        </span>
        {s.cover && (
          <span className={styles.folderMark} aria-hidden="true">
            <Icon name="set" size={12} />
          </span>
        )}
      </span>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{s.name}</span>
        <span className={styles.rowMeta}>{inside.join(" · ")}</span>
      </span>
      <span className={styles.folderGo} aria-hidden="true">
        <Icon name="chevronRight" size={18} />
      </span>
    </Link>
  );
}

// PanelRow is a video in the panel: its cover, small, and its title. In a
// course, its number on the left, a tick once finished. The one playing
// shows small moving bars on its cover and a line of the accent beside it.
function PanelRow({ item, number, current }: { item: Item; number?: number; current: boolean }) {
  const watched =
    !item.finished && item.watched > 0 && item.duration
      ? Math.min(1, item.watched / item.duration)
      : null;
  const meta = [
    item.duration ? formatDuration(item.duration) : "",
    watched !== null ? `vista al ${Math.round(watched * 100)}%` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const course = number !== undefined;
  return (
    <Link
      to={`/video/${item.id}`}
      className={styles.row}
      data-course={course || undefined}
      data-finished={(course && item.finished) || undefined}
      aria-current={current ? "true" : undefined}
    >
      {course && (
        <span className={styles.rowMark} aria-hidden="true">
          {item.finished ? <Icon name="check" size={14} /> : number}
        </span>
      )}
      <span className={styles.rowThumb}>
        {item.cover && <img src={item.cover} alt="" loading="lazy" decoding="async" />}
        <span className={styles.rowPlay} aria-hidden="true">
          {current ? (
            <span className={styles.eq}>
              <span />
              <span />
              <span />
            </span>
          ) : (
            <Icon name="play" size={18} />
          )}
        </span>
        {watched !== null && (
          <span className={styles.rowBar}>
            <span style={{ width: `${watched * 100}%` }} />
          </span>
        )}
      </span>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>
          {course && <span className="visually-hidden">Lezione {number}: </span>}
          {item.title}
        </span>
        {(meta || current) && (
          <span className={styles.rowMeta}>
            {current && <span className={styles.rowNow}>In riproduzione</span>}
            {current && meta && " · "}
            {meta}
          </span>
        )}
        {course && item.finished && <span className="visually-hidden"> (completata)</span>}
      </span>
    </Link>
  );
}
