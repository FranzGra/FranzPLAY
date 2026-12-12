// The Home's layout: the order of the rows, which each person hid or
// closed, and how they like the cards. It is kept by the server, so it
// follows the person on every device (decision 0027).

import { request } from "./client";

// homeRows are the rows of the Home in the usual order: the Home of a
// person who never put them in order. The server keeps the same list.
export const homeRows = ["continue", "saved", "liked", "latest", "courses", "recommended"] as const;
export type HomeRow = (typeof homeRows)[number];

export function isHomeRow(value: unknown): value is HomeRow {
  return homeRows.includes(value as HomeRow);
}

export const homeSections = ["one", "two", "scroll"] as const;
// HomeSections is how much of each section shows: one or two lines of
// cards, or every card in a line that scrolls sideways.
export type HomeSections = (typeof homeSections)[number];

// HomeLook is how the cards look on a computer or tablet. columns is how
// many in a line (2-6), or 0 to let size (1 small - 5 big) decide.
export type HomeLook = { columns: number; size: number; sections: HomeSections };

export const defaultHomeLook: HomeLook = { columns: 0, size: 3, sections: "one" };

// HomeLayout is how a person arranged their Home. order has every row,
// once, in the person's order.
export type HomeLayout = { order: HomeRow[]; hidden: HomeRow[]; closed: HomeRow[]; look: HomeLook };

export const defaultHomeLayout: HomeLayout = {
  order: [...homeRows],
  hidden: [],
  closed: [],
  look: defaultHomeLook,
};

// mergeOrder makes an order the Home can trust from what the server
// says: rows this Home does not know are left out, a row twice counts
// once, and a row the person never placed (a new one) comes after the
// others, in the usual order.
export function mergeOrder(order: readonly unknown[]): HomeRow[] {
  const out: HomeRow[] = [];
  for (const row of order) {
    if (isHomeRow(row) && !out.includes(row)) out.push(row);
  }
  for (const row of homeRows) {
    if (!out.includes(row)) out.push(row);
  }
  return out;
}

// knownRows keeps the rows this Home knows, once each.
function knownRows(rows: readonly unknown[]): HomeRow[] {
  return [...new Set(rows.filter(isHomeRow))];
}

export function parseHomeLayout(data: unknown): HomeLayout {
  if (typeof data !== "object" || data === null) throw new Error("home layout: not an object");
  const { order = [], hidden = [], closed, look } = data as Record<string, unknown>;
  if (!Array.isArray(closed)) throw new Error("home layout closed: not a list");
  if (!Array.isArray(order)) throw new Error("home layout order: not a list");
  if (!Array.isArray(hidden)) throw new Error("home layout hidden: not a list");
  return {
    order: mergeOrder(order),
    hidden: knownRows(hidden),
    closed: knownRows(closed),
    look: parseHomeLook(look),
  };
}

function parseHomeLook(data: unknown): HomeLook {
  if (typeof data !== "object" || data === null) throw new Error("home look: not an object");
  const { columns, size, sections } = data as Record<string, unknown>;
  if (typeof columns !== "number" || !(columns === 0 || (columns >= 2 && columns <= 6))) {
    throw new Error(`home look columns: ${String(columns)}`);
  }
  if (typeof size !== "number" || size < 1 || size > 5) {
    throw new Error(`home look size: ${String(size)}`);
  }
  if (!homeSections.includes(sections as HomeSections)) {
    throw new Error(`home look sections: ${String(sections)}`);
  }
  return { columns, size, sections: sections as HomeSections };
}

export async function fetchHomeLayout(signal?: AbortSignal): Promise<HomeLayout> {
  return parseHomeLayout(await request("/api/home", { signal }));
}

// setRowOpen opens or closes a row, and returns the layout as it is now.
export async function setRowOpen(row: HomeRow, open: boolean): Promise<HomeLayout> {
  return parseHomeLayout(await request(`/api/home/rows/${row}`, { method: "PUT", body: { open } }));
}

// setHomeLook keeps how the person likes the cards.
export async function setHomeLook(look: HomeLook): Promise<HomeLayout> {
  return parseHomeLayout(await request("/api/home/look", { method: "PUT", body: look }));
}

// setRowOrder keeps the order of the rows and which are hidden.
export async function setRowOrder(order: HomeRow[], hidden: HomeRow[]): Promise<HomeLayout> {
  return parseHomeLayout(
    await request("/api/home/order", { method: "PUT", body: { order, hidden } }),
  );
}

// resetHome gives the person back the usual Home.
export async function resetHome(): Promise<HomeLayout> {
  return parseHomeLayout(await request("/api/home", { method: "DELETE" }));
}
