// Moving things in a list by hand: dragging, or the up and down buttons.

// moveItem returns a copy of list with the item at from moved to the place
// to. Places out of the list are brought inside it.
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const place = Math.max(0, Math.min(out.length - 1, to));
  const [item] = out.splice(from, 1);
  out.splice(place, 0, item as T);
  return out;
}

// dropIndex says where an item dragged to the height y goes, among the
// others (middles: the vertical middle of each of them, in order, without
// the one dragged): after every one whose middle is above y.
export function dropIndex(middles: readonly number[], y: number): number {
  let i = 0;
  while (i < middles.length && (middles[i] as number) < y) i++;
  return i;
}

// sameOrder says whether two lists of keys are in the same order.
export function sameOrder<K>(a: readonly K[], b: readonly K[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}
