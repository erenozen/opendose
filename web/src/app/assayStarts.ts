// "What did you run?": the assays people name at the bench (SRB, MTT, BCA,
// qPCR ...), each opening the table, analysis and graph that fit it. A
// name is only a way in: the analyses are the ones Analyze offers, set up
// as that assay is usually read. Example numbers are synthetic unless the
// module's own sample says otherwise.
//
// Protein assays: BSA standards at the usual 25 to 2,000 µg/mL (BCA) and
// 125 to 1,500 µg/mL (Bradford) plus a blank, read through a quadratic,
// samples diluted 1:5. Made with numpy seed 20261222 (1.2% noise) and
// read back by the engine within 1% (BCA) and 5% (Bradford) of the true
// concentrations; every standard level passes.
import type { IdFactory } from "../project/ids";
import { findSheet, makeProject, updateResultsOptions } from "../project/ops";
import { hasAnyValue, normalizeTable } from "../project/table";
import type { DataTableModel, Project, ResultsSheet } from "../project/types";
import { assayById, type AssayModule } from "../sheets/assays";
import { emptyLayout, longTable } from "../sheets/assays/kit/columns";
import { REGISTRY } from "../sheets/registry";
import { addFamily } from "./factory";

interface Setup {
  /** Name of the table it opens. */
  tableName: string;
  sample: () => DataTableModel;
  empty: () => DataTableModel;
  analysis: string;
  /** Settings merged over the analysis' defaults. */
  options?: Record<string, unknown>;
  /** Settings that go with the example numbers only. */
  sampleOptions?: () => object;
}

export interface AssayStart extends Setup {
  id: string;
  /** What the button says. */
  name: string;
  /** What it opens, in one line. */
  does: string;
}

export interface AssayGroup { label: string; starts: AssayStart[] }

const DOSES_UM = ["0.001", "0.003162", "0.01", "0.03162", "0.1", "0.3162", "1", "3.162", "10"];
const VIABILITY = [
  ["98.2", "101.5", "99.1"], ["97.0", "95.8", "99.9"], ["93.4", "90.1", "92.7"],
  ["78.9", "82.3", "80.0"], ["51.2", "48.7", "50.9"], ["22.1", "25.6", "24.0"],
  ["8.9", "10.2", "7.5"], ["3.1", "4.4", "2.2"], ["1.0", "0.5", "2.1"],
];

const xy = (x: string[], rows: string[][], o: { xTitle: string; xUnit: string; yTitle: string; name: string }) =>
  normalizeTable({ type: "xy", x, xTitle: o.xTitle, xUnit: o.xUnit, yTitle: o.yTitle,
    datasets: [{ name: o.name, rows }] });

const viabilityTable = () => xy(DOSES_UM, VIABILITY,
  { xTitle: "Dose", xUnit: "µM", yTitle: "Cell viability (%)", name: "Drug A" });

const viability = (id: string, name: string): AssayStart => ({
  id, name, tableName: `${name} assay`,
  does: "Viability at each dose, the curve and its IC50. A raw plate goes in through Import plate.",
  sample: viabilityTable, empty: () => emptyLayout(viabilityTable()), analysis: "nonlin",
});

// What everyone fills in comes first, so the readings are in view beside
// the results; the optional columns follow. Columns are read by name.
const PROTEIN_COLS = ["Type", "Name", "Concentration", "Signal 1", "Signal 2", "Signal 3", "Dilution", "Group"];

/** A standard-curve table with its optional columns last. */
function readingsFirst(t: DataTableModel): DataTableModel {
  const optional = (name: string) => /^(group|dilution)$/i.test(name.trim());
  return { ...t, datasets: [...t.datasets.filter((d) => !optional(d.name)),
    ...t.datasets.filter((d) => optional(d.name))] };
}
const BCA: [string, string[]][] = [
  ["2000", ["2.008", "1.971", "1.985"]], ["1500", ["1.653", "1.667", "1.611"]],
  ["1000", ["1.215", "1.196", "1.148"]], ["750", ["0.949", "0.925", "0.964"]],
  ["500", ["0.679", "0.683", "0.684"]], ["250", ["0.394", "0.4", "0.399"]],
  ["125", ["0.251", "0.243", "0.249"]], ["25", ["0.127", "0.126", "0.125"]],
  ["0", ["0.094", "0.093", "0.095"]],
];
const BCA_SAMPLES = [["0.799", "0.818", "0.821"], ["0.723", "0.744", "0.726"], ["0.774", "0.781", "0.778"],
  ["1.089", "1.122", "1.112"], ["1.198", "1.204", "1.227"], ["1.045", "1.055", "1.05"]];
const BRADFORD: [string, string[]][] = [
  ["1500", ["1.325", "1.343", "1.355"]], ["1000", ["1.172", "1.175", "1.164"]],
  ["750", ["1.025", "1.017", "0.996"]], ["500", ["0.849", "0.859", "0.85"]],
  ["250", ["0.661", "0.647", "0.653"]], ["125", ["0.547", "0.555", "0.56"]],
  ["0", ["0.44", "0.45", "0.454"]],
];
const BRADFORD_SAMPLES = [["0.779", "0.772", "0.785"], ["0.81", "0.822", "0.82"], ["0.756", "0.766", "0.775"],
  ["0.995", "0.985", "0.987"], ["0.958", "0.951", "0.954"], ["0.996", "1.009", "1.012"]];

