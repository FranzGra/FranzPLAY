import type { PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { cssMs, lessMotion } from "./motion";

// Dragging something into a new place in a list, with the mouse or a
// finger. It is the one way every list of FranzPLAY is put in order by hand
// (SortableList, a course's sections and lessons, a set's sets): the lists
// only say what moves and where it may go, this file makes it feel right.
//
// - Picked up, the thing lifts: a copy of it floats above the page under
//   the pointer, a little bigger, with a deep shadow. Its place in the list
//   stays as an empty slot (data-dragging, styled in global.css).
// - The others slide aside to make room (lib/useFlip.ts), as the list
//   draws the new order.
// - Near the top or bottom of the window the page scrolls along, faster
//   the closer the pointer is to the edge.
// - Let go, the copy glides into the slot and its shadow fades; with Esc
//   it glides back to where it was.
// - With a finger it starts only after resting a moment on the handle, so
//   a finger passing over it still scrolls the page.

export type DragOptions = {
  // onStart shows the thing being dragged (its slot).
  onStart: () => void;
  // onMove hears the height of the pointer, on moving and on scrolling.
  onMove: (y: number) => void;
  // onEnd hears whether the thing was dropped (true) or given up (false).
  onEnd: (dropped: boolean) => void;
  // source is the element picked up, once onStart has drawn the page;
  // target is where it lands, once onEnd has drawn it.
  source: () => HTMLElement | null;
  target: () => HTMLElement | null;
};

// hold is how long a finger rests on a handle before the drag starts;
// slop how far it may wander meanwhile (more: it is scrolling the page).
export const hold = 200;
const slop = 8;
// A mouse starts dragging after this many pixels, so a click on the handle
// (to give it the focus) does not lift anything.
const mouseSlop = 3;

// edgeSpeed says how fast the page scrolls (pixels a frame, minus = up)
// with the pointer at y in a window this high: nothing in the middle,
// faster and faster near the edges, at most 20.
export function edgeSpeed(y: number, height: number): number {
  const zone = Math.min(100, height / 5);
  const fastest = 20;
  if (y < zone) return -Math.ceil(fastest * ((zone - Math.max(0, y)) / zone) ** 2);
  if (y > height - zone) {
    return Math.ceil(fastest * ((Math.min(height, y) - (height - zone)) / zone) ** 2);
  }
  return 0;
}

// middleOf is the vertical middle of an element on the screen.
export function middleOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.top + box.height / 2;
}

