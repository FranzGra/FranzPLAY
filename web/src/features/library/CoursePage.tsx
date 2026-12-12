import { useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import type { CollectionPage } from "../../api/collections";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { usePageTitle } from "../../components/PageTitle";
import { ProgressBar } from "../../components/ProgressBar";
import { formatRemaining } from "../../lib/format";
import { CollectionEditor } from "./CollectionEditor";
import { type Lesson, lessons, progressPercent, progressText, resumeAction } from "./course";
import { LessonRow } from "./LessonRow";
import styles from "./Library.module.css";
import { pageId, useCollectionPage } from "./useCollectionPage";

// CoursePage is a course: its name and how far I got at the top, with the
// button that starts it or takes me back where I left; then its lessons,
// numbered, section by section, a tick on the ones I finished. Its owner
// (or the administrator) arranges it here too.
export function CoursePage() {
  const id = pageId(useParams().id);
  const { state, reload, setPage } = useCollectionPage(id);
  const askedToManage = (useLocation().state as { manage?: boolean } | null)?.manage === true;
  const [managing, setManaging] = useState(askedToManage);
  usePageTitle(
    state.kind === "ready"
      ? state.page.collection.name
      : state.kind === "missing"
        ? "Corso non trovato"
        : "",
  );

  if (state.kind === "loading") return <div className={styles.placeholder} aria-busy="true" />;
  if (state.kind === "missing") {
    return (
      <EmptyState title="Corso non trovato" headingLevel={1}>
        Questo corso non esiste più. <Link to="/libreria/corsi">Torna ai corsi</Link>
      </EmptyState>
    );
  }
  if (state.kind === "error") {
    return (
      <EmptyState title="Corso non disponibile" headingLevel={1}>
        Il server non ha risposto. Ricarica la pagina tra poco.
      </EmptyState>
    );
  }

  const { page } = state;
  const c = page.collection;
  const all = lessons(page);

  return (
    <>
      <ol className={styles.crumbs} aria-label="Dove sei">
        <li>
          <Link to="/libreria/corsi">
            <Icon name="chevronLeft" size={18} />
            Corsi
          </Link>
        </li>
      </ol>
      <CourseHero page={page} all={all} />
      <div className={styles.bar}>
        <h2 className={styles.sectionTitle}>Lezioni</h2>
        {c.canEdit && (
          <button
            type="button"
            className={`glass ${styles.action}`}
            aria-pressed={managing}
            onClick={() => setManaging(!managing)}
          >
            <Icon name={managing ? "check" : "edit"} size={18} />
            {managing ? "Fine" : "Gestisci il corso"}
          </button>
        )}
      </div>
      {managing && c.canEdit ? (
        <CollectionEditor page={page} onPage={setPage} reload={reload} />
      ) : (
        <Lessons page={page} all={all} />
      )}
    </>
  );
}

// CourseHero is the top of a course: name, description, how many lessons
// and how long, how far I got and the button to go on.
function CourseHero({ page, all }: { page: CollectionPage; all: Lesson[] }) {
  const c = page.collection;
  const p = c.progress;
  const action = resumeAction(all, p);
  const seconds = all.reduce((sum, l) => sum + (l.duration ?? 0), 0);
  const facts = [
    all.length === 1 ? "1 lezione" : `${all.length} lezioni`,
    page.sections.length > 0
      ? page.sections.length === 1
        ? "1 sezione"
        : `${page.sections.length} sezioni`
      : "",
    seconds > 0 ? formatRemaining(seconds) : "",
    c.owner ? `di ${c.owner.name}` : "",
  ].filter(Boolean);
  return (
    <header className={styles.hero}>
      {c.cover && <img className={styles.heroBackdrop} src={c.cover} alt="" decoding="async" />}
      <div>
        <p className={styles.kicker}>
          <Icon name="course" size={16} />
          Corso{c.folder !== null && " · dalla cartella"}
        </p>
        <h1 className={styles.title}>{c.name}</h1>
        {c.description && <p className={styles.description}>{c.description}</p>}
        <p className={styles.facts}>{facts.join(" · ")}</p>
      </div>
      {p && action && (
        <div className={styles.resume}>
          <div className={styles.progressText}>
            {progressText(p)}
            <span>{progressPercent(p)}%</span>
          </div>
          <ProgressBar
            percent={progressPercent(p)}
            label={`Avanzamento del corso: ${progressText(p)}`}
            working={false}
            className={styles.courseBar}
            tone={p.total > 0 && p.finished === p.total ? "success" : "accent"}
          />
          <Link
            to={`/video/${action.lesson.id}`}
            className={styles.primary}
            aria-label={`${action.label}: ${action.lesson.title}`}
          >
            <Icon name="play" size={16} />
            {action.label}
          </Link>
        </div>
      )}
    </header>
  );
}

// Lessons lists the lessons section by section, numbered across them.
function Lessons({ page, all }: { page: CollectionPage; all: Lesson[] }) {
  const number = new Map(all.map((l) => [l.id, l.number]));
  if (all.length === 0) {
    return (
      <EmptyState title="Ancora nessuna lezione">
        {page.collection.canEdit
          ? "Premi «Gestisci il corso» per aggiungere le lezioni."
          : "Quando verranno aggiunte delle lezioni, le vedrai qui."}
      </EmptyState>
    );
  }
  const groups = [
    { id: 0, title: "", videos: page.videos },
    ...page.sections.map((s) => ({ id: s.id, title: s.title, videos: s.videos })),
  ].filter((g) => g.videos.length > 0);
  return (
    <>
      {groups.map((g) => {
        const done = g.videos.filter((v) => v.finished).length;
        return (
          <section key={g.id} className={styles.section} aria-label={g.title || "Lezioni"}>
            {g.title && (
              <div className={styles.sectionHead}>
                <h3 className={styles.sectionTitle}>{g.title}</h3>
                <span className={styles.sectionCount}>
                  {done} di {g.videos.length}
                </span>
              </div>
            )}
            <ol className={styles.lessons}>
              {g.videos.map((v) => (
                <li key={v.id}>
                  <LessonRow item={v} number={number.get(v.id)} />
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </>
  );
}
