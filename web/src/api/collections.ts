// The courses and sets of the Libreria (decision 0026): videos in an order,
// a course in sections with how far each person got, a set with other sets
// inside.

import { request } from "./client";
import { type Category, parseCategories, parseVideo, type Video } from "./videos";

export type CollectionKind = "course" | "set";

// CourseProgress is how far the person asking got in a course.
export type CourseProgress = {
  finished: number; // lessons watched to the end
  total: number; // lessons they may open
  next: number | null; // the first lesson not finished; null = all finished (or none)
  last: number | null; // the lesson watched most recently; null = none yet
};

export type Collection = {
  id: number;
  kind: CollectionKind;
  name: string;
  description: string;
  owner: { id: number; name: string } | null; // null = the site's own
  parent: number | null; // the set it is in; null = at the top
  folder: string | null; // the folder a course follows; null = made by hand
  sortMode: "auto" | "manual";
  videos: number;
  children: number; // sets inside it
  cover: string | null;
  canEdit: boolean;
  updatedAt: Date;
  progress: CourseProgress | null; // only for a course
};

// Item is a video in a course or set, with how far the person got in it.
export type Item = Video & {
  section: number | null; // null = before the sections
  watched: number; // seconds where they stopped
  finished: boolean;
};

export type Section = {
  id: number;
  title: string;
  folder: string | null;
  videos: Item[];
};

// CollectionPage is a course or set with what is inside, in order.
export type CollectionPage = {
  collection: Collection;
  path: { id: number; name: string }[]; // the sets around it, from the top
  videos: Item[]; // the videos in no section (all of a set's)
  sections: Section[]; // [] for a set
  children: Collection[]; // the sets inside a set
};

export type LibraryOverview = {
  categories: Category[];
  courses: Collection[];
  sets: Collection[];
  canCreate: boolean; // the person may make courses and sets
};

function record(data: unknown, what: string): Record<string, unknown> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${what}: not an object`);
  }
  return data as Record<string, unknown>;
}

function count(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${what}: not a count`);
  }
  return value;
}

function id(value: unknown, what: string): number {
  const n = count(value, what);
  if (n === 0) throw new Error(`${what}: zero`);
  return n;
}

function optionalId(value: unknown, what: string): number | null {
  return value === null || value === undefined ? null : id(value, what);
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what}: not text`);
  return value;
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${what}: not a list`);
  return value;
}

function parseProgress(data: unknown): CourseProgress | null {
  if (data === undefined || data === null) return null;
  const p = record(data, "course progress");
  return {
    finished: count(p.finished, "progress finished"),
    total: count(p.total, "progress total"),
    next: optionalId(p.next, "progress next"),
    last: optionalId(p.last, "progress last"),
  };
}

export function parseCollection(data: unknown): Collection {
  const c = record(data, "collection");
  if (c.kind !== "course" && c.kind !== "set") throw new Error("collection kind: unknown");
  if (c.sortMode !== "auto" && c.sortMode !== "manual") {
    throw new Error("collection sortMode: unknown");
  }
  if (typeof c.canEdit !== "boolean") throw new Error("collection canEdit: not true or false");
  if (c.cover !== null && (typeof c.cover !== "string" || !c.cover.startsWith("/api/covers/"))) {
    throw new Error("collection cover: not a cover address");
  }
  let owner: Collection["owner"] = null;
  if (c.owner !== null && c.owner !== undefined) {
    const o = record(c.owner, "collection owner");
    owner = { id: id(o.id, "collection owner id"), name: text(o.name, "collection owner name") };
  }
  const updatedAt = typeof c.updatedAt === "string" ? new Date(c.updatedAt) : new Date(Number.NaN);
  if (Number.isNaN(updatedAt.getTime())) throw new Error("collection updatedAt: not a date");
  const name = text(c.name, "collection name");
  if (name === "") throw new Error("collection name: empty");
  return {
    id: id(c.id, "collection id"),
    kind: c.kind,
    name,
    description: text(c.description ?? "", "collection description"),
    owner,
    parent: optionalId(c.parent, "collection parent"),
    folder: c.folder === null || c.folder === undefined ? null : text(c.folder, "folder"),
    sortMode: c.sortMode,
    videos: count(c.videos, "collection videos"),
    children: count(c.children, "collection children"),
    cover: c.cover,
    canEdit: c.canEdit,
    updatedAt,
    progress: c.kind === "course" ? parseProgress(c.progress) : null,
  };
}

export function parseCollections(data: unknown): Collection[] {
  return list(data, "collections").map(parseCollection);
}

function parseItem(data: unknown): Item {
  const d = record(data, "item");
  if (typeof d.finished !== "boolean") throw new Error("item finished: not true or false");
  return {
    ...parseVideo(d),
    section: optionalId(d.section, "item section"),
    watched: count(d.watched, "item watched"),
    finished: d.finished,
  };
}

function parseSection(data: unknown): Section {
  const s = record(data, "section");
  return {
    id: id(s.id, "section id"),
    title: text(s.title, "section title"),
    folder: s.folder === null || s.folder === undefined ? null : text(s.folder, "section folder"),
    videos: list(s.videos ?? [], "section videos").map(parseItem),
  };
}

