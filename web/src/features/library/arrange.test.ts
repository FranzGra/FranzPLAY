import type { Item, Section } from "../../api/collections";
import { change, dropTarget, groups, moveSection, moveVideo, numbers, step } from "./arrange";

function item(id: number, section: number | null = null): Item {
  return { id, title: `V${id}`, section, watched: 0, finished: false } as unknown as Item;
}

function section(id: number, videos: number[]): Section {
  return { id, title: `S${id}`, folder: null, videos: videos.map((v) => item(v, id)) };
}

// Lesson 1 in no section; section 5 has 2 and 3; section 6 has 4; 7 is empty.
const page = {
  videos: [item(1)],
  sections: [section(5, [2, 3]), section(6, [4]), section(7, [])],
};

const ids = (p: typeof page) => ({
  loose: p.videos.map((v) => v.id),
  sections: p.sections.map((s) => [s.id, s.videos.map((v) => v.id)]),
});

describe("course outline", () => {
  it("shows the lessons in no section first, only when there are some", () => {
    expect(groups(page).map((g) => g.id)).toEqual([0, 5, 6, 7]);
    expect(groups({ ...page, videos: [] }).map((g) => g.id)).toEqual([5, 6, 7]);
    expect(groups({ videos: [], sections: [] }).map((g) => g.id)).toEqual([0]);
  });

  it("numbers the lessons across the sections", () => {
    expect([...numbers(page)]).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
  });

  it("moves a lesson inside its section", () => {
    const after = moveVideo(page, 2, { section: 5, index: 1 });
    expect(ids(after).sections[0]).toEqual([5, [3, 2]]);
    expect(change(page, after, 2)).toEqual({ kind: "order", section: 5, videos: [3, 2] });
  });

  it("moves a lesson to another section, even an empty one", () => {
    const after = moveVideo(page, 2, { section: 6, index: 0 });
    expect(ids(after).sections).toEqual([
      [5, [3]],
      [6, [2, 4]],
      [7, []],
    ]);
    expect(after.sections[1]?.videos[0]?.section).toBe(6);
    expect(change(page, after, 2)).toEqual({ kind: "place", section: 6, index: 0 });
    // The numbers follow the new order.
    expect(numbers(after).get(2)).toBe(3);

    const empty = moveVideo(page, 4, { section: 7, index: 9 });
    expect(ids(empty).sections).toEqual([
      [5, [2, 3]],
      [6, []],
      [7, [4]],
    ]);
    expect(change(page, empty, 4)).toEqual({ kind: "place", section: 7, index: 0 });
  });

  it("moves a lesson out of the sections and back", () => {
    const out = moveVideo(page, 3, { section: 0, index: 0 });
    expect(ids(out).loose).toEqual([3, 1]);
    expect(out.videos[0]?.section).toBeNull();
    const back = moveVideo(out, 1, { section: 5, index: 1 });
    expect(ids(back).loose).toEqual([3]);
    expect(ids(back).sections[0]).toEqual([5, [2, 1]]);
  });

  it("leaves the page alone for a lesson or section not there", () => {
    expect(moveVideo(page, 99, { section: 5, index: 0 })).toBe(page);
    expect(moveVideo(page, 2, { section: 99, index: 0 })).toBe(page);
    expect(change(page, page, 2)).toEqual({ kind: "none" });
  });

  it("steps a lesson up and down across the edges of the sections", () => {
    expect(step(page, 3, -1)).toEqual({ section: 5, index: 0 });
    expect(step(page, 3, 1)).toEqual({ section: 6, index: 0 });
    expect(step(page, 2, -1)).toEqual({ section: 0, index: 1 });
    expect(step(page, 4, 1)).toEqual({ section: 7, index: 0 });
    expect(step(page, 1, -1)).toBeNull();
    const last = moveVideo(page, 4, { section: 7, index: 0 });
    expect(step(last, 4, 1)).toBeNull();
    // Up from the first section, with nothing outside them: it stays.
    const tidy = { ...page, videos: [] };
    expect(step(tidy, 2, -1)).toBeNull();
    // Up from a section into the one before: at its end.
    expect(step(page, 4, -1)).toEqual({ section: 5, index: 2 });
  });

  it("moves a section", () => {
    expect(moveSection(page.sections, 7, 0).map((s) => s.id)).toEqual([7, 5, 6]);
  });

  it("finds where a dragged lesson goes", () => {
    const parts = [
      { id: 5, top: 100, middles: [130, 170] },
      { id: 6, top: 220, middles: [250] },
      { id: 7, top: 300, middles: [] },
    ];
    expect(dropTarget(parts, 50)).toEqual({ section: 5, index: 0 });
    expect(dropTarget(parts, 150)).toEqual({ section: 5, index: 1 });
    expect(dropTarget(parts, 210)).toEqual({ section: 5, index: 2 });
    expect(dropTarget(parts, 260)).toEqual({ section: 6, index: 1 });
    expect(dropTarget(parts, 320)).toEqual({ section: 7, index: 0 });
    expect(dropTarget([], 10)).toBeNull();
  });

  it("carries a dragged lesson across sections, then tells the server one move", () => {
    const first = page.sections[0] as (typeof page.sections)[number];
    const lesson = first.videos[0]?.id as number;
    // Dragged down past the heading of the last (empty) section.
    const to = dropTarget(
      [
        { id: 5, top: 0, middles: [40] },
        { id: 6, top: 100, middles: [130] },
        { id: 7, top: 200, middles: [] },
      ],
      230,
    );
    expect(to).toEqual({ section: 7, index: 0 });
    const after = moveVideo(page, lesson, to as { section: number; index: number });
    expect(after.sections.find((s) => s.id === 7)?.videos.map((v) => v.id)).toEqual([lesson]);
    expect(change(page, after, lesson)).toEqual({ kind: "place", section: 7, index: 0 });
    // Brought back where it was, nothing to save.
    const back = moveVideo(after, lesson, { section: 5, index: 0 });
    expect(change(page, back, lesson)).toEqual({ kind: "none" });
  });
});