/** Standards, a blank and six lysates; empty, the standards' known
 *  concentrations stay and the readings are blank. */
function proteinTable(standards: [string, string[]][], samples: string[][], empty: boolean): DataTableModel {
  const read = (v: string[]) => (empty ? ["", "", ""] : v);
  const rows = [
    ...standards.map(([c, v], i) => (c === "0" ? ["Blank", "Blank", "0", ...read(v), "", ""]
      : ["Standard", `Std ${i + 1}`, c, ...read(v), "", ""])),
    ...samples.map((v, i) => ["Unknown", `Lysate ${i + 1}`, "", ...read(v),
      empty ? "1" : "5", empty ? "" : i < 3 ? "Control" : "Treated"]),
  ];
  return longTable(PROTEIN_COLS.map((name, c) => ({
    name, varType: c < 2 || name === "Group" ? "categorical" : "continuous", values: rows.map((r) => r[c]),
  })));
}

const protein = (id: string, name: string, standards: [string, string[]][], samples: string[][]): AssayStart => ({
  id, name, tableName: `${name} assay`,
  does: "Protein standards and samples: the standard curve and each sample's µg/mL, corrected for dilution.",
  sample: () => proteinTable(standards, samples, false), empty: () => proteinTable(standards, samples, true),
  analysis: "assay_stdcurve", options: { model: "quadratic", logX: false, unit: "µg/mL" },
});

/** An assay module under the name used at the bench. */
function fromModule(id: string, moduleId: string, name: string, does: string, tableName?: string): AssayStart {
  const m = assayById(moduleId) as AssayModule;
  return { id, name, does, tableName: tableName ?? m.tableName, sample: m.sampleTable, empty: m.emptyTable,
    analysis: m.mainAnalysis, sampleOptions: m.sampleOptions };
}

function elisa(): AssayStart {
  const s = fromModule("elisa", "stdcurve", "ELISA",
    "Standards and samples: the 4PL standard curve and each sample's concentration.");
  return { ...s, sample: () => readingsFirst(s.sample()), empty: () => readingsFirst(s.empty()) };
}

const michaelis = () => xy(["1", "2", "4", "8", "16", "32", "64", "128"], [
  ["5.86", "5.1", "6.44"], ["9.87", "10.77", "9.99"], ["16.02", "16", "18.26"], ["24.65", "24.41", "24.8"],
  ["33.02", "34.8", "33.37"], ["40.35", "41.69", "41.73"], ["45.1", "45.74", "45.58"], ["47.42", "47.92", "47.15"],
], { xTitle: "Substrate", xUnit: "µM", yTitle: "Initial rate", name: "Enzyme" });
const binding = () => xy(["0.5", "1.5", "5", "15", "45", "135", "400"], [
  ["87.14", "55.02", "74.35"], ["162.51", "141.94", "139"], ["410.23", "458.06", "421.51"],
  ["833.13", "811.12", "856.35"], ["1128.78", "1123.52", "1154.57"], ["1356.98", "1314.17", "1353.45"],
  ["1398.32", "1420.34", "1398.96"],
], { xTitle: "Ligand", xUnit: "nM", yTitle: "Specific binding", name: "Receptor" });

const twoGroups = () => normalizeTable({ type: "column", datasets: [
  { name: "Control", rows: [["23.1"], ["25.4"], ["21.8"], ["24.9"], ["22.6"], ["26.0"]] },
  { name: "Treated", rows: [["28.4"], ["30.2"], ["27.1"], ["31.5"], ["29.0"], ["28.8"]] },
] });
const sampleOf = (t: "column" | "contingency" | "survival") => () => REGISTRY[t].sampleTable!();

