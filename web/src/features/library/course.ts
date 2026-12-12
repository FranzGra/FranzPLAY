// What a course page works out from the course: its lessons in one line,
// numbered, how far the person got, where to start again.

import type { CollectionPage, CourseProgress, Item } from "../../api/collections";

// Lesson is a video of a course with its number, from 1, across sections.
export type Lesson = Item & { number: number };

// lessons are the videos of a course in order: first the ones before any
// section, then each section's. The numbers run on across sections.
export function lessons(page: Pick<CollectionPage, "videos" | "sections">): Lesson[] {
  const all = [...page.videos, ...page.sections.flatMap((s) => s.videos)];
  return all.map((item, i) => ({ ...item, number: i + 1 }));
}

// progressText says how far someone got: "7 di 20 completate".
export function progressText(p: CourseProgress): string {
  if (p.total === 0) return "Nessuna lezione";
  return `${p.finished} di ${p.total} ${p.total === 1 ? "completata" : "completate"}`;
}

// progressPercent is the same as a number from 0 to 100.
export function progressPercent(p: CourseProgress): number {
  return p.total === 0 ? 0 : Math.round((p.finished / p.total) * 100);
}

// ResumeAction is the big button of a course: what it says and the lesson
// it opens.
export type ResumeAction = { label: string; lesson: Lesson };

// resumeAction picks the lesson to open: the first one for a course not
// started, the one left halfway (or else the first not finished) for a
// course started, the first again for a course finished.
export function resumeAction(all: Lesson[], p: CourseProgress | null): ResumeAction | null {
  const first = all[0];
  if (!first) return null;
  const find = (id: number | null) => (id === null ? undefined : all.find((l) => l.id === id));
  if (!p || (p.finished === 0 && p.last === null)) {
    return { label: "Inizia il corso", lesson: first };
  }
  const last = find(p.last);
  const next = find(p.next);
  if (!next && !(last && !last.finished)) {
    return { label: "Rivedi dall'inizio", lesson: first };
  }
  const lesson = last && !last.finished ? last : (next ?? first);
  return { label: `Riprendi · Lezione ${lesson.number}`, lesson };
}

// nextAfter is the lesson after a video, or null after the last one.
export function nextAfter(all: Lesson[], video: number): Lesson | null {
  const i = all.findIndex((l) => l.id === video);
  return i === -1 ? null : (all[i + 1] ?? null);
}
