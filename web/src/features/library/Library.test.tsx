import { screen, waitFor, within } from "@testing-library/react";
import { videoJSON } from "../../test/fixtures";
import { renderApp, signedIn, testAccount } from "../../test/render";

function collectionJSON(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    kind: "course",
    name: "Docker da zero",
    description: "Dai container al compose.",
    owner: null,
    parent: null,
    folder: null,
    sortMode: "manual",
    videos: 3,
    children: 0,
    cover: null,
    canEdit: false,
    updatedAt: "2026-11-01T10:00:00Z",
    progress: { finished: 1, total: 3, next: 12, last: 12 },
    ...overrides,
  };
}

function itemJSON(id: number, title: string, overrides: Record<string, unknown> = {}) {
  return {
    ...videoJSON({ id, title, duration: 600 }),
    section: null,
    watched: 0,
    finished: false,
    ...overrides,
  };
}

// A course of three lessons: one before the sections, two in "Basi".
// The first is finished, the second watched halfway.
function coursePage(overrides: Record<string, unknown> = {}) {
  return {
    collection: collectionJSON(overrides),
    path: [],
    videos: [itemJSON(11, "Introduzione", { finished: true, watched: 600 })],
    sections: [
      {
        id: 5,
        title: "Basi",
        folder: null,
        videos: [
          itemJSON(12, "Le immagini", { section: 5, watched: 300 }),
          itemJSON(13, "I volumi", { section: 5 }),
        ],
      },
    ],
    children: [],
  };
}

const viewer = { ...testAccount, id: 3, name: "Luca", role: "user" as const, canUpload: false };

