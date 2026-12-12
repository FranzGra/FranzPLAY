import { screen, within } from "@testing-library/react";
import { renderApp, signedIn } from "../../test/render";
import { foldersOf, free } from "./FolderCourses";

const library = {
  scanning: false,
  interval: 60,
  lastScan: null,
  folders: [{ path: "/videos", videos: 5, missing: 0, problem: "", looksUnplugged: false }],
  minDuration: 0,
  tooShort: 0,
};

function category(name: string, videos: number) {
  return { name, label: "", found: name, color: "", image: null, videos };
}

describe("foldersOf", () => {
  it("lists each category's folder and the folders around it", () => {
    expect(
      foldersOf([
        { name: "Corsi/Docker/01 - Basi", videos: 3 },
        { name: "Corsi/Docker/02 - Volumi", videos: 2 },
        { name: "Vacanze", videos: 4 },
      ]),
    ).toEqual([
      { path: "Corsi", videos: 5 },
      { path: "Corsi/Docker", videos: 5 },
      { path: "Corsi/Docker/01 - Basi", videos: 3 },
      { path: "Corsi/Docker/02 - Volumi", videos: 2 },
      { path: "Vacanze", videos: 4 },
    ]);
  });
});

describe("free", () => {
  it("leaves out a course, the folders inside it and the ones around it", () => {
    const folders = ["Corsi", "Corsi/Docker", "Corsi/Docker/01 - Basi", "Corsi/Git", "Vacanze"].map(
      (path) => ({ path, videos: 1 }),
    );
    const courses = [{ folder: "Corsi/Docker" }] as Parameters<typeof free>[1];
    expect(free(folders, courses).map((f) => f.path)).toEqual(["Corsi/Git", "Vacanze"]);
  });
});

describe("courses from folders", () => {
  it("makes a folder a course after explaining what happens", async () => {
    const { user, server } = renderApp("/admin/cartelle", {
      ...signedIn(),
      "GET /api/library": { body: library },
      "GET /api/admin/categories": { body: [category("Corsi/Docker", 3)] },
      "POST /api/admin/course-folders": {
        status: 201,
        body: {
          id: 4,
          kind: "course",
          name: "Docker",
          description: "",
          owner: null,
          parent: null,
          folder: "Corsi/Docker",
          sortMode: "auto",
          videos: 3,
          children: 0,
          cover: null,
          canEdit: true,
          updatedAt: "2026-11-01T10:00:00Z",
          progress: { finished: 0, total: 3, next: null, last: null },
        },
      },
    });
    await user.click(await screen.findByRole("button", { name: "Segna come corso Corsi/Docker" }));
    expect(screen.getByText(/I 3 video diventano lezioni in ordine di nome/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sì, fanne un corso" }));
    const sent = server.lastSent();
    expect(sent?.url).toContain("/api/admin/course-folders");
    expect(await sent?.clone().json()).toEqual({ folder: "Corsi/Docker" });
  });

  it("turns a course back into a category after asking", async () => {
    const course = {
      id: 4,
      kind: "course",
      name: "Docker",
      description: "",
      owner: null,
      parent: null,
      folder: "Corsi/Docker",
      sortMode: "auto",
      videos: 3,
      children: 0,
      cover: null,
      canEdit: true,
      updatedAt: "2026-11-01T10:00:00Z",
      progress: { finished: 0, total: 3, next: null, last: null },
    };
    const { user, server } = renderApp("/admin/cartelle", {
      ...signedIn(),
      "GET /api/library": { body: library },
      "GET /api/admin/course-folders": { body: [{ folder: "Corsi/Docker", course }] },
      "GET /api/admin/categories": { body: [] },
      "DELETE /api/admin/course-folders/4": { status: 204 },
    });
    const list = await screen.findByRole("list", { name: "Cartelle che sono corsi" });
    expect(within(list).getByRole("link", { name: "Docker" })).toHaveAttribute("href", "/corso/4");
    await user.click(
      within(list).getByRole("button", { name: "Fai tornare categoria Corsi/Docker" }),
    );
    await user.click(screen.getByRole("button", { name: "Sì, torna categoria" }));
    expect(server.lastSent()?.method).toBe("DELETE");
    expect(server.lastSent()?.url).toContain("/api/admin/course-folders/4");
  });
});
