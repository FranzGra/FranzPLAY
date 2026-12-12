import type { PointerEvent as ReactPointerEvent } from "react";
import { type DragOptions, edgeSpeed, hold, startDrag } from "./drag";

// press stands in for React's pointerdown on a handle.
function press(type: "mouse" | "touch", y = 300) {
  return {
    button: 0,
    pointerType: type,
    pointerId: 1,
    clientX: 50,
    clientY: y,
    preventDefault: () => {},
  } as unknown as ReactPointerEvent<HTMLElement>;
}

// fire sends a pointer event to the window, as the browser would.
function fire(type: string, y: number, x = 50) {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  Object.defineProperty(e, "pointerId", { value: 1 });
  window.dispatchEvent(e);
}

function spies() {
  const row = document.createElement("li");
  row.textContent = "Lezione";
  document.body.append(row);
  const o = {
    onStart: vi.fn(),
    onMove: vi.fn(),
    onEnd: vi.fn(),
    source: () => row,
    target: () => row,
  } satisfies DragOptions;
  return { o, row };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.dragging;
});

describe("edgeSpeed", () => {
  it("scrolls only near the edges, faster closer to them", () => {
    expect(edgeSpeed(400, 800)).toBe(0);
    expect(edgeSpeed(60, 800)).toBeLessThan(0);
    expect(edgeSpeed(0, 800)).toBe(-20);
    expect(edgeSpeed(10, 800)).toBeLessThan(edgeSpeed(60, 800));
    expect(edgeSpeed(790, 800)).toBeGreaterThan(edgeSpeed(700, 800));
    expect(edgeSpeed(800, 800)).toBe(20);
  });
});

describe("startDrag", () => {
  it("does nothing for a click on the handle", () => {
    const { o } = spies();
    startDrag(press("mouse"), o);
    fire("pointerup", 300);
    expect(o.onStart).not.toHaveBeenCalled();
    expect(o.onEnd).not.toHaveBeenCalled();
  });

  it("lifts a copy with the mouse, follows it and drops it", () => {
    const { o } = spies();
    startDrag(press("mouse"), o);
    fire("pointermove", 310);
    expect(o.onStart).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.dragging).toBe("");
    const ghost = document.querySelector<HTMLElement>(".drag-ghost");
    expect(ghost?.textContent).toBe("Lezione");
    expect(ghost?.getAttribute("aria-hidden")).toBe("true");
    fire("pointermove", 360);
    expect(o.onMove).toHaveBeenLastCalledWith(360);
    expect(ghost?.style.transform).toBe("translate3d(0, 50px, 0)");
    fire("pointerup", 360);
    expect(o.onEnd).toHaveBeenCalledWith(true);
    expect(document.documentElement.dataset.dragging).toBeUndefined();
    // Without the browser's animations the copy goes away at once.
    expect(document.querySelector(".drag-ghost")).toBeNull();
  });

  it("gives up with Esc", () => {
    const { o } = spies();
    startDrag(press("mouse"), o);
    fire("pointermove", 320);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(o.onEnd).toHaveBeenCalledWith(false);
    fire("pointerup", 320);
    expect(o.onEnd).toHaveBeenCalledOnce();
  });

  it("lets a finger passing over the handle scroll the page", () => {
    vi.useFakeTimers();
    const { o } = spies();
    startDrag(press("touch"), o);
    fire("pointermove", 330);
    vi.advanceTimersByTime(hold + 50);
    expect(o.onStart).not.toHaveBeenCalled();
  });

  it("starts with a finger resting a moment on the handle", () => {
    vi.useFakeTimers();
    const { o } = spies();
    startDrag(press("touch"), o);
    fire("pointermove", 303); // a finger is never perfectly still
    vi.advanceTimersByTime(hold - 1);
    expect(o.onStart).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(o.onStart).toHaveBeenCalledOnce();
    fire("pointermove", 400);
    expect(o.onMove).toHaveBeenLastCalledWith(400);
    fire("pointerup", 400);
    expect(o.onEnd).toHaveBeenCalledWith(true);
  });

  it("hides in the copy what the page hides", () => {
    const { o, row } = spies();
    const lessons = document.createElement("ol");
    lessons.style.display = "none";
    lessons.textContent = "nascoste";
    row.append(lessons);
    row.dataset.dragging = "";
    startDrag(press("mouse"), o);
    fire("pointermove", 320);
    const ghost = document.querySelector(".drag-ghost");
    expect(ghost?.textContent).toBe("Lezione");
    expect(ghost?.querySelector("[data-dragging]")).toBeNull();
    fire("pointerup", 320);
  });
});
