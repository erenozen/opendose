// The figure recipe (P-112): a graph's data tables, analysis and settings
// carried inside its exported SVG, PNG or PDF, so dropping the file back
// on OpenDose reopens the graph. Off unless the user ticks it, and then
// added after the figure is drawn: the figure itself is the same file
// byte for byte, with one text chunk (PNG), one <metadata> element (SVG)
// or one embedded file (PDF) added. Pure; the PDF writer is in pdf.ts.
//
// The payload is JSON: {"opendose_recipe": 1, "journal": ..., "theme":
// "light" | "dark", "project": <an OpenDose project file holding only
// this graph's sheets>}. The
// project is checked against the published project-file schema before it
// is opened (projectSchemaValidate.js) and then read like any project file.
import { serializeProject } from "../project/persist.ts";
import type { Project, ResultsSheet, Sheet } from "../project/types.ts";
import { crc32 } from "./png.ts";

/** The PNG text keyword, SVG metadata id and PDF attachment stem. */
export const RECIPE_KEYWORD = "opendose-recipe";
export const RECIPE_FILE = `${RECIPE_KEYWORD}.json`;
export const RECIPE_VERSION = 1;
/** The formats a recipe can travel in. */
export const RECIPE_FORMATS = new Set(["svg", "png", "pdf"]);

export interface JournalPick { journal: string; column: string }

export interface RecipePayload {
  opendose_recipe: typeof RECIPE_VERSION;
  /** The journal preset picked when the file was exported (it sets the
   *  file's text), or null. */
  journal: JournalPick | null;
  /** The app's theme when the file was exported (its colours follow it
   *  unless print colours are on), or null in recipes from before. */
  theme: RecipeTheme | null;
  /** A project file (persist.serializeProject) with the graph's sheets. */
  project: unknown;
}

export type RecipeTheme = "light" | "dark";

/** The theme to switch to so a graph reopened from its recipe exports
 *  the same file, or null when the theme it is in does: an export takes
 *  the theme's colours unless print colours are on, which make a dark
 *  theme export in light colours (export/figure.ts wantsPaper). */
export function themeToRestore(recorded: RecipeTheme | null, current: RecipeTheme,
  paper: boolean): RecipeTheme | null {
  if (!recorded || recorded === current) return null;
  return paper ? null : recorded;
}

/** The sheets a graph needs to be drawn again: the graph, the table it
 *  plots and every table that table is derived from, the results sheets
 *  it draws or that produce those tables, and the info sheets of those
 *  tables; the same for each other table whose data sets it draws
 *  (P-133). Results are left out (the engine recomputes them), except on
 *  frozen sheets, which show their saved result. Floating notes and
 *  navigator groups stay behind: they are never printed or exported. */
export function recipeSheets(p: Project, graphId: string): Sheet[] {
  const byId = new Map(p.sheets.map((s) => [s.id, s]));
  const graph = byId.get(graphId);
  if (graph?.kind !== "graph") return [];
  const keep = new Set<string>([graph.id]);
  const draws = (resultsId: string | null, tableId: string) => {
    if (resultsId && byId.get(resultsId)?.kind === "results") keep.add(resultsId);
    let dataId: string | null = tableId;
    while (dataId && !keep.has(dataId)) {
      const d = byId.get(dataId);
      if (d?.kind !== "data") break;
      keep.add(d.id);
      if (!d.derived) break;
      if (byId.get(d.derived.resultsId)?.kind === "results") keep.add(d.derived.resultsId);
      dataId = d.derived.sourceId;
    }
  };
  draws(graph.resultsId, graph.parentId);
  for (const d of graph.dataSets ?? []) draws(d.resultsId, d.tableId);
  for (const s of p.sheets) {
    if (s.kind === "info" && s.parentId && keep.has(s.parentId)) keep.add(s.id);
  }
  return p.sheets.filter((s) => keep.has(s.id)).map((s) => {
    const { floatingNotes: _n, groupId: _g, ...rest } = s;
    if (rest.kind === "results" && !rest.frozen) {
      const { cached: _c, cachedKey: _k, ...r } = rest as ResultsSheet;
      return r as Sheet;
    }
    return rest as Sheet;
  });
}

