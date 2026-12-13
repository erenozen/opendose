// P-112: the figure recipe. The PNG chunk is checked against node:zlib's
// CRC-32 and a chunk walk written here, the SVG and PDF readers on
// hand-made files, and the recipe's project against the published schema
// with ajv and with the generated validator the app loads.
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 as zlibCrc32, deflateSync } from "node:zlib";
import { unzlibSync, zlibSync } from "fflate";
// @ts-expect-error: plain .mjs build script, no type declarations
import { projectSchemaErrors } from "../../../scripts/validate-project.mjs";
import { validate } from "../../project/projectSchemaValidate.js";
import {
  makeDataSheet, makeGraphSheet, makeInfoSheet, makeProject, makeResultsSheet,
} from "../../project/ops.ts";
import { DEFAULT_PREFS, projectPrefs } from "../../project/prefs.ts";
import { emptyTable } from "../../project/table.ts";
import type { Project } from "../../project/types.ts";
import {
  fileRecipe, parseRecipe, pdfRecipe, pngRecipe, pngWithRecipe, recipeSheets, recipeText,
  RECIPE_KEYWORD, svgRecipe, svgWithRecipe, themeToRestore,
} from "../recipe.ts";
import { DEFAULT_EXPORT } from "../settings.ts";

const errorsOf = projectSchemaErrors as (json: unknown) => string[];

/** A real 2 x 1 RGB PNG, built here chunk by chunk. */
function tinyPng(): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(zlibCrc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 0, 255]);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]));
}

function walk(png: Uint8Array) {
  const b = Buffer.from(png);
  const out: { type: string; data: Buffer; crcOk: boolean }[] = [];
  for (let p = 8; p < b.length;) {
    const len = b.readUInt32BE(p);
    const type = b.toString("latin1", p + 4, p + 8);
    out.push({ type, data: b.subarray(p + 8, p + 8 + len),
      crcOk: b.readUInt32BE(p + 8 + len) === zlibCrc32(b.subarray(p + 4, p + 8 + len)) });
    p += 12 + len;
  }
  return out;
}

const TEXT = '{"opendose_recipe":1,"note":"ΔF/F₀ ≤ 1 & <µM> \\"quoted\\""}';

test("PNG: one iTXt chunk before IEND, valid CRC, and the rest byte for byte", () => {
  const png = tinyPng();
  const out = pngWithRecipe(png, TEXT);
  const list = walk(out);
  assert.deepEqual(list.map((c) => c.type), ["IHDR", "IDAT", "iTXt", "IEND"]);
  assert.ok(list.every((c) => c.crcOk), "every CRC matches node:zlib");
  const it = list[2].data;
  assert.equal(it.toString("latin1", 0, RECIPE_KEYWORD.length), RECIPE_KEYWORD);
  assert.deepEqual([...it.subarray(RECIPE_KEYWORD.length, RECIPE_KEYWORD.length + 5)], [0, 0, 0, 0, 0],
    "keyword NUL, uncompressed, method 0, no language tag, no translated keyword");
  assert.equal(it.toString("utf8", RECIPE_KEYWORD.length + 5), TEXT);
  assert.equal(pngRecipe(out), TEXT);
  // taking the chunk out gives back the input exactly
  const at = Buffer.from(out).indexOf("iTXt") - 4;
  const len = Buffer.from(out).readUInt32BE(at);
  const stripped = Buffer.concat([Buffer.from(out.subarray(0, at)), Buffer.from(out.subarray(at + 12 + len))]);
  assert.ok(stripped.equals(Buffer.from(png)));
});

test("PNG: no recipe, another keyword, a tEXt copy, and input that is not a PNG", () => {
  assert.equal(pngRecipe(tinyPng()), null);
  assert.equal(pngRecipe(new TextEncoder().encode("GIF89a")), null);
  assert.throws(() => pngWithRecipe(new TextEncoder().encode("not a png"), TEXT), /not a PNG/);
  const png = Buffer.from(tinyPng());
  const tEXt = (kw: string, text: string) => {
    const data = Buffer.concat([Buffer.from(kw, "latin1"), Buffer.from([0]), Buffer.from(text, "latin1")]);
    const c = Buffer.alloc(12 + data.length);
    c.writeUInt32BE(data.length, 0); c.write("tEXt", 4, "latin1"); data.copy(c, 8);
    c.writeUInt32BE(zlibCrc32(c.subarray(4, 8 + data.length)), 8 + data.length);
    return c;
  };
  const iend = png.length - 12;
  const other = Buffer.concat([png.subarray(0, iend), tEXt("Software", "x"), png.subarray(iend)]);
  assert.equal(pngRecipe(new Uint8Array(other)), null);
  const copy = Buffer.concat([png.subarray(0, iend), tEXt(RECIPE_KEYWORD, '{"a":1}'), png.subarray(iend)]);
  assert.equal(pngRecipe(new Uint8Array(copy)), '{"a":1}');
});