describe("Libreria", () => {
  it("opens on the categories, with the courses and sets one tap away", async () => {
    renderApp("/categorie");
    const views = await screen.findByRole("navigation", { name: "Sezioni della libreria" });
    expect(
      within(views)
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]),
    ).toEqual([
      ["Categorie", "/libreria"],
      ["Corsi", "/libreria/corsi"],
      ["Set", "/libreria/set"],
    ]);
    expect(within(views).getByRole("link", { name: "Categorie" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("lists the courses with how far I got", async () => {
    renderApp("/libreria/corsi", {
      ...signedIn(),
      "GET /api/collections/overview": {
        body: { categories: [], courses: [collectionJSON()], sets: [], canCreate: true },
      },
    });
    const list = await screen.findByRole("list", { name: "Corsi" });
    const card = within(list).getByRole("link", { name: /Docker da zero/ });
    expect(card).toHaveAttribute("href", "/corso/3");
    expect(card).toHaveTextContent("1 di 3 completate");
    expect(screen.getByRole("button", { name: "Nuovo corso" })).toBeInTheDocument();
  });

  it("does not offer to make a course to who has no videos", async () => {
    renderApp("/libreria/corsi", {
      ...signedIn(viewer),
      "GET /api/collections/overview": {
        body: { categories: [], courses: [collectionJSON()], sets: [], canCreate: false },
      },
    });
    await screen.findByRole("list", { name: "Corsi" });
    expect(screen.queryByRole("button", { name: "Nuovo corso" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Riordina/ })).not.toBeInTheDocument();
  });

  it("makes a set and opens it to fill it", async () => {
    const { user, server } = renderApp("/libreria/set", {
      ...signedIn(),
      "POST /api/collections": {
        status: 201,
        body: collectionJSON({ id: 9, kind: "set", name: "Viaggi", progress: undefined }),
      },
      "GET /api/collections/9": {
        body: {
          collection: collectionJSON({ id: 9, kind: "set", name: "Viaggi", canEdit: true }),
          path: [],
          videos: [],
          sections: [],
          children: [],
        },
      },
    });
    await user.click(await screen.findByRole("button", { name: "Nuovo set" }));
    await user.type(screen.getByRole("textbox", { name: "Nome del set" }), "Viaggi");
    await user.click(screen.getByRole("button", { name: "Crea" }));
    expect(await screen.findByRole("heading", { name: "Gestisci il set" })).toBeInTheDocument();
    const sent = server.requests.find((r) => r.method === "POST");
    expect(await sent?.clone().json()).toEqual({ kind: "set", name: "Viaggi" });
  });
});

describe("course page", () => {
  it("shows how far I got, the lesson to go back to and the lessons numbered", async () => {
    renderApp("/corso/3", {
      ...signedIn(viewer),
      "GET /api/collections/3": { body: coursePage() },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Docker da zero" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 di 3 completate")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "33");
    // The lesson left halfway comes first.
    const resume = screen.getByRole("link", { name: /Riprendi · Lezione 2/ });
    expect(resume).toHaveAttribute("href", "/video/12");

    const lessons = screen.getAllByRole("link", { name: /^Lezione \d/ });
    expect(lessons.map((l) => l.getAttribute("href"))).toEqual([
      "/video/11",
      "/video/12",
      "/video/13",
    ]);
    expect(lessons[0]).toHaveAttribute("data-finished");
    expect(lessons[0]).toHaveTextContent("Completata");
    expect(lessons[1]).toHaveTextContent("Vista al 50%");
    expect(screen.getByRole("heading", { name: "Basi" })).toBeInTheDocument();
    // Who may not change it sees no button to do so.
    expect(screen.queryByRole("button", { name: /Gestisci/ })).not.toBeInTheDocument();
  });

  it("starts a course not started from the first lesson", async () => {
    renderApp("/corso/3", {
      ...signedIn(viewer),
      "GET /api/collections/3": {
        body: {
          ...coursePage({ progress: { finished: 0, total: 3, next: 11, last: null } }),
          videos: [itemJSON(11, "Introduzione")],
        },
      },
    });
    expect(await screen.findByRole("link", { name: /Inizia il corso/ })).toHaveAttribute(
      "href",
      "/video/11",
    );
    expect(screen.getByText("0 di 3 completate")).toBeInTheDocument();
  });

  it("lets its owner move a lesson down from its menu and saves the new order", async () => {
    const { user, server } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: coursePage({ canEdit: true }) },
      "PUT /api/collections/3/videos/order": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    await user.click(screen.getByRole("button", { name: "Azioni per Le immagini" }));
    await user.click(screen.getByRole("menuitem", { name: "Sposta giù" }));
    const sent = server.lastSent();
    expect(sent?.url).toContain("/api/collections/3/videos/order");
    expect(await sent?.clone().json()).toEqual({ section: 5, videos: [13, 12] });
  });

  it("shows sections and lessons in one list, the lessons numbered across it", async () => {
    const { user } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: coursePage({ canEdit: true }) },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    const editor = screen.getByRole("region", { name: "Gestisci il corso" });
    const basi = within(editor).getByRole("region", { name: "Sezione 1: Basi" });
    expect(
      within(basi)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining("Lezione 2: Le immagini"),
      expect.stringContaining("Lezione 3: I volumi"),
    ]);
    expect(within(editor).getByRole("region", { name: "Lezioni" })).toHaveTextContent(
      "Senza sezione",
    );
    expect(within(editor).getByRole("button", { name: "Nuova sezione" })).toBeInTheDocument();
    expect(
      within(basi).getByRole("button", { name: "Aggiungi lezioni alla sezione Basi" }),
    ).toBeInTheDocument();
  });

  it("moves a lesson by keyboard on its handle", async () => {
    const { user, server } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: coursePage({ canEdit: true }) },
      "PUT /api/collections/3/videos/order": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    const grip = screen.getByRole("button", { name: /^Sposta I volumi: trascina/ });
    grip.focus();
    await user.keyboard("{ArrowUp}");
    expect(await server.lastSent()?.clone().json()).toEqual({ section: 5, videos: [13, 12] });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Sposta I volumi: trascina/ })).toHaveFocus(),
    );
    expect(screen.getByText("I volumi: lezione 2, sezione Basi")).toBeInTheDocument();
  });

  it("moves a lesson into another section from its menu", async () => {
    const page = coursePage({ canEdit: true });
    page.sections.push({ id: 6, title: "Rete", folder: null, videos: [] });
    const { user, server } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: page },
      "PUT /api/collections/3/videos/13": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    await user.click(screen.getByRole("button", { name: "Azioni per I volumi" }));
    await user.click(screen.getByRole("menuitem", { name: "Sposta in sezione" }));
    await user.click(screen.getByRole("menuitem", { name: "2. Rete" }));
    const sent = server.lastSent();
    expect(sent?.url).toContain("/api/collections/3/videos/13");
    expect(await sent?.clone().json()).toEqual({ section: 6, index: 0 });
  });

  it("moves a lesson down past the end of its section with the arrow key", async () => {
    const page = coursePage({ canEdit: true });
    page.sections.push({ id: 6, title: "Rete", folder: null, videos: [] });
    const { user, server } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: page },
      "PUT /api/collections/3/videos/13": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    screen.getByRole("button", { name: /^Sposta I volumi: trascina/ }).focus();
    await user.keyboard("{ArrowDown}");
    expect(await server.lastSent()?.clone().json()).toEqual({ section: 6, index: 0 });
  });

  it("makes a section from the dashed button and renames one on its title", async () => {
    const { user, server } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: coursePage({ canEdit: true }) },
      "POST /api/collections/3/sections": {
        status: 201,
        body: { id: 6, title: "Rete", folder: null, videos: [] },
      },
      "PUT /api/collections/3/sections/5": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    await user.click(screen.getByRole("button", { name: "Nuova sezione" }));
    await user.type(
      screen.getByRole("textbox", { name: "Titolo della nuova sezione" }),
      "Rete{Enter}",
    );
    await waitFor(() => expect(server.lastSent()?.url).toContain("/sections"));
    expect(await server.lastSent()?.clone().json()).toEqual({ title: "Rete" });

    await user.click(screen.getByRole("button", { name: "Basi: rinomina la sezione" }));
    const field = screen.getByRole("textbox", { name: "Titolo della sezione" });
    await user.clear(field);
    await user.type(field, "Fondamenta{Enter}");
    await waitFor(() => expect(server.lastSent()?.url).toContain("/sections/5"));
    expect(await server.lastSent()?.clone().json()).toEqual({ title: "Fondamenta" });
  });

  it("puts the order back and says so when the server refuses it", async () => {
    const { user } = renderApp("/corso/3", {
      ...signedIn(),
      "GET /api/collections/3": { body: coursePage({ canEdit: true }) },
      "PUT /api/collections/3/videos/order": { status: 500, body: { error: "broken" } },
    });
    await user.click(await screen.findByRole("button", { name: "Gestisci il corso" }));
    screen.getByRole("button", { name: /^Sposta I volumi: trascina/ }).focus();
    await user.keyboard("{ArrowUp}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Non sono riuscito a spostare la lezione",
    );
    const basi = screen.getByRole("region", { name: "Sezione 1: Basi" });
    expect(within(basi).getAllByRole("listitem")[0]).toHaveTextContent("Le immagini");
  });
});

