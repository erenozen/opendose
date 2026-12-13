// P-117: RDML qPCR runs. The rdml.org example run (RDML 1.1, 1.2 and
// 1.3) and a schema-valid two-plate fixture are read and compared with
// rdmlpython 1.7.2, the RDML consortium's own parser: its text export of
// each run (<name>.export.tsv) and the qPCR rows those reactions should
// become (<name>.table.tsv). Both made by
// web/e2e-fixtures/rdml/reference.py. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import {
  isRdmlFile, rdmlCqRows, rdmlMatrix, RdmlError, readRdml, wellLabel, type RdmlFile,
} from "../recipes/rdml.ts";
import { detectRecipe } from "../recipes/presets.ts";
import { parseSource } from "../recipes/presets.ts";
import { findCqHeader } from "../../sheets/assays/qpcr/headers.ts";
import {
  DEFAULT_QPCR_OPTIONS, readQpcr, tableFromRdml, tableFromStaging,
} from "../../sheets/assays/qpcr/model.ts";
import { parseXml } from "./xmlLite.ts";

const FIX = new URL("../../../e2e-fixtures/rdml/", import.meta.url);
const bytes = (name: string) => new Uint8Array(readFileSync(new URL(name, FIX)));
const tsv = (name: string) => readFileSync(new URL(name, FIX), "utf8").replace(/\n$/, "").split("\n")
  .map((l) => l.split("\t"));
const read = (name: string) => readRdml(bytes(`${name}.rdml`), parseXml);
const FILES = ["example_1_1", "example_1_2", "example_1_3", "assay_1_3"];

test("every reaction equals rdmlpython's export of the run (1.1, 1.2, 1.3)", () => {
  for (const name of FILES) {
    const f = read(name);
    const [head, ...rows] = tsv(`${name}.export.tsv`);
    assert.deepEqual(head, ["Experiment", "Run", "Well", "Sample", "Sample Type", "Target", "Target Type",
      "Dye", "Cq", "Excluded", "Quantity"]);
    assert.equal(f.reactions.length, rows.length, name);
    f.reactions.forEach((r, i) => {
      const [, run, well, sample, type, target, , , cq, excl, qty] = rows[i];
      assert.deepEqual(
        [r.run, r.well, r.sample, r.sampleType, r.target, r.cq, r.excluded, r.quantity ? `${r.quantity.value} ${r.quantity.unit}` : ""],
        [run, well, sample, type, target, cq, excl, qty], `${name} row ${i + 1}`);
    });
  }
});

test("the qPCR rows equal the reference rules applied to rdmlpython's reading", () => {
  for (const name of FILES) {
    const t = rdmlCqRows(read(name));
    const [head, ...rows] = tsv(`${name}.table.tsv`);
    assert.deepEqual(t.headers, head);
    assert.deepEqual(t.rows, rows, name);
  }
});

test("example run: 90 reactions, 9 excluded, 81 rows; versions 1.1 to 1.3 read alike", () => {
  const f = read("example_1_3");
  assert.equal(f.version, "1.3");
  assert.equal(f.reactions.length, 90);
  const t = rdmlCqRows(f);
  assert.equal(t.rows.length, 81);
  assert.deepEqual(t.notes, [
    "RDML 1.3, 1 run: 81 reactions read.",
    "9 reactions marked excluded in the file are left out.",
  ]);
  for (const v of ["example_1_1", "example_1_2"]) assert.deepEqual(rdmlCqRows(read(v)).rows, t.rows, v);
});

test("acceptance: the Cq table equals the table made from the same run's text export", () => {
  // rdmlpython's text export (Well, Sample, Sample Type, Target, Target
  // Type, Dye, Cq) pasted into the qPCR wizard: findCqHeader, then
  // tableFromStaging, as CqImport reads any Cq export. Reactions the
  // RDML file marks excluded are taken out of the text first, since a
  // text export cannot carry the flag.
  for (const name of ["example_1_1", "example_1_2", "example_1_3"]) {
    const [, ...rows] = tsv(`${name}.export.tsv`);
    const text = ["Well\tSample\tSample Type\tTarget\tTarget Type\tDye\tCq",
      ...rows.filter((r) => !r[9]).map((r) => r.slice(2, 9).join("\t"))].join("\n");
    const m = parseSource(text);
    const h = findCqHeader(m)!;
    assert.ok(h.complete);
    const fromText = tableFromStaging(h.headers, m.slice(h.row + 1), true);
    const fromRdml = tableFromRdml(rdmlCqRows(read(name)), true);
    assert.deepEqual(fromRdml, fromText, name);
    const d = readQpcr(fromRdml, DEFAULT_QPCR_OPTIONS);
    assert.equal(d.problem, null);
    assert.deepEqual(d.targets, ["Exon 1", "Exon 2", "Exon 3", "ZNF80", "GPR15"]);
    // NTC wells are checked as controls, not quantified: 10 in the run,
    // the two ZNF80 NTC wells (D11, D12) marked excluded
    assert.equal(d.controls, 8);
  }
});

