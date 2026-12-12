import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { parseVideo } from "../../api/videos";
import { videoJSON, watchedJSON } from "../../test/fixtures";
import { renderApp, signedIn } from "../../test/render";
import { placeText, VideoCard } from "../videos/VideoCard";

// The Home (decision 0028): the videos of a set say their set, the first
// lesson of a course not started says so, a course started shows the
// lesson to watch next in "Corsi in corso".

const docker = { id: 3, kind: "course", name: "Docker" };
const firstLesson = videoJSON({
  id: 11,
  title: "Installare Docker",
  collection: { ...docker, lesson: { number: 1, total: 8 } },
});
const ofSet = videoJSON({
  id: 12,
  title: "Monte Rosa",
  collection: { id: 5, kind: "set", name: "Estate" },
});

const course = {
  id: 3,
  kind: "course",
  name: "Docker",
  description: "",
  owner: null,
  parent: null,
  folder: null,
  sortMode: "auto",
  videos: 8,
  children: 0,
  cover: null,
  canEdit: false,
  updatedAt: "2026-11-01T08:00:00Z",
  progress: { finished: 1, total: 8, next: 22, last: 21 },
};

describe("place on the card", () => {
  it("says the set or the lesson instead of the category", () => {
    expect(placeText({ id: 5, kind: "set", name: "Estate", lesson: null })).toBe("Set · Estate");
    expect(placeText({ ...docker, kind: "course", lesson: { number: 1, total: 8 } }, true)).toBe(
      "Prima lezione · Docker",
    );
    // "Prima lezione" only where a course shows while not started.
    expect(placeText({ ...docker, kind: "course", lesson: { number: 1, total: 8 } })).toBe(
      "Lezione 1 di 8 · Docker",
    );
    expect(placeText({ ...docker, kind: "course", lesson: { number: 3, total: 8 } })).toBe(
      "Lezione 3 di 8 · Docker",
    );
  });

  it("shows it only where asked, the Home", () => {
    const video = parseVideo(ofSet);
    const now = new Date("2026-11-09T08:00:00Z");
    const { unmount } = render(
      <MemoryRouter>
        <VideoCard video={video} now={now} place="progress" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Set · Estate")).toBeInTheDocument();
    expect(screen.queryByText(/Vacanze/)).not.toBeInTheDocument();
    unmount();
    render(
      <MemoryRouter>
        <VideoCard video={video} now={now} />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Set · Estate")).not.toBeInTheDocument();
    expect(screen.getByText(/Vacanze/)).toBeInTheDocument();
  });
});

describe("courses and sets on the Home", () => {
  it("asks the Home's own lists and labels the lessons and the sets", async () => {
    const { server } = renderApp("/", {
      ...signedIn(),
      "GET /api/videos": { body: { videos: [firstLesson, ofSet], total: 2 } },
    });
    const latest = await screen.findByRole("region", { name: "Ultimi arrivati" });
    expect(within(latest).getByText("Prima lezione · Docker")).toBeInTheDocument();
    expect(within(latest).getByText("Set · Estate")).toBeInTheDocument();
    const grid = await screen.findByRole("list", { name: "Tutti i video" });
    expect(await within(grid).findByText("Prima lezione · Docker")).toBeInTheDocument();
    const lists = server.requests
      .filter((r) => new URL(r.url).pathname === "/api/videos")
      .map((r) => new URL(r.url).searchParams);
    expect(lists.length).toBeGreaterThanOrEqual(2);
    expect(lists.every((p) => p.get("home") === "1")).toBe(true);
  });

  it("does not ask the Home's list for one category", async () => {
    const { user, server } = renderApp("/", {
      ...signedIn(),
      "GET /api/categories": { body: [{ name: "Scuola", videos: 1, color: "", image: null }] },
      "GET /api/videos": { body: { videos: [videoJSON()], total: 1 } },
    });
    const chips = await screen.findByRole("list", { name: "Categorie" });
    await user.click(within(chips).getByRole("button", { name: "Scuola" }));
    await screen.findByRole("list", { name: "Video di Scuola" });
    const last = new URL(
      server.requests.filter((r) => r.url.includes("/api/videos")).at(-1)?.url ?? "",
    );
    expect(last.searchParams.get("category")).toBe("Scuola");
    expect(last.searchParams.has("home")).toBe(false);
  });

  it("shows in Corsi in corso the lesson to watch next, and the lesson halfway with its course", async () => {
    renderApp("/", {
      ...signedIn(),
      "GET /api/collections/up-next": {
        body: [
          {
            course,
            video: videoJSON({
              id: 22,
              title: "Le immagini",
              collection: { ...docker, lesson: { number: 2, total: 8 } },
            }),
          },
        ],
      },
      "GET /api/continue": {
        body: [
          watchedJSON({
            video: videoJSON({
              id: 30,
              title: "Reti",
              collection: { id: 4, kind: "course", name: "Linux", lesson: { number: 5, total: 9 } },
            }),
          }),
          watchedJSON({
            video: videoJSON({
              id: 31,
              title: "Il terminale",
              collection: { id: 6, kind: "course", name: "Bash", lesson: { number: 1, total: 4 } },
            }),
          }),
        ],
      },
    });
    const row = await screen.findByRole("region", { name: "Corsi in corso" });
    expect(within(row).getByRole("heading", { name: "Le immagini" })).toBeInTheDocument();
    expect(within(row).getByText("Lezione 2 di 8 · Docker")).toBeInTheDocument();
    expect(within(row).getByText("1 di 8 completate")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: /Le immagini/ })).toHaveAttribute(
      "href",
      "/video/22",
    );
    const going = await screen.findByRole("region", { name: "Continua a guardare" });
    expect(within(going).getByText("Lezione 5 di 9 · Linux")).toBeInTheDocument();
    // A lesson in Continua belongs to a course started: never "Prima lezione".
    expect(within(going).getByText("Lezione 1 di 4 · Bash")).toBeInTheDocument();
    expect(within(going).queryByText(/Prima lezione/)).not.toBeInTheDocument();
  });
});