describe("set page", () => {
  it("shows the sets around it, the sets inside and its videos", async () => {
    renderApp("/set/8", {
      ...signedIn(viewer),
      "GET /api/collections/8": {
        body: {
          collection: collectionJSON({
            id: 8,
            kind: "set",
            name: "Estate",
            parent: 7,
            children: 1,
            videos: 1,
            progress: undefined,
          }),
          path: [{ id: 7, name: "Viaggi" }],
          videos: [itemJSON(21, "Spiaggia")],
          sections: [],
          children: [collectionJSON({ id: 10, kind: "set", name: "Agosto", parent: 8, videos: 2 })],
        },
      },
    });
    const crumbs = await screen.findByRole("navigation", { name: "Dove sei" });
    expect(
      within(crumbs)
        .getAllByRole("link")
        .map((l) => l.getAttribute("href")),
    ).toEqual(["/libreria/set", "/set/7"]);
    expect(within(crumbs).getByText("Estate")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Agosto/ })).toHaveAttribute("href", "/set/10");
    expect(screen.getByRole("link", { name: /Spiaggia/ })).toHaveAttribute("href", "/video/21");
    expect(screen.queryByRole("button", { name: /Gestisci/ })).not.toBeInTheDocument();
  });
});

describe("a lesson's video page", () => {
  it("shows the course beside the player and the next lesson", async () => {
    renderApp("/video/12", {
      ...signedIn(viewer),
      "GET /api/videos/12": { body: videoJSON({ id: 12, title: "Le immagini" }) },
      "GET /api/videos/12/collection": { body: { page: coursePage() } },
    });
    const next = await screen.findByRole("link", { name: "Lezione successiva: I volumi" });
    expect(next).toHaveAttribute("href", "/video/13");
    // Under the title and at the top of the panel.
    expect(screen.getAllByText(/Lezione 2 di 3/)).toHaveLength(2);
    const panel = screen.getByRole("region", { name: "Corso: Docker da zero" });
    const playing = within(panel).getByRole("link", { name: /Le immagini/ });
    expect(playing).toHaveAttribute("aria-current", "true");
    expect(playing).toHaveTextContent("In riproduzione");
    expect(
      within(panel).getByRole("link", { name: /Introduzione.*completata/ }),
    ).toBeInTheDocument();
    expect(within(panel).getByText("Basi")).toBeInTheDocument();
    // The head leads to the course.
    expect(within(panel).getByRole("link", { name: /Docker da zero/ })).toHaveAttribute(
      "href",
      "/corso/3",
    );
    // Luca did not upload it: he cannot put it in a course.
    expect(screen.queryByRole("button", { name: "Corso o set" })).not.toBeInTheDocument();
  });

  it("shows a set beside the player as a plain playlist, its own videos only", async () => {
    renderApp("/video/21", {
      ...signedIn(viewer),
      "GET /api/videos/21": { body: videoJSON({ id: 21, title: "Spiaggia" }) },
      "GET /api/videos/21/collection": {
        body: {
          page: {
            collection: collectionJSON({
              id: 8,
              kind: "set",
              name: "Viaggi",
              children: 1,
              videos: 2,
              progress: undefined,
            }),
            path: [],
            videos: [itemJSON(21, "Spiaggia"), itemJSON(22, "Montagna", { finished: true })],
            sections: [],
            children: [collectionJSON({ id: 10, kind: "set", name: "Estate", parent: 8 })],
          },
        },
      },
    });
    const panel = await screen.findByRole("region", { name: "Set: Viaggi" });
    expect(within(panel).getByText(/2 video · 1 set/)).toBeInTheDocument();
    const rows = within(panel).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    // The set inside comes first, as a folder that opens it.
    const folder = within(rows[0] as HTMLElement).getByRole("link");
    expect(folder).toHaveAccessibleName(/Set: Estate/);
    expect(folder).toHaveAttribute("href", "/set/10");
    expect(panel).not.toHaveTextContent(/Contiene anche/);
    // No numbers, no ticks: only the cover, the title and the length.
    expect(rows[2]).toHaveTextContent(/^Montagna10:00$/);
    expect(within(panel).getByRole("link", { name: /Spiaggia/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});
