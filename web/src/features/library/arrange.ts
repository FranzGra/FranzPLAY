// The outline of a course being arranged: its sections in order, each with
// its lessons, and the lessons outside any section first. Moving a lesson
// (inside its section or to another one) and a section are worked out
// here, away from the page, so they are easy to test.

import type { CollectionPage, Item, Section } from "../../api/collections";
import { moveItem } from "../../lib/reorder";

// Group is a part of the outline: a section, or (id 0) the lessons in no
// section.
export type Group = { id: number; title: string; videos: Item[] };

// groups are the parts of the outline in order. The lessons in no section
// come first, and only when there are some, or when there is no section at
// all (then they are the whole course).
export function groups(page: Pick<CollectionPage, "videos" | "sections">): Group[] {
  const loose: Group[] =
    page.videos.length > 0 || page.sections.length === 0
      ? [{ id: 0, title: "", videos: page.videos }]
      : [];
  return [...loose, ...page.sections.map((s) => ({ id: s.id, title: s.title, videos: s.videos }))];
}

// numbers are the lessons' numbers, from 1, running on across sections,
// as on the course's page.
export function numbers(page: Pick<CollectionPage, "videos" | "sections">): Map<number, number> {
  const all = [...page.videos, ...page.sections.flatMap((s) => s.videos)];
  return new Map(all.map((v, i) => [v.id, i + 1]));
}

// Place is where a lesson is: its section (0 = none) and its place there.
export type Place = { section: number; index: number };

// placeOf says where a lesson is; null when it is not in the course.
export function placeOf(
  page: Pick<CollectionPage, "videos" | "sections">,
  video: number,
): Place | null {
  const loose = page.videos.findIndex((v) => v.id === video);
  if (loose >= 0) return { section: 0, index: loose };
  for (const s of page.sections) {
    const i = s.videos.findIndex((v) => v.id === video);
    if (i >= 0) return { section: s.id, index: i };
  }
  return null;
}

// moveVideo returns the page with a lesson moved to a section (0 = none)
// at a place among that section's other lessons. A place out of the
// section is brought inside it; a section that is not there leaves the
// page as it was.
export function moveVideo<P extends Pick<CollectionPage, "videos" | "sections">>(
  page: P,
  video: number,
  to: Place,
): P {
  const from = placeOf(page, video);
  if (!from) return page;
  if (to.section !== 0 && !page.sections.some((s) => s.id === to.section)) return page;
  const item = (
    from.section === 0
      ? page.videos[from.index]
      : page.sections.find((s) => s.id === from.section)?.videos[from.index]
  ) as Item;
  const moved = { ...item, section: to.section === 0 ? null : to.section };
  const without = (list: Item[]) => list.filter((v) => v.id !== video);
  const into = (list: Item[]) => {
    const rest = without(list);
    const at = Math.max(0, Math.min(rest.length, to.index));
    return [...rest.slice(0, at), moved, ...rest.slice(at)];
  };
  return {
    ...page,
    videos: to.section === 0 ? into(page.videos) : without(page.videos),
    sections: page.sections.map(
      (s): Section =>
        s.id === to.section
          ? { ...s, videos: into(s.videos) }
          : s.videos.some((v) => v.id === video)
            ? { ...s, videos: without(s.videos) }
            : s,
    ),
  };
}

// step says where a lesson goes one place up (-1) or down (1): inside its
// section, or past its edge into the section before (at its end) or after
// (at its start), even an empty one. null at the very top or bottom.
export function step(
  page: Pick<CollectionPage, "videos" | "sections">,
  video: number,
  by: -1 | 1,
): Place | null {
  const from = placeOf(page, video);
  if (!from) return null;
  // Every part shown, where a lesson may go: the lessons in no section (when
  // there are some), then each section.
  const parts = groups(page).map((g) => ({ id: g.id, size: g.videos.length }));
  const p = parts.findIndex((g) => g.id === from.section);
  const here = parts[p] as { id: number; size: number };
  const index = from.index + by;
  if (index >= 0 && index < here.size) return { section: here.id, index };
  const next = parts[p + by];
  if (!next) return null;
  // Into the next part: at the end of the one above (its size, the moved
  // lesson not counted), or at the start of the one below.
  return { section: next.id, index: by < 0 ? next.size : 0 };
}

// moveSection returns the sections with one moved to another place.
export function moveSection(sections: readonly Section[], id: number, to: number): Section[] {
  return moveItem(
    sections,
    sections.findIndex((s) => s.id === id),
    to,
  );
}

// Change is what the server must hear for a lesson moved from one place
// to another: a new order when it stayed in its section, or else a move.
export type Change =
  | { kind: "none" }
  | { kind: "order"; section: number; videos: number[] }
  | { kind: "place"; section: number; index: number };

export function change(
  before: Pick<CollectionPage, "videos" | "sections">,
  after: Pick<CollectionPage, "videos" | "sections">,
  video: number,
): Change {
  const a = placeOf(before, video);
  const b = placeOf(after, video);
  if (!a || !b) return { kind: "none" };
  if (a.section === b.section) {
    if (a.index === b.index) return { kind: "none" };
    const list =
      b.section === 0
        ? after.videos
        : (after.sections.find((s) => s.id === b.section)?.videos ?? []);
    return { kind: "order", section: b.section, videos: list.map((v) => v.id) };
  }
  return { kind: "place", section: b.section, index: b.index };
}

// dropTarget says where a lesson dragged to the height y goes. tops are
// the top edges of the parts (in order, with their ids); middles are, for
// each part, the vertical middles of its lessons, without the one dragged.
// The lesson goes in the last part whose top is above y (the first if
// none), after every lesson of it whose middle is above y.
export function dropTarget(
  parts: readonly { id: number; top: number; middles: readonly number[] }[],
  y: number,
): Place | null {
  if (parts.length === 0) return null;
  let p = 0;
  for (let i = 1; i < parts.length; i++) {
    if ((parts[i] as { top: number }).top <= y) p = i;
  }
  const part = parts[p] as { id: number; middles: readonly number[] };
  let index = 0;
  while (index < part.middles.length && (part.middles[index] as number) < y) index++;
  return { section: part.id, index };
}
