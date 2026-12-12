// The addresses of the Libreria. Its views stand in a list, so a new one
// (the Reels, one day) is one more line here and one more route.

import type { IconName } from "../../components/Icon";

export type LibraryView = "categorie" | "corsi" | "set";

export const libraryViews: { view: LibraryView; to: string; label: string; icon: IconName }[] = [
  { view: "categorie", to: "/libreria", label: "Categorie", icon: "categories" },
  { view: "corsi", to: "/libreria/corsi", label: "Corsi", icon: "course" },
  { view: "set", to: "/libreria/set", label: "Set", icon: "set" },
];

// categoryPath is the address of a category's page.
export function categoryPath(name: string): string {
  return `/libreria/categorie/${encodeURIComponent(name)}`;
}