/** The recipe JSON for one graph: its sheets, the project's preferences
 *  with the export settings used, and the software that wrote it. */
export function recipeText(p: Project, graphId: string, opts: {
  export: NonNullable<Project["prefs"]["export"]>;
  journal: JournalPick | null;
  theme: RecipeTheme;
  savedWith: unknown;
}): string {
  const mini: Project = {
    version: 2,
    title: p.title,
    sheets: recipeSheets(p, graphId),
    prefs: { ...p.prefs, export: opts.export },
    ...(p.groupColors?.length ? { groupColors: p.groupColors } : {}),
  };
  const project = serializeProject(mini, undefined,
    { selected: graphId, savedWith: opts.savedWith, compact: true });
  // Keys sorted: a graph reopened from its recipe (its sheets read back
  // through persist.ts, which orders keys its own way) writes the same text.
  return JSON.stringify(sortKeys({ opendose_recipe: RECIPE_VERSION, journal: opts.journal,
    theme: opts.theme, project: JSON.parse(project) }));
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!v || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, sortKeys(o[k])]));
}

/** The payload of recipe JSON text; throws with a sentence the user can
 *  read when it is not one. */
export function parseRecipe(text: string): RecipePayload {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("its recipe is not valid JSON"); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("its recipe is not an OpenDose recipe");
  const r = raw as Record<string, unknown>;
  if (typeof r.opendose_recipe === "number" && r.opendose_recipe > RECIPE_VERSION) {
    throw new Error("its recipe was written by a newer version of OpenDose");
  }
  if (r.opendose_recipe !== RECIPE_VERSION) throw new Error("its recipe is not an OpenDose recipe");
  const j = r.journal as Record<string, unknown> | null | undefined;
  const journal = j && typeof j === "object" && typeof j.journal === "string" && typeof j.column === "string"
    ? { journal: j.journal, column: j.column } : null;
  const theme = r.theme === "light" || r.theme === "dark" ? r.theme : null;
  return { opendose_recipe: RECIPE_VERSION, journal, theme, project: r.project };
}

// ---- PNG: one iTXt chunk (PNG spec 11.3.4.5), uncompressed UTF-8, before IEND

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b: Uint8Array) => b.length >= 8 && SIG.every((x, i) => b[i] === x);

interface Chunk { type: string; start: number; end: number; data: Uint8Array }

function chunks(png: Uint8Array): Chunk[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Chunk[] = [];
  for (let p = 8; p + 12 <= png.length;) {
    const len = view.getUint32(p);
    const end = p + 12 + len;
    if (end > png.length) break;
    out.push({ type: latin1(png.subarray(p + 4, p + 8)), start: p, end, data: png.subarray(p + 8, p + 8 + len) });
    p = end;
  }
  return out;
}

function itxtChunk(keyword: string, text: string): Uint8Array {
  const enc = new TextEncoder();
  // keyword, NUL, compression flag 0, method 0, empty language tag NUL,
  // empty translated keyword NUL, then the text
  const body = new Uint8Array([...enc.encode(keyword), 0, 0, 0, 0, 0, ...enc.encode(text)]);
  const c = new Uint8Array(12 + body.length);
  const v = new DataView(c.buffer);
  v.setUint32(0, body.length);
  c.set([0x69, 0x54, 0x58, 0x74], 4); // "iTXt"
  c.set(body, 8);
  v.setUint32(8 + body.length, crc32(c.subarray(4, 8 + body.length)));
  return c;
}

/** The PNG with the recipe in an iTXt chunk just before IEND. */
export function pngWithRecipe(png: Uint8Array, text: string): Uint8Array<ArrayBuffer> {
  if (!isPng(png)) throw new Error("not a PNG");
  const iend = chunks(png).find((c) => c.type === "IEND");
  if (!iend) throw new Error("the PNG has no end chunk");
  const add = itxtChunk(RECIPE_KEYWORD, text);
  const out = new Uint8Array(png.length + add.length);
  out.set(png.subarray(0, iend.start), 0);
  out.set(add, iend.start);
  out.set(png.subarray(iend.start), iend.start + add.length);
  return out;
}

