import { dropIndex, moveItem, sameOrder } from "./reorder";

describe("moveItem", () => {
  it.each([
    [0, 2, ["b", "c", "a", "d"]],
    [3, 0, ["d", "a", "b", "c"]],
    [1, 1, ["a", "b", "c", "d"]],
    [2, 9, ["a", "b", "d", "c"]],
    [1, -4, ["b", "a", "c", "d"]],
    [7, 0, ["a", "b", "c", "d"]],
  ])("moves the item at %i to %i", (from, to, want) => {
    const list = ["a", "b", "c", "d"];
    expect(moveItem(list, from, to)).toEqual(want);
    expect(list).toEqual(["a", "b", "c", "d"]); // the list itself stays
  });
});

describe("dropIndex", () => {
  it.each([
    [5, 0],
    [15, 1],
    [45, 3],
    [100, 3],
  ])("puts an item dropped at %i in place %i", (y, want) => {
    expect(dropIndex([10, 20, 30], y)).toBe(want);
  });
});

describe("sameOrder", () => {
  it("tells a new order from the old one", () => {
    expect(sameOrder([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(sameOrder([1, 2, 3], [2, 1, 3])).toBe(false);
    expect(sameOrder([1, 2], [1, 2, 3])).toBe(false);
  });
});