export const ASSAY_GROUPS: AssayGroup[] = [
  { label: "Cell viability", starts: [
    viability("srb", "SRB"), viability("mtt", "MTT"), viability("mts", "MTS"), viability("cck8", "CCK-8"),
    viability("resazurin", "Resazurin (alamarBlue)"), viability("ctg", "CellTiter-Glo"),
    viability("crystal-violet", "Crystal violet"),
    fromModule("plate", "plate", "Raw 96-well plate",
      "Raw readings and a plate map: blanks, controls, Z′ and dose-response tables."),
    fromModule("synergy", "synergy", "Drug combination",
      "A dose matrix of two drugs: synergy scores (Bliss, HSA, Loewe, ZIP)."),
  ] },
  { label: "Protein", starts: [
    protein("bca", "BCA", BCA, BCA_SAMPLES), protein("bradford", "Bradford", BRADFORD, BRADFORD_SAMPLES),
    elisa(),
    fromModule("western", "densitometry", "Western blot",
      "Band intensities and a loading control: fold change within each blot, and its test."),
  ] },
  { label: "Genes and reporters", starts: [
    fromModule("qpcr", "qpcr", "qPCR (ΔΔCq)", "Cq values and reference genes: fold changes with their CIs."),
    fromModule("luciferase", "luciferase", "Luciferase reporter", "Firefly and Renilla readings: the ratio and its fold change."),
  ] },
  { label: "Cells and microbes", starts: [
    fromModule("flow", "flow", "Flow cytometry", "Gate statistics per donor and condition, tested by donor."),
    fromModule("scratch", "wound", "Scratch (wound healing)", "Wound area over time: % closure, its rate and the time to 50%."),
    fromModule("growth", "growth", "Growth curve (OD600)", "OD600 or counts over time: the growth rate and doubling time."),
    fromModule("mic", "mic", "MIC", "Two-fold dilutions: the MIC of each strain."),
  ] },
  { label: "Enzymes and binding", starts: [
    { id: "km", name: "Enzyme kinetics (Km, Vmax)", tableName: "Enzyme kinetics",
      does: "Initial rate at each substrate concentration: the Michaelis-Menten fit with Km and Vmax.",
      sample: michaelis, empty: () => emptyLayout(michaelis()), analysis: "nonlin", options: { model: "michaelis_menten" } },
    { id: "kd", name: "Binding (Kd)", tableName: "Saturation binding",
      does: "Specific binding at each ligand concentration: Kd and Bmax.",
      sample: binding, empty: () => emptyLayout(binding()), analysis: "nonlin", options: { model: "saturation_binding" } },
  ] },
  { label: "Animals", starts: [
    { id: "survival", name: "Survival (Kaplan-Meier)", tableName: "Survival study",
      does: "Time and event for each animal: survival curves and the log-rank test.",
      sample: sampleOf("survival"), empty: () => REGISTRY.survival.defaultTable(), analysis: "survival" },
    fromModule("tumour", "tumour", "Tumour growth", "Tumour volumes over time, compared between groups."),
  ] },
  { label: "Compare groups", starts: [
    { id: "t-test", name: "Two groups (t test)", tableName: "Two groups",
      does: "One column per group: the difference, its CI and an unpaired t test.",
      sample: twoGroups, empty: () => emptyLayout(twoGroups()), analysis: "column",
      options: { analysis: "ttest", ttestKind: "unpaired" } },
    { id: "anova", name: "Three or more groups (ANOVA)", tableName: "Groups",
      does: "One column per group: one-way ANOVA with Tukey's comparisons.",
      sample: sampleOf("column"), empty: () => emptyLayout(sampleOf("column")()), analysis: "column",
      options: { analysis: "anova", anovaKind: "parametric", comparisons: "tukey" } },
    { id: "counts", name: "Counts, yes or no", tableName: "Counts",
      does: "How many did and did not in each group: Fisher's exact or chi-square test.",
      sample: sampleOf("contingency"), empty: () => REGISTRY.contingency.defaultTable(), analysis: "contingency" },
  ] },
];

/** The project with the assay's table, analysis and graph: added as a new
 *  family, or alone when `replace` (the example, or an untouched assay
 *  example, gives way). */
export function startAssay(p: Project, s: AssayStart, sample: boolean, replace: boolean,
  ids: IdFactory): { project: Project; dataId: string } {
  const base = replace ? makeProject(p.prefs, [], "Untitled project") : p;
  const made = addFamily(base, sample ? s.sample() : s.empty(), s.tableName, ids, { analysis: s.analysis });
  const results = made.project.sheets.find((x): x is ResultsSheet =>
    x.kind === "results" && x.parentId === made.dataId && x.analysis === s.analysis);
  const extra = { ...s.options, ...(sample ? s.sampleOptions?.() : undefined) };
  const project = results && Object.keys(extra).length
    ? updateResultsOptions(made.project, results.id, (o) => ({ ...(o as object), ...extra })) : made.project;
  return { project, dataId: made.dataId };
}

// The assay example on screen, until its table is edited: the panel stays
// for another pick, which then replaces it.
let shown: { dataId: string; start: AssayStart; table: DataTableModel } | null = null;

// Tables opened empty from the panel, as they were opened: some hold the
// standards' known concentrations and names already.
const blanks = new WeakSet<DataTableModel>();

/** `sample`: opened with example numbers (else empty). */
export function rememberStart(p: Project, dataId: string, start: AssayStart, sample: boolean): void {
  const d = findSheet(p, dataId);
  if (d?.kind !== "data") return;
  shown = sample ? { dataId, start, table: d.table } : null;
  if (!sample) blanks.add(d.table);
}

/** Nothing typed yet: a result is not due, so none has failed. */
export function awaitingNumbers(t: DataTableModel): boolean {
  return blanks.has(t) || !hasAnyValue(t);
}

/** The assay whose untouched example is the project's only data table. */
export function shownExample(p: Project): AssayStart | null {
  if (!shown) return null;
  const own = p.sheets.filter((s) => s.kind === "data" && !s.derived);
  const d = own.length === 1 ? own[0] : undefined;
  return d?.kind === "data" && d.id === shown.dataId && d.table === shown.table ? shown.start : null;
}