export function parseCollectionPage(data: unknown): CollectionPage {
  const p = record(data, "collection page");
  return {
    collection: parseCollection(p.collection),
    path: list(p.path ?? [], "collection path").map((item) => {
      const c = record(item, "crumb");
      return { id: id(c.id, "crumb id"), name: text(c.name, "crumb name") };
    }),
    videos: list(p.videos, "collection videos").map(parseItem),
    sections: list(p.sections ?? [], "collection sections").map(parseSection),
    children: parseCollections(p.children ?? []),
  };
}

export function parseOverview(data: unknown): LibraryOverview {
  const o = record(data, "library overview");
  return {
    categories: parseCategories(o.categories ?? []),
    courses: parseCollections(o.courses ?? []),
    sets: parseCollections(o.sets ?? []),
    canCreate: o.canCreate === true,
  };
}

export async function fetchOverview(signal?: AbortSignal): Promise<LibraryOverview> {
  return parseOverview(await request("/api/collections/overview", { signal }));
}

// fetchCollections lists courses and sets: by kind, the ones in a set
// (parent), or every one I may change (editable), at any place.
export async function fetchCollections(
  options: { kind?: CollectionKind; parent?: number; editable?: boolean },
  signal?: AbortSignal,
): Promise<Collection[]> {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  if (options.parent) params.set("parent", String(options.parent));
  if (options.editable) params.set("editable", "1");
  const query = params.toString();
  return parseCollections(await request(`/api/collections${query ? `?${query}` : ""}`, { signal }));
}

// UpNext is a course I started and did not finish, with the lesson to
// watch next: the Home's row "Corsi in corso" (decision 0028).
export type UpNext = { course: Collection; video: Video };

export async function fetchUpNext(signal?: AbortSignal): Promise<UpNext[]> {
  return list(await request("/api/collections/up-next", { signal }), "up next").map((item) => {
    const u = record(item, "up next");
    return { course: parseCollection(u.course), video: parseVideo(u.video) };
  });
}

export async function fetchCollection(id: number, signal?: AbortSignal): Promise<CollectionPage> {
  return parseCollectionPage(await request(`/api/collections/${id}`, { signal }));
}

// fetchVideoPlace returns the course or set a video is in, with what is
// inside; null when it is in none.
export async function fetchVideoPlace(
  video: number,
  signal?: AbortSignal,
): Promise<CollectionPage | null> {
  const d = record(await request(`/api/videos/${video}/collection`, { signal }), "video place");
  return d.page === null || d.page === undefined ? null : parseCollectionPage(d.page);
}

export async function createCollection(body: {
  kind: CollectionKind;
  name: string;
  description?: string;
  parent?: number;
}): Promise<Collection> {
  return parseCollection(await request("/api/collections", { method: "POST", body }));
}

export async function changeCollection(
  id: number,
  change: { name?: string; description?: string; sortMode?: "auto" | "manual" },
): Promise<void> {
  await request(`/api/collections/${id}`, { method: "PUT", body: change });
}

export async function deleteCollection(id: number): Promise<void> {
  await request(`/api/collections/${id}`, { method: "DELETE" });
}

// orderCollections orders courses or sets of the same place and kind.
export async function orderCollections(ids: number[]): Promise<void> {
  await request("/api/collections/order", { method: "PUT", body: { ids } });
}

export async function addSection(id: number, title: string): Promise<Section> {
  return parseSection(
    await request(`/api/collections/${id}/sections`, { method: "POST", body: { title } }),
  );
}

export async function renameSection(id: number, section: number, title: string): Promise<void> {
  await request(`/api/collections/${id}/sections/${section}`, { method: "PUT", body: { title } });
}

export async function deleteSection(id: number, section: number): Promise<void> {
  await request(`/api/collections/${id}/sections/${section}`, { method: "DELETE" });
}

export async function orderSections(id: number, ids: number[]): Promise<void> {
  await request(`/api/collections/${id}/sections/order`, { method: "PUT", body: { ids } });
}

// placeVideo puts a video in a course or set, or moves it inside it: to a
// section (0 = before the sections) and a place among its videos.
export async function placeVideo(
  id: number,
  video: number,
  where?: { section?: number; index?: number },
): Promise<void> {
  await request(`/api/collections/${id}/videos/${video}`, { method: "PUT", body: where ?? {} });
}

export async function takeVideo(id: number, video: number): Promise<void> {
  await request(`/api/collections/${id}/videos/${video}`, { method: "DELETE" });
}

export async function orderVideos(id: number, section: number, videos: number[]): Promise<void> {
  await request(`/api/collections/${id}/videos/order`, {
    method: "PUT",
    body: { section, videos },
  });
}

// FolderCourse is a folder the administrator made a course.
export type FolderCourse = { folder: string; course: Collection };

export async function fetchFolderCourses(signal?: AbortSignal): Promise<FolderCourse[]> {
  return list(await request("/api/admin/course-folders", { signal }), "folder courses").map(
    (item) => {
      const f = record(item, "folder course");
      return { folder: text(f.folder, "folder"), course: parseCollection(f.course) };
    },
  );
}

export async function markFolder(folder: string): Promise<Collection> {
  return parseCollection(
    await request("/api/admin/course-folders", { method: "POST", body: { folder } }),
  );
}

export async function unmarkFolder(id: number): Promise<void> {
  await request(`/api/admin/course-folders/${id}`, { method: "DELETE" });
}

// collectionPath is the address of a course or set's page.
export function collectionPath(c: { id: number; kind: CollectionKind }): string {
  return c.kind === "course" ? `/corso/${c.id}` : `/set/${c.id}`;
}
