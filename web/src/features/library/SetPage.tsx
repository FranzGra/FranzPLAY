import { useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { usePageTitle } from "../../components/PageTitle";
import { formatVideos } from "../../lib/format";
import { VideoCard } from "../videos/VideoCard";
import gridStyles from "../videos/VideoGrid.module.css";
import { CollectionCard } from "./CollectionCard";
import { CollectionEditor } from "./CollectionEditor";
import styles from "./Library.module.css";
import { pageId, useCollectionPage } from "./useCollectionPage";

// SetPage is a set: where it stands (the sets around it), the sets inside
// it, then its videos, all in the order its owner chose. Its owner (or the
// administrator) arranges it here too.
export function SetPage() {
  const id = pageId(useParams().id);
  const { state, reload, setPage } = useCollectionPage(id);
  const askedToManage = (useLocation().state as { manage?: boolean } | null)?.manage === true;
  const [managing, setManaging] = useState(askedToManage);
  const [now] = useState(() => new Date());
  usePageTitle(
    state.kind === "ready"
      ? state.page.collection.name
      : state.kind === "missing"
        ? "Set non trovato"
        : "",
  );

  if (state.kind === "loading") return <div className={styles.placeholder} aria-busy="true" />;
  if (state.kind === "missing") {
    return (
      <EmptyState title="Set non trovato" headingLevel={1}>
        Questo set non esiste più. <Link to="/libreria/set">Torna ai set</Link>
      </EmptyState>
    );
  }
  if (state.kind === "error") {
    return (
      <EmptyState title="Set non disponibile" headingLevel={1}>
        Il server non ha risposto. Ricarica la pagina tra poco.
      </EmptyState>
    );
  }

  const { page } = state;
  const c = page.collection;
  const facts = [
    formatVideos(page.videos.length),
    page.children.length > 0
      ? page.children.length === 1
        ? "1 set dentro"
        : `${page.children.length} set dentro`
      : "",
    c.owner ? `di ${c.owner.name}` : "",
  ].filter(Boolean);

  return (
    <>
      <nav aria-label="Dove sei">
        <ol className={styles.crumbs}>
          <li>
            <Link to="/libreria/set">
              <Icon name="set" size={16} />
              Set
            </Link>
          </li>
          {page.path.map((p) => (
            <li key={p.id}>
              <Icon name="chevronRight" size={14} />
              <Link to={`/set/${p.id}`}>{p.name}</Link>
            </li>
          ))}
          <li>
            <Icon name="chevronRight" size={14} />
            <span aria-current="page">{c.name}</span>
          </li>
        </ol>
      </nav>
      <header className={styles.hero}>
        {c.cover && <img className={styles.heroBackdrop} src={c.cover} alt="" decoding="async" />}
        <div>
          <p className={styles.kicker}>
            <Icon name="set" size={16} />
            Set
          </p>
          <h1 className={styles.title}>{c.name}</h1>
          {c.description && <p className={styles.description}>{c.description}</p>}
          <p className={styles.facts}>{facts.join(" · ")}</p>
        </div>
        {c.canEdit && (
          <div className={styles.buttons}>
            <button
              type="button"
              className={`glass ${styles.action}`}
              aria-pressed={managing}
              onClick={() => setManaging(!managing)}
            >
              <Icon name={managing ? "check" : "edit"} size={18} />
              {managing ? "Fine" : "Gestisci il set"}
            </button>
          </div>
        )}
      </header>
      {managing && c.canEdit ? (
        <CollectionEditor page={page} onPage={setPage} reload={reload} />
      ) : (
        <>
          {page.children.length > 0 && (
            <section className={styles.section} aria-labelledby="set-children">
              <div className={styles.sectionHead}>
                <h2 id="set-children" className={styles.sectionTitle}>
                  Set
                </h2>
              </div>
              <ul className={`stagger ${styles.grid}`}>
                {page.children.map((child) => (
                  <li key={child.id}>
                    <CollectionCard collection={child} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {page.videos.length > 0 && (
            <section className={styles.section} aria-labelledby="set-videos">
              <div className={styles.sectionHead}>
                <h2 id="set-videos" className={styles.sectionTitle}>
                  Video
                </h2>
              </div>
              <ol className={`stagger ${gridStyles.grid}`}>
                {page.videos.map((v) => (
                  <li key={v.id}>
                    <VideoCard
                      video={v}
                      now={now}
                      position={v.finished || v.watched <= 0 ? undefined : v.watched}
                    />
                  </li>
                ))}
              </ol>
            </section>
          )}
          {page.videos.length === 0 && page.children.length === 0 && (
            <EmptyState title="Set vuoto">
              {c.canEdit
                ? "Premi «Gestisci il set» per aggiungere video o altri set."
                : "Quando verranno aggiunti dei video, li vedrai qui."}
            </EmptyState>
          )}
        </>
      )}
    </>
  );
}