test("two plates: controls, standards per target, groups and wells", () => {
  const f = read("assay_1_3");
  assert.deepEqual(f.runs, ["Plate 1", "Plate 2"]);
  const t = rdmlCqRows(f);
  assert.deepEqual(t.notes, [
    "RDML 1.3, 2 runs (“Plate 1”, “Plate 2”; Cq values as stored, no inter-run calibration): 26 reactions read.",
    "1 reaction marked excluded in the file is left out (“pipetting error”).",
    "Not quantified, left out: 1 well of positive control samples, 1 well of no target present samples.",
    "2 Cqs of −1 (not available) read as Undetermined.",
  ]);
  const table = tableFromRdml(t, true);
  assert.deepEqual(table.datasets.map((d) => d.name), ["Sample", "Group", "Target", "Cq", "Well", "Pair", "Quantity"]);
  const d = readQpcr(table, DEFAULT_QPCR_OPTIONS);
  assert.deepEqual(d.groups, ["Control", "LPS", "KO"]);
  assert.equal(d.controls, 3);
  assert.deepEqual(d.curves.GAPDH.map((p) => p.quantity), [1, 0.1, 0.01]);
  assert.deepEqual(d.curves.IL6.map((p) => p.quantity), [100000, 10000, 1000]);
  assert.deepEqual(d.curves.IL6.map((p) => p.cq), ["19.92", "23.30", "26.71"]);
  // a multiplex well gives one row per target; plate 2 is a 384-well plate
  assert.deepEqual(t.rows.filter((r) => r[0] === "B5 (Plate 1)").map((r) => r[3]), ["GAPDH", "IL6"]);
  assert.equal(t.rows[t.rows.length - 1][0], "P24 (Plate 2)");
});

test("the qPCR recipe recognises the file's rows", () => {
  for (const name of ["example_1_3", "assay_1_3"]) {
    const m = rdmlMatrix(read(name));
    assert.equal(detectRecipe(m).id, "qpcr", name);
    const staged = detectRecipe(m).stage(m);
    assert.equal(staged.staging.rows.length, m.length - 1);
  }
  assert.deepEqual(rdmlMatrix(read("example_1_3"))[0], ["Well", "Sample", "Group", "Target", "Cq"]);
  assert.deepEqual(rdmlMatrix(read("assay_1_3"))[0], ["Well", "Sample", "Group", "Target", "Cq", "Quantity"]);
});

test("well labels follow pcrFormat: plates, rotors, past row Z", () => {
  assert.equal(wellLabel(1, 8, 12), "A1");
  assert.equal(wellLabel(12, 8, 12), "A12");
  assert.equal(wellLabel(13, 8, 12), "B1");
  assert.equal(wellLabel(96, 8, 12), "H12");
  assert.equal(wellLabel(384, 16, 24), "P24");
  assert.equal(wellLabel(5, 72, 1), "5");
  assert.equal(wellLabel(7, -1, 1), "7");
  assert.equal(wellLabel(1, 1, 1), "1");
  assert.equal(wellLabel(25 * 48 + 1, 32, 48), "Z1");
  assert.equal(wellLabel(26 * 48 + 1, 32, 48), "AA1");
});

// ------------------------------------------------------------ small files

const xml = (body: string, version = "1.3", head = "") => `<?xml version="1.0" encoding="UTF-8"?>
<rdml xmlns="http://www.rdml.org" version="${version}">${head}
 <sample id="S 1"><type>unkn</type></sample>
 <target id="G"><type>toi</type><dyeId id="D"/></target>
 <experiment id="E"><run id="R">
  <pcrFormat><rows>8</rows><columns>12</columns><rowLabel>ABC</rowLabel><columnLabel>123</columnLabel></pcrFormat>
  ${body}
 </run></experiment>
</rdml>`;
const zipped = (s: string, name = "rdml_data.xml") => zipSync({ [name]: strToU8(s) });
const react = (inner = "<cq>20.5</cq>", id = "1", sample = "S 1", tar = "G") =>
  `<react id="${id}"><sample id="${sample}"/><data><tar id="${tar}"/>${inner}</data></react>`;
const readXml = (s: string): RdmlFile => readRdml(zipped(s), parseXml);
const refuses = (s: string | Uint8Array, re: RegExp) => assert.throws(
  () => readRdml(typeof s === "string" ? zipped(s) : s, parseXml),
  (e: unknown) => e instanceof RdmlError && re.test(e.message));

test("an uncompressed rdml_data.xml reads as the zipped one", () => {
  const s = xml(react());
  assert.deepEqual(readRdml(strToU8(s), parseXml), readXml(s));
  assert.equal(readXml(s).reactions[0].cq, "20.5");
});

