// P-125: the randomised plate layout of Plan an experiment (engine output
// web/e2e-fixtures/plate-layout/layout-4x6x2.json, written by
// engine/tests/reference/plate_layout_fixture.py), the alignment check of
// the plate map editor, and the batch-confounding chip. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  balanceLine, codes, designMethod, layoutMaps, plannedGroups, plateCsv, plateOptions, withLayout,
  DEFAULT_PLATE_FORM, type PlateLayoutResult,
} from "../plateLayout.ts";
import { alignedKinds, alignment, alignmentNote } from "../../sheets/assays/plate/alignment.ts";
import { readLayout } from "../../sheets/assays/plate/layoutText.ts";
import { confounding, confoundingChip, findConfounding } from "../confounding.ts";
import { emptyDesign, randomisationOutcome, randomisationSentence } from "../../project/studyDesign.ts";
import { longTable } from "../../sheets/assays/kit/columns.ts";
import { normalizeTable } from "../../project/table.ts";

const R: PlateLayoutResult = JSON.parse(readFileSync(
  new URL("../../../e2e-fixtures/plate-layout/layout-4x6x2.json", import.meta.url), "utf8"));

test("engine layout: 4 groups x 6 replicates on 2 plates is balanced per plate", () => {
  assert.deepEqual(R.counts, { WT: [3, 3], KO: [3, 3], Het: [3, 3], Rescue: [3, 3] });
  for (const p of R.layout) {
    for (const g of R.groups) assert.equal(p.wells.filter((w) => w.group === g).length, 3);
    assert.equal(p.wells.filter((w) => w.role === "control").length, 4);
  }
  assert.equal(balanceLine(R), "Each plate holds 3 wells of each group and 4 vehicle wells.");
});

test("plate maps, layout files read back by the plate map editor, no kind aligned", () => {
  const maps = layoutMaps(R);
  assert.equal(maps.length, 2);
  for (let k = 0; k < 2; k++) {
    assert.equal(Object.keys(maps[k]).length, 16);
    assert.deepEqual(alignedKinds(maps[k], 96), [], `plate ${k + 1}`);
    const back = readLayout(plateCsv(R, k));
    assert.equal(back.kind, "list");
    assert.deepEqual(back.wells, maps[k]);
  }
  assert.deepEqual(Object.values(maps[0]).filter((w) => w.role === "negative").length, 4);
  assert.equal(codes(R).get("Rescue"), "4");
  assert.equal(codes(R).get("Vehicle"), "V");
});

test("the method and seed go into the study design (ARRIVE item 4 met)", () => {
  const d = withLayout(emptyDesign(), R);
  assert.equal(d.randomised, "yes");
  assert.equal(d.seed, "20261213");
  assert.equal(designMethod(R), "randomised plate layout (OpenDose): randomised complete blocks, one block per "
    + "plate (2 plates of 96 wells), wells randomised within each plate and redrawn when a group lay in one row, "
    + "column or the edge (restricted randomisation), 4 vehicle wells per plate in stratified positions");
  assert.match(randomisationSentence(d)!, /^Experimental units were allocated to groups at random \(randomised plate layout .*; seed 20261213\)\.$/);
  assert.equal(randomisationOutcome(d).met, true);
});

test("unequal plate counts are listed per group", () => {
  const r: PlateLayoutResult = { ...R, plates: 2, counts: { A: [3, 2], B: [2, 3] }, groups: ["A", "B"], controls: 0 };
  assert.equal(balanceLine(r), "Wells per plate: A 3 + 2; B 2 + 3. No group differs by more than one well between plates.");
});

