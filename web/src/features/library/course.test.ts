import type { Item } from "../../api/collections";
import { lessons, nextAfter, progressPercent, progressText, resumeAction } from "./course";

function item(id: number, finished = false, section: number | null = null): Item {
  return { id, finished, section, watched: 0 } as Item;
}

const page = {
  videos: [item(1, true)],
  sections: [
    { id: 10, title: "Intro", folder: null, videos: [item(2, true, 10), item(3, false, 10)] },
    { id: 11, title: "Fine", folder: null, videos: [item(4, false, 11)] },
  ],
};

describe("lessons", () => {
  it("numbers the videos across the sections, the ones before first", () => {
    expect(lessons(page).map((l) => [l.id, l.number])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
  });
});

describe("progress", () => {
  it("says how many lessons are finished", () => {
    const p = { finished: 7, total: 20, next: 8, last: 7 };
    expect(progressText(p)).toBe("7 di 20 completate");
    expect(progressPercent(p)).toBe(35);
    expect(progressText({ finished: 0, total: 1, next: 1, last: null })).toBe("0 di 1 completata");
    expect(progressText({ finished: 0, total: 0, next: null, last: null })).toBe("Nessuna lezione");
    expect(progressPercent({ finished: 0, total: 0, next: null, last: null })).toBe(0);
  });
});

describe("resumeAction", () => {
  const all = lessons(page);

  it("starts from the first lesson of a course not started", () => {
    const a = resumeAction(all, { finished: 0, total: 4, next: 1, last: null });
    expect(a).toEqual({ label: "Inizia il corso", lesson: all[0] });
  });

  it("goes back to the lesson left halfway", () => {
    const a = resumeAction(all, { finished: 2, total: 4, next: 3, last: 3 });
    expect(a?.label).toBe("Riprendi · Lezione 3");
    expect(a?.lesson.id).toBe(3);
  });

  it("goes on to the first lesson not finished after a finished one", () => {
    const a = resumeAction(all, { finished: 2, total: 4, next: 3, last: 2 });
    expect(a?.label).toBe("Riprendi · Lezione 3");
  });

  it("offers to watch a finished course again", () => {
    const done = lessons({ videos: [item(1, true), item(2, true)], sections: [] });
    const a = resumeAction(done, { finished: 2, total: 2, next: null, last: 2 });
    expect(a).toEqual({ label: "Rivedi dall'inizio", lesson: done[0] });
  });

  it("has nothing to open in an empty course", () => {
    expect(resumeAction([], null)).toBeNull();
  });
});

describe("nextAfter", () => {
  const all = lessons(page);
  it("finds the lesson after a video, across sections", () => {
    expect(nextAfter(all, 3)?.id).toBe(4);
    expect(nextAfter(all, 1)?.number).toBe(2);
    expect(nextAfter(all, 4)).toBeNull();
    expect(nextAfter(all, 99)).toBeNull();
  });
});