test("SVG: a <metadata> element as the first child, escaped, read back as written", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="1" height="1"/></svg>';
  const out = svgWithRecipe(svg, TEXT);
  assert.ok(out.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><metadata id="opendose-recipe">'));
  assert.ok(!/<µM>/.test(out), "< and > are escaped");
  assert.equal(out.replace(/<metadata id="opendose-recipe">[\s\S]*?<\/metadata>/, ""), svg,
    "without the element the SVG is the input");
  assert.equal(svgRecipe(out), TEXT);
  // as an editor might write it back: CDATA, or numeric references
  assert.equal(svgRecipe(`<svg><metadata id='opendose-recipe'><![CDATA[${TEXT}]]></metadata></svg>`), TEXT);
  assert.equal(svgRecipe('<svg><metadata id="opendose-recipe">&#123;&#x22;a&#x22;:1}</metadata></svg>'), '{"a":1}');
  assert.equal(svgRecipe(svg), null);
  assert.throws(() => svgWithRecipe("<html></html>", TEXT), /not an SVG/);
});

/** A PDF shaped as pdf.ts writes the attachment (jsPDF's objects). */
function pdfWith(stream: Uint8Array, filter = ""): Uint8Array {
  const enc = new TextEncoder();
  const head = enc.encode("%PDF-1.3\n1 0 obj\n<< /Type /Catalog /Names << /EmbeddedFiles << /Names [(opendose-recipe.json) 8 0 R] >> >> >>\nendobj\n"
    + `7 0 obj\n<< /Type /EmbeddedFile /Subtype /application#2Fjson ${filter}/Length ${stream.length} >>\nstream\n`);
  const tail = enc.encode("\nendstream\nendobj\n8 0 obj\n<< /Type /Filespec /F (opendose-recipe.json) /UF (opendose-recipe.json) "
    + "/Desc (OpenDose figure recipe) /EF << /F 7 0 R >> >>\nendobj\n%%EOF\n");
  return new Uint8Array([...head, ...stream, ...tail]);
}

test("PDF: the embedded file is read stored, and Flate-compressed when re-saved", () => {
  const bytes = new TextEncoder().encode(TEXT);
  assert.equal(pdfRecipe(pdfWith(bytes)), TEXT);
  const z = zlibSync(bytes);
  assert.equal(pdfRecipe(pdfWith(z, "/Filter /FlateDecode "), unzlibSync), TEXT);
  assert.equal(pdfRecipe(pdfWith(z, "/Filter /FlateDecode ")), null, "no inflater: not read");
  assert.equal(pdfRecipe(new TextEncoder().encode("%PDF-1.3\n%%EOF\n")), null);
  assert.equal(fileRecipe("figure.pdf", pdfWith(bytes)), TEXT);
});

function family(): Project {
  const prefs = projectPrefs(DEFAULT_PREFS);
  const data = makeDataSheet("d1", "Dose response", emptyTable("xy"));
  const derived = { ...makeDataSheet("d2", "Normalized", emptyTable("xy")),
    derived: { sourceId: "d1", resultsId: "r0" } };
  return makeProject(prefs, [
    data,
    { ...makeResultsSheet("r0", "d1", "normalize", {}, "Normalize"), cached: { a: 1 }, cachedKey: "k" },
    derived,
    { ...makeResultsSheet("r1", "d2", "nonlin", { model: "4pl" }, "Fit"), cached: { b: 2 }, cachedKey: "k2" },
    { ...makeGraphSheet("g1", "d2", "r1", "xy", { titles: { x: "", y: "" }, scheme: "default" }, "Graph"),
      floatingNotes: [{ id: "n1", text: "private", color: "yellow" as const, x: 0, y: 0 }], groupId: "grp" },
    makeInfoSheet("i1", "Info of normalized", "d2"),
    makeInfoSheet("i2", "Project info", null),
    makeDataSheet("d3", "Other table", emptyTable("column")),
    makeGraphSheet("g2", "d3", null, "column", { titles: { x: "", y: "" }, scheme: "default" }, "Other"),
  ], "Assay 3");
}