test("plate options: what to fix, and two-factor cells", () => {
  const f = DEFAULT_PLATE_FORM;
  assert.deepEqual(plateOptions(f, ["A"], 6), { error: "Name at least two groups above." });
  assert.deepEqual(plateOptions(f, ["A", "A"], 6), { error: "Group names must differ." });
  assert.deepEqual(plateOptions(f, ["A", "B"], null), { error: "Enter the independent units per group above." });
  assert.deepEqual(plateOptions({ ...f, plates: "0" }, ["A", "B"], 6), { error: "Enter the number of plates (1 or more)." });
  assert.deepEqual(plateOptions({ ...f, controls: "x" }, ["A", "B"], 6), { error: "Enter the vehicle wells per plate (0 or more)." });
  assert.deepEqual(plateOptions({ ...f, seed: "1.5" }, ["A", "B"], 6),
    { error: "The seed must be a whole number (or blank for a new one)." });
  assert.match((plateOptions(f, ["Vehicle", "Drug"], 6) as { error: string }).error, /A group is called Vehicle/);
  assert.deepEqual(plateOptions({ ...f, seed: "7" }, ["A", "B"], 6), { options: {
    method: "plate", groups: ["A", "B"], replicates: 6, plates: 2, format: 96, controls: 4,
    control_name: "Vehicle", avoid_edges: false, seed: 7 } });
  assert.deepEqual(plannedGroups("WT, KO", null), ["WT", "KO"]);
  assert.deepEqual(plannedGroups("WT, KO", "Vehicle, Drug"), ["Vehicle WT", "Vehicle KO", "Drug WT", "Drug KO"]);
});

// ------------------------------------------------------------ alignment

test("alignment: one row, one column, the edge; single wells never", () => {
  assert.equal(alignment([[0, 3], [0, 7]], 8, 12), "row");
  assert.equal(alignment([[2, 0], [5, 0]], 8, 12), "column");
  assert.equal(alignment([[0, 3], [7, 5], [4, 11]], 8, 12), "edge");
  assert.equal(alignment([[1, 1], [2, 2]], 8, 12), null);
  assert.equal(alignment([[3, 3]], 8, 12), null);
});

test("a standard dose-response map: blank, vehicle and kill columns are named", () => {
  const map: Record<string, { role: "blank" | "negative" | "positive" | "sample"; compound?: string; conc?: number }> = {};
  for (const r of "ABCDEFGH") {
    map[`${r}1`] = { role: "blank" };
    map[`${r}2`] = { role: "negative" };
    map[`${r}12`] = { role: "positive" };
    for (let c = 3; c <= 11; c++) map[`${r}${c}`] = { role: "sample", compound: "ABCD".includes(r) ? "Drug A" : "Drug B", conc: c };
  }
  const k = alignedKinds(map, 96);
  assert.deepEqual(k.map((x) => [x.label, x.where, x.place]), [
    ["Blank", "column", "column 1"], ["Vehicle", "column", "column 2"], ["Positive control", "column", "column 12"]]);
  assert.equal(alignmentNote(k), "Blank (8 wells, column 1), Vehicle (8 wells, column 2) and Positive control "
    + "(8 wells, column 12) line up with the plate: a row, column or edge effect would be read as their effect. "
    + "Spread the wells over the plate, or make a randomised layout in Plan an experiment.");
  assert.equal(alignmentNote([]), null);
  // vehicle split over the two outer columns: the edge
  const edge = { A1: { role: "negative" as const }, H12: { role: "negative" as const }, D1: { role: "negative" as const } };
  assert.deepEqual(alignedKinds(edge, 96).map((x) => x.place), ["the outer edge"]);
  assert.deepEqual(alignedKinds({ P24: { role: "negative" }, P1: { role: "negative" } }, 384).map((x) => x.place), ["row P"]);
});

// ------------------------------------------------------------ confounding

const mv = (cols: Record<string, string[]>) => longTable(Object.entries(cols).map(([name, values]) =>
  ({ name, varType: values.every((v) => v === "" || Number.isFinite(Number(v))) ? "continuous" as const : "categorical" as const, values })));

test("acceptance: every KO sample ran on day 2: a warning chip", () => {
  const t = mv({
    Genotype: ["WT", "WT", "WT", "WT", "KO", "KO", "KO", "KO"],
    Day: ["Day 1", "Day 1", "Day 1", "Day 1", "Day 2", "Day 2", "Day 2", "Day 2"],
    Expression: ["1.1", "0.9", "1.0", "1.2", "2.1", "1.9", "2.3", "2.0"],
  });
  const f = findConfounding(t)!;
  assert.equal(f.factor, "Genotype");
  assert.equal(f.batchName, "Day");
  const chip = confoundingChip(f)!;
  assert.equal(chip.state, "warn");
  assert.equal(chip.label, "WT coincides with Day 1");
  assert.equal(chip.detail, "Every WT value comes from Day 1, which holds no other level of Genotype. A difference "
    + "between days cannot be told apart from the effect of WT, and no analysis can separate them. So is KO. Run "
    + "every group on every day, randomised within it, and analyse Day as a block.");
  assert.deepEqual(chip.sources?.map((s) => s.url), ["https://doi.org/10.1038/nrg2825", "https://doi.org/10.1093/ilar/ilu045"]);
});