test("versions outside 1.1 to 1.3 are refused with the version and the next step", () => {
  refuses(xml(react(), "1.0"), /^it is RDML 1\.0, and OpenDose reads RDML 1\.1, 1\.2 and 1\.3\. RDML-Tools/);
  refuses(xml(react(), "1.4"), /RDML 1\.4/);
  refuses(xml(react(), ""), /RDML of no stated version/);
  assert.equal(readXml(xml(react(), "1.1")).version, "1.1");
  assert.equal(readXml(xml(react(), "1.2")).version, "1.2");
});

test("what the schema requires is checked; what is not understood is refused", () => {
  refuses("<notrdml/>", /not RDML/);
  refuses("<rdml version=\"1.3\"><sample id=\"a\">", /not well formed/);
  refuses(zipped(xml(react()), "data.xml"), /no rdml_data\.xml/);
  refuses(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]), /could not be unpacked/);
  refuses(xml(react("<cq>20</cq>", "1", "Nobody")), /names the sample “Nobody”, which the file does not declare/);
  refuses(xml(react("<cq>20</cq>", "1", "S 1", "Other")), /names the target “Other”, which the file does not declare/);
  refuses(xml(react("<cq>20</cq>", "A1")), /id “A1” is not a position number/);
  refuses(xml(react(), "1.3").replace(/<pcrFormat>.*<\/pcrFormat>/, ""), /has no plate format/);
  refuses(xml(react("<adp><cyc>1</cyc><fluor>3</fluor></adp>")), /no Cq values\. Determine the Cq/);
  refuses(xml(""), /no reactions with data/);
  refuses(xml("<react id=\"1\"><sample id=\"S 1\"/><partitions><volume>0.8</volume></partitions></react>"),
    /digital PCR partitions only/);
  refuses(xml(react()).replace("<type>unkn</type>", "<type>weird</type>"), /unknown type “weird”/);
});

test("Cq -1, a missing Cq, excl false and an excl reason", () => {
  const f = readXml(xml([
    react("<cq>-1</cq>", "1"), react("", "2"), react("<cq>21</cq><excl>false</excl>", "3"),
    react("<cq>22</cq><excl>bubble;edge</excl>", "4"),
  ].join("")));
  const t = rdmlCqRows(f);
  assert.deepEqual(t.rows.map((r) => [r[0], r[4]]), [["A1", "Undetermined"], ["A2", ""], ["A3", "21"]]);
  assert.deepEqual(t.notes.slice(1), [
    "1 reaction marked excluded in the file is left out (“bubble;edge”).",
    "1 Cq of −1 (not available) read as Undetermined.",
    "1 reaction without a Cq kept blank.",
  ]);
});

test("group from an annotation, a standard without a quantity is left out, a dilution is inverted", () => {
  const head = `
 <sample id="T 1"><annotation><property>Condition</property><value>Drug</value></annotation><type>unkn</type></sample>
 <sample id="Std A"><type>std</type></sample>
 <sample id="Std B"><type>std</type><quantity><value>4</value><unit>dil</unit></quantity></sample>`;
  const t = rdmlCqRows(readXml(xml([react("<cq>20</cq>", "1", "T 1"), react("<cq>21</cq>", "2", "Std A"),
    react("<cq>22</cq>", "3", "Std B")].join(""), "1.2", head)));
  assert.deepEqual(t.rows, [["A1", "T 1", "Drug", "G", "20", ""], ["A3", "Std B", "", "G", "22", "0.25"]]);
  assert.match(t.notes.join(" "), /1 well of standard \(no quantity given\) samples/);
});

test("two experiments with the same run id are told apart", () => {
  const run = (exp: string) => `<experiment id="${exp}"><run id="Run 1"><pcrFormat><rows>8</rows><columns>12</columns>`
    + `<rowLabel>ABC</rowLabel><columnLabel>123</columnLabel></pcrFormat>${react()}</run></experiment>`;
  const s = `<rdml version="1.3"><sample id="S 1"/><target id="G"><type>toi</type></target>${run("Day 1")}${run("Day 2")}</rdml>`;
  const f = readXml(s);
  assert.deepEqual(f.runs, ["Day 1 Run 1", "Day 2 Run 1"]);
  assert.deepEqual(rdmlCqRows(f).rows.map((r) => r[0]), ["A1 (Day 1 Run 1)", "A1 (Day 2 Run 1)"]);
});

test("isRdmlFile: by extension, or an .xml whose root is rdml", () => {
  assert.ok(isRdmlFile("run.rdml", new Uint8Array()));
  assert.ok(isRdmlFile("RUN.RDM", new Uint8Array()));
  assert.ok(isRdmlFile("run.xml", strToU8("<?xml version=\"1.0\"?>\n<rdml version=\"1.3\">")));
  assert.ok(isRdmlFile("run.xml", strToU8("<rdml:rdml xmlns:rdml=\"http://www.rdml.org\">")));
  assert.ok(!isRdmlFile("other.xml", strToU8("<plate/>")));
  assert.ok(!isRdmlFile("run.csv", strToU8("<rdml>")));
});
