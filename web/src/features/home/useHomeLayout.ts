import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultHomeLayout,
  fetchHomeLayout,
  type HomeLayout,
  type HomeLook,
  type HomeRow,
  resetHome,
  setHomeLook,
  setRowOpen,
  setRowOrder,
} from "../../api/home";

// Fold is what a row needs to open and close.
export type Fold = { open: boolean; onToggle: () => void };

type State = { kind: "loading" } | { kind: "ready"; layout: HomeLayout };

// saveDelay is how long the Home waits after the last change of the look
// or of the order before keeping it: a slider or a drag sends many
// changes in a row.
const saveDelay = 500;

// useHomeLayout loads how the person arranged the Home: the order of the
// rows, which are hidden or closed, how the cards look. Until it is known
// the rows wait, so a closed or hidden row does not flash. If it does not
// load, the Home is the usual one: it still works.
//
// Every change shows at once; the server keeps it (the look and the order
// a moment after the last change). If the server cannot, the Home stays
// as chosen for now and the next visit shows it as before.
export function useHomeLayout() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchHomeLayout(controller.signal)
      .then((layout) => setState({ kind: "ready", layout }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error(error);
        setState({ kind: "ready", layout: defaultHomeLayout });
      });
    return () => controller.abort();
  }, []);

  const change = useCallback((part: (l: HomeLayout) => Partial<HomeLayout>) => {
    setState((s) =>
      s.kind === "ready" ? { kind: "ready", layout: { ...s.layout, ...part(s.layout) } } : s,
    );
  }, []);

  const setOpen = useCallback(
    (row: HomeRow, open: boolean) => {
      change((l) => ({
        closed: open
          ? l.closed.filter((r) => r !== row)
          : [...l.closed.filter((r) => r !== row), row],
      }));
      setRowOpen(row, open).catch((error: unknown) => console.error(error));
    },
    [change],
  );

  const layout = state.kind === "ready" ? state.layout : defaultHomeLayout;

  const fold = useCallback(
    (row: HomeRow): Fold => {
      const open = !layout.closed.includes(row);
      return { open, onToggle: () => setOpen(row, !open) };
    },
    [layout.closed, setOpen],
  );

  const saveLook = useLater<HomeLook>(setHomeLook);
  const setLook = useCallback(
    (look: HomeLook) => {
      change(() => ({ look }));
      saveLook(look);
    },
    [change, saveLook],
  );

  const saveOrder = useLater<{ order: HomeRow[]; hidden: HomeRow[] }>((a) =>
    setRowOrder(a.order, a.hidden),
  );
  const setArrangement = useCallback(
    (order: HomeRow[], hidden: HomeRow[]) => {
      change(() => ({ order, hidden }));
      saveOrder({ order, hidden });
    },
    [change, saveOrder],
  );

  const reset = useCallback(() => {
    // What waits to be kept is dropped: the usual Home wins.
    saveLook.cancel();
    saveOrder.cancel();
    change(() => defaultHomeLayout);
    resetHome().catch((error: unknown) => console.error(error));
  }, [change, saveLook, saveOrder]);

  return {
    ready: state.kind === "ready",
    layout,
    look: layout.look,
    fold,
    setOpen,
    setLook,
    setArrangement,
    reset,
  };
}

// useLater keeps a value on the server a moment after the last change.
// Leaving the Home keeps what is waiting; cancel drops it.
function useLater<T>(keep: (value: T) => Promise<unknown>) {
  const waiting = useRef<{ value: T; timer: ReturnType<typeof setTimeout> } | null>(null);
  const keepRef = useRef(keep);
  keepRef.current = keep;

  const flush = useCallback(() => {
    const w = waiting.current;
    if (!w) return;
    clearTimeout(w.timer);
    waiting.current = null;
    keepRef.current(w.value).catch((error: unknown) => console.error(error));
  }, []);

  useEffect(() => flush, [flush]);

  const [later] = useState(() => {
    const fn = (value: T) => {
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = { value, timer: setTimeout(flush, saveDelay) };
    };
    fn.cancel = () => {
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = null;
    };
    return fn;
  });
  return later;
}