test("KO only on day 2 while WT ran on both days: separable, flagged as unbalanced", () => {
  const t = mv({
    Genotype: ["WT", "WT", "WT", "WT", "KO", "KO"],
    Day: ["1", "1", "2", "2", "2", "2"],
    Value: ["1", "2", "3", "4", "5", "6"],
  });
  t.datasets[1].varType = "categorical";
  const chip = confoundingChip(findConfounding(t))!;
  assert.equal(chip.state, "info");
  assert.equal(chip.label, "Genotype is unbalanced over Day");
  assert.match(chip.detail, /^KO is missing from day 1\. The groups can still be compared within the days they share/);
});

test("balanced over days: an ok chip; no batch column: no chip; ID-like or numeric columns are not factors", () => {
  const t = mv({ Group: ["A", "B", "A", "B"], Plate: ["P1", "P1", "P2", "P2"], Y: ["1", "2", "3", "4"] });
  const chip = confoundingChip(findConfounding(t))!;
  assert.equal(chip.state, "ok");
  assert.equal(chip.label, "Every level of Group ran in every plate");
  assert.equal(findConfounding(mv({ Group: ["A", "B"], Y: ["1", "2"] })), null);
  // the only other text column names each row once (an ID): not a factor
  assert.equal(findConfounding(mv({ Mouse: ["m1", "m2", "m3", "m4"], Day: ["1", "1", "2", "2"], Y: ["1", "2", "3", "4"] })), null);
  assert.equal(confoundingChip(null), null);
});

test("a grouped table with days as rows", () => {
  const t = normalizeTable({ type: "grouped", x: ["", ""], rowTitles: ["Day 1", "Day 2"], datasets: [
    { name: "WT", rows: [["1", "2"], ["", ""]] }, { name: "KO", rows: [["", ""], ["3", "4"]] }] });
  const chip = confoundingChip(findConfounding(t))!;
  assert.equal(chip.state, "warn");
  assert.equal(chip.label, "WT coincides with Day 1");
  assert.match(chip.detail, /A difference between rows cannot be told apart from the effect of WT/);
  // rows that do not name batches: nothing to say
  const t2 = normalizeTable({ ...t, rowTitles: ["Liver", "Kidney"] });
  assert.equal(findConfounding(t2), null);
});

test("confounding: hand-built tables", () => {
  assert.deepEqual(confounding([{ group: "A", batch: "1" }, { group: "B", batch: "2" }]).confounded.map((c) => c.group), ["A", "B"]);
  const partial = confounding([{ group: "A", batch: "1" }, { group: "B", batch: "1" }, { group: "A", batch: "2" }]);
  assert.deepEqual(partial.confounded, []);
  assert.deepEqual(partial.missing, [{ group: "B", batch: "2" }]);
  // one batch only, or one group only: nothing can be said
  assert.deepEqual(confounding([{ group: "A", batch: "1" }, { group: "B", batch: "1" }]).confounded, []);
  assert.deepEqual(confounding([{ group: "A", batch: "1" }, { group: "A", batch: "2" }]).confounded, []);
  // blanks are ignored
  assert.equal(confounding([{ group: "", batch: "1" }, { group: "A", batch: "" }]).groups, 0);
  // order of rows does not matter
  const rows = [{ group: "A", batch: "1" }, { group: "B", batch: "2" }, { group: "C", batch: "2" }, { group: "C", batch: "1" }];
  const sorted = (c: ReturnType<typeof confounding>) => ({ ...c,
    missing: [...c.missing].sort((a, b) => (a.group + a.batch).localeCompare(b.group + b.batch)) });
  assert.deepEqual(sorted(confounding(rows)), sorted(confounding([...rows].reverse())));
  assert.deepEqual(sorted(confounding(rows)).missing, [{ group: "A", batch: "2" }, { group: "B", batch: "1" }]);
});
