// P-116: one plate map per plate. A file saved before the change opens
// unchanged; identical maps reproduce the one-map run; two plates with
// swapped compound positions give, plate by plate, the run of each plate
// alone. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textOf } from "../../../../lib/fileText.ts";
import { sequentialIds } from "../../../../project/ids.ts";
import { makeDataSheet, makeProject, makeResultsSheet } from "../../../../project/ops.ts";
import { parseProjectFile, serializeProject } from "../../../../project/persist.ts";
import { DEFAULT_PREFS, projectPrefs } from "../../../../project/prefs.ts";
import type { ResultsSheet } from "../../../../project/types.ts";
import { pzfxSelection } from "../../../../share/pzfx.ts";
import { parseSource } from "../../../../share/recipes/presets.ts";
import {
  assignRole, assignSeries, DEFAULT_PLATE_OPTIONS, findPlates, mapFor, mapsProblem, normalizePlateOptions,
  ownMapPlates, platePayloads, plateTable, rowsLayout, runPlateQc, type PlateMap, type PlateOptions,
} from "../model.ts";
import { projectTemplates } from "../templates.ts";

const FIX = new URL("../../../../../e2e-fixtures/plate-exports/", import.meta.url);
const prefs = projectPrefs(DEFAULT_PREFS);

/** Controls in columns 1, 2, 12; compound `top` in rows A–D, `bottom` in
 *  rows E–H, nine 1:3 concentrations from 10 in columns 3–11. */
function design(top: string, bottom: string): PlateMap {
  let m: PlateMap = {};
  m = assignRole(m, { r0: 0, r1: 7, c0: 0, c1: 0 }, "blank");
  m = assignRole(m, { r0: 0, r1: 7, c0: 1, c1: 1 }, "negative");
  m = assignRole(m, { r0: 0, r1: 7, c0: 11, c1: 11 }, "positive");
  m = assignSeries(m, { r0: 0, r1: 3, c0: 2, c1: 10 },
    { compound: top, mode: "dilution", top: 10, factor: 3, list: [], direction: "right" });
  m = assignSeries(m, { r0: 4, r1: 7, c0: 2, c1: 10 },
    { compound: bottom, mode: "dilution", top: 10, factor: 3, list: [], direction: "right" });
  return m;
}

test("a project saved before per-plate maps opens unchanged: one map serves both plates", () => {
  const text = readFileSync(new URL("plate-qc-before-p116.opendose.json", FIX), "utf8");
  const p = parseProjectFile(text, { prefs, ids: sequentialIds() });
  const r = p.sheets.find((s) => s.kind === "results") as ResultsSheet;
  const o = normalizePlateOptions(r.options);
  assert.equal(o.plateMaps, undefined);
  assert.deepEqual(o, { ...DEFAULT_PLATE_OPTIONS, wells: rowsLayout(), outputMode: "per_plate" });
  const raw = JSON.parse(text).sheets.find((s: { kind: string }) => s.kind === "results").options;
  assert.deepEqual(Object.keys(raw).sort(), Object.keys(o).sort());
  const t = (p.sheets.find((s) => s.kind === "data") as { table: Parameters<typeof platePayloads>[0] }).table;
  const sent = platePayloads(t, o) as { data: { plate_map: unknown } }[];
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].data.plate_map, sent[0].data.plate_map);
});

test("identical maps on every plate reproduce the one-map run exactly", () => {
  const plates = findPlates([parseSource(textOf(new Uint8Array(readFileSync(new URL("two-plates-swapped.txt", FIX)))))]).plates;
  const t = plateTable(plates, 96);
  const one: PlateOptions = { ...DEFAULT_PLATE_OPTIONS, wells: design("Drug A", "Drug B") };
  const same: PlateOptions = { ...one, plateMaps: { 2: design("Drug A", "Drug B") } };
  assert.deepEqual(platePayloads(t, same), platePayloads(t, one));
});