/** The recipe text of a PNG (iTXt, or tEXt from a tool that rewrote it), or null. */
export function pngRecipe(png: Uint8Array): string | null {
  if (!isPng(png)) return null;
  const dec = new TextDecoder();
  for (const c of chunks(png)) {
    if (c.type !== "iTXt" && c.type !== "tEXt") continue;
    const nul = c.data.indexOf(0);
    if (nul < 0 || latin1(c.data.subarray(0, nul)) !== RECIPE_KEYWORD) continue;
    if (c.type === "tEXt") return latin1(c.data.subarray(nul + 1));
    if (c.data[nul + 1] !== 0) return null; // compressed: OpenDose never writes it
    let p = nul + 3;
    p = c.data.indexOf(0, p) + 1; // language tag
    p = c.data.indexOf(0, p) + 1; // translated keyword
    if (p <= 0) return null;
    return dec.decode(c.data.subarray(p));
  }
  return null;
}

// ---- SVG: <metadata id="opendose-recipe"> as the root's first child

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The SVG markup with the recipe in a <metadata> element. */
export function svgWithRecipe(svg: string, text: string): string {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error("not an SVG");
  const at = open.index + open[0].length;
  return `${svg.slice(0, at)}<metadata id="${RECIPE_KEYWORD}">${escapeXml(text)}</metadata>${svg.slice(at)}`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

/** The recipe text of SVG markup, or null. */
export function svgRecipe(svg: string): string | null {
  const m = new RegExp(`<metadata\\b[^>]*\\bid=["']${RECIPE_KEYWORD}["'][^>]*>([\\s\\S]*?)</metadata>`).exec(svg);
  if (!m) return null;
  const body = m[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(body);
  if (cdata) return cdata[1];
  return body.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => (e[0] === "#"
    ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ENTITIES[e.toLowerCase()]));
}

// ---- PDF: an embedded file named opendose-recipe.json (ISO 32000-1 7.11.4)

/** The recipe text of a PDF written by pdf.ts (the attachment's stream,
 *  stored or Flate-compressed by a tool that re-saved it), or null. */
export function pdfRecipe(pdf: Uint8Array, inflate?: (b: Uint8Array) => Uint8Array): string | null {
  const s = latin1(pdf);
  const spec = new RegExp(`/F\\s*\\(${RECIPE_FILE.replace(".", "\\.")}\\)[\\s\\S]*?/EF\\s*<<\\s*/F\\s+(\\d+)\\s+0\\s+R`).exec(s);
  if (!spec) return null;
  const obj = new RegExp(`(?:^|[\\r\\n\\s])${spec[1]}\\s+0\\s+obj\\s*<<([\\s\\S]*?)>>\\s*stream\\r?\\n`).exec(s);
  if (!obj) return null;
  const len = /\/Length\s+(\d+)/.exec(obj[1]);
  if (!len) return null;
  const start = obj.index + obj[0].length;
  let bytes = pdf.subarray(start, start + Number(len[1]));
  if (/\/Filter\s*\/FlateDecode/.test(obj[1])) {
    if (!inflate) return null;
    bytes = inflate(bytes);
  } else if (/\/Filter/.test(obj[1])) return null;
  return new TextDecoder().decode(bytes);
}

function latin1(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

/** The recipe text of an exported file, by its kind, or null. */
export function fileRecipe(name: string, bytes: Uint8Array,
  inflate?: (b: Uint8Array) => Uint8Array): string | null {
  if (isPng(bytes)) return pngRecipe(bytes);
  if (latin1(bytes.subarray(0, 5)) === "%PDF-") return pdfRecipe(bytes, inflate);
  if (/\.svg$/i.test(name) || /<svg\b/.test(new TextDecoder().decode(bytes.subarray(0, 4096)))) {
    return svgRecipe(new TextDecoder().decode(bytes));
  }
  return null;
}

/** Image files a page drop sends to the recipe reader. */
export const RECIPE_DROP = /\.(png|svg|pdf)$/i;
