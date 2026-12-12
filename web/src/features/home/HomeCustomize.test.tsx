import { screen, waitFor, within } from "@testing-library/react";
import { homeRows, mergeOrder, parseHomeLayout } from "../../api/home";
import { videoJSON, watchedJSON } from "../../test/fixtures";
import { renderApp, signedIn } from "../../test/render";

const look = { columns: 0, size: 3, sections: "one" };
const usual = { order: [...homeRows], hidden: [], closed: [], look };

const routes = {
  ...signedIn(),
  "GET /api/continue": { body: [watchedJSON({ video: videoJSON({ id: 3, title: "A metà" }) })] },
  "GET /api/likes": { body: { videos: [videoJSON({ id: 4, title: "Torta" })], total: 1 } },
  "PUT /api/home/order": { body: usual },
  "PUT /api/home/rows/liked": { body: usual },
  "DELETE /api/home": { body: usual },
};

// rowNames are the sections of the Home, top to bottom.
function rowNames(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-home-row]")].map(
    (el) => el.dataset.homeRow ?? "",
  );
}

async function openPanel() {
  const app = renderApp("/", routes);
  await screen.findByRole("region", { name: "Ti piacciono" });
  await app.user.click(screen.getByRole("button", { name: "Personalizza" }));
  return { ...app, panel: screen.getByRole("dialog", { name: "Personalizza la Home" }) };
}

describe("the order of the Home's sections", () => {
  it("keeps the known rows once, and puts new ones last", () => {
    expect(mergeOrder(["latest", "other", "latest", "continue"])).toEqual([
      "latest",
      "continue",
      "saved",
      "liked",
      "courses",
      "recommended",
    ]);
    expect(mergeOrder([])).toEqual([...homeRows]);
    // A server that knows rows this Home does not, or an older one that
    // sends no order at all, still gives a Home.
    const l = parseHomeLayout({ closed: ["liked", "gone"], hidden: ["gone", "saved"], look });
    expect(l.order).toEqual([...homeRows]);
    expect(l.closed).toEqual(["liked"]);
    expect(l.hidden).toEqual(["saved"]);
    expect(() => parseHomeLayout({ closed: [], order: "liked", look })).toThrow();
  });

  it("shows the rows in the person's order, without the hidden ones", async () => {
    renderApp("/", {
      ...routes,
      "GET /api/home": {
        body: { order: ["liked", "continue"], hidden: ["saved"], closed: [], look },
      },
    });
    await screen.findByRole("region", { name: "Ti piacciono" });
    expect(rowNames()).toEqual(["liked", "continue", "latest", "courses", "recommended"]);
  });
});

describe("Personalizza", () => {
  it("hides a section at once and keeps it on the server", async () => {
    const { user, server, panel } = await openPanel();
    await user.click(within(panel).getByRole("switch", { name: "Mostra Ti piacciono" }));
    expect(screen.queryByRole("region", { name: "Ti piacciono" })).not.toBeInTheDocument();
    expect(within(panel).getByRole("switch", { name: "Ridotta: Ti piacciono" })).toBeDisabled();

    await waitFor(() => expect(server.requests.some((r) => r.method === "PUT")).toBe(true));
    const put = server.requests.find((r) => r.method === "PUT");
    expect(put?.url).toMatch(/\/api\/home\/order$/);
    expect(await put?.clone().json()).toEqual({ order: [...homeRows], hidden: ["liked"] });
  });

  it("moves a section, and the Home follows", async () => {
    const { user, server, panel } = await openPanel();
    // No up and down buttons here: the handle alone moves a section.
    expect(within(panel).queryByRole("button", { name: /^Sposta su / })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: /^Sposta giù / })).not.toBeInTheDocument();
    const grip = within(panel).getByRole("button", { name: /^Sposta Ti piacciono/ });
    grip.focus();
    await user.keyboard("{ArrowUp}");
    expect(rowNames().slice(0, 3)).toEqual(["continue", "liked", "saved"]);
    const list = within(panel).getByRole("list", { name: "Ordine delle sezioni" });
    expect(within(list).getAllByRole("listitem")[1]).toHaveTextContent("Ti piacciono");

    await waitFor(() => expect(server.requests.some((r) => r.method === "PUT")).toBe(true));
    const put = server.requests.find((r) => r.method === "PUT");
    expect(await put?.clone().json()).toEqual({
      order: ["continue", "liked", "saved", "latest", "courses", "recommended"],
      hidden: [],
    });
  });

  it("keeps a section closed with Ridotta", async () => {
    const { user, server, panel } = await openPanel();
    await user.click(within(panel).getByRole("switch", { name: "Ridotta: Ti piacciono" }));
    const row = screen.getByRole("region", { name: "Ti piacciono" });
    expect(within(row).getByRole("button", { name: "Ti piacciono" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    const put = server.requests.find((r) => r.method === "PUT");
    expect(put?.url).toMatch(/\/api\/home\/rows\/liked$/);
    expect(await put?.clone().json()).toEqual({ open: false });
  });

  it("goes back to the usual Home", async () => {
    const app = renderApp("/", {
      ...routes,
      "GET /api/home": {
        body: { order: ["liked"], hidden: ["continue"], closed: ["liked"], look },
      },
    });
    await screen.findByRole("region", { name: "Ti piacciono" });
    await app.user.click(screen.getByRole("button", { name: "Personalizza" }));
    const panel = screen.getByRole("dialog", { name: "Personalizza la Home" });
    await app.user.click(within(panel).getByRole("button", { name: "Ripristina predefinite" }));
    expect(rowNames()).toEqual([...homeRows]);
    expect(within(panel).getByRole("switch", { name: "Mostra Continua a guardare" })).toBeChecked();
    expect(app.server.requests.some((r) => r.method === "DELETE")).toBe(true);
  });

  it("keeps the focus inside, and closes on a press outside", async () => {
    const { user, panel } = await openPanel();
    const close = within(panel).getByRole("button", { name: "Chiudi" });
    const reset = within(panel).getByRole("button", { name: "Ripristina predefinite" });
    reset.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(reset).toHaveFocus();

    await user.click(screen.getByRole("heading", { name: "Esplora la libreria" }));
    expect(screen.queryByRole("dialog", { name: "Personalizza la Home" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Personalizza" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