// startDrag follows a drag started by pressing a handle (onPointerDown).
export function startDrag(event: ReactPointerEvent<HTMLElement>, o: DragOptions): void {
  if (event.button !== 0) return;
  const touch = event.pointerType === "touch";
  // The mouse would select words while dragging; a finger must keep its
  // default, or the page could not scroll from the handle.
  if (!touch) event.preventDefault();
  const pointer = event.pointerId;
  const x0 = event.clientX;
  const y0 = event.clientY;
  let y = y0;
  let phase: "wait" | "drag" | "over" = "wait";
  let ghost: HTMLElement | null = null;
  let left = 0; // where the copy stands, at the start
  let top = 0;
  let yStart = y0; // the pointer's height when the drag started
  let timer = 0;
  let frame = 0;
  const root = document.documentElement;

  const activate = () => {
    if (phase !== "wait") return;
    phase = "drag";
    window.clearTimeout(timer);
    yStart = y;
    flushSync(o.onStart);
    const source = o.source();
    if (source) {
      const box = source.getBoundingClientRect();
      left = box.left;
      top = box.top;
      ghost = lift(source, box);
    }
    root.dataset.dragging = "";
    if (touch) navigator.vibrate?.(8);
    o.onMove(y);
    frame = window.requestAnimationFrame(scroll);
  };

  // Picked up near an edge, the page waits until the pointer heads there.
  let far = false;
  const scroll = () => {
    far ||= Math.abs(y - yStart) > 24;
    const by = far ? edgeSpeed(y, window.innerHeight) : 0;
    if (by !== 0) {
      const before = window.scrollY;
      window.scrollBy(0, by);
      if (window.scrollY !== before) o.onMove(y);
    }
    frame = window.requestAnimationFrame(scroll);
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    y = e.clientY;
    if (phase === "wait") {
      const far = Math.hypot(e.clientX - x0, e.clientY - y0);
      if (touch && far > slop)
        stop(); // the finger is scrolling the page
      else if (!touch && far > mouseSlop) activate();
      return;
    }
    if (phase !== "drag") return;
    if (ghost) ghost.style.transform = `translate3d(0, ${y - yStart}px, 0)`;
    o.onMove(y);
  };

  // Once dragging, a finger moves the thing, not the page.
  const touchMove = (e: TouchEvent) => {
    if (phase === "drag" && e.cancelable) e.preventDefault();
  };
  const noMenu = (e: Event) => e.preventDefault();
  // Let go before the drag started: it was a tap or a click, nothing moves.
  const end = (e: PointerEvent, dropped: boolean) => {
    if (e.pointerId !== pointer) return;
    if (phase === "drag") finish(dropped);
    else stop();
  };
  const up = (e: PointerEvent) => end(e, true);
  const cancel = (e: PointerEvent) => end(e, false);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || phase !== "drag") return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  };

  const stop = () => {
    phase = "over";
    window.clearTimeout(timer);
    window.cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("touchmove", touchMove);
    window.removeEventListener("contextmenu", noMenu, true);
    delete root.dataset.dragging;
  };

  const finish = (dropped: boolean) => {
    stop();
    flushSync(() => o.onEnd(dropped));
    land(ghost, o.target(), left, top);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
  window.addEventListener("touchmove", touchMove, { passive: false });
  window.addEventListener("contextmenu", noMenu, true);
  if (touch) timer = window.setTimeout(activate, hold);
}

// lift makes the floating copy of an element, where it stands.
function lift(source: HTMLElement, box: DOMRect): HTMLElement {
  const copy = source.cloneNode(true) as HTMLElement;
  // What the page hides inside it (a section's lessons, folded away while
  // it is dragged) stays hidden in the copy too.
  const inside = source.querySelectorAll("*");
  const copied = copy.querySelectorAll("*");
  inside.forEach((el, i) => {
    if (getComputedStyle(el).display === "none") copied[i]?.remove();
  });
  for (const el of [copy, ...copy.querySelectorAll("*")]) {
    el.removeAttribute("data-dragging");
    el.removeAttribute("data-focus");
    el.removeAttribute("data-sortable");
    el.removeAttribute("id");
  }
  copy.style.margin = "0";
  copy.style.width = "100%";
  copy.style.height = "100%";
  const ghost = document.createElement("div");
  ghost.className = "drag-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.style.left = `${box.left}px`;
  ghost.style.top = `${box.top}px`;
  ghost.style.width = `${box.width}px`;
  ghost.style.height = `${box.height}px`;
  ghost.style.borderRadius = getComputedStyle(source).borderRadius;
  ghost.append(copy);
  document.body.append(ghost);
  return ghost;
}

// land glides the copy into the slot (target), then takes it away and
// shows the thing there again.
function land(ghost: HTMLElement | null, target: HTMLElement | null, left: number, top: number) {
  if (!ghost) return;
  if (!target?.isConnected || typeof ghost.animate !== "function") {
    ghost.remove();
    return;
  }
  // The slot may still be sliding into its place: measure where it ends.
  for (const a of target.getAnimations?.() ?? []) a.finish();
  const box = target.getBoundingClientRect();
  target.dataset.landing = "";
  ghost.dataset.landing = "";
  const done = () => {
    ghost.remove();
    delete target.dataset.landing;
  };
  if (lessMotion()) {
    done();
    return;
  }
  const flight = ghost.animate(
    [
      { transform: ghost.style.transform || "translate3d(0, 0, 0)" },
      { transform: `translate3d(${box.left - left}px, ${box.top - top}px, 0)` },
    ],
    {
      duration: cssMs("--duration-land", 240),
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "forwards",
    },
  );
  flight.finished.then(done, done);
}
