import { screen, within } from "@testing-library/react";
import { videoJSON } from "../../test/fixtures";
import { renderApp, signedIn } from "../../test/render";

const later = {
  id: 1,
  kind: "later",
  name: "",
  owner: { id: 1, name: "Paolo" },
  public: false,
  videos: 0,
  cover: null,
  updatedAt: "2026-10-12T09:00:00Z",
};
const trips = {
  ...later,
  id: 2,
  kind: "playlist",
  name: "Gite",
  videos: 2,
  cover: "/api/covers/a.jpg",
};

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

async function bodyOf(request: Request | undefined): Promise<unknown> {
  return request ? JSON.parse(await request.clone().text()) : undefined;
}

describe("playlists page", () => {
  it("shows watch later first, then my lists", async () => {
    renderApp("/playlist", {
      ...signedIn(),
      "GET /api/playlists": {
        body: [later, trips, { ...trips, id: 3, name: "Feste", public: true }],
      },
    });
    const page = await screen.findByRole("main");
    const links = await within(page).findAllByRole("link", { name: /Guarda più tardi|Gite|Feste/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/playlist/1",
      "/playlist/2",
      "/playlist/3",
    ]);
    expect(within(links[1] as HTMLElement).getByText("Playlist · 2 video")).toBeInTheDocument();
    expect(
      within(links[2] as HTMLElement).getByText("Playlist · 2 video · sul tuo canale"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Ancora nessuna playlist/)).not.toBeInTheDocument();
  });

  it("makes a new list", async () => {
    const { user, server } = renderApp("/playlist", {
      ...signedIn(),
      "GET /api/playlists": { body: [later] },
      "POST /api/playlists": {
        status: 201,
        body: { ...trips, name: "Feste", videos: 0, cover: null },
      },
    });
    expect(await screen.findByText(/Ancora nessuna playlist/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Nuova playlist" }));
    await user.type(screen.getByRole("textbox", { name: "Nome della playlist" }), "Feste{Enter}");
    expect(await screen.findByRole("link", { name: /Feste/ })).toHaveAttribute(
      "href",
      "/playlist/2",
    );
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(await bodyOf(server.requests.find((r) => r.method === "POST"))).toEqual({
      name: "Feste",
    });
  });

  it("puts the lists of FranzPLAY apart from mine, all drawn alike", async () => {
    renderApp("/playlist", {
      ...signedIn(),
      "GET /api/playlists": { body: [{ ...later, videos: 1, cover: "/api/covers/l.jpg" }, trips] },
      "GET /api/likes": {
        body: { videos: [videoJSON({ id: 7, cover: "/api/covers/liked.jpg" })], total: 4 },
      },
      "GET /api/videos": { body: { videos: [], total: 0 } },
    });
    const system = await screen.findByRole("region", { name: "Di sistema" });
    const cards = within(system).getAllByRole("link");
    expect(cards.map((c) => c.getAttribute("href"))).toEqual([
      "/playlist/1",
      "/mi-piace",
      "/condivisi",
    ]);
    expect(
      await within(cards[1] as HTMLElement).findByText("Playlist di sistema · 4 video"),
    ).toBeInTheDocument();
    expect(cards[1]?.querySelector("img")).toHaveAttribute("src", "/api/covers/liked.jpg");
    expect(
      await within(cards[2] as HTMLElement).findByText("Playlist di sistema · 0 video"),
    ).toBeInTheDocument();
    expect(
      within(cards[0] as HTMLElement).getByText("Playlist di sistema · 1 video"),
    ).toBeInTheDocument();

    const mine = screen.getByRole("region", { name: "Le tue playlist" });
    expect(within(mine).getByRole("link", { name: /Gite/ })).toHaveAttribute("href", "/playlist/2");
    expect(within(mine).getByRole("button", { name: "Nuova playlist" })).toBeInTheDocument();
  });
});

describe("playlist page", () => {
  const page = {
    playlist: trips,
    videos: [videoJSON(), videoJSON({ id: 8, title: "Montagna" })],
  };

  it("shows the videos in order and takes one out", async () => {
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "DELETE /api/playlists/2/videos/7": { status: 204 },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Gite" })).toBeInTheDocument();
    const list = screen.getByRole("list");
    expect(
      within(list)
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["Mare 2024", "Montagna"]);
    await user.click(screen.getByRole("button", { name: "Togli «Mare 2024» dalla playlist" }));
    expect(await screen.findByText(/^1 video ·/)).toBeInTheDocument();
    expect(screen.queryByText("Mare 2024")).not.toBeInTheDocument();
    expect(server.lastSent()?.method).toBe("DELETE");
  });

  it("puts the videos of my list in a new order with the arrows", async () => {
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "PUT /api/playlists/2/videos/order": { status: 204 },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Gite" })).toBeInTheDocument();
    // The first video cannot go higher.
    expect(screen.getByRole("button", { name: "Sposta su «Mare 2024»" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Sposta giù «Mare 2024»" }));
    const sent = server.lastSent();
    expect(sent?.method).toBe("PUT");
    expect(sent?.url).toContain("/api/playlists/2/videos/order");
    expect(await bodyOf(sent)).toEqual({ videos: [8, 7] });
    expect(
      within(screen.getByRole("list"))
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["Montagna", "Mare 2024"]);
    // At the bottom its arrow down is off: the focus goes to its handle.
    expect(screen.getByRole("button", { name: "Sposta giù «Mare 2024»" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Sposta «Mare 2024»: trascina/ })).toHaveFocus();
  });

  it("puts the old order back when the new one cannot be saved", async () => {
    const { user } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "PUT /api/playlists/2/videos/order": { status: 500, body: { error: "boom" } },
    });
    await screen.findByRole("heading", { level: 1, name: "Gite" });
    await user.click(screen.getByRole("button", { name: "Sposta giù «Mare 2024»" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nuovo ordine");
    expect(
      within(screen.getByRole("list"))
        .getAllByRole("heading")
        .map((h) => h.textContent),
    ).toEqual(["Mare 2024", "Montagna"]);
  });

  it("renames a list", async () => {
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "PUT /api/playlists/2": { status: 204 },
    });
    await user.click(await screen.findByRole("button", { name: "Rinomina" }));
    const box = screen.getByRole("textbox", { name: "Nome della playlist" });
    expect(box).toHaveValue("Gite");
    await user.clear(box);
    await user.type(box, "Gite  al mare{Enter}");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Gite al mare" }),
    ).toBeInTheDocument();
    expect(await bodyOf(server.requests.find((r) => r.method === "PUT"))).toEqual({
      name: "Gite  al mare",
    });
  });

  it("deletes a list after asking", async () => {
    const { user } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "DELETE /api/playlists/2": { status: 204 },
      "GET /api/playlists": { body: [later] },
    });
    await user.click(await screen.findByRole("button", { name: "Elimina" }));
    expect(screen.getByText(/I video restano nella libreria/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sì, elimina" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Playlist" })).toBeInTheDocument();
  });

  it("does not rename or delete watch later", async () => {
    renderApp("/playlist/1", {
      ...signedIn(),
      "GET /api/playlists/1": { body: { playlist: later, videos: [] } },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Guarda più tardi" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Niente da guardare più tardi")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rinomina" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Elimina" })).not.toBeInTheDocument();
  });

  it("puts a list on my channel and takes it off", async () => {
    let shown = false;
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": () => json({ ...page, playlist: { ...trips, public: shown } }),
      "PUT /api/playlists/2": async (request: Request) => {
        shown = (await request.clone().json()).public;
        return new Response(null, { status: 204 });
      },
    });
    expect(await screen.findByText(/solo per te/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Chi la vede" }));
    await user.click(screen.getByRole("radio", { name: "Tutti" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/sul tuo canale, la vedono tutti/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Chi la vede" }));
    await user.click(screen.getByRole("radio", { name: "Solo io" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/solo per te/)).toBeInTheDocument();
    const puts = server.requests.filter((r) => r.method === "PUT");
    expect(await Promise.all(puts.map(bodyOf))).toEqual([
      { public: true },
      { public: false, sharedWith: [] },
    ]);
  });

  it("asks who sees a list in a window over the page, closed without saving", async () => {
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: { ...page, playlist: trips } },
    });
    const button = await screen.findByRole("button", { name: "Chi la vede" });
    await user.click(button);
    const who = screen.getByRole("dialog", { name: "Chi la vede" });
    // The title and the other buttons stay where they were.
    expect(screen.getByRole("heading", { level: 1, name: "Gite" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rinomina" })).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "true");
    await user.click(within(who).getByRole("radio", { name: "Tutti" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Chi la vede" })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await user.click(button);
    // Opened again, it shows what is saved, not what was left unsaved.
    expect(screen.getByRole("radio", { name: "Solo io" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    expect(screen.queryByRole("dialog", { name: "Chi la vede" })).not.toBeInTheDocument();
    expect(server.requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("shares a list with some people", async () => {
    const anna = { id: 3, name: "Anna", avatar: 0 };
    let sharedWith: unknown[] = [];
    const { user, server } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/people": { body: [anna] },
      "GET /api/playlists/2": () => json({ ...page, playlist: { ...trips, sharedWith } }),
      "PUT /api/playlists/2": () => {
        sharedWith = [anna];
        return new Response(null, { status: 204 });
      },
    });
    await user.click(await screen.findByRole("button", { name: "Chi la vede" }));
    await user.click(screen.getByRole("radio", { name: "Alcune persone" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Scegli almeno una persona");
    await user.click(await screen.findByRole("checkbox", { name: "Anna" }));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/la vedono anche Anna/)).toBeInTheDocument();
    const put = server.requests.find((r) => r.method === "PUT");
    expect(await put?.json()).toEqual({ public: false, sharedWith: [3] });
  });

  it("shows a list shared with me, with the way back to what is shared", async () => {
    const giulias = { ...trips, owner: { id: 5, name: "Giulia" } };
    renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: { ...page, playlist: giulias } },
    });
    expect(await screen.findByRole("link", { name: /Condivisi con te/ })).toHaveAttribute(
      "href",
      "/condivisi",
    );
    expect(screen.queryByRole("button", { name: "Chi la vede" })).not.toBeInTheDocument();
  });

  it("shows someone else's public list without changing it", async () => {
    const giulias = { ...trips, owner: { id: 5, name: "Giulia" }, public: true };
    renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: { ...page, playlist: giulias } },
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Gite" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Giulia" })).toHaveAttribute("href", "/canale/5");
    expect(screen.getByRole("link", { name: /Canale di Giulia/ })).toHaveAttribute(
      "href",
      "/canale/5",
    );
    for (const name of ["Rinomina", "Elimina", "Chi la vede", /^Togli/]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(within(screen.getByRole("list")).getAllByRole("heading")).toHaveLength(2);
  });

  it("says when a list is not there", async () => {
    renderApp("/playlist/99", {
      ...signedIn(),
      "GET /api/playlists/99": { status: 404, body: { error: "playlist not found" } },
    });
    expect(
      await screen.findByRole("heading", { name: "Playlist non trovata" }),
    ).toBeInTheDocument();
  });
});

describe("playlists when something goes wrong", () => {
  const page = {
    playlist: trips,
    videos: [videoJSON(), videoJSON({ id: 8, title: "Montagna" })],
  };

  it("says when the lists cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderApp("/playlist", {
      ...signedIn(),
      "GET /api/playlists": { status: 500, body: { error: "boom" } },
    });
    expect(
      await screen.findByRole("heading", { name: "Playlist non disponibili" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nuova playlist" })).not.toBeInTheDocument();
  });

  it("says when a list cannot be loaded, apart from a missing one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { status: 500, body: { error: "boom" } },
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Playlist non disponibile" }),
    ).toBeInTheDocument();
  });

  it("tells how to fill an empty list", async () => {
    renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: { playlist: { ...trips, videos: 0 }, videos: [] } },
    });
    expect(await screen.findByRole("heading", { name: "Playlist vuota" })).toBeInTheDocument();
    expect(screen.getByText(/questa playlist/)).toBeInTheDocument();
  });

  it("tells how to fill watch later", async () => {
    renderApp("/playlist/1", {
      ...signedIn(),
      "GET /api/playlists/1": { body: { playlist: later, videos: [] } },
    });
    expect(
      await screen.findByRole("heading", { name: "Niente da guardare più tardi" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/«Guarda più tardi»/)).toBeInTheDocument();
  });

  it("says that someone else's empty list will fill up", async () => {
    renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": {
        body: {
          playlist: { ...trips, videos: 0, owner: { id: 5, name: "Giulia" }, public: true },
          videos: [],
        },
      },
    });
    expect(
      await screen.findByText("Quando Giulia aggiungerà dei video, li vedrai qui."),
    ).toBeInTheDocument();
  });

  it("keeps a video that could not be taken out, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "DELETE /api/playlists/2/videos/7": { status: 500, body: { error: "boom" } },
    });
    await user.click(
      await screen.findByRole("button", { name: "Togli «Mare 2024» dalla playlist" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Non sono riuscito a togliere il video. Riprova.",
    );
    expect(within(screen.getByRole("list")).getAllByRole("heading")).toHaveLength(2);
  });

  it("keeps a list that could not be deleted, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = renderApp("/playlist/2", {
      ...signedIn(),
      "GET /api/playlists/2": { body: page },
      "DELETE /api/playlists/2": { status: 500, body: { error: "boom" } },
    });
    await user.click(await screen.findByRole("button", { name: "Elimina" }));
    await user.click(screen.getByRole("button", { name: "Sì, elimina" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Non sono riuscito a eliminare la playlist. Riprova.",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Gite" })).toBeInTheDocument();
  });
});
