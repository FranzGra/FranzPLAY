import { useEffect, useState } from "react";
import { type Category, fetchCategories } from "../../api/videos";
import { useSite } from "../../app/site";
import { EmptyState } from "../../components/EmptyState";
import { categoryPath } from "../library/paths";
import styles from "./CategoriesPage.module.css";
import { CategoryTile } from "./CategoryTile";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; categories: Category[] };

// CategoriesView is the first view of the Libreria: every folder with
// videos of its own, with the name, color and image the administrator may
// have given them and the pictures found in their folders. A folder made
// a course is not here: it is among the courses.
export function CategoriesView() {
  const { look } = useSite();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchCategories(controller.signal)
      .then((categories) => setState({ kind: "ready", categories }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.error(error);
          setState({ kind: "error" });
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <>
      {state.kind === "error" && (
        <EmptyState title="Categorie non disponibili">
          Il server non ha risposto. Ricarica la pagina tra poco.
        </EmptyState>
      )}
      {state.kind === "ready" && state.categories.length === 0 && (
        <EmptyState title="Ancora nessuna categoria">
          Ogni cartella che contiene dei video diventa una categoria, a qualsiasi profondità: per
          esempio i video in «Vacanze» finiscono nella categoria Vacanze. I video che stanno in un
          corso o in un set si trovano lì, non qui.
        </EmptyState>
      )}
      {state.kind === "ready" && state.categories.length > 0 && (
        <ul
          className={`stagger ${styles.list}`}
          data-shape={look.categoryShape}
          aria-label="Categorie"
        >
          {state.categories.map((category) => (
            <li key={category.name}>
              <CategoryTile
                name={category.name}
                videos={category.videos}
                color={category.color}
                image={category.image}
                poster={category.poster}
                to={categoryPath(category.name)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
