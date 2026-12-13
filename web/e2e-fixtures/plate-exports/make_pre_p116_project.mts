// Writes plate-qc-before-p116.opendose.json: a project as OpenDose saved it
// before per-plate maps existed (P-116), made with the serializer of that
// commit (project/persist.ts serializeProject): a two-plate table (the
// example plate twice) and a plate QC sheet whose one map serves both
// plates. Kept as written; the unit suite loads it to show that a file from
// before the change opens unchanged. Run once from web/:
//   node e2e-fixtures/plate-exports/make_pre_p116_project.mts
import { writeFileSync } from "node:fs";
import { makeDataSheet, makeProject, makeResultsSheet } from "../../src/project/ops.ts";
import { serializeProject } from "../../src/project/persist.ts";
import { DEFAULT_PREFS, projectPrefs } from "../../src/project/prefs.ts";
import { DEFAULT_PLATE_OPTIONS, platesOf, plateTable, rowsLayout } from "../../src/sheets/assays/plate/model.ts";
import { plateSample } from "../../src/sheets/assays/plate/sample.ts";

const one = platesOf(plateSample(), 96)[0];
const table = plateTable([one, one], 96);
const options = { ...DEFAULT_PLATE_OPTIONS, wells: rowsLayout(), outputMode: "per_plate" };
const p = makeProject(projectPrefs(DEFAULT_PREFS), [
  makeDataSheet("d1", "Two plates", table),
  makeResultsSheet("r1", "d1", "assay_plate", options, "Plate QC of Two plates"),
], "Before P-116");
writeFileSync(new URL("./plate-qc-before-p116.opendose.json", import.meta.url), serializeProject(p, new Map()));
