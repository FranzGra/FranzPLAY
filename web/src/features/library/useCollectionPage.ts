import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../api/client";
import { type CollectionPage, fetchCollection } from "../../api/collections";

export type PageState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "ready"; page: CollectionPage };

// useCollectionPage reads a course or set with what is inside. reload
// reads it again after a change; setPage shows a change at once.
export function useCollectionPage(id: number) {
  const [state, setState] = useState<PageState>({ kind: "loading" });

  useEffect(() => {
    if (id <= 0) {
      setState({ kind: "missing" });
      return;
    }
    const controller = new AbortController();
    setState({ kind: "loading" });
    fetchCollection(id, controller.signal)
      .then((page) => setState({ kind: "ready", page }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 404) {
          setState({ kind: "missing" });
          return;
        }
        console.error(error);
        setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [id]);

  const reload = useCallback(async () => {
    const page = await fetchCollection(id);
    setState({ kind: "ready", page });
  }, [id]);

  const setPage = useCallback((page: CollectionPage) => setState({ kind: "ready", page }), []);

  return { state, reload, setPage };
}

// pageId reads the number in the address: 0 when it is not one.
export function pageId(param: string | undefined): number {
  return param && /^\d+$/.test(param) ? Number(param) : 0;
}
