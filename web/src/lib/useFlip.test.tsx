import { render } from "@testing-library/react";
import { useRef } from "react";
import { flipShift, useFlip } from "./useFlip";

describe("flipShift", () => {
  it("says how far back a thing that moved must start", () => {
    expect(flipShift({ left: 0, top: 100 }, { left: 0, top: 40 })).toEqual({ x: 0, y: 60 });
    expect(flipShift({ left: 0, top: 40 }, { left: 0, top: 40.2 })).toBeNull();
  });

  it("counts only its own move inside a parent that moves too", () => {
    // The section went 50 down, the lesson inside it 50 down too: it
    // travels with the section, nothing of its own.
    expect(
      flipShift(
        { left: 0, top: 100 },
        { left: 0, top: 150 },
        { left: 0, top: 80 },
        { left: 0, top: 130 },
      ),
    ).toBeNull();
    // Into another place of the section as well: 20 more of its own.
    expect(
      flipShift(
        { left: 0, top: 100 },
        { left: 0, top: 170 },
        { left: 0, top: 80 },
        { left: 0, top: 130 },
      ),
    ).toEqual({ x: 0, y: -20 });
  });
});

type Call = { key: string; keyframes: Keyframe[] };

describe("useFlip", () => {
  let calls: Call[];

  beforeEach(() => {
    calls = [];
    // jsdom draws nothing: each row stands 50px below the one before.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const index = [...(this.parentElement?.children ?? [])].indexOf(this);
      return { left: 0, top: index * 50, width: 100, height: 50 } as DOMRect;
    });
    const animate = function (this: HTMLElement, keyframes: Keyframe[]) {
      calls.push({ key: this.dataset.sortable ?? "", keyframes });
      return { id: "", cancel: () => {} } as unknown as Animation;
    };
    Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });
    Object.defineProperty(Element.prototype, "getAnimations", {
      value: () => [],
      configurable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // biome-ignore lint/suspicious/noExplicitAny: jsdom has no animations; the stand-ins go away
    delete (Element.prototype as any).animate;
    // biome-ignore lint/suspicious/noExplicitAny: as above
    delete (Element.prototype as any).getAnimations;
  });

  function List({ order }: { order: string[] }) {
    const list = useRef<HTMLOListElement>(null);
    useFlip(list);
    return (
      <ol ref={list}>
        {order.map((k) => (
          <li key={k} data-sortable={k}>
            {k}
          </li>
        ))}
      </ol>
    );
  }

  it("lets the things glide from their old places to the new ones", () => {
    const { rerender } = render(<List order={["a", "b", "c"]} />);
    expect(calls).toEqual([]); // nothing moves on the first drawing
    rerender(<List order={["b", "c", "a"]} />);
    const moved = Object.fromEntries(calls.map((c) => [c.key, c.keyframes[0]?.translate]));
    expect(moved).toEqual({ a: "0px -100px", b: "0px 50px", c: "0px 50px" });
  });

  it("brings in a thing just added", () => {
    const { rerender } = render(<List order={["a", "b"]} />);
    rerender(<List order={["a", "n", "b"]} />);
    const added = calls.find((c) => c.key === "n");
    expect(added?.keyframes[0]).toMatchObject({ opacity: 0 });
    expect(calls.find((c) => c.key === "b")?.keyframes[0]?.translate).toBe("0px -50px");
  });

  it("does nothing when the order did not change", () => {
    const { rerender } = render(<List order={["a", "b"]} />);
    rerender(<List order={["a", "b"]} />);
    expect(calls).toEqual([]);
  });
});