test("two plates with swapped compound positions: each plate's payload is that plate run alone", () => {
  const found = findPlates([parseSource(textOf(new Uint8Array(readFileSync(new URL("two-plates-swapped.txt", FIX)))))]);
  assert.equal(found.plates.length, 2);
  const t = plateTable(found.plates, 96);
  const o: PlateOptions = { ...DEFAULT_PLATE_OPTIONS, wells: design("Drug A", "Drug B"),
    plateMaps: { 2: design("Drug B", "Drug A") } };
  const both = platePayloads(t, o);
  const alone1 = platePayloads(plateTable([found.plates[0]], 96), { ...o, plateMaps: undefined });
  const alone2 = platePayloads(plateTable([found.plates[1]], 96),
    { ...o, wells: design("Drug B", "Drug A"), plateMaps: undefined });
  assert.deepEqual(both, [...alone1, ...alone2]);
  // the engine is called once per plate with that plate's payload
  const seen: unknown[] = [];
  runPlateQc((p) => { seen.push(p); return { ok: true }; }, t, o);
  assert.deepEqual(seen, both);
});

test("per-plate maps from a file: keys 2 … only, wells checked, problems named by plate", () => {
  const o = normalizePlateOptions({ wells: { A1: { role: "negative" } }, plateMaps: {
    1: { A1: { role: "blank" } }, 0: {}, x: {}, 1000: {}, 2: { a2: { role: "sample", compound: "X", conc: 1 }, Z9: { role: "blank" } },
    3: { B1: { role: "nonsense" } } } });
  assert.deepEqual(o.plateMaps, { 2: { A2: { role: "sample", compound: "X", conc: 1 } }, 3: {} });
  assert.deepEqual(mapFor(o, 0), { A1: { role: "negative" } });
  assert.deepEqual(mapFor(o, 1), { A2: { role: "sample", compound: "X", conc: 1 } });
  assert.deepEqual(mapFor(o, 3), { A1: { role: "negative" } });         // plate 4: plate 1's map
  assert.deepEqual(ownMapPlates(o, 2), [2]);
  assert.equal(mapsProblem(o, 1), "Mark at least one compound concentration series.");
  assert.equal(mapsProblem(o, 2), "Plate 1: Mark at least one compound concentration series.");
  const ok = { ...o, wells: design("A", "B"), plateMaps: { 2: design("B", "A"), 3: {} } };
  assert.equal(mapsProblem(ok, 2), null);
  assert.equal(mapsProblem(ok, 3), "Plate 3: Mark at least one compound concentration series.");
  assert.equal(normalizePlateOptions({ plateMaps: [] }).plateMaps, undefined);
  assert.equal(normalizePlateOptions({ plateMaps: { 1: {} } }).plateMaps, undefined);
});

test("per-plate maps survive save and load; the project offers each plate's map as a layout", () => {
  const options = { ...DEFAULT_PLATE_OPTIONS, wells: design("A", "B"), plateMaps: { 2: design("B", "A") } };
  const p = makeProject(prefs, [makeDataSheet("d1", "Plates", plateTable([], 96)),
    makeResultsSheet("r1", "d1", "assay_plate", options, "Plate QC of Plates")]);
  const q = parseProjectFile(serializeProject(p, new Map()), { prefs, ids: sequentialIds() });
  const back = normalizePlateOptions((q.sheets[1] as ResultsSheet).options);
  assert.deepEqual(back, options);
  const names = projectTemplates(q).map((x) => x.name);
  assert.deepEqual(names, ["Plate QC of Plates, plate 1 (in this project)", "Plate QC of Plates, plate 2 (in this project)"]);
});

test("per-plate maps leave the .pzfx export as it was: the same tables, values and notes", () => {
  const found = findPlates([parseSource(textOf(new Uint8Array(readFileSync(new URL("two-plates-swapped.txt", FIX)))))]);
  const t = plateTable(found.plates, 96);
  const one = { ...DEFAULT_PLATE_OPTIONS, wells: design("Drug A", "Drug B") };
  const project = (options: PlateOptions) => makeProject(prefs, [makeDataSheet("d1", "Plates", t),
    makeResultsSheet("r1", "d1", "assay_plate", options, "Plate QC of Plates")]);
  const before = pzfxSelection(project(one));
  const withMaps = project({ ...one, plateMaps: { 2: design("Drug B", "Drug A") } });
  assert.deepEqual(pzfxSelection(withMaps), before);
  const back = parseProjectFile(serializeProject(withMaps, new Map()), { prefs, ids: sequentialIds() });
  assert.deepEqual(pzfxSelection(back), before);
});
