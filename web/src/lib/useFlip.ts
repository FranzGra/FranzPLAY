import { type RefObject, useLayoutEffect, useRef } from "react";
import { cssMs, lessMotion } from "./motion";

// useFlip lets the things of a list glide to their new places whenever the
// list is drawn again in another order (a drag, the arrow keys, a menu),
// instead of jumping there; a thing that was not there before fades in.
// The things are the elements inside container with data-sortable="key",
// a key that stays the same while the thing moves, even into another
// list of the container (a lesson into another section).
//
// It is FLIP (First, Last, Invert, Play): where each thing is shown is
// measured while React draws the change (First, so a thing still gliding
// is caught where it really is), again once it is on the page (Last), and
// each thing then glides from the first place to the last. Only `translate`
// moves, on the browser's own animations: cheap even on a Raspberry Pi.
// Whoever asked for less motion sees the new order at once.
export function useFlip(container: RefObject<HTMLElement | null>): void {
  const first = useRef<Map<string, DOMRect> | null>(null);
  // While drawing: where everything stands now, before React changes it.
  if (container.current && !lessMotion()) first.current = measure(container.current);

  useLayoutEffect(() => {
    const box = container.current;
    const was = first.current;
    first.current = null;
    if (!box || !was || typeof box.animate !== "function") return;
    const items = [...box.querySelectorAll<HTMLElement>("[data-sortable]")];
    // A thing still gliding stops, so its real new place can be measured.
    for (const item of items) {
      for (const a of item.getAnimations()) if (a.id === "flip") a.cancel();
    }
    const last = new Map(items.map((item) => [item, item.getBoundingClientRect()]));
    const duration = cssMs("--duration-slide", 200);
    for (const [item, now] of last) {
      const key = item.dataset.sortable as string;
      const before = was.get(key);
      // Hidden now (a section's lessons folded away): nothing to show.
      if (now.width === 0 && now.height === 0) continue;
      // New, or hidden until now (the lessons unfolding): it fades in.
      if (!before || (before.width === 0 && before.height === 0)) {
        if (was.size > 0) appear(item, duration);
        continue;
      }
      const parent = item.parentElement?.closest<HTMLElement>("[data-sortable]");
      const shift = flipShift(
        before,
        now,
        parent ? was.get(parent.dataset.sortable as string) : undefined,
        parent ? last.get(parent) : undefined,
      );
      if (!shift) continue;
      const glide = item.animate(
        [{ translate: `${shift.x}px ${shift.y}px` }, { translate: "0 0" }],
        { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
      glide.id = "flip";
    }
  });
}

type Box = Pick<DOMRect, "left" | "top">;

// flipShift is how far a thing must be pushed back to look where it was:
// null when it did not move. Inside a thing that moves too (a lesson in
// its section), only its own move counts: it travels with its parent.
export function flipShift(
  before: Box,
  now: Box,
  parentBefore?: Box,
  parentNow?: Box,
): { x: number; y: number } | null {
  let x = before.left - now.left;
  let y = before.top - now.top;
  if (parentBefore && parentNow) {
    x -= parentBefore.left - parentNow.left;
    y -= parentBefore.top - parentNow.top;
  }
  if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return null;
  return { x, y };
}

function measure(box: HTMLElement): Map<string, DOMRect> {
  const out = new Map<string, DOMRect>();
  for (const item of box.querySelectorAll<HTMLElement>("[data-sortable]")) {
    out.set(item.dataset.sortable as string, item.getBoundingClientRect());
  }
  return out;
}

// appear brings in a thing just added: it rises a little and fades in.
function appear(item: HTMLElement, duration: number) {
  item.animate(
    [
      { opacity: 0, translate: "0 6px" },
      { opacity: 1, translate: "0 0" },
    ],
    { duration: duration + 60, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}
