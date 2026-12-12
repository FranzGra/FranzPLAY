import { useCallback, useEffect, useRef, useState } from "react";
import { onServerEvent } from "../../api/events";
import { fetchVideos, type Video, type VideoList } from "../../api/videos";

// pageSize is how many videos are asked at a time: enough to fill a big
// screen, few enough to answer fast on a Raspberry Pi.
export const pageSize = 24;

// maxShown is the most videos asked again at once after a change: the
// server's own limit for one page.
const maxShown = 200;

export type VideoListState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; videos: Video[]; total: number; more: "idle" | "loading" | "error" };

// Filter chooses which videos: of one category, uploaded by one person,
// matching a search, or all; with seed, mixed instead of newest first;
// with home, the Home's own list (decision 0028).
export type Filter = {
  category?: string;
  uploader?: number;
  q?: string;
  seed?: number;
  home?: boolean;
};

// LoadPage asks the server for one page of a list of videos.
export type LoadPage = (
  page: { limit: number; offset?: number },
  signal?: AbortSignal,
) => Promise<VideoList>;

// useVideoList loads the videos matching filter a page at a time.
export function useVideoList({ category = "", uploader, q = "", seed, home }: Filter = {}) {
  const load = useCallback<LoadPage>(
    (page, signal) => fetchVideos({ category, uploader, q, seed, home, ...page }, signal),
    [category, uploader, q, seed, home],
  );
  return usePagedVideos(load);
}

// usePagedVideos loads a list of videos a page at a time; load must stay
// the same between renders (useCallback), or the list starts again.
// loadMore adds the next page. When the server says the library changed,
// the videos shown are asked again quietly, so new ones appear by
// themselves and covers fill in as they are made.
export function usePagedVideos(load: LoadPage) {
  const [state, setState] = useState<VideoListState>({ kind: "loading" });
  const controller = useRef<AbortController | null>(null);
  const shown = useRef(pageSize);

  useEffect(() => {
    const c = new AbortController();
    controller.current = c;
    shown.current = pageSize;
    setState({ kind: "loading" });
    load({ limit: pageSize }, c.signal)
      .then(({ videos, total }) => setState({ kind: "ready", videos, total, more: "idle" }))
      .catch((error: unknown) => {
        if (!c.signal.aborted) {
          console.error(error);
          setState({ kind: "error" });
        }
      });

    const refresh = () => {
      load({ limit: shown.current }, c.signal)
        .then(({ videos, total }) =>
          setState((current) =>
            current.kind === "ready" && current.more === "loading"
              ? current // a page is arriving: the next change will catch up
              : { kind: "ready", videos, total, more: "idle" },
          ),
        )
        .catch((error: unknown) => {
          // The list on screen stays as it was.
          if (!c.signal.aborted) console.error(error);
        });
    };
    const stop = onServerEvent("library", refresh);
    return () => {
      stop();
      c.abort();
    };
  }, [load]);

  const loadMore = useCallback(() => {
    if (state.kind !== "ready" || state.more === "loading") {
      return;
    }
    const signal = controller.current?.signal;
    const offset = state.videos.length;
    shown.current = Math.min(offset + pageSize, maxShown);
    setState({ ...state, more: "loading" });
    load({ limit: pageSize, offset }, signal)
      .then(({ videos, total }) =>
        setState((current) =>
          current.kind === "ready"
            ? { kind: "ready", videos: [...current.videos, ...videos], total, more: "idle" }
            : current,
        ),
      )
      .catch((error: unknown) => {
        if (!signal?.aborted) {
          console.error(error);
          setState((current) =>
            current.kind === "ready" ? { ...current, more: "error" } : current,
          );
        }
      });
  }, [load, state]);

  return { state, loadMore };
}
