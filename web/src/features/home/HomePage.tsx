import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { HomeRow } from "../../api/home";
import { type Category, fetchCategories } from "../../api/videos";
import { Icon } from "../../components/Icon";
import { usePageTitle } from "../../components/PageTitle";
import { SiteName } from "../../components/SiteName";
import { useFlip } from "../../lib/useFlip";
import { ContinueRow } from "../continue/ContinueRow";
import { CoursesRow } from "../library/CoursesRow";
import { LikedRow } from "../likes/LikedRow";
import { SavedRow } from "../playlists/SavedRow";
import { RecommendedRow } from "../recommend/RecommendedRow";
import { LatestRow } from "../videos/LatestRow";
import { useVideoList } from "../videos/useVideoList";
import { VideoGrid } from "../videos/VideoGrid";
import { CategoryChips } from "./CategoryChips";
import styles from "./HomePage.module.css";
import { LookPanel } from "./LookPanel";
import { cardsPerLine, lookStyle, SectionsContext, useWide } from "./look";
import { type Fold, useHomeLayout } from "./useHomeLayout";

// rowOf draws a row of the Home.
const rowOf: Record<HomeRow, (fold: Fold) => ReactNode> = {
  continue: (fold) => <ContinueRow fold={fold} />,
  saved: (fold) => <SavedRow fold={fold} />,
  liked: (fold) => <LikedRow fold={fold} />,
  latest: (fold) => <LatestRow fold={fold} />,
  courses: (fold) => <CoursesRow fold={fold} />,
  recommended: (fold) => <RecommendedRow fold={fold} />,
};

// HomePage looks like the old FranzPLAY's: a title, the categories to see
// only one of them, then big sections (to continue, saved, liked, newest,
// courses, suggested) and all the videos in a mixed order. Each section
// closes by its title. With Personalizza, always at the top right under
// the profile, the person puts the sections in order, hides them, keeps
// them closed and chooses how the cards look, in a panel on the right
// (LookPanel): the Home changes behind it at once, and the choices follow
// the person on every device (decision 0027).
export function HomePage() {
  usePageTitle("");
  const [category, setCategory] = useState("");
  const categories = useCategories();
  const home = useHomeLayout();
  const wide = useWide();
  const [choosing, setChoosing] = useState(false);
  const closeChoosing = useCallback(() => setChoosing(false), []);
  const opener = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // A section moved in Personalizza glides to its new place in the Home
  // (only while Personalizza is open: nothing else moves the sections).
  const sections = useRef<HTMLDivElement>(null);
  const nothing = useRef<HTMLDivElement>(null);
  useFlip(choosing ? sections : nothing);
  const width = useWidth(root, wide && choosing);
  const scrolled = useScrolled(120);
  // A new order at every visit of the Home, the same while it is open.
  const [seed] = useState(() => 1 + Math.floor(Math.random() * 2 ** 31));
  // "Tutti i video" are mixed, as in the old FranzPLAY: the newest have
  // their own row. A category shows its newest first.
  // "Tutti i video" are the Home's own list: with the videos of the sets
  // and the first lesson of each course not started (decision 0028).
  const { state, loadMore } = useVideoList(category ? { category } : { seed, home: true });
  const shown = home.layout.order.filter((row) => !home.layout.hidden.includes(row));

  return (
    <div ref={root} style={lookStyle(home.look)}>
      <header className={styles.header}>
        <span className={styles.headerIcon}>
          <Icon name="sparkles" size={24} />
        </span>
        <div className={styles.headerText}>
          <h1 className={styles.headerTitle}>Esplora la libreria</h1>
          <p className={styles.headerSub}>
            Benvenuto su <SiteName />
          </p>
        </div>
      </header>
      {home.ready && (
        // Fixed at the top right, under the profile: it stays at hand while
        // the Home scrolls, and shrinks to its icon once the page moved.
        <button
          ref={opener}
          type="button"
          className={`glass ${styles.customize}`}
          data-compact={scrolled || undefined}
          aria-expanded={choosing}
          aria-controls="personalizza-home"
          aria-label="Personalizza"
          title="Personalizza la Home"
          onClick={() => setChoosing((c) => !c)}
        >
          <Icon name="sliders" size={18} />
          <span className={styles.customizeText} aria-hidden="true">
            Personalizza
          </span>
        </button>
      )}
      {categories.length > 0 && (
        <CategoryChips categories={categories} chosen={category} onChoose={setCategory} />
      )}
      {category === "" && (
        <SectionsContext.Provider value={home.look.sections}>
          {/* The rows load their videos at once, together with the layout,
              but show only when it is known: a closed or hidden row does
              not flash. */}
          <div
            ref={sections}
            className={`stagger ${styles.sections}`}
            style={home.ready ? undefined : { display: "none" }}
          >
            {shown.map((row) => (
              <div key={row} data-home-row={row} data-sortable={row}>
                {rowOf[row](home.fold(row))}
              </div>
            ))}
          </div>
        </SectionsContext.Provider>
      )}
      {category === "" && <h2 className={styles.gridTitle}>Tutti i video</h2>}
      <VideoGrid
        state={state}
        onMore={loadMore}
        label={category ? `Video di ${category}` : "Tutti i video"}
        place={category === "" ? "discover" : undefined}
        empty={{
          title: "Ancora nessun video",
          text: "Quando colleghi una cartella video, i tuoi video compariranno qui, con i nuovi arrivi e quelli da continuare a guardare.",
        }}
      />
      {home.ready && (
        <LookPanel
          id="personalizza-home"
          layout={home.layout}
          wide={wide}
          onLook={home.setLook}
          onArrange={home.setArrangement}
          onOpen={home.setOpen}
          onReset={home.reset}
          open={choosing}
          onClose={closeChoosing}
          opener={opener}
          perLine={width === null ? null : cardsPerLine(width, home.look.size)}
        />
      )}
    </div>
  );
}

// useScrolled says whether the page went down more than by pixels.
function useScrolled(by: number): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > by);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [by]);
  return scrolled;
}

// useWidth follows the width of the Home while the panel is open, to say
// how many cards are in a line now. Without ResizeObserver it says null.
function useWidth(ref: RefObject<HTMLElement | null>, follow: boolean): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!follow || !element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, follow]);
  return width;
}

// useCategories loads the categories for the chips. If they do not load,
// the chips simply do not appear: the videos are what matters.
function useCategories(): Category[] {
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetchCategories(controller.signal)
      .then(setCategories)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error(error);
        }
      });
    return () => controller.abort();
  }, []);
  return categories;
}