test("the recipe holds the graph's chain of tables and analyses, nothing else", () => {
  const sheets = recipeSheets(family(), "g1");
  assert.deepEqual(sheets.map((s) => s.id), ["d1", "r0", "d2", "r1", "g1", "i1"]);
  const g = sheets.find((s) => s.id === "g1")!;
  assert.equal(g.floatingNotes, undefined, "floating notes stay behind");
  assert.equal(g.groupId, undefined);
  const r1 = sheets.find((s) => s.id === "r1") as { cached?: unknown; cachedKey?: unknown };
  assert.equal(r1.cached, undefined, "results are recomputed, not carried");
  assert.equal(r1.cachedKey, undefined);
  assert.deepEqual(recipeSheets(family(), "nope"), []);
  assert.deepEqual(recipeSheets(family(), "d1"), [], "not a graph");
  // a frozen results sheet keeps the result it shows
  const p = family();
  p.sheets = p.sheets.map((s) => (s.id === "r1" ? { ...s, frozen: true } : s));
  assert.deepEqual((recipeSheets(p, "g1").find((s) => s.id === "r1") as { cached?: unknown }).cached, { b: 2 });
});

test("the recipe's project validates against the schema, with ajv and with the app's validator", () => {
  const ex = { ...DEFAULT_EXPORT, format: "png" as const, width: 336, dpi: 600 };
  const text = recipeText(family(), "g1", { export: ex, journal: { journal: "nature", column: "single" },
    theme: "dark", savedWith: { app: "0.4.0", engine: "abc" } });
  const payload = parseRecipe(text);
  assert.deepEqual(payload.journal, { journal: "nature", column: "single" });
  assert.equal(payload.theme, "dark");
  const proj = payload.project as Record<string, any>;
  assert.equal(proj.opendose_project, 2);
  assert.equal(proj.selected, "g1");
  assert.deepEqual(proj.savedWith, { app: "0.4.0", engine: "abc" });
  assert.deepEqual(proj.prefs.export, ex);
  assert.deepEqual(errorsOf(proj), []);
  assert.equal(validate(proj), true);
  // the same text twice: a recipe is a function of the graph, nothing else
  assert.equal(recipeText(family(), "g1", { export: ex, journal: null, theme: "light", savedWith: { app: "0.4.0" } }),
    recipeText(family(), "g1", { export: ex, journal: null, theme: "light", savedWith: { app: "0.4.0" } }));
  // what the schema refuses, both validators refuse
  for (const edit of [(j: any) => { j.extra = 1; }, (j: any) => { j.sheets[0].kind = "notebook"; },
    (j: any) => { delete j.sheets; }]) {
    const j = JSON.parse(JSON.stringify(proj));
    edit(j);
    assert.ok(errorsOf(j).length > 0);
    assert.equal(validate(j), false);
  }
});

test("parseRecipe: damaged, foreign and newer recipes say why", () => {
  assert.throws(() => parseRecipe("{not json"), /not valid JSON/);
  assert.throws(() => parseRecipe("[1]"), /not an OpenDose recipe/);
  assert.throws(() => parseRecipe('{"opendose_project":2}'), /not an OpenDose recipe/);
  assert.throws(() => parseRecipe('{"opendose_recipe":2,"project":{}}'), /newer version of OpenDose/);
  assert.equal(parseRecipe('{"opendose_recipe":1,"journal":{"journal":1},"project":{}}').journal, null);
  // a recipe from before the theme was recorded, or with a theme it does not know
  assert.equal(parseRecipe('{"opendose_recipe":1,"journal":null,"project":{}}').theme, null);
  assert.equal(parseRecipe('{"opendose_recipe":1,"theme":"sepia","project":{}}').theme, null);
});

test("reopening: the theme the colours came from is restored, and only then", () => {
  // print colours off: the file has the theme's colours, so its theme comes back
  assert.equal(themeToRestore("dark", "light", false), "dark");
  assert.equal(themeToRestore("light", "dark", false), "light");
  // print colours on: a dark theme exports in light colours, as the light theme does
  assert.equal(themeToRestore("dark", "light", true), null);
  assert.equal(themeToRestore("light", "dark", true), null);
  // the same theme, or a recipe that does not say
  assert.equal(themeToRestore("dark", "dark", false), null);
  assert.equal(themeToRestore(null, "light", false), null);
});
