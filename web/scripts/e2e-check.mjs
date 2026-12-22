// End-to-end smoke test: boots the app in headless Chromium, waits for
// Pyodide + SciPy, checks the default fit, then exercises the plate-import
// workflow with the synthetic SRB fixture and checks both cell-line fits,
// the other built-in table types (parts of whole and nested from their
// example tables), Prism imports, grouped tables (two-way, multiple t
// tests, three-way ANOVA, grouped graphs), the multi-sheet
// project workflow (new table, rename, undo/redo, delete, save/open,
// v1 migration, restore from autosave), the multiple-variables analyses
// (regression, PCA, logistic, correlation, extract & rearrange), chains of
// analyses (Transform with X = log(X) and a user formula, Normalize of the
// result, a source edit flowing down the chain), a simulated XY table and
// a Monte Carlo run, and table editing (Import dialog with .xlsx and
// decimal-comma CSV, sort, block exclusion, Data Inspector, CSV export of
// data and results (results also as .xlsx), Mean/SD/N conversion and entry, insert series, dates
// as X), project organisation (save a template and create a table from
// it, analyze and graph like another table, make graph formats consistent,
// sheet groups and floating notes surviving save / reopen / page reload,
// go to sheet), a model from the engine's equation library and a
// user-defined equation, Welch ANOVA with Games-Howell, the chi-square
// test for trend and Deming regression, the assay modules of the second
// half (growth curve doubling time, synergy scores, AUC, clustered heat
// map, volcano from a table, tumour growth; the first half is in
// e2e-assays.mjs), the guidance (the "Which test?"
// wizard, results chips, an ambiguous-fit banner, the start screen with
// paste-and-suggest, the guided tour shown once), the reporting package
// (effect sizes, results sentence and legend, estimation plots, journal
// checklists, history, P-value style), .pzfx export and re-import, Cox
// regression, ROC comparison, Bland-Altman, quantal dose-response, the
// power and sample size tool, and the site-validation follow-ups (both
// log-rank forms and the Kaplan-Meier tables on R's aml, Fisher's exact
// test on an r x c table, expected counts and residuals, "From long
// table…" for CMH and quantal data, the quantal upper asymptote), the
// discoverability links (Help me choose…, Plan next experiment, How this is
// validated, Cox from survival, Compare fits from a fit, Prism files on the
// start screen and in the Save menu), survival data from counts per
// day with the pairwise log-rank table, the test for trend, "median not
// reached", survival at a time and RMST, the data-entry trust package
// (paste report, Notes strip with the n analysed, Convert table to…,
// Describe the experiment), exclusions with reasons (n enrolled /
// analysed in the results, legend and methods; the results with the
// excluded values included), the reproduction check when a project
// saved by another version is opened, the comparisons families
// (unadjusted P beside the adjusted one, Dunn's test against a control,
// planned Šídák pairs), residual plots and an IC50 reported as "> highest
// dose", the log-scale analysis (geometric-mean ratio from the "SD grows
// with the mean" chip) and Dunnett vs. baseline after repeated-measures
// ANOVA (with the mixed-effects model for a missing value), and the
// analysis plan (deviation chip and methods text), "Plan an experiment…"
// (pooled samples are n = 1), the interaction question (difference of
// differences with its CI on a hand-made 2 × 2) and the nested mixed
// models (nested two-way ANOVA from a long table, the grouping-column
// model on a multiple-variables table).
// Also: the "What this means" line under results (t test, survival, Cox)
// and large data (100,000 pasted rows in a virtualised grid, a WebGL graph
// and its SVG export, a t test on them, the Limits explainer).
import { chromium } from "./full-view.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { deflateSync, strFromU8, strToU8, unzipSync } from "fflate";
import { projectSchemaErrors } from "./validate-project.mjs";

// The header's File and View menus (DECISIONS 5): open one, pick an item.
const fileMenu = async (p, item) => {
  await p.locator("header").getByRole("button", { name: "File", exact: true }).click();
  await p.getByRole("menuitem", { name: item }).click();
};
const viewMenu = async (p, item) => {
  await p.locator("header").getByRole("button", { name: "View", exact: true }).click();
  await p.getByRole("menuitem", { name: item }).click();
};

const here = dirname(fileURLToPath(import.meta.url));
const XLSX = join(here, "..", "..", "engine", "tests", "fixtures",
  "synthetic_srb_plate.xlsx");

const baseUrl = process.argv[2] ?? "http://localhost:5173/";
// ?example=1 opens the example project directly (no start screen, no tour).
const url = (() => {
  const u = new URL(baseUrl);
  u.searchParams.set("example", "1");
  return u.toString();
})();
// HOST_RESOLVER="MAP example.com 1.2.3.4" points the browser straight at a
// host, so a site can be checked before local DNS has caught up.
const browser = await chromium.launch({
  args: process.env.HOST_RESOLVER
    ? [`--host-resolver-rules=${process.env.HOST_RESOLVER}`]
    : [],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
const errors = [];
const fail = [];
const expect = (label, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) fail.push(label);
};
// P-60: every project this suite saves validates against the published
// schema (docs/project-file.schema.json, ajv).
const checkSchema = (what, json) => {
  const errs = projectSchemaErrors(json);
  expect(`schema: ${what} validates against docs/project-file.schema.json`, errs.length === 0,
    errs.slice(0, 5).join(" | "));
};
// A navigator row by sheet name (the treeitem's own row, not its children).
const navRow = (name) => page
  .getByRole("treeitem", { name, exact: true }).first()
  .locator(":scope > .nav-row");
const tmp = mkdtempSync(join(tmpdir(), "opendose-e2e-"));
// The graph card's Settings panel (graph options, colours, titles, format
// dialogs); opening it twice closes it.
const graphSettings = async () => {
  await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
  return page.getByRole("dialog", { name: "Graph settings" });
};
const closeGraphSettings = () => page.keyboard.press("Escape");
// Grid toolbar commands past Import, Export, Rows and Columns live in its
// "More" menu (DECISIONS 5).
const tableCommand = async (name) => {
  await page.locator(".grid-toolbar").getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
};
// Panels load on first use (sheets/lazy.ts): wait for a control to appear.
const appears = (locator, timeout = 15000) => locator.first().waitFor({ timeout })
  .then(() => true, () => false);
// The results guidance (chips, notes, the unit question, the links, the
// plan check) sits in the Checks row of the results headline, a <details>
// (DECISIONS 3): open it before using what is inside.
const openChecks = async (p = page) => {
  const d = p.locator(".pane-answer details.checks").first();
  await d.waitFor({ state: "attached", timeout: 60000 }).catch(() => {});
  if (await d.count() && !(await d.evaluate((e) => e.open))) await d.locator("summary").click();
};
const plotLayoutOf = () => page.evaluate(() => {
  const l = document.querySelector(".plot-card .plot")?.layout ?? {};
  return {
    title: l.title?.text ?? "",
    brackets: (l.annotations ?? []).filter((a) => a.name === "bracket-label")
      .map((a) => `${a.xref}:${a.text}`),
  };
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`console: ${m.text()}`);
});

await page.goto(url, { waitUntil: "domcontentloaded" });
await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
const logRow = await page
  .locator(".results-table tbody tr", { hasText: "LogIC50" })
  .first()
  .innerText();
console.log("default fit LogIC50 row:", logRow.replace(/\s+/g, " "));

// --- plate import flow ---
await page.getByText("Import plate (SRB").click();
await page.setInputFiles('.plate-form input[type="file"]', XLSX);
await page
  .getByPlaceholder("e.g. Control, Resistant")
  .fill("Line S, Line R");
await page.getByRole("button", { name: "Import into the table" }).click();
await page.waitForFunction(
  () => document.querySelectorAll(".result-card .derived").length >= 2,
  { timeout: 60000 },
);
await page.waitForTimeout(1200);

for (const card of await page.locator(".result-card:has(.derived)").all()) {
  const name = await card.locator("h3").innerText();
  const ic50 = await card.locator(".derived").first().innerText();
  console.log(`${name.trim()}: ${ic50.replace(/\s+/g, " ")}`);
}
const methods = await page.locator(".methods-text p").first().innerText();
console.log("methods text present:", methods.length > 50);

// --- column statistics on the same table: add a second analysis ---
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Column analyses/ }).click();
await page.waitForSelector(".stat-cols", { timeout: 30000 });
const normality = await page.locator(".stat-cols").first().innerText();
console.log("column stats has Shapiro-Wilk:", normality.includes("Shapiro-Wilk"));
expect("analysis tabs show both analyses",
  await page.locator(".mode-switch [role=tab]").count() === 2);

await page.locator(".analysis-select").selectOption("anova");
await page.waitForSelector(".result-card h3:has-text('ANOVA')", { timeout: 30000 });
await page.waitForTimeout(400);
const anovaText = await page.locator(".result-card").first().innerText();
const fLine = anovaText.split("\n").find((l) => l.startsWith("F ("));
const tukeyLine = anovaText.split("\n").find((l) => l.includes(" vs. "));
console.log("ANOVA:", fLine, "| first Tukey row:", tukeyLine?.slice(0, 60));

// --- column graph types: box plot renders without errors ---
await page.locator(".graph-select").selectOption("box");
await page.waitForTimeout(600);
console.log("box plot traces:",
  await page.locator(".plot .trace.boxes, .plot .boxlayer path").count());

// --- contingency table (example sheet in the starting project) ---
await navRow("Contingency example").click();
await page.waitForSelector(".result-card h3:has-text('Contingency')", {
  timeout: 30000,
});
const fisher = await page
  .locator(".results-table tr", { hasText: "Fisher" })
  .first()
  .innerText();
console.log("contingency:", fisher.replace(/\s+/g, " "));

// --- survival table (example sheet in the starting project) ---
await navRow("Survival example").click();
await page.waitForSelector(".result-card h3:has-text('Kaplan-Meier')", {
  timeout: 30000,
});
await page.waitForTimeout(800);
const kmText = await page
  .locator(".result-card:not(.methods-text)", { hasText: "Kaplan-Meier" }).innerText();
const logrankLine = kmText.split("\n").find((l) => l.includes("Log-rank"));
console.log("survival:", logrankLine
  ? logrankLine.replace(/\t/g, " ").slice(0, 70)
  : `NO LOGRANK LINE; card was: ${kmText.replace(/\s+/g, " ").slice(0, 120)}`);

// --- parts of whole: example table from the New data table dialog ---
// Expected numbers come from the native engine on the same counts
// (Control G1/S/G2-M = 412/188/100): 412/700 = 58.86%, Wilson/Brown 95% CI
// 55.17% to 62.44%; chi-square vs. equal expected = 221.8, df 2.
const newExampleTable = async (type) => {
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.locator(`input[name="table-type"][value="${type}"]`).check();
  await dlg.getByLabel("Example data").check();
  await dlg.getByRole("button", { name: "Create table" }).click();
};
await newExampleTable("partsofwhole");
await page.waitForSelector(".result-card h3:has-text('Fraction of total')", { timeout: 30000 });
await page.waitForTimeout(600);
const g1Row = await page.locator(".fraction-table tbody tr", { hasText: "G1" }).first().innerText();
expect("fraction of total: Control G1 = 58.86%", g1Row.includes("58.86%"), g1Row.replace(/\s+/g, " "));
await page.getByLabel("Compute a confidence interval for each fraction").check();
await page.waitForFunction(
  () => document.querySelector(".fraction-table")?.textContent?.includes("55.17% to 62.44%"),
  null, { timeout: 30000 },
).then(() => expect("fraction of total: Wilson/Brown CI 55.17% to 62.44%", true),
  () => expect("fraction of total: Wilson/Brown CI 55.17% to 62.44%", false));
expect("pie chart draws three slices",
  await page.locator(".plot .slice").count() === 3);
{
  const pop = await graphSettings();
  expect("pie: graph options live in the Settings panel",
    await appears(pop.getByRole("group", { name: "Graph options" }).getByLabel("Slice labels"))
    && await page.locator(".graph-opts, .graph-options, .mv-graph-options").count() === 0);
  expect("pie: no Format axes (no axes to format)",
    await pop.getByRole("button", { name: "Format axes…" }).count() === 0);
  await pop.getByRole("button", { name: "Format graph…" }).click();
  const fg = page.locator("dialog.fmt-dialog");
  await fg.getByLabel("Data set to format").selectOption({ label: "S" });
  await fg.getByLabel("Show on graph").uncheck();
  await fg.getByRole("tab", { name: "Whole graph" }).click();
  await fg.getByLabel("Graph title", { exact: true }).fill("Cell cycle");
  await fg.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForTimeout(400);
  expect("pie: Format graph sets the title and hides a part",
    (await plotLayoutOf()).title === "Cell cycle" && await page.locator(".plot .slice").count() === 2,
    (await plotLayoutOf()).title);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(300);
}
await page.locator(".graph-select").selectOption("pow_donut");
await page.waitForTimeout(400);
await page.locator(".plot .slice path").first().click({ force: true });
await page.locator(".graph-select").selectOption("pow_stacked100");
await page.waitForTimeout(400);
expect("stacked bars: one bar per data set and part",
  await page.locator(".plot .bars .point").count() === 6);
const [powPng] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  page.locator(".plot-card .export-panel").getByRole("button", { name: /Download/ }).click(),
]);
expect("parts-of-whole graph exports", /\.png$/.test(powPng.suggestedFilename()),
  powPng.suggestedFilename());
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Chi-square goodness of fit/ }).click();
await page.waitForSelector(".result-card h3:has-text('Chi-square goodness of fit')", { timeout: 30000 });
await page.waitForTimeout(600);
const chiLine = await page.locator(".gof-tests tr", { hasText: "Chi-square, df" }).innerText();
expect("goodness of fit: chi-square 221.8, df 2",
  chiLine.includes("221.8") && chiLine.includes("df = 2"), chiLine.replace(/\s+/g, " "));

// --- nested: example (3 treatments x 3 herds x 4 values) ---
// Native engine: nested one-way ANOVA F(2, 6) = 11.24, P = 0.009359;
// nested t test Control vs. Diet A t = 2.771, df 4, P = 0.05026.
await newExampleTable("nested");
await page.waitForSelector(".result-card h3:has-text('Nested one-way ANOVA')", { timeout: 30000 });
await page.waitForTimeout(600);
const nestedText = await page.locator(".nested-results").innerText();
expect("nested ANOVA: F(2, 6) = 11.24, P = 0.009359",
  nestedText.includes("F(2, 6) = 11.24") && nestedText.includes("0.009359"));
expect("nested scatter draws every value",
  await page.locator(".plot .scatterlayer .point").count() >= 36);
{
  const pop = await graphSettings();
  await appears(pop.getByLabel("Plot subcolumn means only"));
  const box = await pop.getByLabel("Plot subcolumn means only").boundingBox();
  expect("graph-option checkboxes keep their size in the Settings panel",
    !!box && box.width < 20, String(box?.width));
  await pop.getByLabel("Plot subcolumn means only").check();
  await page.waitForTimeout(400);
  expect("nested: graph option in the Settings panel plots subcolumn means",
    await page.locator(".plot .scatterlayer .point").count() < 36);
  await pop.getByLabel("Plot subcolumn means only").uncheck();
  await closeGraphSettings();
}
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Nested t test/ }).click();
await page.waitForSelector(".result-card h3:has-text('Nested t test')", { timeout: 30000 });
await page.waitForTimeout(600);
const nestedT = await page.locator(".nested-results").innerText();
expect("nested t test: t = 2.771, df = 4, P = 0.05026",
  nestedT.includes("t = 2.771, df = 4") && nestedT.includes("0.05026"));

// --- .pzfx import via the header Open button ---
const PZFX = join(here, "..", "e2e-fixtures", "sample.pzfx");
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', PZFX);
await page.waitForSelector(".pzfx-chooser", { timeout: 30000 });
// The chooser ticks every table; keep only Dose response.
await page.locator(".pzfx-chooser").getByRole("checkbox", { name: /Groups/ }).uncheck();
await page.locator(".pzfx-chooser").getByRole("button", { name: "Import 1 table" }).click();
await page.waitForSelector(".results-table", { timeout: 60000 });
await page.waitForTimeout(1200);
const pzfxRow = await page
  .locator(".results-table tbody tr", { hasText: /Log(IC|EC)50/ })
  .first()
  .innerText();
console.log("pzfx-imported fit midpoint row:", pzfxRow.replace(/\s+/g, " "));

// --- .prism import (the zipped format Prism 10/11 writes) ---
// The fixture holds one data sheet plus an analysis sheet; only the data
// sheet should arrive, so this loads without showing the table chooser.
const PRISM = join(here, "..", "..", "engine", "tests", "fixtures",
  "synthetic_project.prism");
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', PRISM);
await page.waitForFunction(
  () => document.querySelectorAll(".dataset-card, .result-card").length > 0,
  { timeout: 30000 },
);
await page.waitForTimeout(1500);
const names = await page.locator(".dataset-name, .result-card h3").allInnerTexts();
console.log("prism-imported dataset names:", names.slice(0, 2).join(" | "));
// X ran 0..30 with a zero-dose control; a zero must not be mistaken for
// an already-log10 column, so the fit reports IC50 near 3 and 12.
for (const card of await page.locator(".result-card:has(.derived)").all()) {
  const name = await card.locator("h3").innerText();
  const ic50 = await card.locator(".derived").first().innerText();
  console.log(`  ${name.trim()}: ${ic50.replace(/\s+/g, " ")}`);
}

// --- grouped tables -------------------------------------------------------
// Reference numbers are computed natively (here, or copied from SciPy /
// statsmodels as noted) so the in-browser engine is checked end to end.

// A Prism "TwoWay" table imports as a grouped table and runs two-way
// ANOVA. statsmodels anova_lm(typ=3) on the fixture: datasets factor
// F(1, 8) = 270.75 (SS 270.75, MS residual 8 / 8 = 1).
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]',
  join(here, "..", "e2e-fixtures", "grouped.pzfx"));
await page.waitForSelector(".result-card h3:has-text('Two-way ANOVA')", { timeout: 60000 });
await page.waitForTimeout(600);
const importedTag = await page
  .locator(".nav-item.selected[data-key^='data:'] > .nav-row").innerText();
const pzfxDsRow = await page.locator(".result-card .results-table tr:has(th:text-is(\"Column factor\"))")
  .first().innerText();
expect("Prism TwoWay table imports as a grouped table",
  /Grp/.test(importedTag) && /Two factors/.test(importedTag), importedTag.replace(/\s+/g, " "));
expect("two-way ANOVA on the imported table: dataset F = 270.8",
  pzfxDsRow.split(/\t/).includes("270.8"), pzfxDsRow.replace(/\s+/g, " "));

// Example grouped table (tumour volume, 3 days x 2 arms x 3 animals).
await fileMenu(page, "New data table…");
const gdialog = page.locator(".new-table-dialog");
await gdialog.locator('input[name="table-type"][value="grouped"]').check();
await gdialog.getByText("Example data").click();
await gdialog.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".result-card h3:has-text('Two-way ANOVA')", { timeout: 30000 });
await page.waitForTimeout(600);
// statsmodels anova_lm(typ=3): interaction F(2, 12) = 41.541138
const interRow = await page.locator(".result-card .results-table tr", { hasText: "Interaction" })
  .first().innerText();
expect("grouped example: two-way interaction F = 41.54",
  interRow.split(/\t/).includes("41.54"), interRow.replace(/\s+/g, " "));
{
  // the "No interaction term" note belongs to the main-effects model only
  const noInter = page.locator(".pane-results .result-card .hint-block", { hasText: "No interaction term" });
  expect("full two-way model: no 'No interaction term' note", await noInter.count() === 0);
  const modelSel = page.locator(".controls").getByRole("combobox", { name: /^Model/ });
  await modelSel.selectOption("additive");
  expect("main-effects model: the 'No interaction term' note appears", await appears(noInter));
  await modelSel.selectOption("full");
  expect("back to the full model: the note is gone", await noInter.first()
    .waitFor({ state: "detached", timeout: 15000 }).then(() => true, () => false));
  await page.waitForTimeout(600);
}
expect("interleaved bar graph draws one bar trace per dataset",
  await page.locator(".plot .barlayer .trace").count() === 2);
for (const kind of ["grouped_stacked", "grouped_separated", "grouped_box",
  "grouped_lines", "grouped_three_way", "grouped_heatmap"]) {
  await page.locator(".graph-select").selectOption(kind);
  await page.waitForTimeout(400);
}
expect("heat map renders", await page.locator(".plot .heatmaplayer .hm").count() >= 1);
await page.locator(".graph-select").selectOption("grouped_interleaved");
// Šídák comparisons within each row become one bracket per row (day).
await page.locator(".controls").getByRole("combobox", { name: /^Test/ }).selectOption("sidak");
await page.waitForTimeout(800);
{
  const pop = await graphSettings();
  expect("grouped: error bars are a graph option in the Settings panel",
    await appears(pop.getByRole("group", { name: "Graph options" }).getByLabel("Error bars")));
  const [popTop, headBottom] = await page.evaluate(() => [
    document.querySelector(".settings-pop").getBoundingClientRect().top,
    document.querySelector("header").getBoundingClientRect().bottom]);
  expect("the Settings panel stays below the header (its top is reachable)",
    popTop >= headBottom, `${popTop} vs ${headBottom}`);
  await pop.getByRole("button", { name: "Pairwise comparisons…" }).click();
  const cd = page.locator("dialog.fmt-dialog");
  await cd.getByLabel("Show comparison brackets on the graph").check();
  await cd.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForTimeout(500);
  const br = (await plotLayoutOf()).brackets;
  expect("grouped bars: a bracket per row from the two-way comparisons",
    br.length === 3 && br.every((b) => b.startsWith("x:")), br.join(" "));
}

// Multiple t tests, Welch + two-stage step-up (BKY), Q = 5%.
// Welch P values per row (scipy.stats.ttest_ind(equal_var=False)):
const welchP = [0.6640378056425279, 0.004835442527178256, 0.0011650144032969985];
// q value = smallest Q at which the row is a discovery under the
// Benjamini-Krieger-Yekutieli two-stage procedure (as statsmodels'
// fdrcorrection_twostage runs it), found by bisection.
const bh = (ps, q) => {
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  let k = 0;
  order.forEach(([p], r) => { if (p <= ((r + 1) / ps.length) * q) k = r + 1; });
  const rej = Array(ps.length).fill(false);
  for (let r = 0; r < k; r++) rej[order[r][1]] = true;
  return rej;
};
const bky = (ps, Q) => {
  const q1 = Q / (1 + Q);
  const s1 = bh(ps, q1);
  const r1 = s1.filter(Boolean).length;
  if (r1 === 0 || r1 === ps.length) return s1;
  return bh(ps, (q1 * ps.length) / (ps.length - r1));
};
const qValue = (ps, i) => {
  let lo = 1e-12;
  let hi = 0.999;
  for (let it = 0; it < 200; it++) {
    const mid = (lo + hi) / 2;
    if (bky(ps, mid)[i]) hi = mid; else lo = mid;
  }
  return hi;
};
const nativeDiscoveries = bky(welchP, 0.05).filter(Boolean).length;
const nativeQ21 = qValue(welchP, 2);
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Multiple t tests/ }).click();
await page.waitForSelector(".result-card h3:has-text('Multiple t tests')", { timeout: 30000 });
await page.waitForTimeout(800);
const summaryLine = await page.locator(".result-card .summary-line").first().innerText();
const day21 = (await page.locator(".multi-t-table tbody tr", { hasText: "Day 21" })
  .innerText()).split(/\t/);
const shownQ = Number(day21[3]);
expect(`multiple t tests: ${nativeDiscoveries} discoveries (native BKY)`,
  summaryLine.startsWith(`${nativeDiscoveries} of 3 rows`), summaryLine.slice(0, 60));
expect(`Day 21 q value matches native ${nativeQ21.toPrecision(6)}`,
  Math.abs(shownQ - nativeQ21) < 5e-7, day21.join(" | "));
expect("volcano plot draws flagged and other rows",
  await page.locator(".plot .scatterlayer .trace").count() === 2);

// Three-way ANOVA on a constructed 2 x 2 x 2 table (rows = factor A,
// datasets A-D in the guide's layout for factors B and C, n = 3 per cell).
const TW = [
  [[10, 12, 11], [14, 15, 13], [20, 22, 21], [30, 33, 31]],   // row 1: A, B, C, D
  [[9, 11, 10], [12, 14, 13], [18, 19, 20], [22, 24, 23]],    // row 2
];
// Native: the design is balanced, so the three-way interaction contrast
// L = sum(sign_A sign_B sign_C x cell mean) gives SS = n L^2 / 8, and
// MS residual is the pooled within-cell variance (16 df).
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
let L = 0;
let ssRes = 0;
TW.forEach((row, i) => row.forEach((cell, d) => {
  const sign = (i === 0 ? 1 : -1) * (d < 2 ? -1 : 1) * (d % 2 === 0 ? -1 : 1);
  L += sign * mean(cell);
  ssRes += cell.reduce((a, v) => a + (v - mean(cell)) ** 2, 0);
}));
const nativeF3 = ((3 * L * L) / 8) / (ssRes / 16);
await fileMenu(page, "New data table…");
const tdialog = page.locator(".new-table-dialog");
await tdialog.locator('input[name="table-type"][value="grouped"]').check();
const shapeInputs = tdialog.locator(".field-num input");
await shapeInputs.nth(0).fill("4");
await shapeInputs.nth(1).fill("3");
await shapeInputs.nth(2).fill("2");
await tdialog.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".controls h3:has-text('Design')", { timeout: 10000 });
for (let r = 0; r < 2; r++) {
  for (let d = 0; d < 4; d++) {
    for (let s = 0; s < 3; s++) {
      await page.locator(`.data-table input[aria-label='Dataset ${"ABCD"[d]}, Y${s + 1}, row ${r + 1}']`)
        .fill(String(TW[r][d][s]));
    }
  }
}
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Three-way ANOVA/ }).click();
await page.waitForSelector(".result-card h3:has-text('Three-way ANOVA')", { timeout: 30000 });
await page.waitForTimeout(800);
const threeRow = (await page.locator(".result-card .results-table tbody tr")
  .filter({ hasText: "Row factor × Factor B × Factor C" })
  .first().innerText()).split(/\t/);
expect(`three-way interaction F = ${nativeF3.toPrecision(4)} (native contrast)`,
  threeRow[5] === nativeF3.toPrecision(4), threeRow.join(" | "));
expect("three-way graph draws two panels",
  await page.locator(".plot .subplot.xy").count() >= 1
  && await page.locator(".plot .subplot.x2y").count() >= 1);
await page.locator(".controls").getByRole("combobox", { name: /^Method/ }).selectOption("tukey");
await page.locator(".controls").getByRole("combobox", { name: /^Compare/ }).selectOption("one_factor");
await page.waitForTimeout(800);
{
  const pop = await graphSettings();
  await pop.getByRole("button", { name: "Pairwise comparisons…" }).click();
  const cd = page.locator("dialog.fmt-dialog");
  await cd.getByLabel("Show comparison brackets on the graph").check();
  await cd.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForTimeout(500);
  const br = (await plotLayoutOf()).brackets;
  expect("three-way graph: brackets on both panels",
    br.some((b) => b.startsWith("x:")) && br.some((b) => b.startsWith("x2:")), br.join(" "));
  // P-111: pairs whose cells sit in the two panels (factor C differs: data
  // sets A and C are C1, B and D are C2 in the guide's layout) get brackets
  // above both panels, each with its P summary from the results
  const cross = await page.evaluate(() => [...document.querySelectorAll(".comparisons-table tbody tr")]
    .map((r) => ({ c: r.cells[0].textContent.split(" vs. ")
      .map((s) => ({ A: 0, B: 1, C: 0, D: 1 })[s.trim().slice(-1)]),
    star: r.cells[3].textContent.trim().split(/\s+/).pop() }))
    .filter((x) => x.c.length === 2 && x.c.every((v) => v !== undefined) && x.c[0] !== x.c[1])
    .map((x) => x.star));
  const paper = br.filter((b) => b.startsWith("paper:")).map((b) => b.slice(6));
  expect("P-111 three-way graph: pairs across the panels drawn above both, labelled as the results",
    cross.length > 0 && JSON.stringify([...paper].sort()) === JSON.stringify([...cross].sort()),
    `${paper.join(" ")} / ${cross.join(" ")}`);
}

// --- v1 project file (single-table format) migrates into one family ---
const V1 = join(tmp, "v1-project.json");
writeFileSync(V1, JSON.stringify({
  opendose_project: 1, mode: "xy",
  x: ["1e-9", "1e-8", "1e-7", "1e-6", "1e-5"],
  datasets: [{ name: "Legacy drug", rows: [["99", "101"], ["90", "92"],
    ["50", "52"], ["9", "11"], ["1", "2"]] }],
  options: { model: "log_inhibitor_vs_response_4pl" }, xUnit: "M",
  scheme: "default", titles: { xy: { x: "", y: "Viability" } },
}));
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', V1);
await page.waitForSelector(".result-card h3:has-text('Legacy drug')", { timeout: 60000 });
expect("v1 file opens as one data table + results + graph",
  await page.locator(".nav-item.level-2[data-key^='data:']").count() === 1
  && await page.locator(".nav-item[data-kind='results']").count() === 1
  && await page.locator(".nav-item[data-kind='graph']").count() === 1);

// --- second data table: Grouped, via the New data table dialog ---
await fileMenu(page, "New data table…");
const dialog = page.locator(".new-table-dialog");
await dialog.locator('input[name="table-type"][value="grouped"]').check();
await dialog.getByRole("button", { name: "Create table" }).click();
// A new grouped table starts with a two-way ANOVA sheet and its graph.
await page.waitForSelector(".controls h3:has-text('Design')", { timeout: 10000 });
const groupedName = (await page
  .locator(".nav-item.selected[data-key^='data:'] > .nav-row .nav-name").innerText()).trim();
expect("grouped table editor has row titles",
  await page.locator(".data-table .row-label").count() >= 2, groupedName);
await page.locator(".data-table input[aria-label='Dataset A, Y1, row 1']").fill("12.5");

// rename it in the navigator (F2 on the focused row)
await page.locator(`.nav-item[data-key^='data:'][aria-label="${groupedName}"]`).focus();
await page.keyboard.press("F2");
await page.locator(".nav-rename").fill("Two-factor data");
await page.keyboard.press("Enter");
expect("rename in navigator",
  await navRow("Two-factor data").count() === 1);

// undo / redo (keyboard and toolbar)
await page.keyboard.press("Control+z");
expect("undo restores the old name",
  await navRow(groupedName).count() === 1 && await navRow("Two-factor data").count() === 0);
await page.getByRole("button", { name: "Redo" }).click();
expect("redo renames again", await navRow("Two-factor data").count() === 1);

// --- save project JSON (v2) ---
const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  fileMenu(page, "Save project"),
]);
const SAVED = join(tmp, download.suggestedFilename());
await download.saveAs(SAVED);
const saved = JSON.parse(readFileSync(SAVED, "utf8"));
checkSchema("Save project (grouped table)", saved);
const grouped = saved.sheets.find((s) => s.name === "Two-factor data");
expect("saved file is v2 with the grouped table",
  saved.version === 2 && grouped?.kind === "data" && grouped.table.type === "grouped"
  && grouped.table.datasets[0].rows[0][0] === "12.5",
  `${saved.sheets.length} sheets`);

// delete it (with confirmation), then reopen the saved file
await navRow("Two-factor data").click({ button: "right" });
await page.getByRole("menuitem", { name: /Delete/ }).click();
await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
expect("delete removes the sheet", await navRow("Two-factor data").count() === 0);
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', SAVED);
await page.waitForTimeout(500);
expect("saved project reopens with the grouped table",
  await navRow("Two-factor data").count() === 1
  && await page.locator(".nav-item.level-2[data-key^='data:']").count() === 2);

// --- autosave: reload, then restore the last session ---
await page.waitForTimeout(1500); // autosave debounce
const viewedBefore = await page.locator('[role=treeitem][aria-selected="true"]').first().getAttribute("aria-label");
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".restore-banner", { timeout: 30000 });
await page.locator(".restore-banner").getByRole("button", { name: "Restore" }).click();
// Restore takes the session's Web Lock and reads it first (P-01): wait for
// the restored project rather than reading the tree in the same tick.
await navRow("Two-factor data").waitFor({ timeout: 10000 }).catch(() => {});
expect("restore from autosave", await navRow("Two-factor data").count() === 1);
const viewedAfter = await page.locator('[role=treeitem][aria-selected="true"]').first().getAttribute("aria-label");
expect("restore reopens the sheet last viewed", !!viewedBefore && viewedAfter === viewedBefore,
  `${viewedBefore} → ${viewedAfter}`);
await page.waitForFunction(() => globalThis.__opendoseEngine?.state.phase === "ready", null, { timeout: 180000 });
await page.waitForTimeout(800);

// --- autosave with several tabs (FEATURE-PLAN P-01), the acceptance test
// as written: tab A on the dose-response example, tab B on a new column
// table; type 1, 2, 3 into B and change one Y value in A; close both; open
// a new tab. The restore banner lists both sessions by title and time, and
// each restores its own edits. Each stored session is the tab's
// serializeProject output byte for byte, and the project restored from it
// matches the tab's value for value. Then a duplicated tab (the session id copied while its tab is
// open) gets the "open in another tab" banner, and Preferences shows the
// storage line.
{
  const ctxT = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  // This tab's session as stored in IndexedDB, next to what its autosave
  // writes now (__opendoseAutosave.json) and its project alone.
  const sessionOf = (p) => p.evaluate(async () => {
    const hook = globalThis.__opendoseAutosave;
    const id = hook?.session();
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("opendose");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const v = await new Promise((res) => {
      const g = db.transaction("autosave").objectStore("autosave").get(`session:${id}`);
      g.onsuccess = () => res(g.result ?? null);
      g.onerror = () => res(null);
    });
    db.close();
    return { id, stored: v?.json ?? null, title: v?.title, savedAt: v?.savedAt, sheets: v?.sheets, sheet: v?.sheet,
      now: hook?.json(), project: hook?.project() };
  });
  // Autosave has caught up: the stored record is what the tab would write
  // now, twice in a row 1 s apart (results arriving rewrite it).
  const settled = async (p) => {
    let last = null;
    for (let i = 0; i < 60; i++) {
      const s = await sessionOf(p);
      if (s.stored && s.stored === s.now && last?.stored === s.stored) return s;
      last = s;
      await p.waitForTimeout(1000);
    }
    return last;
  };
  const tA = await ctxT.newPage();
  tA.on("pageerror", (e) => errors.push(`pageerror (tab A): ${e.message}`));
  await tA.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await tA.locator(".data-table").waitFor({ timeout: 60000 });
  const tB = await ctxT.newPage();
  tB.on("pageerror", (e) => errors.push(`pageerror (tab B): ${e.message}`));
  await tB.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await tB.locator(".data-table").waitFor({ timeout: 60000 });
  expect("tabs: a second tab is not offered the first tab's live session",
    await tB.locator(".restore-banner").count() === 0);
  await fileMenu(tB, "New data table…");
  const tbDlg = tB.locator(".new-table-dialog");
  await tbDlg.locator('input[name="table-type"][value="column"]').check();
  await tbDlg.getByRole("button", { name: "Create table" }).click();
  for (const [r, v] of [[1, "1"], [2, "2"], [3, "3"]]) {
    await tB.locator(`.data-table input[aria-label='Group A, row ${r}']`).fill(v);
  }
  await tB.keyboard.press("Tab");
  await tA.locator(".data-table input[aria-label='Drug A, Y1, row 1']").fill("123.4");
  await tA.keyboard.press("Tab");
  const sA = await settled(tA);
  const sB = await settled(tB);
  for (const [t, s] of [["A", sA], ["B", sB]]) {
    if (s.stored) checkSchema(`the autosave session of tab ${t}`, JSON.parse(s.stored));
  }
  expect("tabs: each tab writes its own session",
    !!sA.id && !!sB.id && sA.id !== sB.id, `${sA.id} / ${sB.id}`);
  expect("tabs: each stored session equals serializeProject of its tab, byte for byte",
    sA.stored === sA.now && sB.stored === sB.now && sA.stored.includes("123.4"),
    `A ${sA.stored?.length} / ${sA.now?.length}, B ${sB.stored?.length} / ${sB.now?.length}`);
  await tA.close();
  await tB.close();

  const tC = await ctxT.newPage();
  tC.on("pageerror", (e) => errors.push(`pageerror (tab C): ${e.message}`));
  await tC.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const restoreBanner = tC.locator(".restore-banner").first();
  await restoreBanner.waitFor({ timeout: 60000 });
  const timeOf = (t) => tC.evaluate((ms) => new Date(ms).toLocaleString(), t);
  const [timeA, timeB] = [await timeOf(sA.savedAt), await timeOf(sB.savedAt)];
  const bannerText = await restoreBanner.innerText();
  expect("tabs: a new tab's restore banner lists both sessions by title and time",
    bannerText.includes("Restore one of your last 2 sessions?")
    && bannerText.includes(`“${sA.title}”`) && bannerText.includes(`saved ${timeA}.`)
    && bannerText.includes(`“${sB.title}”`) && bannerText.includes(`saved ${timeB}.`),
    bannerText.replace(/\s+/g, " "));
  // Two tabs on one project: the rows differ by the sheet each had on screen.
  const rowName = (s, t) => `“${s.title}”, ${s.sheets} sheets, last on “${s.sheet}”, saved ${t}`;
  expect("tabs: the two rows can be told apart",
    rowName(sA, timeA) !== rowName(sB, timeB) && bannerText.includes(rowName(sA, timeA))
    && bannerText.includes(rowName(sB, timeB)), `${rowName(sA, timeA)} / ${rowName(sB, timeB)}`);
  await restoreBanner.getByRole("button", { name: `Restore ${rowName(sA, timeA)}`, exact: true }).click();
  // The example sits under the banner: wait for A's edit, not just the cell.
  const editBack = await tC.waitForFunction(() => document.querySelector(
    ".data-table input[aria-label='Drug A, Y1, row 1']")?.value === "123.4", null, { timeout: 30000 })
    .then(() => true, () => false);
  // Restored sheets carry their saved results as `cached` (the tab that
  // wrote them held them in its results store), and the file reader
  // rebuilds each sheet with its keys in its own order: compare the
  // projects without the cache, keys sorted; every value byte for byte.
  const noCache = (j) => JSON.stringify(JSON.parse(j), (k, v) => {
    if (k === "cached" || k === "cachedKey") return undefined;
    return v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v;
  });
  const rA = await tC.evaluate(() => globalThis.__opendoseAutosave.project());
  expect("tabs: restoring A brings back A's edit and A's project, value for value",
    editBack && noCache(rA) === noCache(sA.project), `${rA.length} / ${sA.project.length}`);
  await tC.locator(".restore-banner").first().getByRole("button", { name: "Restore", exact: true }).click();
  await tC.getByRole("treeitem", { name: "Data 1", exact: true }).first().waitFor({ timeout: 30000 });
  await tC.getByRole("treeitem", { name: "Data 1", exact: true }).first().locator(":scope > .nav-row").click();
  const bCells = [];
  for (const r of [1, 2, 3]) bCells.push(await tC.locator(`.data-table input[aria-label='Group A, row ${r}']`).inputValue());
  const rB = await tC.evaluate(() => globalThis.__opendoseAutosave.project());
  expect("tabs: restoring B brings back B's 1, 2, 3 and B's project, value for value",
    bCells.join(",") === "1,2,3" && noCache(rB) === noCache(sB.project), `${bCells} ${rB.length} / ${sB.project.length}`);
  expect("tabs: the session this tab left (A) is offered again, not lost",
    (await tC.locator(".restore-banner").first().innerText())
      .includes(`“${sA.title}”, ${sA.sheets} sheets, last on “${sA.sheet}”`));

  // A duplicated tab copies sessionStorage: its session is held by tab C.
  const cId = await tC.evaluate(() => globalThis.__opendoseAutosave.session());
  const tD = await ctxT.newPage();
  await tD.addInitScript((id) => { sessionStorage.setItem("opendose-session", id); }, cId);
  await tD.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const held = tD.locator(".restore-banner", { hasText: "is open in another tab." });
  expect("tabs: a duplicated tab says the session is open in another tab, and writes elsewhere",
    await held.waitFor({ timeout: 60000 }).then(() => true, () => false)
    && await tD.evaluate(() => globalThis.__opendoseAutosave.session()) !== cId);
  await held.getByRole("button", { name: "Open a copy here" }).click();
  expect("tabs: Open a copy here opens tab C's project in the duplicate",
    await tD.evaluate(() => globalThis.__opendoseAutosave.project()) === rB);

  await viewMenu(tD, "Preferences…");
  const storageLine = tD.getByRole("dialog", { name: "Preferences" }).locator(".storage-note");
  await tD.waitForFunction(() => !/^Checking/.test(document.querySelector(".storage-note")?.textContent ?? "Checking"),
    null, { timeout: 10000 }).catch(() => {});
  const storageText = await storageLine.innerText();
  expect("tabs: Preferences shows storage use and whether persistence was granted",
    /^OpenDose uses [\d.]+\s(B|kB|MB|GB) of this browser's storage \([\d.]+\s(kB|MB|GB|TB) allowed\), the offline copy of the app included\. Persistent storage: (granted\.|not granted\.)/
      .test(storageText), storageText);
  await ctxT.close();
}

// --- multiple-variables table: example data, regression, PCA, logistic,
// correlation, extract & rearrange. Expected numbers come from the engine
// run natively on the same 30 rows (web/src/sheets/multivariable/sample.ts):
// Response ~ Dose + Weight + Sex gives b(Dose) = 2.674371, R2 = 0.915816,
// F(3, 26) = 94.2819; standardized PCA of the four continuous variables
// gives eigenvalue(PC1) = 2.218848 (55.47% of variance), and parallel
// analysis (1000 sets, seed 0, 95th percentile 1.6729 / 1.2588) keeps one
// PC; Responder ~ Dose gives OR = 1.319196 and Dose at 50% = 5.193526;
// Pearson r(Dose, Response) = 0.920204. Shown with 4 significant digits.
await fileMenu(page, "New data table…");
const mvDialog = page.locator(".new-table-dialog");
await mvDialog.locator('input[name="table-type"][value="multivariable"]').check();
await mvDialog.getByText("Example data").click();
await mvDialog.getByLabel("Table name", { exact: true }).fill("Dose study");
await mvDialog.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".mv-results h3:has-text('Descriptive statistics')", { timeout: 60000 });
const mvCard = () => page.locator(".result-card.mv-results").first();
const rowText = async (label) => (await mvCard()
  .locator("tr", { has: page.locator("th", { hasText: label }) }).first().innerText())
  .replace(/\s+/g, " ");
expect("MV example: 30 observations with row titles",
  (await rowText("Number of values")).includes("30")
  && await page.locator(".data-table .row-label input[value='S30']").count() === 1);
{
  const pop = await graphSettings();
  expect("MV graph of the data draws, its options in the Settings panel",
    await appears(pop.getByRole("group", { name: "Graph options" }).getByLabel("Color by"))
    && await page.locator(".plot.js-plotly-plot").count() >= 1);
  await pop.getByRole("button", { name: "Format graph…" }).click();
  const fg = page.locator("dialog.fmt-dialog");
  await fg.getByLabel("Data set to format").selectOption({ index: 0 });
  await fg.getByLabel("Size (px)").fill("14");
  await fg.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForTimeout(400);
  const size = await page.evaluate(() => document.querySelector(".plot-card .plot")
    ?.data?.find((t) => t.meta?.odTag?.role === "points")?.marker?.size);
  expect("MV XY graph: Format graph sets the symbol size", size === 14, String(size));
}

const mvAnalyze = async (label, heading) => {
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: label }).click();
  await page.waitForSelector(`.mv-results h3:has-text('${heading}')`, { timeout: 60000 });
  await page.waitForTimeout(400);
};

await mvAnalyze(/Multiple linear regression/, "Multiple linear regression of Response");
const doseRow = await rowText("β1: Dose");
const r2Row = await rowText("R squared");
const fRow = await rowText(/^F$/);
console.log("MV regression:", doseRow, "|", r2Row, "|", fRow);
expect("multiple regression: Dose coefficient 2.674", doseRow.includes("2.674"));
expect("multiple regression: R squared 0.9158", r2Row.includes("0.9158"));
expect("multiple regression: F (3, 26) = 94.28", fRow.includes("F (3, 26) = 94.28"));
await page.locator(".graph-select").selectOption("mv_reg_forest");
await page.waitForTimeout(500);
expect("forest plot of coefficients renders",
  await page.locator(".plot.js-plotly-plot").count() === 1);

await mvAnalyze(/Principal component/, "Principal component analysis");
await page.waitForFunction(() => document.querySelector(".mv-results")?.textContent
  ?.includes("selected by parallel analysis"), { timeout: 60000 });
const pc1 = (await mvCard().locator("tr", { hasText: /^PC1/ }).first().innerText())
  .replace(/\s+/g, " ");
console.log("MV PCA:", pc1);
expect("PCA: PC1 eigenvalue 2.219 (55.5%)", pc1.includes("2.219") && pc1.includes("55.5%"));
expect("PCA: parallel analysis keeps 1 component",
  (await mvCard().innerText()).includes("1 component selected by parallel analysis"));
await page.locator(".graph-select").selectOption("mv_pca_biplot");
await page.waitForTimeout(500);
expect("PCA biplot renders", await page.locator(".plot.js-plotly-plot").count() === 1);

await mvAnalyze(/Logistic regression/, "Logistic regression of Responder");
const orRow = await rowText("β1: Dose");
const x50 = await rowText("Dose at 50% probability");
console.log("MV logistic:", orRow, "|", x50);
expect("logistic: odds ratio of Dose 1.319", orRow.includes("1.319"));
expect("logistic: Dose at 50% = 5.194", x50.includes("5.194"));

await mvAnalyze(/Correlation matrix/, "Correlation matrix");
const corrRow = (await mvCard().locator("tbody tr", { hasText: /^Dose/ }).first().innerText())
  .replace(/\s+/g, " ");
expect("correlation matrix: r(Dose, Response) = 0.9202", corrRow.includes("0.9202"), corrRow);

await mvAnalyze(/Extract/, "Extract and rearrange");
await page.getByRole("button", { name: "+ Condition" }).click();
await page.getByLabel("Condition 1: variable").selectOption("Sex");
await page.getByLabel("Condition 1: value").selectOption("F");
await page.waitForFunction(() => document.querySelector(".mv-results")?.textContent
  ?.includes("15 of 30 rows"), { timeout: 30000 });
await page.getByRole("button", { name: /Create data table/ }).click();
await page.waitForSelector(".mv-results h3:has-text('Descriptive statistics')", { timeout: 60000 });
expect("extract & rearrange creates a new, linked 15-row table",
  await navRow("Dose study (rearranged) (linked)").count() === 1
  && (await mvCard().innerText()).includes("15 rows")
  && await page.locator(".origin-note").count() === 1);
expect("a linked table says it is read-only instead of the paste hint",
  (await page.locator(".table-actions .hint").innerText()).startsWith("Read-only: computed from"));

// --- chains of analyses: Transform produces a linked, derived table ---
// The XY example data is the reference table (X from 1e-9 M).
await fileMenu(page, "New data table…");
const newDlg = page.locator(".new-table-dialog");
await newDlg.locator('input[name="table-type"][value="xy"]').check();
await newDlg.getByLabel("Table name").fill("Reference");
await newDlg.getByText("Example data").click();
await newDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".results-table", { timeout: 60000 });
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Transform \(standard/ }).click();
await page.waitForSelector(".manip-controls", { timeout: 10000 });
await page.getByLabel("Transform X values").selectOption("log10");
await page.getByLabel("Transform Y values").selectOption("none");
const cellValue = (label) => page.locator(`.data-table input[aria-label="${label}"]`).inputValue();
const waitCell = (label, want) => page.waitForFunction(([l, w]) =>
  document.querySelector(`.data-table input[aria-label="${l}"]`)?.value === w,
[label, want], { timeout: 15000 }).then(() => true, () => false);
await page.locator(".manip-open").first().click();
await waitCell("X, row 1", "-9");
expect("Transform X = log(X): derived table's first X is -9",
  await cellValue("X, row 1") === "-9", await cellValue("X, row 1"));
expect("derived table is read-only and linked",
  await page.locator(".origin-note").count() === 1
  && await page.locator('.data-table input[aria-label="X, row 1"]').getAttribute("readonly") !== null
  && await page.locator(".nav-item[aria-label='Transformed Reference (linked)']").count() >= 1);

// user-defined formula; the linked table follows the new settings
await page.locator(".origin-note").getByRole("button", { name: "Settings" }).click();
await page.getByLabel("User-defined formulas").check();
await page.getByLabel("Y formula").fill("Y = Y*2 +");
// a problem shows once the field is left (reward early, punish late)
await page.getByLabel("Y formula").blur();
await page.waitForSelector(".formula-error", { timeout: 10000 });
expect("formula validation reports the error position",
  /column 10/.test(await page.locator(".formula-error").first().innerText()));
await page.getByLabel("Y formula").fill("Y = Y*2");
await page.waitForSelector(".formula-ok", { timeout: 10000 });
await page.locator(".manip-open").first().click();
await waitCell("Drug A, Y1, row 1", "196.4");
expect("user formula Y = Y*2 doubles the first value (98.2 -> 196.4)",
  await cellValue("Drug A, Y1, row 1") === "196.4", await cellValue("Drug A, Y1, row 1"));

// chain: normalize the transformed table, then edit the raw table
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Normalize/ }).click();
await page.locator(".manip-open").first().click();
await page.waitForSelector(".chain-crumbs", { timeout: 10000 });
expect("a chain of three tables shows its breadcrumbs",
  (await page.locator(".chain-crumbs").innerText()).includes("Reference"));
await navRow("Reference").click();
await page.locator('.data-table input[aria-label="Drug A, Y1, row 1"]').fill("100");
await navRow("Transformed Reference (linked)").click();
expect("editing the source re-runs the chain (100 -> 200)",
  await waitCell("Drug A, Y1, row 1", "200"));

// --- simulate an XY table ---
await fileMenu(page, "New data table…");
await page.getByRole("button", { name: "Simulate data…" }).click();
const simDlg = page.locator(".simulate-dialog");
await simDlg.getByLabel("Table name").fill("Simulated curve");
await simDlg.getByLabel("Random seed").fill("7");
await simDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".origin-note", { timeout: 15000 });
// -9 to -5 by 0.5 -> 9 rows
expect("simulated XY table has 9 rows",
  await page.locator(".data-table tbody tr").count() === 9,
  String(await page.locator(".data-table tbody tr").count()));
const before = await cellValue("Data Set A, Y1, row 1");
await page.getByRole("button", { name: "Simulate again" }).click();
await page.waitForTimeout(500);
expect("simulate again draws new values", await cellValue("Data Set A, Y1, row 1") !== before);

// --- Monte Carlo on the simulated table: 20 repeats ---
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Monte Carlo/ }).click();
await page.waitForSelector(".mc-tabs li", { timeout: 30000 });
await page.getByLabel(/^Repeats/).fill("20");
await page.getByLabel("Random seed").fill("11");
await page.locator(".mc-run-btn").click();
await page.waitForSelector(".mc-n", { timeout: 180000 });
const mcN = await page.locator(".mc-n").innerText();
const hitsLine = await page.locator(".mc-results").innerText();
console.log("Monte Carlo:", hitsLine.split("\n").find((l) => l.startsWith("A hit")));
expect("Monte Carlo results show 20 repeats", mcN.trim() === "20", mcN);
expect("Monte Carlo histogram is drawn",
  await page.locator(".plot .bars path, .plot .barlayer path").count() > 0);
expect("Monte Carlo graph sheet is named after the histogram",
  await navRow("Monte Carlo histogram of Simulated curve").count() === 1);
// --- table editing, import / export, summary formats, Data Inspector ---
const REF_X = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7",
  "1e-6", "3.162e-6", "1e-5"];
const REF_ROWS = [[98.2, 101.5, 99.1], [97.0, 95.8, 99.9], [93.4, 90.1, 92.7],
  [78.9, 82.3, 80.0], [51.2, 48.7, 50.9], [22.1, 25.6, 24.0], [8.9, 10.2, 7.5],
  [3.1, 4.4, 2.2], [1.0, 0.5, 2.1]];
const eu = (v) => String(v).replace(".", ",");
const waitLogIC50 = (v) => page.waitForFunction((want) => [...document
  .querySelectorAll(".results-table tbody tr")]
  .some((tr) => tr.innerText.includes("LogIC50") && tr.innerText.includes(want)),
v, { timeout: 60000 }).then(() => true, () => false);
const teCellValue = (label) => page.locator(`.data-table input[aria-label='${label}']`).inputValue();

await fileMenu(page, "New data table…");
const teDlg = page.locator(".new-table-dialog");
await teDlg.locator('input[name="table-type"][value="xy"]').check();
await teDlg.getByLabel("Table name").fill("Imported CSV");
await teDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");

// xlsx through the Import dialog's file source (read by the Python runtime)
await page.getByRole("button", { name: "Import…", exact: true }).click();
const imp = page.locator(".import-dialog");
await imp.locator('input[aria-label="File to import"]').setInputFiles(XLSX);
// the workbook is read in the engine worker: wait for its preview (not a
// preview of whatever the dialog showed before)
await page.waitForFunction(() =>
  document.querySelectorAll(".import-preview tbody tr").length > 0
  && /^9 of 9 rows/.test(document.querySelector(".import-dialog .import-summary")?.textContent ?? ""),
null, { timeout: 60000 }).catch(() => {});
const xlsxSummary = await imp.locator(".import-summary").innerText();
expect("import dialog reads an .xlsx worksheet",
  xlsxSummary.startsWith("9 of 9 rows, 12 Y columns"), xlsxSummary);

// European CSV (semicolons, decimal commas) pasted as text: one line to
// skip, a titles row, X + three replicates
const csv = ["Exported by plate reader v2", "Dose;Drug A;Drug A;Drug A",
  ...REF_X.map((x, r) => [eu(x), ...REF_ROWS[r].map(eu)].join(";"))].join("\n");
await imp.getByLabel("Pasted text").check();
await imp.getByLabel("Text to import").fill(csv);
await imp.getByLabel("Lines to skip at the top").fill("1");
await imp.getByLabel(/holds column titles/).check();
await imp.getByRole("button", { name: "Import", exact: true }).click();
const imported = [await teCellValue("X, row 2"), await teCellValue("Drug A, Y2, row 1"),
  await page.locator(".data-table input[aria-label='Dataset 1 title']").inputValue(),
  await page.locator(".data-table input[aria-label='X column title']").inputValue()];
expect("CSV import: X, names, decimal commas", imported.join("|") === "3.162e-9|101.5|Drug A|Dose",
  imported.join("|"));
expect("fit of the imported table: LogIC50 -6.983", await waitLogIC50("-6.983"));

// sort by X, descending then ascending
await tableCommand("Sort…");
await page.getByLabel("Sort by").selectOption({ label: "X values" });
await page.getByLabel(/Descending/).check();
await page.getByRole("button", { name: "Sort", exact: true }).click();
const sortedTop = `${await teCellValue("X, row 1")} ${await teCellValue("Drug A, Y3, row 1")}`;
expect("sort rows by X descending keeps rows together", sortedTop === "1e-5 2.1", sortedTop);
await tableCommand("Sort…");
await page.getByRole("button", { name: "Sort", exact: true }).click();
expect("sort ascending restores the order", await teCellValue("X, row 1") === "1e-9");

// Data Inspector and block exclusion
await page.locator(".data-table input[aria-label='Drug A, Y1, row 1']").click();
expect("data inspector summarizes the column",
  (await page.locator(".data-inspector [data-stat='N']").innerText()) === "9");
await page.keyboard.press("Shift+ArrowRight");
await page.keyboard.press("Shift+ArrowRight");
await page.keyboard.press("Control+e");
expect("Ctrl+E excludes a selected block",
  (await page.locator(".data-inspector [data-stat='Excluded']").innerText()) === "3"
  && await page.locator(".data-table td.excluded").count() === 3);
await page.keyboard.press("Control+e");
expect("Ctrl+E again includes it", await page.locator(".data-table td.excluded").count() === 0);

// export the data table as CSV
await page.getByRole("button", { name: "Export…" }).click();
const [csvDl] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  page.getByRole("button", { name: "Download CSV" }).click(),
]);
const csvPath = join(tmp, csvDl.suggestedFilename());
await csvDl.saveAs(csvPath);
const csvLines = readFileSync(csvPath, "utf8").replace(/^﻿/, "").split(/\r?\n/);
expect("exported CSV has titles and every value",
  csvLines[0] === "Dose,Drug A,Drug A,Drug A" && csvLines[1] === "1e-9,98.2,101.5,99.1"
  && csvLines[9] === "1e-5,1,0.5,2.1", [0, 1, 9].map((i) => csvLines[i]).join(" | "));

// results export: the rendered fit table as CSV, and as an Excel sheet
// (P-64), both under the strip's Download menu
const resultsDownload = async (item) => {
  await page.locator(".results-export").getByRole("button", { name: "Download" }).click();
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("menuitem", { name: item }).click(),
  ]);
  const path = join(tmp, dl.suggestedFilename());
  await dl.saveAs(path);
  return path;
};
const resCsv = readFileSync(await resultsDownload(/^CSV/), "utf8").split(/\r?\n/);
expect("results CSV holds the rendered LogIC50 row", resCsv.some((l) => l.startsWith("LogIC50,-6.983")));
{
  const z = unzipSync(new Uint8Array(readFileSync(await resultsDownload(/^Excel workbook/))));
  const sheets = [...strFromU8(z["xl/workbook.xml"]).matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);
  const sst = [...strFromU8(z["xl/sharedStrings.xml"]).matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)]
    .map((m) => m[1]);
  // the LogIC50 row: its label is text, its value a number cell equal to the CSV's
  const row = resCsv.findIndex((l) => l.startsWith("LogIC50,"));
  const cells = [...strFromU8(z["xl/worksheets/sheet2.xml"])
    .matchAll(new RegExp(`<c r="([A-Z]+)${row + 1}"[^>]*?( t="s")?><v>([^<]*)</v>`, "g"))];
  const want = resCsv[row].split(",");
  expect("results as .xlsx: a README sheet, then the results sheet",
    sheets.length === 2 && sheets[0] === "README", sheets.join(", "));
  expect("results as .xlsx: LogIC50 is a number cell equal to the CSV value",
    cells.length >= 2 && !!cells[0][2] && sst[Number(cells[0][3])] === "LogIC50"
    && !cells[1][2] && Number(cells[1][3]) === Number(want[1]),
    `${cells.map((c) => `${c[1]}${c[2] ? " text" : ""} ${c[3]}`).join(" | ")}; CSV ${resCsv[row]}`);
}

// replicates -> Mean, SD, N as a new table (engine summary_convert)
await tableCommand("Convert…");
await page.getByLabel("New table holds").selectOption("mean_sd_n");
await page.getByRole("button", { name: "Create table" }).click();
await page.waitForFunction(() => document.querySelector(
  ".data-table input[aria-label='Drug A, Mean, row 1']"), null, { timeout: 30000 });
expect("converted table holds the mean", await teCellValue("Drug A, Mean, row 1") === "99.6");
expect("fit of the converted Mean/SD/N table: LogIC50 -6.983", await waitLogIC50("-6.983"));

// switch the imported table itself to Mean, SD, N and type the summaries
await navRow("Imported CSV").click();
await tableCommand("Format…");
await page.getByRole("combobox", { name: "Y values entered as" }).selectOption("mean_sd_n");
await page.getByRole("button", { name: "Apply" }).click();
for (let r = 0; r < REF_ROWS.length; r++) {
  const v = REF_ROWS[r];
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  await page.locator(`.data-table input[aria-label='Drug A, Mean, row ${r + 1}']`).fill(m.toPrecision(10));
  await page.locator(`.data-table input[aria-label='Drug A, SD, row ${r + 1}']`).fill(sd.toPrecision(10));
  await page.locator(`.data-table input[aria-label='Drug A, N, row ${r + 1}']`).fill("3");
}
expect("Mean/SD/N entry fits like the replicates: LogIC50 -6.983", await waitLogIC50("-6.983"));

// insert series into a new table's X, then show X as dates
await fileMenu(page, "New data table…");
await teDlg.locator('input[name="table-type"][value="xy"]').check();
await teDlg.getByLabel("Table name").fill("Series test");
await teDlg.getByRole("button", { name: "Create table" }).click();
await page.locator(".data-table input[aria-label='X, row 1']").click();
await tableCommand("Insert series…");
await page.getByLabel("First value").fill("0");
await page.getByRole("textbox", { name: "Increment" }).fill("0.5");
await page.getByLabel("Number of values").fill("12");
await page.getByRole("button", { name: "Insert series", exact: true }).click();
expect("insert series fills X and adds rows",
  await teCellValue("X, row 5") === "2" && await teCellValue("X, row 12") === "5.5");
await tableCommand("Format…");
await page.getByRole("combobox", { name: "X values are" }).selectOption("dates");
await page.getByRole("button", { name: "Apply" }).click();
await page.locator(".data-table input[aria-label='X, row 1']").fill("5 Mar 2024");
await page.locator(".data-table input[aria-label='Dataset A, Y1, row 1']").click();
expect("dates in X display in a standard form",
  await teCellValue("X, row 1") === "2024-03-05");

// --- graph formatting: Format Axes, pairwise brackets, undo, save ---
await fileMenu(page, "New data table…");
const colDialog = page.locator(".new-table-dialog");
await colDialog.locator('input[name="table-type"][value="column"]').check();
await colDialog.getByLabel("Example data").check();
await colDialog.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".stat-cols", { timeout: 30000 });
await page.locator(".analysis-select").selectOption("anova");
await page.waitForSelector(".result-card h3:has-text('ANOVA')", { timeout: 30000 });
await page.waitForTimeout(400);
const fmt = page.locator("dialog.fmt-dialog");
const plotLayout = () => page.evaluate(() => {
  const l = document.querySelector(".plot").layout;
  return {
    yaxis: { type: l.yaxis.type, range: l.yaxis.range, ef: l.yaxis.exponentformat },
    brackets: (l.annotations ?? []).filter((a) => a.name === "bracket-label").map((a) => a.text),
  };
});

// Format Axes: manual Y range on a log10 scale, power-of-ten numbering
await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Format axes…" }).click();
await fmt.getByLabel("Minimum").fill("10");
await fmt.getByLabel("Maximum").fill("100");
await fmt.getByLabel("Scale", { exact: true }).selectOption("log10");
await fmt.getByLabel("Format", { exact: true }).selectOption("power10");
await fmt.getByRole("button", { name: "Apply and close" }).click();
await page.waitForTimeout(500);
const axes = (await plotLayout()).yaxis;
expect("Format Axes: manual log10 Y range with power-of-ten numbering",
  axes.type === "log" && Math.abs(axes.range[0] - 1) < 1e-9
  && Math.abs(axes.range[1] - 2) < 1e-9 && axes.ef === "power", JSON.stringify(axes));

// Pairwise comparison brackets from the ANOVA's Tukey table
await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Pairwise comparisons…" }).click();
await fmt.getByLabel("Show comparison brackets on the graph").check();
await fmt.getByRole("button", { name: "Apply and close" }).click();
await page.waitForTimeout(500);
const brackets = (await plotLayout()).brackets;
expect("comparison brackets drawn with asterisks",
  brackets.length === 3 && brackets.some((t) => t.includes("**")), brackets.join(" "));
await page.getByRole("button", { name: "Undo" }).click();
await page.waitForTimeout(300);
expect("undo removes the brackets", (await plotLayout()).brackets.length === 0);
await page.getByRole("button", { name: "Redo" }).click();
await page.waitForTimeout(300);
expect("redo brings them back", (await plotLayout()).brackets.length === 3);

const [fmtDownload] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  fileMenu(page, "Save project"),
]);
const FMT_SAVED = join(tmp, `formatted-${fmtDownload.suggestedFilename()}`);
await fmtDownload.saveAs(FMT_SAVED);
checkSchema("Save project (formatted graph)", JSON.parse(readFileSync(FMT_SAVED, "utf8")));
const fmtGraph = JSON.parse(readFileSync(FMT_SAVED, "utf8")).sheets
  .find((s) => s.kind === "graph" && s.settings?.format?.comparisons?.show);
expect("graph format is saved with the project",
  fmtGraph?.settings.format.y?.scale === "log10", JSON.stringify(fmtGraph?.settings.format ?? null));

// --- project organisation: templates, analyze-like, consistent graph
// formats, sheet groups, floating notes; saved and reloaded ---------------
const orgDlg = page.locator(".new-table-dialog");
const orgNewXY = async (name) => {
  await fileMenu(page, "New data table…");
  await orgDlg.locator('input[name="table-type"][value="xy"]').check();
  await orgDlg.getByLabel("Table name").fill(name);
  await orgDlg.getByText("Example data").click();
  await orgDlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".results-table", { timeout: 60000 });
};
const orgHasLogIC50 = (want) => page.waitForFunction((w) => [...document
  .querySelectorAll(".results-table tr")].some((tr) => tr.textContent.includes("LogIC50")
  && tr.textContent.includes(w)), want, { timeout: 30000 }).then(() => true, () => false);
const orgSave = async (stem) => {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    fileMenu(page, "Save project"),
  ]);
  const path = join(tmp, `${stem}-${dl.suggestedFilename()}`);
  await dl.saveAs(path);
  const json = JSON.parse(readFileSync(path, "utf8"));
  checkSchema(`Save project (${stem})`, json);
  return { path, json };
};
const orgSheet = (json, name) => json.sheets.find((s) => s.name === name);

await orgNewXY("Org source");
// give its graph a distinctive format: manual Y range
await page.locator(".plot-card").getByRole("button", { name: "Settings" }).click();
await page.getByRole("button", { name: "Format axes…" }).click();
const orgFmt = page.locator("dialog.fmt-dialog");
await orgFmt.getByLabel("Minimum").fill("-10");
await orgFmt.getByLabel("Maximum").fill("120");
await orgFmt.getByRole("button", { name: "Apply and close" }).click();
await page.waitForTimeout(300);

// save it as a template (with its data), then create a table from it
await navRow("Org source").click({ button: "right" });
await page.getByRole("menuitem", { name: "Save family as template…" }).click();
const tplDlg = page.locator(".save-template-dialog");
await tplDlg.getByLabel("Template name").fill("Org IC50 template");
await tplDlg.getByRole("radio", { name: /With all the data/ }).check();
const [tplDl] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  tplDlg.getByRole("button", { name: "Download file" }).click(),
]);
const tplJson = JSON.parse(readFileSync(await tplDl.path(), "utf8"));
expect("template file holds the table, its analysis and its graph format",
  tplDl.suggestedFilename() === "org-ic50-template.odtemplate.json"
  && tplJson.opendose_template === 1 && tplJson.template.results[0]?.analysis === "nonlin"
  && tplJson.template.graphs[0]?.settings?.format?.y?.max === 120,
  tplDl.suggestedFilename());
await navRow("Org source").click({ button: "right" });
await page.getByRole("menuitem", { name: "Save family as template…" }).click();
await tplDlg.getByLabel("Template name").fill("Org IC50 template");
await tplDlg.getByRole("radio", { name: /With all the data/ }).check();
await tplDlg.getByRole("button", { name: "Save template" }).click();
await fileMenu(page, "New data table…");
await orgDlg.getByRole("radio", { name: "From a template" }).check();
await orgDlg.getByRole("radio", { name: /Org IC50 template/ }).check();
await orgDlg.getByLabel("Table name").fill("Org from template");
await orgDlg.getByRole("button", { name: "Create from template" }).click();
expect("a table made from the template runs its analysis (LogIC50 -6.983)",
  await navRow("Org from template").count() === 1 && await orgHasLogIC50("-6.983"));

// analyze and graph like: a second table copies Org source's analyses and graphs
await orgNewXY("Org target");
await navRow("Org target").click({ button: "right" });
await page.getByRole("menuitem", { name: "Analyze and graph like…" }).click();
await page.locator(".wand-dialog").getByRole("radio", { name: /Org source/ }).check();
await page.locator(".wand-dialog").getByRole("button", { name: "Analyze and graph" }).click();
await page.waitForTimeout(500);
expect("analyze-like adds a second fit to the table",
  await page.locator(".mode-switch [role=tab]").count() === 2);

// make the other XY graphs look like Org source's graph
await navRow("Graph of Org source").click({ button: "right" });
await page.getByRole("menuitem", { name: /Apply this format to graphs of this kind/ }).click();
await page.getByRole("alertdialog").getByRole("button", { name: "Apply format" }).click();

// group: Org target into a new group "Org batch"
await navRow("Org target").click({ button: "right" });
await page.getByRole("menuitem", { name: "Move to group…" }).click();
await page.locator(".group-dialog").getByRole("radio", { name: "A new group:" }).check();
await page.getByLabel("Name of the new group").fill("Org batch");
await page.locator(".group-dialog").getByRole("button", { name: "Move", exact: true }).click();
const orgInGroup = () => page.locator(
  ".nav-item[aria-label='Org batch (group)'] .nav-item[aria-label='Org target']").count();
expect("the table is listed inside its group", await orgInGroup() === 1);

// floating note on Org source
await navRow("Org source").click();
await fileMenu(page, "New floating note");
await page.locator(".floating-note textarea").first().waitFor({ state: "visible" });
await page.keyboard.type("Check the top plateau");
expect("the note shows as a chip above the sheet",
  (await page.locator(".note-chip").first().innerText()).includes("Check the top plateau"));

const orgSaved = await orgSave("organised");
const orgTarget = orgSheet(orgSaved.json, "Org target");
const orgGroup = (orgSaved.json.groups ?? []).find((g) => g.name === "Org batch");
const targetGraphs = orgSaved.json.sheets.filter((s) => s.kind === "graph"
  && s.parentId === orgTarget?.id);
expect("analyze-like copied the graph with its format; make-consistent restyled the rest",
  targetGraphs.length === 2 && targetGraphs.every((g) => g.settings?.format?.y?.max === 120)
  && new Set(orgSaved.json.sheets.map((s) => s.id)).size === orgSaved.json.sheets.length,
  JSON.stringify(targetGraphs.map((g) => g.settings?.format?.y ?? null)));
expect("the saved project holds the group and the note",
  orgGroup?.section === "data" && orgTarget?.groupId === orgGroup.id
  && orgSheet(orgSaved.json, "Org source")?.floatingNotes?.[0]?.text === "Check the top plateau");

// reopen the saved file, then reload the page and restore the session
await navRow("Org target").click({ button: "right" });
await page.getByRole("menuitem", { name: "Remove from group" }).click();
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', orgSaved.path);
await page.waitForTimeout(500);
await navRow("Org source").click();
expect("reopened file: group and note are back",
  await orgInGroup() === 1
  && (await page.locator(".note-chip").first().innerText()).includes("Check the top plateau"));
await page.waitForTimeout(1500); // autosave debounce
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector(".restore-banner", { timeout: 30000 });
await page.locator(".restore-banner").getByRole("button", { name: "Restore" }).click();
await page.waitForFunction(() => globalThis.__opendoseEngine?.state.phase === "ready", null, { timeout: 180000 });
await navRow("Org source").click();
expect("after a page reload the restored session keeps the group and the note",
  await orgInGroup() === 1
  && (await page.locator(".note-chip").first().innerText()).includes("Check the top plateau"));
await fileMenu(page, "New data table…");
await orgDlg.getByRole("radio", { name: "From a template" }).check();
expect("saved templates outlive the page (kept in this browser)",
  await orgDlg.getByRole("radio", { name: /Org IC50 template/ }).count() === 1);
await orgDlg.getByRole("button", { name: "Cancel" }).click();
// Ctrl/Cmd+K: go to a sheet by typing part of its name
await page.keyboard.press("Control+k");
await page.getByRole("combobox", { name: "Find a command or sheet" }).fill("org targ");
await page.keyboard.press("Enter");
expect("go to sheet opens the match",
  await page.locator(".nav-item.selected[aria-label='Org target']").count() >= 1);

// --- equation library: a built-in model listed by the engine -------------
// Native engine on the reference data (engine/tests/test_api.py REF_Y):
// asymmetric_5pl_log gives S = 0.7551 (LogEC50 -6.979).
await newExampleTable("xy");
expect("example XY table fits the reference 4PL: LogIC50 -6.983", await waitLogIC50("-6.983"));
const paramRow = (name) => page.waitForFunction((n) => [...document
  .querySelectorAll(".results-table tbody tr")]
  .find((tr) => tr.querySelector("th")?.textContent.trim() === n)?.innerText ?? false,
name, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
await page.getByRole("button", { name: /^Model:/ }).click();
await page.getByRole("combobox", { name: "Search models" }).fill("asymmetrical five log");
await page.getByRole("option", { name: /Asymmetrical \(five parameter\), X is log/ }).click();
const sRow = await paramRow("S");
expect("library model asymmetric_5pl_log fits: S = 0.7551", sRow.includes("0.7551"),
  sRow.replace(/\s+/g, " "));

// --- user-defined equation: the 4PL typed in reproduces the built-in fit --
await page.getByRole("button", { name: /^Model:/ }).click();
await page.getByRole("combobox", { name: "Search models" }).fill("own equation");
await page.getByRole("option", { name: /Enter your own equation/ }).click();
const eqDlg = page.getByRole("dialog", { name: "User-defined equation" });
await eqDlg.getByLabel("Name").fill("My 4PL");
await eqDlg.getByLabel("Equation", { exact: true })
  .fill("Y=Bottom + (Top-Bottom)/(1+10^((LogIC50-X)*HillSlope))");
await eqDlg.getByLabel(/X in this equation is log/).check();
await eqDlg.getByText("Equation is valid").waitFor({ timeout: 30000 });
await eqDlg.getByRole("button", { name: "Use this equation" }).click();
expect("user-defined 4PL: LogIC50 -6.983 (same as the built-in fit)",
  await waitLogIC50("-6.983"));
expect("methods text names the user-defined equation",
  (await page.locator(".methods-text p").first().innerText()).includes("“My 4PL”"));

// --- Welch / Brown-Forsythe ANOVA with Games-Howell (column example) ---
// Native: W(2, 9.931) = 80.71; Games-Howell Control vs. Treated A
// adjusted P = 0.0006337 (q = 7.914, Welch df 9.881).
await newExampleTable("column");
await page.waitForSelector(".stat-cols", { timeout: 30000 });
await page.locator(".analysis-select").selectOption("anova");
await page.getByLabel("Standard deviations").selectOption("unequal");
await page.waitForSelector(".result-card h3:has-text('SDs not assumed equal')", { timeout: 30000 });
const welchText = await page.locator(".pane-results .result-card").first().innerText();
expect("Welch ANOVA: W(2, 9.931) = 80.71", welchText.includes("W(2, 9.931) = 80.71"));
const ghRow = await page.locator(".results-table tr", { hasText: "Control vs. Treated A" }).first().innerText();
expect("Games-Howell Control vs. Treated A: adjusted P 6.337e-4", ghRow.includes("6.337e-4"),
  ghRow.replace(/\s+/g, " "));

// --- chi-square test for trend on a 6 x 2 table ---
// Altman (1991) shoe size vs. Caesarean section, as in
// engine/tests/test_contingency_extras.py: chi-square for trend 8.024.
await fileMenu(page, "New data table…");
const ctDlg = page.locator(".new-table-dialog");
await ctDlg.locator('input[name="table-type"][value="contingency"]').check();
await ctDlg.getByLabel("Table name").fill("Shoe size");
await ctDlg.getByLabel("Outcomes (columns)").fill("2");
await ctDlg.getByLabel("Groups (rows)").fill("6");
await ctDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");
const shoes = [[5, 17], [7, 28], [6, 36], [7, 41], [8, 46], [10, 140]];
for (let r = 0; r < shoes.length; r++) {
  for (let c = 0; c < 2; c++) {
    await page.locator(`.data-table input[aria-label="Outcome ${c + 1}, row ${r + 1}"]`)
      .fill(String(shoes[r][c]));
  }
}
await page.getByLabel(/Chi-square test for trend/).check();
await page.waitForSelector(".result-card h4:has-text('test for trend')", { timeout: 30000 });
const trendRow = await page.locator(".results-table tr", { hasText: "Chi-square for trend" }).innerText();
expect("chi-square for trend 8.024, df 1", trendRow.includes("8.024, 1"), trendRow.replace(/\s+/g, " "));

// --- Deming regression on a small XY table ---
// Native (and the closed form for lambda = 1): slope 1.991, Y intercept 0.067.
await fileMenu(page, "New data table…");
const dmDlg = page.locator(".new-table-dialog");
await dmDlg.locator('input[name="table-type"][value="xy"]').check();
await dmDlg.getByLabel("Table name").fill("Method comparison");
await dmDlg.getByLabel("Replicates per X").fill("1");
await dmDlg.getByLabel("Rows (X values)").fill("8");
await dmDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");
const DX = [1, 2, 3, 4, 5, 6, 7, 8], DY = [2.1, 3.9, 6.2, 7.8, 10.3, 11.9, 14.2, 15.8];
for (let r = 0; r < DX.length; r++) {
  await page.locator(`.data-table input[aria-label="X, row ${r + 1}"]`).fill(String(DX[r]));
  await page.locator(`.data-table input[aria-label="Dataset A, row ${r + 1}"]`).fill(String(DY[r]));
}
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Deming regression/ }).click();
const slopeRow = await paramRow("Slope");
expect("Deming regression: slope 1.991", slopeRow.includes("1.991"), slopeRow.replace(/\s+/g, " "));
expect("Deming graph draws the points and the line",
  await page.locator(".plot .scatterlayer .trace").count() === 2);

// --- assay modules: growth, tumour growth, AUC, synergy, volcano, clustering
// Native numbers from the engine (engine/tests): Growthcurver well A1
// logistic K = 1.118657 → doubling time ln 2 / K = 0.6196 h; SynergyFinder
// vignette block 1 Bliss summary 10.86; trapezoid area 7 of (0,0) (1,2)
// (2,4) (3,2); average-linkage leaf order A, C, B, D / Z, X, Y (scipy).
const assayTemplate = async (tpl, name) => {
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.getByRole("radio", { name: "From a template" }).check();
  await dlg.getByRole("radio", { name: new RegExp(tpl) }).check();
  await dlg.getByLabel("Table name").fill(name);
  await dlg.getByRole("button", { name: "Create from template" }).click();
};
const resultsText = () => page.locator(".pane-results").first().innerText();
await assayTemplate("Bacterial growth curve", "Growth A1");
expect("growth curve (Growthcurver A1): logistic doubling time 0.6196 h",
  await page.waitForFunction(() => [...document.querySelectorAll(".results-table tr")]
    .some((tr) => /^A1\s+0\.6196 h/.test(tr.innerText.trim())), null, { timeout: 90000 })
    .then(() => true, () => false));
expect("growth curve: K = 1.119 from the same fit", (await resultsText()).includes("K\t1.119"));
expect("growth graph draws the points and the fitted curve",
  await page.locator(".plot .scatterlayer .trace").count() === 2);

await assayTemplate("Drug combination matrix", "Combination");
const blissRow = await page.locator(".results-table tr", { hasText: "Bliss (bliss independence)" })
  .first().innerText({ timeout: 90000 }).catch(() => "");
expect("synergy (SynergyFinder vignette block): Bliss summary score 10.86",
  blissRow.includes("10.86"), blissRow.replace(/\s+/g, " "));
// The landscapes draw after the results sheet; wait for them.
await page.waitForFunction(
  () => document.querySelectorAll(".plot .heatmaplayer .hm").length === 4
    && document.querySelectorAll(".plot .colorbar").length === 1,
  { timeout: 30000 }).catch(() => {});
expect("synergy: four landscapes on one diverging scale (one colour bar)",
  await page.locator(".plot .heatmaplayer .hm").count() === 4
  && await page.locator(".plot .colorbar").count() === 1);
expect("synergy: Chou-Talalay table with combination indices",
  (await resultsText()).includes("Combination index per dose pair") || (await page.locator(".results-table", { hasText: "Interpretation" }).count()) === 1);
await page.locator(".graph-select").selectOption("synergy_fa_ci");
// The example's drug-1 median-effect line slopes the wrong way (r < 0),
// so the engine withholds every combination index and the plot says why.
expect("synergy: Fa-CI plot draws the combinations or says why they are withheld",
  await appears(page.locator(".plot .scatterlayer .trace"), 8000)
  || await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.layout?.annotations ?? [])
    .some((a) => /withheld/.test(a.text ?? "")), null, { timeout: 15000 }).then(() => true, () => false));

// AUC by trapezoid on a tiny XY table
await fileMenu(page, "New data table…");
const aucDlg = page.locator(".new-table-dialog");
await aucDlg.locator('input[name="table-type"][value="xy"]').check();
await aucDlg.getByLabel("Table name").fill("Tiny curve");
await aucDlg.getByLabel("Replicates per X").fill("1");
await aucDlg.getByLabel("Rows (X values)").fill("4");
await aucDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");
const AX = [0, 1, 2, 3], AY = [0, 2, 4, 2];
for (let r = 0; r < 4; r++) {
  await page.locator(`.data-table input[aria-label="X, row ${r + 1}"]`).fill(String(AX[r]));
  await page.locator(`.data-table input[aria-label="Dataset A, row ${r + 1}"]`).fill(String(AY[r]));
}
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Assay: Area under the curve/ }).click();
const areaRow = await page.locator(".results-table tbody tr", { hasText: "to 3" }).first()
  .innerText({ timeout: 60000 }).catch(() => "");
expect("AUC of a tiny table by trapezoid: area 7", areaRow.split("\t")[1] === "7", areaRow.replace(/\s+/g, " "));
expect("AUC graph shades the area and draws the baseline",
  await page.evaluate(() => {
    const d = document.querySelector(".plot-card .plot");
    return !!d?.data?.some((t) => t.fill === "toself") && (d.layout?.shapes ?? []).length >= 1;
  }));

// Clustering leaf order on a 4 × 3 grouped matrix
await fileMenu(page, "New data table…");
const clDlg = page.locator(".new-table-dialog");
await clDlg.locator('input[name="table-type"][value="grouped"]').check();
await clDlg.getByLabel("Table name").fill("Cluster 4x3");
const clShape = clDlg.locator(".field-num input");
await clShape.nth(0).fill("3");
await clShape.nth(1).fill("1");
await clShape.nth(2).fill("4");
await clDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");
const CM = [[1, 2, 3], [8, 9, 10], [1.5, 2.5, 2.5], [9, 8, 11]];
for (let r = 0; r < 4; r++) {
  await page.locator(`.data-table input[aria-label="Row ${r + 1} title"]`).fill("ABCD"[r]);
  for (let d = 0; d < 3; d++) {
    await page.locator(`.data-table input[aria-label="Dataset ${"ABC"[d]}, row ${r + 1}"]`).fill(String(CM[r][d]));
  }
}
for (let d = 0; d < 3; d++) await page.locator(`input[aria-label="Dataset ${d + 1} title"]`).fill("XYZ"[d]);
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Assay: Clustered heat map/ }).click();
await page.locator(".controls").getByLabel("Standardise", { exact: true }).selectOption("none");
expect("clustered heat map: row leaf order A, C, B, D (average linkage, scipy)",
  await page.waitForFunction(() => document.querySelector(".pane-results")?.textContent
    ?.includes("Row orderA, C, B, D"), null, { timeout: 60000 }).then(() => true, () => false));
expect("clustered heat map: column leaf order Z, X, Y",
  (await resultsText()).includes("Column order\tZ, X, Y"));
expect("clustered heat map draws both dendrograms beside the cells",
  await page.evaluate(() => {
    const d = document.querySelector(".plot-card .plot");
    return !!d?.layout?.xaxis2 && !!d?.layout?.xaxis3 && d.data.filter((t) => t.xaxis === "x2").length === 2
      && d.data.filter((t) => t.xaxis === "x3").length === 3;
  }));

// Volcano from an imported table: Benjamini-Hochberg, 19 up and 12 down
await assayTemplate("Fold-change table", "DE table");
expect("volcano from a table (BH-adjusted P < 0.05, |log2FC| ≥ 1): 19 up, 12 down",
  await page.waitForFunction(() => {
    const t = document.querySelector(".pane-results")?.textContent ?? "";
    return t.includes("Up19") && t.includes("Down12");
  }, null, { timeout: 60000 }).then(() => true, () => false));
// the graph redraws after the results pane: wait for its labels
expect("volcano labels the top ten hits",
  await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.layout?.annotations ?? [])
    .filter((a) => a.showarrow).length === 10, null, { timeout: 30000 }).then(() => true, () => false));
await page.getByRole("button", { name: "Create a table of the hits" }).click();
expect("volcano: linked table of the 31 hits",
  await page.waitForFunction(() => Number(document.querySelector(".data-table table")?.dataset.rows) >= 31,
    null, { timeout: 30000 }).then(() => true, () => false));

// Tumour growth: long format in, mixed model, AUC per animal, time to endpoint
await assayTemplate("Tumour growth study", "Tumour study");
expect("tumour growth: mixed model of log volume with the interaction and GG ε",
  await page.waitForFunction(() => [...document.querySelectorAll(".results-table tr")]
    .some((tr) => tr.innerText.startsWith("Day × Group")), null, { timeout: 90000 })
    .then(() => true, () => false));
expect("tumour growth: the per-day t test warning cites its source",
  (await page.locator(".controls").innerText()).includes("Oberg et al. 2021"));
await page.locator(".assay-guide li", { hasText: "Area under each animal" }).getByRole("button").click();
expect("tumour growth: AUC per animal compared by one-way ANOVA, F(2, 21) = 26.56",
  await page.waitForFunction(() => document.querySelector(".pane-results")?.textContent
    ?.includes("F(2, 21) = 26.56"), null, { timeout: 60000 }).then(() => true, () => false));
await page.getByRole("button", { name: "Create the AUC column table" }).click();
expect("tumour growth: linked AUC column table opens with its one-way ANOVA",
  await page.waitForSelector(".result-card h3:has-text('Ordinary one-way ANOVA')", { timeout: 60000 })
    .then(() => true, () => false));
await navRow("Tumour study").click();
await page.locator(".mode-switch [role=tab]", { hasText: "Growth model" }).click();
await page.locator(".assay-guide li", { hasText: "Time to an endpoint" }).getByRole("button").click();
expect("tumour growth: time to 1000 mm³, log-rank χ²(2) = 29.42",
  await page.waitForFunction(() => document.querySelector(".pane-results")?.textContent
    ?.includes("χ²(2) = 29.42"), null, { timeout: 60000 }).then(() => true, () => false));
await page.getByRole("button", { name: "Create the survival table" }).click();
expect("tumour growth: linked survival table runs Kaplan-Meier",
  await appears(page.locator(".plot .scatterlayer .trace"), 60000));

// --- guidance: "Which test?" wizard, results chips, fit banner -----------
// The column example (3 groups of 6) answered "each vs a control" is an
// ordinary one-way ANOVA with Dunnett's comparisons, opened on the table.
await newExampleTable("column");
await page.waitForSelector(".stat-cols", { timeout: 30000 });
expect("results chips render on a results sheet (n per group, normality)",
  await page.waitForFunction(() => {
    const t = document.querySelector(".guide-chips")?.textContent ?? "";
    return t.includes("n = 6 per group") && t.includes("Normality");
  }, null, { timeout: 30000 }).then(() => true, () => false));
await openChecks();
await page.locator(".guide-chip", { hasText: "n = 6 per group" }).click();
expect("a chip expands to advice with a Learn more link",
  await page.locator(".guide-chip-detail").getByRole("button", { name: /Learn more/ }).count() === 1);
const tabsBefore = await page.locator(".mode-switch [role=tab]").count();
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Help me choose/ }).click();
const wt = page.locator("dialog.which-test");
await wt.waitFor({ timeout: 10000 });
expect("wizard reads the table: three groups preselected",
  await wt.getByRole("radio", { name: "Three or more" }).isChecked());
await wt.getByText("Each vs a control", { exact: true }).click();
expect("wizard recommends an ordinary one-way ANOVA with Dunnett",
  (await wt.locator(".wt-test").innerText()) === "Ordinary one-way ANOVA"
  && (await wt.locator(".wt-result").innerText()).includes("Dunnett"),
  await wt.locator(".wt-test").innerText());
expect("wizard ran the data checks (n per group 6, 6, 6)",
  (await wt.locator(".wt-checks").innerText()).includes("6, 6, 6"));
await wt.getByRole("button", { name: /^Open on/ }).click();
await page.waitForSelector(".result-card h3:has-text('Ordinary one-way ANOVA')", { timeout: 30000 });
{
  const tabsAfter = await page.locator(".mode-switch [role=tab]").count();
  const mcTitle = await page.locator(".pane-results .result-card h4").first().innerText();
  expect("wizard created the analysis sheet, pre-configured (Dunnett)",
    tabsAfter === tabsBefore + 1 && /dunnett/i.test(mcTitle),
    `${tabsBefore} -> ${tabsAfter} tabs; ${mcTitle}`);
}
expect("why-your-number-may-differ note under the results",
  (await page.locator(".guide-differ summary").innerText()).includes("Why your number may differ"));

// A flat response defines no curve: the fit banner says so in plain words.
await fileMenu(page, "New data table…");
const flatDlg = page.locator(".new-table-dialog");
await flatDlg.locator('input[name="table-type"][value="xy"]').check();
await flatDlg.getByLabel("Table name").fill("Flat response");
await flatDlg.getByLabel("Replicates per X").fill("1");
await flatDlg.getByLabel("Rows (X values)").fill("6");
await flatDlg.getByRole("button", { name: "Create table" }).click();
await page.waitForSelector(".grid-toolbar");
const FX = ["1e-9", "1e-8", "1e-7", "1e-6", "1e-5", "1e-4"];
const FY = [50.2, 49.8, 50.5, 49.6, 50.1, 50.3];
for (let r = 0; r < FX.length; r++) {
  await page.locator(`.data-table input[aria-label="X, row ${r + 1}"]`).fill(FX[r]);
  await page.locator(`.data-table input[aria-label="Dataset A, row ${r + 1}"]`).fill(String(FY[r]));
}
// No trend: a new table waits for a model; "Fit a curve" asks for the fit.
expect("a flat response waits for a model (Choose a model)",
  await appears(page.locator(".choose-model")));
await page.locator(".choose-model").getByRole("button", { name: "Fit a curve" }).click();
await page.keyboard.press("Escape");
await openChecks();
expect("ambiguous fit banner with concrete fixes for a flat dataset",
  await page.waitForSelector("[data-banner='fit-ambiguous']", { timeout: 60000 })
    .then(async (b) => (await b.innerText()).includes("Constrain the plateau"), () => false));

// --- first run: the example, paste anywhere, the last session, the tour (fresh browser state) ---
{
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const p2 = await ctx2.newPage();
  p2.on("pageerror", (e) => errors.push(`pageerror (first run): ${e.message}`));
  await p2.goto(baseUrl, { waitUntil: "domcontentloaded" });
  const exampleBanner = p2.locator(".example-banner");
  expect("a first visit lands on the example with its shipped result, labelled Example data",
    await exampleBanner.waitFor({ timeout: 60000 }).then(() => true, () => false)
    && (await exampleBanner.innerText()).includes("Example data")
    && (await exampleBanner.innerText()).includes("Paste a block from Excel anywhere on this page.")
    && await p2.locator(".answer-figure").first().isVisible()
    && await p2.locator(".start-screen").count() === 0);
  expect("at 1400 x 1000 the IC50 is on screen without scrolling",
    await p2.locator(".answer-figure").first().evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
  const chips = p2.getByRole("group", { name: "Examples" });
  await chips.getByRole("button", { name: "Contingency" }).click();
  expect("an example chip switches to that example",
    await p2.getByRole("group", { name: "Examples" }).getByRole("button", { name: "Contingency" })
      .getAttribute("aria-pressed") === "true"
    && await p2.getByRole("treeitem", { name: "Contingency example", exact: true })
      .getAttribute("aria-selected") === "true");
  await p2.getByRole("group", { name: "Examples" }).getByRole("button", { name: "Dose-response" }).click();
  // Ctrl/Cmd+V outside a field: a "Rep" header and an Excel error value.
  const pasteOnPage = (t) => p2.evaluate((text) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, t);
  await pasteOnPage("Conc\tRep 1\tRep 2\tRep 3\n0.001\t98\t101\t99\n0.01\t95\t97\t#DIV/0!\n"
    + "0.1\t70\t66\t72\n1\t30\t35\t28\n10\t5\t8\t6\n");
  const pasteBanner = p2.locator(".paste-banner");
  const pasteText = await pasteBanner.waitFor({ timeout: 10000 }).then(() => pasteBanner.innerText(), () => "");
  expect("a paste outside a field replaces the example: read as XY, with the reason and the replicates",
    pasteText.includes("5 rows pasted, read as an XY table.") && pasteText.includes("equal fold steps")
    && pasteText.includes("Rep 1 to Rep 3 read as 3 replicates of one data set")
    && await p2.getByRole("treeitem", { name: "Pasted data", exact: true }).count() === 1
    && await p2.getByRole("treeitem", { name: "Contingency example", exact: true }).count() === 0,
    pasteText.slice(0, 200));
  expect("the paste banner counts the Excel error value read as an empty cell",
    pasteText.includes("1 Excel error value (#DIV/0!) read as an empty cell.")
    && await p2.locator('.data-table input[aria-label="Data set A, Rep 3, row 2"]').inputValue() === "",
    pasteText);
  expect("the paste banner's primary action names the analysis (Fit the curve)",
    await pasteBanner.getByRole("button", { name: "Fit the curve" }).count() === 1);
  await pasteBanner.getByRole("button", { name: "Undo, restore the example" }).click();
  expect("Undo restores the example",
    await exampleBanner.waitFor({ timeout: 10000 }).then(() => true, () => false)
    && await p2.getByRole("treeitem", { name: "Pasted data", exact: true }).count() === 0
    && await p2.getByRole("treeitem", { name: "Survival example", exact: true }).count() === 1);
  // P-05 on the first-run path: paste anywhere reads the clipboard's HTML
  // as the grid does. The acceptance column (e2e-fixtures/clipboard, shown
  // 0.12, 0.23, 0.35 for openpyxl's 0.123456, 0.234567, 0.345678) from
  // every app: the table holds the stored values, the banner says how many
  // cells were shown rounded; text alone is today's paste; HTML that does
  // not line up falls back to the text and says so.
  {
    expect("a text-only paste anywhere says nothing about rounding", !/shown rounded|full values/.test(pasteText), pasteText);
    const CLIP = join(here, "..", "e2e-fixtures", "clipboard");
    const clip = (f) => readFileSync(join(CLIP, f), "utf8");
    const want = JSON.parse(clip("expected.json")).column.map((r) => r[0].value);
    const pasteClipOnPage = (text, html) => p2.evaluate(([t, h]) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const dt = new DataTransfer();
      dt.setData("text/plain", t);
      if (h) dt.setData("text/html", h);
      document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, [text, html]);
    const cells = () => Promise.all([1, 2, 3].map((r) =>
      p2.locator(`.data-table input[aria-label="Group A, row ${r}"]`).inputValue()));
    const undo = async () => {
      await pasteBanner.getByRole("button", { name: "Undo, restore the example" }).click();
      await exampleBanner.waitFor({ timeout: 10000 });
    };
    for (const [file, app] of [["excel-windows", "Excel"], ["excel-mac", "Excel"], ["sheets", "Google Sheets"],
      ["calc", "LibreOffice Calc"]]) {
      await pasteClipOnPage(clip(`column.${file}.txt`), clip(`column.${file}.html`));
      const note = await pasteBanner.locator("[data-part='rounded']").innerText({ timeout: 10000 }).catch(() => "");
      const got = await cells();
      expect(`P-05 first run: ${file}'s column pasted anywhere holds ${want.join(", ")} and the banner says 3 cells were shown rounded in ${app}`,
        got.map(Number).join(",") === want.join(",")
        && note === `3 cells were shown rounded in ${app}; the full values were used.`, `${got.join(",")} | ${note}`);
      await undo();
    }
    await pasteClipOnPage(clip("column.excel-windows.txt"), clip("column.mismatch.html"));
    const misNote = await pasteBanner.locator("[data-part='fullValuesIgnored']").innerText({ timeout: 10000 }).catch(() => "");
    const misCells = await cells();
    expect("P-05 first run: HTML that does not line up with the text: the values as shown, and the banner says why",
      misCells.join(",") === "0.12,0.23,0.35"
      && misNote === "The full values from Excel did not line up with the pasted text, so the values as shown were used.",
      `${misCells.join(",")} | ${misNote}`);
    await undo();
  }
  // The same dose series pasted into the example's grid, read as Column,
  // then back as XY and confirmed.
  await p2.evaluate((text) => {
    const el = document.querySelector('.data-table input[aria-label="X, row 1"]');
    el.focus();
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, "Conc\tRep 1\tRep 2\n0.001\t98\t101\n0.01\t95\t97\n0.1\t70\t66\n1\t30\t35\n10\t5\t8");
  await pasteBanner.waitFor({ timeout: 10000 });
  await pasteBanner.getByLabel("Read as").selectOption("column");
  await pasteBanner.getByRole("button", { name: "Compare the groups" }).click();
  expect("a block pasted into the example's grid replaces it; Read as reads it again (Column)",
    (await pasteBanner.innerText()).includes("read as a Column table")
    && await p2.getByRole("treeitem", { name: "Pasted data", exact: true }).count() === 1
    && await p2.getByRole("treeitem", { name: "Dose response", exact: true }).count() === 0);
  await pasteBanner.getByLabel("Read as").selectOption("xy");
  await pasteBanner.getByRole("button", { name: "Fit the curve" }).click();
  await pasteBanner.getByRole("button", { name: "Fit the curve" }).click();
  expect("the verb on the guessed type confirms it and closes the banner",
    await pasteBanner.waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false)
    && await p2.locator('.data-table input[aria-label="X, row 3"]').inputValue() === "0.1");
  // live results first (the engine has booted), then the autosave debounce
  await p2.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  await p2.waitForTimeout(1500);
  // With a session saved, the next visit reopens it directly: no example,
  // no restore banner.
  await p2.reload({ waitUntil: "domcontentloaded" });
  await p2.locator(".data-table").waitFor({ timeout: 60000 });
  expect("a later visit reopens the last session directly",
    await p2.getByRole("treeitem", { name: "Pasted data", exact: true }).count() === 1
    && await p2.locator(".example-banner").count() === 0
    && await p2.locator(".restore-banner").count() === 0);
  // Help › Open the example project asks first, then opens it.
  await p2.keyboard.press("Control+/");
  await p2.getByRole("complementary", { name: "Help" })
    .getByRole("button", { name: "Open the example project…" }).click();
  await p2.getByRole("alertdialog").getByRole("button", { name: "Open the example" }).click();
  expect("Help opens the example project after asking",
    await exampleBanner.waitFor({ timeout: 10000 }).then(() => true, () => false)
    && await p2.getByRole("treeitem", { name: "Pasted data", exact: true }).count() === 0);
  await p2.keyboard.press("Control+/");
  const help = p2.getByRole("complementary", { name: "Help" });
  await help.getByRole("searchbox", { name: "Search help" }).fill("hazard");
  expect("Help (Ctrl+/) searches the explainers",
    (await help.locator(".help-topics li").first().innerText()).includes("Log-rank"));
  await help.getByRole("searchbox", { name: "Search help" }).fill("");
  await help.getByRole("button", { name: "Take the tour" }).click();
  expect("Help starts the tour",
    await p2.locator(".tour-card").waitFor({ timeout: 10000 }).then(() => true, () => false)
    && (await p2.locator(".tour-count").innerText()) === "Step 1 of 5");
  await p2.locator(".tour-next").click();
  expect("tour Next moves to step 2 (Analyze)",
    (await p2.locator(".tour-count").innerText()) === "Step 2 of 5");
  await p2.getByRole("button", { name: "Skip tour" }).click();
  expect("Skip closes the tour", await p2.locator(".tour-card").count() === 0);
  await ctx2.close();
}

// --- phone width (390 px): the fixes of the 2026-10-04 smoke pass ---
{
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p3 = await ctx3.newPage();
  p3.on("pageerror", (e) => errors.push(`pageerror (phone): ${e.message}`));
  await p3.goto(url, { waitUntil: "domcontentloaded" });
  await p3.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  const tops = await p3.evaluate(() => ["Find a command or sheet", "Undo", "Redo"].map((n) =>
    Math.round(document.querySelector(`header [aria-label="${n}"]`)?.getBoundingClientRect().top ?? -99))
    .concat([...document.querySelectorAll("header .hdr-menu")]
      .map((b) => Math.round(b.getBoundingClientRect().top))));
  expect("phone header: find, undo, redo, File and View on one row",
    tops.length === 5 && tops.every((t) => t >= 0 && Math.abs(t - tops[0]) <= 4), tops.join(", "));
  // the equation editor fits the phone: each parameter stacks its initial
  // value and constraint, so the dialog never scrolls sideways
  await p3.getByRole("button", { name: /^Model:/ }).click();
  await p3.getByRole("combobox", { name: "Search models" }).fill("own equation");
  await p3.getByRole("option", { name: /Enter your own equation/ }).click();
  const eqd = p3.getByRole("dialog", { name: "User-defined equation" });
  await eqd.getByLabel("Equation", { exact: true }).fill("Y' = Dose*ka/V*exp(-ka*X) - ke*Y\nY(0) = 0");
  await eqd.getByText("Equation is valid").waitFor({ timeout: 60000 });
  await eqd.getByLabel("Dose default constraint").selectOption("between");
  const eqFit = await eqd.evaluate((d) => {
    const body = d.querySelector(".eq-editor")?.closest("form, .modal-body, dialog") ?? d;
    const r = d.getBoundingClientRect();
    return { left: Math.round(r.left), right: Math.round(r.right), scroll: d.scrollWidth - d.clientWidth,
      inner: body.scrollWidth - body.clientWidth };
  });
  expect("phone: the equation editor's parameters fit the dialog (no sideways scroll)",
    eqFit.left >= 0 && eqFit.right <= 390 && eqFit.scroll <= 0 && eqFit.inner <= 0, JSON.stringify(eqFit));
  await p3.keyboard.press("Escape");
  await p3.waitForTimeout(300);
  await viewMenu(p3, "Preferences…");
  const prefsBox = await p3.getByRole("dialog", { name: "Preferences" }).boundingBox();
  expect("phone: Preferences open from View and stay on screen",
    !!prefsBox && prefsBox.x >= 0 && prefsBox.x + prefsBox.width <= 390, JSON.stringify(prefsBox));
  await p3.keyboard.press("Escape");
  await p3.mouse.click(200, 700);
  // the navigator drawer is a modal dialog: the page behind is inert,
  // Escape closes it and gives focus back to the toggle
  const navToggle = p3.getByRole("button", { name: "Show or hide the sheet navigator" });
  await navToggle.click();
  const drawer = p3.getByRole("dialog", { name: "Project navigator" });
  await drawer.waitFor();
  expect("phone: the open drawer makes the header and the sheet inert",
    await p3.locator("header[inert]").count() === 1 && await p3.locator(".workbench[inert]").count() === 1);
  await p3.keyboard.press("Escape");
  await p3.waitForTimeout(400);
  expect("phone: Escape closes the drawer and focus returns to its toggle",
    await p3.locator(".navigator.drawer-open").count() === 0
    && await navToggle.evaluate((el) => el === document.activeElement));
  // choosing a sheet in the drawer closes the drawer
  await navToggle.click();
  await drawer.waitFor();
  await drawer.locator(".nav-item.nk-sheet > .nav-row").first().click();
  await p3.waitForTimeout(800);
  expect("phone: choosing a sheet closes the navigator drawer",
    await p3.locator(".navigator.drawer-open").count() === 0);
  await fileMenu(p3, "New data table…");
  const pdlg = p3.locator(".new-table-dialog");
  await pdlg.locator('input[name="table-type"][value="grouped"]').check();
  await pdlg.getByLabel("Example data").check();
  await pdlg.getByRole("button", { name: "Create table" }).click();
  await p3.waitForTimeout(800);
  // grouped legend: n per cell (3), as the chip says
  await p3.waitForSelector(".report-legend p", { timeout: 60000 });
  const gLegend = await p3.locator(".report-legend p").innerText();
  expect("grouped legend counts n per cell", gLegend.includes("n = 3 per group"), gLegend);
  // the Analyze menu stays on screen
  await p3.getByRole("button", { name: "Analyze", exact: true }).click();
  const menuBox = await p3.locator(".analyze-menu").boundingBox();
  expect("phone: the Analyze menu stays on screen",
    !!menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= 391, JSON.stringify(menuBox));
  await p3.keyboard.press("Escape");
  await ctx3.close();
}
{
  // A long checkbox label wraps beside its box (column statistics extras).
  await newExampleTable("column");
  await page.waitForSelector(".stat-cols", { timeout: 30000 });
  const align = await page.evaluate(() => {
    const row = [...document.querySelectorAll(".check-row")].find((l) => l.textContent.includes("10th/90th"));
    if (!row) return null;
    const box = row.querySelector("input").getBoundingClientRect();
    const text = row.querySelector("span").getBoundingClientRect();
    return Math.abs(box.top - text.top);
  });
  expect("a checkbox stays on the first line of its wrapped label", align !== null && align < 12, String(align));
}

// --- reporting (src/report): effect size, results sentence, legend,
// estimation plot, journal checklists, history, P-value style ---
// Native engine on the column example (engine/opendose, seed 12345):
// unpaired t test Control vs. Treated A: Cohen's d = -3.231, 95% CI
// -4.996 to -1.403 (noncentral t); estimation (shared control, 5000 BCa
// resamples): Treated A - Control 5.2 [3.533, 6.917], Treated B -
// Control 11.53 [9.967, 13.13].
await newExampleTable("column");
await page.waitForSelector(".stat-cols", { timeout: 30000 });
await page.locator(".analysis-select").selectOption("ttest");
await page.waitForSelector(".effect-card", { timeout: 30000 });
const dRow = (await page.locator(".effect-card .es-preferred").first().innerText()).replace(/\s+/g, " ");
expect("effect size: Cohen's d -3.231, 95% CI -4.996 to -1.403 (native)",
  dRow.includes("Cohen's d (pooled SD)") && dRow.includes("-3.231") && dRow.includes("-4.996 to -1.403"), dRow);
const sentence = await page.locator(".report-sentence p").innerText();
expect("results sentence names the test, df and exact P", sentence.includes("unpaired t test, two-tailed")
  && sentence.includes("t = 5.596, df = 10") && sentence.includes("P = 0.0002"), sentence);
const legendText = await page.locator(".report-legend p").innerText();
expect("figure legend states n and the test", legendText.includes("n = 6 per group")
  && legendText.includes("unpaired t test"), legendText);
await page.getByRole("button", { name: "Journal checklists" }).click();
const ck = page.getByRole("dialog", { name: "Journal checklists" });
await ck.waitFor({ timeout: 15000 });
const met = await ck.locator(".checklist li.met").count();
const unmet = await ck.locator(".checklist li.unmet").count();
const unmetReason = await ck.locator(".checklist li.unmet .ck-reason").first().innerText();
expect("checklist shows ticked and unticked items with reasons", met >= 1 && unmet >= 1 && unmetReason.length > 10,
  `${met} met, ${unmet} not met; "${unmetReason}"`);
await ck.getByRole("tab", { name: /ARRIVE/ }).click();
expect("ARRIVE Essential 10 items (1 to 5, 7, 8, 10), sex as a biological variable and protocol registration (item 19) listed",
  (await ck.locator(".checklist li").count()) === 10);
// P-09: source data per figure come from a page layout (P-65); this
// table's graph is on none, so eLife "Source data available" is not met
// and offers to make one (e2e-export checks it met once a layout holds it)
await ck.getByRole("tab", { name: /eLife/ }).click();
const srcItem = ck.locator(".checklist li").filter({ hasText: "Source data available" });
const srcText = (await srcItem.innerText()).replace(/\s+/g, " ");
expect("eLife source data: not met while no layout holds the graph, and says why",
  (await srcItem.getAttribute("data-status")) === "unmet"
  && srcText.includes("none holds a graph of this table yet"), srcText);
expect("eLife source data offers to make a page layout",
  await srcItem.getByRole("button", { name: "Make a page layout" }).isVisible());
await ck.getByRole("button", { name: "Close" }).click();
await page.getByRole("button", { name: "History" }).click();
const hist = page.getByRole("dialog", { name: "History" });
await hist.waitFor({ timeout: 15000 });
const histText = await hist.innerText();
expect("history lists options with defaults and the table fingerprint",
  histText.includes("ttestKind") && histText.includes("default") && /fnv1a64:[0-9a-f]{16}/.test(histText));
await hist.getByRole("button", { name: "Close" }).click();
// estimation plot from the Analyze menu (Cumming: shared control)
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /Estimation plot/ }).click();
await page.waitForSelector(".estimation-results", { timeout: 60000 });
const estRows = (await page.locator(".estimation-results tbody tr").allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
expect("estimation: Treated A - Control 95% BCa CI 3.533 to 6.917 (native, seed 12345)",
  estRows.some((t) => t.includes("Treated A minus Control") && t.includes("3.533 to 6.917")), estRows.join(" | "));
expect("estimation: Treated B - Control 95% BCa CI 9.967 to 13.13 (native)",
  estRows.some((t) => t.includes("Treated B minus Control") && t.includes("9.967 to 13.13")));
await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.data ?? [])
  .filter((t) => t.fill === "toself").length === 2, null, { timeout: 30000 });
expect("Cumming plot draws two bootstrap half-violins", true);
await page.getByLabel("Design").selectOption("two_group");
await page.waitForFunction(() => document.querySelector(".plot-card .plot")?.layout?.yaxis2?.overlaying === "y",
  null, { timeout: 30000 });
expect("Gardner-Altman plot: difference axis overlays the data axis", true);
const gaRows = (await page.locator(".estimation-results tbody tr").allInnerTexts()).join(" ");
expect("Gardner-Altman CI matches the native run", gaRows.includes("3.533 to 6.917"), gaRows.replace(/\s+/g, " "));
// P-value style: APA everywhere (tables and sentences), then back
await viewMenu(page, "Preferences…");
await page.getByLabel("P-value style (tables, sentences, legends)").selectOption("apa");
await page.keyboard.press("Escape");
// The column analysis' tab is named after its test (here a t test).
await page.getByRole("tab", { name: "t test" }).click();
await page.waitForSelector(".report-sentence p", { timeout: 15000 });
const apa = await page.locator(".report-sentence p").innerText();
const pRow = await page.locator(".results-table tr", { hasText: "P value (two-tailed)" }).first().innerText();
expect("APA style: sentence and results table follow the preference",
  apa.includes("t(10) = 5.60, p < .001") && apa.includes("d = 3.23, 95% CI [1.40, 5.00]") && pRow.includes("< .001"),
  `${apa.slice(0, 120)} | ${pRow.replace(/\s+/g, " ")}`);
await viewMenu(page, "Preferences…");
await page.getByLabel("P-value style (tables, sentences, legends)").selectOption("graphpad");
await page.keyboard.press("Escape");

// --- .pzfx export and re-import ---
// The "Imported CSV" table was switched to Mean, SD, N above: it must
// come back as a summary table that fits the same (LogIC50 -6.983).
await navRow("Imported CSV").click({ button: "right" });
const [pzOne] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  page.getByRole("menuitem", { name: "Export this table as .pzfx" }).click(),
]);
const pzOnePath = join(tmp, pzOne.suggestedFilename());
await pzOne.saveAs(pzOnePath);
const pzOneXml = readFileSync(pzOnePath, "utf8");
expect("table exported as .pzfx with the Mean/SD/N format",
  pzOne.suggestedFilename() === "imported-csv.pzfx" && pzOneXml.includes('YFormat="SDN"')
  && pzOneXml.includes("<Title>Imported CSV</Title>"), pzOne.suggestedFilename());
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', pzOnePath);
await page.waitForFunction(() => document.querySelector(
  ".data-table input[aria-label='Drug A, Mean, row 1']"), null, { timeout: 30000 });
expect(".pzfx round trip: the re-imported table is a Mean/SD/N table named after the export",
  await navRow("Imported CSV (2)").count() === 1 && await teCellValue("Drug A, Mean, row 1") === "99.6",
  await teCellValue("Drug A, Mean, row 1"));
expect(".pzfx round trip: the re-imported summary table fits the same (LogIC50 -6.983)",
  await waitLogIC50("-6.983"));
// the whole project from Save project ▾
await page.locator("header").getByRole("button", { name: "File", exact: true }).click();
const [pzAll] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  page.getByRole("menuitem", { name: /Export tables as \.pzfx/ }).click(),
]);
const pzAllPath = join(tmp, pzAll.suggestedFilename());
await pzAll.saveAs(pzAllPath);
await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', pzAllPath);
await page.waitForSelector(".pzfx-chooser", { timeout: 30000 });
const chooser = await page.locator(".pzfx-chooser").innerText();
expect(".pzfx project export lists its tables on re-import (contingency stays contingency)",
  chooser.includes("Shoe size (Contingency)") && chooser.includes("Method comparison (XY)")
  && !chooser.includes("Multiple variables"), chooser.replace(/\s+/g, " ").slice(0, 160));
await page.locator(".pzfx-chooser button", { hasText: "Cancel" }).click();

// --- clinical statistics, from the built-in templates ---
const fromTemplate = async (re, name) => {
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.getByRole("radio", { name: "From a template" }).check();
  await dlg.getByRole("radio", { name: re }).check();
  await dlg.getByLabel("Table name").fill(name);
  await dlg.getByRole("button", { name: "Create from template" }).click();
};
const cardRow = async (heading, rowText) => {
  const card = page.locator(".result-card", { has: page.locator(`h3:has-text("${heading}")`) }).first();
  await card.waitFor({ timeout: 60000 });
  return card.locator("tr", { hasText: rowText }).first().innerText({ timeout: 60000 })
    .then((t) => t.replace(/\s+/g, " "), () => "");
};

// Cox regression on the R survival package's lung data: coxph(Surv(time,
// status) ~ age + sex): HR female vs male 0.5986 (0.4311 to 0.8311).
await fromTemplate(/Cox regression \(lung/, "Lung");
const coxSex = await cardRow("Cox proportional hazards", "Group: Female vs Male");
expect("Cox (lung, age + sex): HR female vs male 0.5986, 95% CI 0.4311 to 0.8311",
  coxSex.includes("0.5986") && coxSex.includes("0.4311 to 0.8311"), coxSex);
const coxGlobal = await cardRow("Cox proportional hazards", "Global");
expect("Cox: proportional-hazards global test chi-square 2.771", coxGlobal.includes("2.771"), coxGlobal);
// The format layer finishes the Plotly render after the results appear.
await page.waitForFunction(
  () => document.querySelectorAll(".plot-card .plot .scatterlayer .point").length === 2,
  { timeout: 30000 }).catch(() => {});
expect("Cox forest plot draws the hazard ratios",
  await page.locator(".plot-card .plot .scatterlayer .point").count() === 2);
await page.locator(".graph-select").selectOption("cox_curves");
await page.waitForTimeout(600);
expect("Cox adjusted curves: one per group", (await page.evaluate(() =>
  (document.querySelector(".plot-card .plot")?.data ?? []).filter((t) => t.mode === "lines" && t.name)
    .map((t) => t.name))).join(",") === "Male,Female");
await page.locator(".graph-select").selectOption("cox_schoenfeld");
await page.waitForTimeout(600);
expect("Schoenfeld residuals: 165 events and a smooth",
  await page.evaluate(() => (document.querySelector(".plot-card .plot")?.data ?? [])
    .map((t) => t.x?.length ?? 0).join(",")) === "165,165");
{
  // P-103: the smooth is the engine's LOWESS (R's lowess() defaults), the
  // one the Smooth / spline analysis uses: statsmodels' lowess of the
  // scaled residuals on the transformed time (engine/tests/reference/
  // smoothing.py, cox_lung_smooth)
  const ref = JSON.parse(readFileSync(new URL("../../engine/tests/reference/smoothing.json", import.meta.url),
    "utf8")).cox_lung_smooth.scaled;
  const ys = await page.evaluate(() => (document.querySelector(".plot-card .plot")?.data ?? [])
    .find((t) => t.name === "Smooth (LOWESS)")?.y ?? []);
  const near = (col) => [0, 82, 164].every((i) => Math.abs(ys[i] - col[i]) <= 1e-6 * Math.max(1, Math.abs(col[i])));
  expect("P-103 Schoenfeld smooth = the engine's LOWESS (statsmodels lowess with R's defaults)",
    ys.length === 165 && ref.some(near), `${ys[0]}, ${ys[82]}, ${ys[164]}`);
}
await fromTemplate(/Cox regression from a variables/, "Lung variables");
const coxMv = await cardRow("Cox proportional hazards", "Sex: Female vs Male");
expect("Cox from a multiple-variables table (status 2 = died): HR 0.5986", coxMv.includes("0.5986"), coxMv);

// ROC: pROC's aSAH data, DeLong paired WFNS vs S100B Z = 2.209,
// P = 0.02718; Youden cut-off of S100B 0.205.
await fromTemplate(/ROC curves: compare/, "aSAH");
const delongP = await cardRow("Comparison of ROC curves", "P value");
const delongZ = await cardRow("Comparison of ROC curves", "Z");
expect("ROC comparison (aSAH, paired DeLong): Z = 2.209, P = 0.02718",
  delongP.includes("0.02718") && delongZ.includes("2.209"), `${delongZ} | ${delongP}`);
const s100Cut = await cardRow("ROC curve: S100B", "Cut-off");
expect("ROC: Youden cut-off of S100B 0.205", s100Cut.includes("0.205"), s100Cut);
expect("ROC graph draws both curves", (await page.evaluate(() =>
  (document.querySelector(".plot-card .plot")?.data ?? []).filter((t) => t.mode === "lines" && t.name)
    .length)) === 2);

// Bland-Altman: Bland & Altman (2007) ejection fractions. Ignoring
// subjects SD 0.9611 (limits -1.281 to 2.486); with subjects (true
// value varies) SD 0.9906, limits -1.339 to 2.544.
await fromTemplate(/Bland–Altman method/, "Ejection fraction");
const baLoa = await cardRow("Bland-Altman", "limits of agreement");
expect("Bland-Altman limits -1.281 to 2.486", baLoa.includes("-1.281 to 2.486"), baLoa);
const baCi = await cardRow("Bland-Altman", "CI of the lower limit");
expect("Bland-Altman exact CI of the lower limit -1.777 to -0.9183", baCi.includes("-1.777 to -0.9183"), baCi);
await page.getByLabel("Several rows per subject").selectOption("varies");
await page.waitForSelector(".result-card h3:has-text('repeated measurements')", { timeout: 60000 });
const baRep = await cardRow("repeated measurements", "limits of agreement");
expect("Bland-Altman with repeated measures: limits -1.339 to 2.544", baRep.includes("-1.339 to 2.544"), baRep);

// Quantal: MASS budworm, parallel logit on log2 dose: female ED25 2.231
// and LD50 3.264 (dose.p).
await fromTemplate(/Quantal dose-response/, "Budworm");
const bwRows = await page.locator(".result-card", { has: page.locator("h3:has-text('Female: effective doses')") })
  .first().innerText({ timeout: 60000 }).catch(() => "");
expect("quantal (budworm): female ED25 2.231 and LD50 3.264",
  /ED25\s+2\.231/.test(bwRows) && /LD50 \/ ED50\s+3\.264/.test(bwRows), bwRows.replace(/\s+/g, " ").slice(0, 120));
expect("quantal graph: proportions and fitted curves", (await page.evaluate(() =>
  (document.querySelector(".plot-card .plot")?.data ?? []).length)) >= 4);

// Power: Faul et al. (2007), the G*Power example: d = 0.5, one-sided
// alpha 0.05, power 0.95 -> 88 per group, 176 in total.
await fileMenu(page, /Power and sample size/);
const pw = page.locator("dialog.power-dialog");
await pw.getByLabel("Tails").selectOption("1");
await pw.getByLabel("Power (1 − β)").fill("0.95");
await pw.getByLabel("Cohen's d").fill("0.5");
await pw.getByLabel("Unit").fill("mice");
await pw.getByLabel("Expected attrition (%)").fill("10");
const pwOk = await page.waitForFunction(() => {
  const t = document.querySelector("dialog.power-dialog .power-sentence")?.textContent ?? "";
  return t.includes("88 mice per group (176 in total)") && t.includes("98 mice per group");
}, null, { timeout: 60000 }).then(() => true, () => false);
expect("power (G*Power example): 88 per group, 176 in total, 98 allocated with 10% attrition", pwOk,
  await pw.locator(".power-summary").innerText().catch(() => ""));
// the curves are computed after the answer (many engine requests): wait
expect("power curves drawn", await pw.locator(".power-curve .plot").nth(1).waitFor({ timeout: 60000 })
  .then(async () => await pw.locator(".power-curve .plot").count() === 2, () => false));
await pw.getByRole("button", { name: "Save to project" }).click();
await page.waitForTimeout(400);
await pw.getByRole("tab", { name: "Randomisation list" }).click();
await pw.getByLabel("Seed").fill("42");
await pw.getByRole("button", { name: "Generate list" }).click();
const [rndDl] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }),
  pw.getByRole("button", { name: "Download CSV" }).click(),
]);
const rndPath = join(tmp, rndDl.suggestedFilename());
await rndDl.saveAs(rndPath);
const rnd = readFileSync(rndPath, "utf8").trim().split("\n");
expect("randomisation list: 24 units in balanced blocks, seed in the file name",
  rnd.length === 25 && rnd[0] === "Sequence,ID,Block,Group" && /seed-42/.test(rndDl.suggestedFilename())
  && rnd.filter((l) => l.endsWith(",Drug")).length === 12, rndDl.suggestedFilename());
await pw.getByRole("button", { name: "Done" }).click();
expect("the sample-size justification is saved as an info sheet",
  await navRow("Sample size justification").count() === 1);

// --- Site validation follow-ups: input, column results, accessibility ---
// R's sleep data pasted with its titles row into a new three-group column
// table: the Import dialog detects the titles, two groups remain, the
// paired t test prints t with its sign and direction (R: t = -4.0621,
// df = 9 for drug1 - drug2), and the column controls pass axe-core.
{
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="column"]').check();
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForTimeout(500);
  const groupsBefore = await page.locator(".data-table th.group-head").count();
  const sleep = "drug1\tdrug2\n0.7\t1.9\n-1.6\t0.8\n-0.2\t1.1\n-1.2\t0.1\n-0.1\t-0.1\n"
    + "3.4\t4.4\n3.7\t5.5\n0.8\t1.6\n0.0\t4.6\n2.0\t3.4\n";
  await page.evaluate((text) => {
    const el = document.querySelector(".data-table tbody input[data-r='0']:not([aria-label$='title'])");
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, sleep);
  const imp = page.locator(".import-dialog");
  const impOpen = await appears(imp, 10000);
  const titlesBox = imp.getByLabel(/holds column titles/);
  expect("a pasted block with a titles row opens the Import dialog with the titles row detected",
    impOpen && await titlesBox.isChecked() && await imp.locator(".titles-detected").count() === 1);
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);
  const groupNames = await page.locator(".data-table th.group-head input.ds-name")
    .evaluateAll((els) => els.map((e) => e.value));
  expect("two pasted columns leave two groups named from the titles (the empty third is dropped)",
    groupsBefore === 3 && groupNames.join(",") === "drug1,drug2", `${groupsBefore} → ${groupNames.join(",")}`);
  // paired t test: the column analysis this table started with
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  await page.locator(".pane-controls").getByLabel("Test", { exact: true }).selectOption("paired");
  const tRowOk = await page.waitForFunction(() => [...document.querySelectorAll(".results-table tr")]
    .some((tr) => /^t, df/.test(tr.innerText) && tr.innerText.includes("t=-4.062")
      && tr.innerText.includes("drug1 − drug2")), null, { timeout: 30000 }).then(() => true, () => false);
  expect("paired t test prints t = -4.062 with its sign and the direction drug1 − drug2", tRowOk,
    await page.locator(".results-table tr", { hasText: "t, df" }).first().innerText().catch(() => ""));
  expect("the results tab is named after the test it shows",
    await page.getByRole("tab", { name: "t test" }).count() >= 1);
  // axe-core on the column controls, for each test of the analysis select
  const require = createRequire(import.meta.url);
  const axePath = require.resolve("axe-core/axe.min.js");
  const violations = [];
  for (const kind of ["column_statistics", "ttest", "anova", "correlation", "two_way_anova",
    "rm_anova", "median_test", "outliers"]) {
    await page.locator(".pane-controls select.analysis-select").selectOption(kind);
    await page.waitForTimeout(500);
    await page.evaluate(readFileSync(axePath, "utf8")).catch(() => {});
    const v = await page.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document.querySelector(".pane-controls"),
        { runOnly: { type: "rule", values: ["select-name", "label"] } });
      return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 80)}`));
    });
    violations.push(...v.map((s) => `${kind}: ${s}`));
  }
  expect("axe-core: no select-name / label violations on the column controls", violations.length === 0,
    violations.join(" | "));
  // one-way ANOVA table with MS and the residual SD
  await page.locator(".pane-controls select.analysis-select").selectOption("anova");
  const anovaOk = await page.waitForFunction(() => {
    const t = document.querySelector(".anova-table")?.innerText ?? "";
    return t.includes("Residual (within columns)") && t.includes("MS")
      && [...document.querySelectorAll(".results-table tr")].some((tr) => /^Residual SD/.test(tr.innerText));
  }, null, { timeout: 30000 }).then(() => true, () => false);
  expect("one-way ANOVA prints its table (SS, DF, MS, F) and the residual SD", anovaOk);
  expect("switching the test renames the results sheet (One-way ANOVA of …) and its tab",
    await page.locator(".nav-item[aria-label^='One-way ANOVA of ']").count() >= 1
    && await page.getByRole("tab", { name: "One-way ANOVA" }).count() >= 1);
}

// --- Contingency, survival, quantal (site validation follow-ups) ---
// Kaplan-Meier on R's aml (survival package): log-rank in both forms,
// Peto sum((O-E)^2/E) 3.135 (P 0.0766) and the variance form of R's
// survdiff 3.40 (P 0.0653); median of the maintained group 31 with the log
// CI of survfit from 18 (upper limit not reached).
{
  const AML = {
    Maintained: [[9, 1], [13, 1], [13, 0], [18, 1], [23, 1], [28, 0], [31, 1], [34, 1], [45, 0], [48, 1], [161, 0]],
    Nonmaintained: [[5, 1], [5, 1], [8, 1], [8, 1], [12, 1], [16, 0], [23, 1], [27, 1], [30, 1], [33, 1], [43, 1], [45, 1]],
  };
  await fileMenu(page, "New data table…");
  const svDlg = page.locator(".new-table-dialog");
  await svDlg.locator('input[name="table-type"][value="survival"]').check();
  await svDlg.getByLabel("Table name").fill("AML");
  await svDlg.getByLabel("Groups", { exact: true }).fill("2");
  await svDlg.getByLabel("Rows (subjects)").fill("12");
  await svDlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  const groups = Object.keys(AML);
  for (let g = 0; g < groups.length; g++) {
    await page.locator(`.data-table input[aria-label="Group ${g + 1} title"]`).fill(groups[g]);
  }
  for (const name of groups) {
    for (let r = 0; r < AML[name].length; r++) {
      await page.locator(`.data-table input[aria-label="${name}, Time, row ${r + 1}"]`).fill(String(AML[name][r][0]));
      await page.locator(`.data-table input[aria-label="${name}, Event, row ${r + 1}"]`).fill(String(AML[name][r][1]));
    }
  }
  const kmCard = page.locator(".result-card", { has: page.locator("h3:has-text('Kaplan-Meier survival analysis')") }).first();
  await page.waitForFunction(() => [...document.querySelectorAll(".result-card")]
    .some((c) => /Nonmaintained[^]*Peto form/.test(c.innerText) && /\b161\b/.test(c.innerText)),
  null, { timeout: 60000 }).catch(() => {});
  const peto = await kmCard.locator("tr", { hasText: "Peto form" }).first().innerText().catch(() => "");
  const varForm = await kmCard.locator("tr", { hasText: "variance (Mantel-Haenszel) form" }).first().innerText().catch(() => "");
  expect("log-rank, Peto form (aml): chi-square 3.135, P 0.0766", /3\.135/.test(peto) && /0\.0766/.test(peto),
    peto.replace(/\s+/g, " "));
  expect("log-rank, variance form as R's survdiff (aml): chi-square 3.40, P 0.0653",
    /3\.39[0-9]|3\.40/.test(varForm) && /0\.065/.test(varForm), varForm.replace(/\s+/g, " "));
  const maint = await kmCard.locator("table").first().locator("tr", { hasText: /^Maintained/ }).first()
    .innerText().catch(() => "");
  expect("aml: median of the maintained group 31, log CI from 18 (upper not reached)",
    /\b31\b/.test(maint) && /18 to not reached/.test(maint), maint.replace(/\s+/g, " "));
  const oe = await kmCard.locator("table", { has: page.locator("th", { hasText: "Observed (O)" }) })
    .locator("tr", { hasText: "Nonmaintained" }).first().innerText().catch(() => "");
  expect("aml: observed and expected events per group (Nonmaintained O 11, E 7.311)",
    /7\.311/.test(oe), oe.replace(/\s+/g, " "));
  const km9 = await kmCard.locator(".km-table", { hasText: "Kaplan-Meier table: Maintained" })
    .locator("tbody tr").first().innerText().catch(() => "");
  expect("aml: Kaplan-Meier table, maintained at t = 9: 11 at risk, S 0.9091, SE 0.08668",
    /^9\s+11\s+1\s+0\s+0\.9091\s+0\.0866[78]/.test(km9), km9.replace(/\s+/g, " "));
  expect("Kaplan-Meier tables have their own Copy / CSV",
    await kmCard.getByRole("button", { name: /Copy Kaplan-Meier table Nonmaintained/ }).count() === 1);
}

// Fisher's exact test on an r x c table: R's fisher.test(Job), Agresti's
// job satisfaction by income (4 x 4), P = 0.7827, computed on request
// (beyond the quick budget); expected counts and residuals on a toggle.
{
  const JOB = [[1, 3, 10, 6], [2, 3, 10, 7], [1, 6, 14, 12], [0, 1, 9, 11]];
  await fileMenu(page, "New data table…");
  const jbDlg = page.locator(".new-table-dialog");
  await jbDlg.locator('input[name="table-type"][value="contingency"]').check();
  await jbDlg.getByLabel("Table name").fill("Job satisfaction");
  await jbDlg.getByLabel("Outcomes (columns)").fill("4");
  await jbDlg.getByLabel("Groups (rows)").fill("4");
  await jbDlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      await page.locator(`.data-table input[aria-label="Outcome ${c + 1}, row ${r + 1}"]`).fill(String(JOB[r][c]));
    }
  }
  const askExact = page.getByRole("button", { name: /Compute the exact P/ });
  expect("r x c table beyond the quick budget offers the exact P", await appears(askExact, 60000));
  await askExact.click();
  const fisherRxc = await page.waitForFunction(() => [...document.querySelectorAll(".results-table tr")]
    .find((tr) => /Freeman-Halton/.test(tr.innerText))?.innerText ?? false, null, { timeout: 120000 })
    .then((h) => h.jsonValue(), () => "");
  expect("Fisher's exact test, 4 x 4 (R fisher.test(Job)): P = 0.7827", /0\.7827/.test(fisherRxc),
    String(fisherRxc).replace(/\s+/g, " "));
  await page.getByLabel("Show expected counts and residuals").check();
  const expCard = page.locator(".expected-residuals");
  expect("expected counts table appears", await appears(expCard.locator("h4", { hasText: "Expected counts" })));
  const e11 = await expCard.locator("table").first().locator("tbody tr").first().innerText().catch(() => "");
  expect("expected count of row 1, column 1: 20 x 4 / 96 = 0.8333", /0\.8333/.test(e11), e11.replace(/\s+/g, " "));
  expect("adjusted standardized residuals listed",
    await expCard.locator("h4", { hasText: "Adjusted standardized residuals" }).count() === 1);
}

// "From long table…": CMH strata from long records (stratum, row, column,
// count) become blocks of rows titled "Stratum: level".
{
  await fileMenu(page, "New data table…");
  const lgDlg = page.locator(".new-table-dialog");
  await lgDlg.locator('input[name="table-type"][value="contingency"]').check();
  await lgDlg.getByLabel("Table name").fill("Long CMH");
  await lgDlg.getByLabel("Outcomes (columns)").fill("2");
  await lgDlg.getByLabel("Groups (rows)").fill("2");
  await lgDlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Cochran-Mantel-Haenszel/ }).click();
  await page.getByRole("button", { name: "From long table…" }).click();
  const lt = page.getByRole("dialog", { name: "Stratified tables from a long table" });
  await lt.getByLabel("Long table text").fill([
    "centre,treatment,outcome,count",
    "A,drug,cured,10", "A,drug,not cured,5", "A,placebo,cured,4", "A,placebo,not cured,11",
    "B,drug,cured,8", "B,drug,not cured,2", "B,placebo,cured,3", "B,placebo,not cured,7",
  ].join("\n"));
  const ltSummary = await lt.locator(".import-summary").innerText().catch(() => "");
  expect("long table dialog: roles guessed, 2 strata of 2 x 2", ltSummary === "2 strata of 2 × 2 tables", ltSummary);
  await lt.getByRole("button", { name: "Fill the table" }).click();
  const cmhStrata = await page.locator(".controls .hint-block", { hasText: "strata of" }).first().innerText()
    .catch(() => "");
  expect("CMH controls read the filled strata: A, B", /2 strata of 2 × 2 tables: A, B/.test(cmhStrata), cmhStrata);
  const cmhRow = await page.waitForFunction(() => [...document.querySelectorAll(".results-table tr")]
    .find((tr) => /^Cochran-Mantel-Haenszel chi-square/.test(tr.innerText))?.innerText ?? false,
  null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("CMH runs on the filled table", /df/.test(String(cmhRow)) || /, 1/.test(String(cmhRow)),
    String(cmhRow).replace(/\s+/g, " "));
  await navRow("Long CMH").click();
  await page.waitForSelector(".grid-toolbar");
  const titles = [];
  for (let r = 1; r <= 4; r++) titles.push(await page.locator(`.data-table input[aria-label="Row ${r} title"]`).inputValue());
  const cured = await page.locator('.data-table input[aria-label="Dataset 1 title"], .data-table input[aria-label="Outcome 1 title"]')
    .first().inputValue().catch(() => "");
  expect("filled contingency layout: rows 'A: drug' … 'B: placebo', columns cured / not cured",
    titles.join("|") === "A: drug|A: placebo|B: drug|B: placebo" && cured === "cured", `${titles.join("|")} / ${cured}`);
}

// "From long table…" on a quantal fit: drc's earthworms (dose, number,
// total; five containers per dose, dose 0 included) with an estimated
// upper asymptote, as drc's LL.3 binomial model (Ritz et al. 2015): d =
// 0.6049 (SE 0.0858, observed information), ED50 0.2924.
{
  await fileMenu(page, "New data table…");
  const qDlg = page.locator(".new-table-dialog");
  await qDlg.locator('input[name="table-type"][value="xy"]').check();
  await qDlg.getByLabel("Table name").fill("Earthworms");
  await qDlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Quantal dose-response/ }).click();
  await page.getByRole("button", { name: "From long table…" }).click();
  const qlt = page.getByRole("dialog", { name: "Quantal dose-response data from a long table" });
  await qlt.getByLabel("Long table text").fill(readFileSync(join(here, "..", "..", "docs", "validation",
    "datasets", "drc-earthworms.csv"), "utf8"));
  const qSummary = await qlt.locator(".import-summary").innerText().catch(() => "");
  expect("quantal long table: one group, 35 dose rows", qSummary === "1 group, 35 rows (dose groups)", qSummary);
  await qlt.getByRole("button", { name: "Fill the table" }).click();
  const zeroNote = page.locator(".result-note", { hasText: "Dose 0 rows are used as the control: natural response estimated" });
  expect("dose 0 rows used as the control (natural response estimated), not refused", await appears(zeroNote, 60000));
  await page.getByLabel("Link", { exact: true }).selectOption("logit");
  await page.getByLabel("Dose transform", { exact: true }).selectOption("ln");
  await page.getByLabel("Upper asymptote", { exact: true }).selectOption("estimate");
  await page.getByLabel("Standard errors from", { exact: true }).selectOption("observed");
  const upRow = await page.waitForFunction(() => [...document.querySelectorAll("tr")]
    .find((tr) => /^Upper asymptote/.test(tr.innerText) && /0\.60/.test(tr.innerText))?.innerText ?? false,
  null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("quantal upper asymptote (earthworms, drc LL.3): d = 0.6049, SE 0.0858", /0\.6049/.test(upRow)
    && /0\.0858/.test(upRow), String(upRow).replace(/\s+/g, " "));
  const ed50 = await page.locator("tr", { hasText: "LD50 / ED50" }).first().innerText().catch(() => "");
  expect("quantal ED50 with the plateau: 0.2924", /0\.2924/.test(ed50), ed50.replace(/\s+/g, " "));
}

// --- Power, qPCR, synergy (site validation follow-ups) ---
// R: power.anova.test(groups = 4, between.var = 1, within.var = 3,
// power = .80) -> n = 11.92613 per group (f = 0.5), 47.70 in total; the
// detectable d for two groups of 20 (power 0.8, two-sided) is 0.9091,
// and with SDs 1.2 and 1.4 the pooled SD is √1.7 = 1.304, so the
// detectable difference is 1.185.
await fileMenu(page, /Power and sample size/);
const pwv = page.locator("dialog.power-dialog");
await pwv.getByLabel("Test", { exact: true }).selectOption("anova_oneway");
await pwv.getByLabel("Groups (k)").fill("4");
await pwv.getByLabel("Cohen's f").fill("0.5");
const powerText = (re) => page.waitForFunction((src) => new RegExp(src)
  .test(document.querySelector("dialog.power-dialog .power-summary")?.innerText ?? ""), re.source, { timeout: 30000 })
  .then(() => true, () => false);
expect("power (R power.anova.test): unrounded n per group 11.93 and total N 47.7, apart",
  await powerText(/Unrounded n per group\s+11\.93\n.*Unrounded total N\s+47\.7/s)
  && await powerText(/n per group\s+12 × 4/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
await pwv.getByLabel("Test", { exact: true }).selectOption("t_two_sample");
await pwv.getByLabel("Solve for").selectOption("effect");
await pwv.getByLabel("SD from").selectOption("groups");
await pwv.getByLabel("SD, group 1").fill("1.2");
await pwv.getByLabel("SD, group 2").fill("1.4");
await pwv.getByLabel("Measurement unit").fill("mmol/L");
expect("power: detectable difference in raw units, 1.19 mmol/L (d = 0.909 × pooled SD 1.3)",
  await powerText(/Detectable difference\s+1\.19 mmol\/L \(d = 0\.909 × pooled SD 1\.3\)/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
// P-95 more designs (engine/tests/test_power_designs.py). Faul et al.
// (2007) p. 182, Berti et al.: 2 groups x 10 measurements, rho .5,
// f 0.25, within effect at power .95 -> N = 20 (the plan's acceptance
// test: same total N and power); Figure 4: 3 x 3, N 90, rho .3,
// f 0.2572 -> power .997, critical F 3.048.
await pwv.getByLabel("Test", { exact: true }).selectOption("anova_rm");
await pwv.getByLabel("Solve for").selectOption("n");
await pwv.getByLabel("Power (1 − β)").fill("0.95");
await pwv.getByLabel("Groups", { exact: true }).fill("2");
await pwv.getByLabel("Measurements per subject").fill("10");
await pwv.getByLabel("Correlation among measurements (ρ)").fill("0.5");
await pwv.getByLabel("Cohen's f").fill("0.25");
expect("power, RM ANOVA (Faul et al. 2007, Berti example): 10 per group, 20 in total, 95.14%",
  await powerText(/Power achieved\s+95\.14% \(target 95%\)[\s\S]*n per group\s+10 and 10[\s\S]*Total N\s+20/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
await pwv.getByLabel("Solve for").selectOption("power");
await pwv.getByLabel("Subjects in total").fill("90");
await pwv.getByLabel("Groups", { exact: true }).fill("3");
await pwv.getByLabel("Measurements per subject").fill("3");
await pwv.getByLabel("Correlation among measurements (ρ)").fill("0.3");
await pwv.getByLabel("Cohen's f").fill("0.2572");
expect("power, RM ANOVA (Faul et al. 2007, Figure 4): 99.66%, critical F 3.048 on 2, 174",
  await powerText(/Power achieved\s+99\.66%[\s\S]*Degrees of freedom\s+2, 174[\s\S]*Critical F\s+3\.048/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
// Hsieh et al. (1998) Table II, G*Power manual 29.3: OR 1.5 per SD,
// event rate .5, power .95 -> N = 317 (0.950486).
await pwv.getByLabel("Test", { exact: true }).selectOption("logistic");
await pwv.getByLabel("Solve for").selectOption("n");
await pwv.getByLabel("Odds ratio per SD of the covariate").fill("1.5");
await pwv.getByLabel("Event rate at the covariate’s mean").fill("0.5");
expect("power, logistic regression (Hsieh et al. 1998): N 317 at 95.05%",
  await powerText(/Power achieved\s+95\.05%[\s\S]*Total sample size\s+317/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
// G*Power manual 13.3.1: R² .10, 5 predictors, N 95 -> 0.673586.
await pwv.getByLabel("Test", { exact: true }).selectOption("regression_r2");
await pwv.getByLabel("Solve for").selectOption("power");
await pwv.getByLabel("Total sample size").fill("95");
await pwv.getByLabel("Predictors in the model").fill("5");
await pwv.getByLabel("Predictors tested").fill("5");
await pwv.getByLabel("R² of the model").fill("0.1");
expect("power, multiple regression (G*Power manual 13.3.1): 67.36%, critical F 2.317",
  await powerText(/Power achieved\s+67\.36%[\s\S]*Critical F\s+2\.317/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
// P-96 nested design (engine/tests/test_nested_power.py): ICC 0.3, 10
// cells per animal, a difference of 0.5 total SD, 80% power -> 25 animals
// per group (81.26%); the design effect 1 + 9 x 0.3 = 3.7 turns the 64
// cells a naive count asks for (63.77 unrounded) into 23.59 animals.
await pwv.getByLabel("Test", { exact: true }).selectOption("nested");
await pwv.getByLabel("Solve for").selectOption("n");
await pwv.getByLabel("Power (1 − β)").fill("0.8");
expect("power, nested design (acceptance): 25 animals per group, design effect 3.7, check 23.59",
  await powerText(/Power achieved\s+81\.26%[\s\S]*n per group\s+25 and 25[\s\S]*Design effect 1 \+ \(m − 1\) ICC\s+3\.7[\s\S]*if cells were independent \(wrong\)\s+64[\s\S]*63\.77 × 3\.7 ÷ 10 = 23\.59 animals/),
  await pwv.locator(".power-summary").innerText().catch(() => ""));
expect("power, nested design: cells vs animals trade-off (10 cells -> 25 animals, 1 cell -> 64)",
  await pwv.locator(".power-tradeoff").innerText().then((t) => /^1\s+64$/m.test(t) && /^10\s+25$/m.test(t), () => false));
// Simulation: 2000 experiments, seed 7, within 4 Monte Carlo SE of the
// closed form; Stop keeps what was simulated.
await pwv.getByLabel("Simulated experiments").fill("2000");
await pwv.locator(".power-nested-sim").getByLabel("Seed", { exact: true }).fill("7");
await pwv.getByRole("button", { name: "Simulate power" }).click();
const simText = await pwv.locator(".power-nested-sim .power-kv").innerText({ timeout: 120000 }).catch(() => "");
const simPw = Number(/Simulated power\s+([\d.]+)%/.exec(simText)?.[1]);
const simSe = Number(/Monte Carlo SE\s+([\d.]+)%/.exec(simText)?.[1]);
expect("power, nested design simulation: 2000 runs within 4 SE of 81.26%",
  /Simulated experiments\s+2,000/.test(simText) && /Seed\s+7/.test(simText)
  && Math.abs(simPw - 81.26) <= 4 * simSe && simSe > 0.5 && simSe < 1.2, simText);
await pwv.getByLabel("Simulated experiments").fill("10000");
await pwv.getByRole("button", { name: "Simulate again" }).click();
await pwv.getByRole("progressbar", { name: "Simulation progress" }).waitFor({ timeout: 30000 });
await pwv.getByRole("button", { name: "Stop", exact: true }).click();
expect("power, nested design simulation: Stop ends the run early with its count",
  await page.waitForFunction(() => /Stopped after [\d,]+ simulated experiments/.test(
    document.querySelector("dialog.power-dialog .power-nested-sim [role=status]")?.textContent ?? ""),
  null, { timeout: 60000 }).then(() => true, () => false));
await pwv.getByRole("button", { name: "Done" }).click();

// qPCR: Livak & Schmittgen (2001) Table 1 as a QuantStudio-style export
// (Sample Name, Target Name, CT) with one undetermined well added:
// kidney vs brain ΔCq 4.365 (the undetermined c-myc well is left out).
const livakCt = { Brain: { "c-myc": [30.72, 30.34, 30.58, 30.34, 30.50, 30.43], GAPDH: [23.70, 23.56, 23.47, 23.65, 23.69, 23.68] },
  Kidney: { "c-myc": [27.06, 27.03, 27.03, 27.10, 26.99, 26.94], GAPDH: [22.76, 22.61, 22.62, 22.60, 22.61, 22.76] } };
const qcsv = ["Sample Name,Target Name,CT"];
for (const [tissue, genes] of Object.entries(livakCt)) {
  for (const [gene, cts] of Object.entries(genes)) for (const c of cts) qcsv.push(`${tissue},${gene},${c}`);
}
qcsv.push("Kidney,c-myc,Undetermined");
await fileMenu(page, "New data table…");
const qdlg = page.locator(".new-table-dialog");
await qdlg.getByRole("radio", { name: "Start from an assay" }).check();
await qdlg.getByRole("radio", { name: /^qPCR/ }).check();
await qdlg.getByText("An empty layout").click();
await qdlg.getByRole("button", { name: "Start assay" }).click();
const qwz = page.locator("dialog.assay-wizard");
await qwz.waitFor({ timeout: 30000 });
await qwz.getByLabel("Paste Cq export").fill(qcsv.join("\n"));
await qwz.getByRole("button", { name: "Read pasted export" }).click();
expect("qPCR: Sample Name / Target Name / CT export read, the undetermined well kept as missing",
  (await qwz.innerText()).includes("Read 25 wells. 1 well without a Cq (undetermined) is kept as missing."),
  await qwz.locator(".assay-setup [role=status]").first().innerText().catch(() => ""));
await qwz.locator("label", { hasText: /^GAPDH$/ }).locator("input").check().catch(() => {});
for (let i = 0; i < 6; i++) {
  const next = qwz.getByRole("button", { name: "Next", exact: true });
  if (!(await next.count()) || await next.isDisabled()) break;
  await next.click();
  await page.waitForTimeout(250);
}
await qwz.locator(".modal-actions .wizard-next").click();
await qwz.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
await page.waitForSelector(".qpcr-results .qpcr-target", { timeout: 60000 }).catch(() => {});
const qkid = (await page.locator(".qpcr-target tr", { hasText: /^Kidney/ }).first().innerText().catch(() => "")).replace(/\s+/g, " ");
expect("qPCR from the variant headers: kidney ΔCq 4.365", qkid.includes("4.365"), qkid);

// Synergy: the landscape and the matrix table show an expected matrix;
// the monotherapy median-effect fit of Ispinesib slopes the wrong way
// (r = −0.551), so the combination indices are flagged next to their table.
await assayTemplate("Drug combination matrix", "Combination views");
await page.locator(".results-table tr", { hasText: "Bliss (bliss independence)" }).first()
  .waitFor({ timeout: 90000 }).catch(() => {});
await page.waitForFunction(() => document.querySelectorAll(".plot .heatmaplayer .hm").length === 4,
  null, { timeout: 30000 }).catch(() => {});
const synGs = await graphSettings();
await synGs.getByLabel("Show", { exact: true }).selectOption("bliss_expected");
await closeGraphSettings();
expect("synergy landscape: the Show select switches to the Bliss expected response (one map, % inhibition scale)",
  await page.waitForFunction(() => {
    const l = document.querySelector(".plot-card .plot")?.layout;
    return document.querySelectorAll(".plot .heatmaplayer .hm").length === 1
      && (l?.annotations ?? []).some((a) => /Bliss expected response/.test(a.text ?? ""));
  }, null, { timeout: 15000 }).then(() => true, () => false));
await page.getByLabel("Show matrices").selectOption("loewe_expected");
const synRes = await resultsText();
const synMats = await page.locator(".result-card", { hasText: "Synergy at each dose pair" }).first()
  .locator("h4").allTextContents();
expect("synergy results: the Show select prints the Loewe expected matrix alone",
  synMats.length === 1 && synMats[0] === "Loewe expected response", JSON.stringify(synMats));
expect("synergy results: a warning chip flags the poor monotherapy fit next to the CI table",
  await page.locator(".result-card", { hasText: "Chou-Talalay combination index" }).locator(".qc-chip.qc-warn")
    .filter({ hasText: "Monotherapy fit poor" }).count() === 1
  && synRes.includes("slopes the wrong way (r = -0.551"));

// --- XY analyses (site validation follow-ups) ---
// R cars (speed -> dist, 50 rows): lm gives slope 3.932409, intercept
// -17.579095, F = 89.57 on 1 and 48 df, R² 0.6511, Sy.x 15.38. A new XY
// table of non-dose data waits for "Choose a model" instead of fitting a
// 4PL; compare fits reports the F test and AICc.
const xyNew = async (name) => {
  await fileMenu(page, "New data table…");
  const d = page.locator(".new-table-dialog");
  await d.locator('input[name="table-type"][value="xy"]').check();
  await d.getByLabel("Table name").fill(name);
  await d.getByLabel("Replicates per X").fill("1");
  await d.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
};
const xyPaste = async (text) => {
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const dlg = page.locator(".import-dialog");
  await dlg.getByLabel("Pasted text").check();
  await dlg.getByLabel("Text to import").fill(text);
  await dlg.getByLabel(/holds column titles/).check();
  await dlg.getByRole("button", { name: "Import", exact: true }).click();
};
const resultsHas = (re, timeout = 60000) => page.waitForFunction((src) =>
  new RegExp(src).test(document.querySelector(".pane-results")?.innerText ?? ""),
re.source, { timeout }).then(() => true, () => false);
const CARS = readFileSync(join(here, "..", "..", "docs", "validation", "datasets", "r-cars.csv"), "utf8");
await xyNew("Cars");
await xyPaste(CARS);
expect("a new XY table of non-dose data asks to choose a model instead of fitting",
  await appears(page.locator(".choose-model")) && (await page.locator(".choose-model").innerText())
    .includes("Choose a model") && await page.locator(".pane-results .results-table").count() === 0);
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Linear regression/ }).click();
expect("linear regression (R cars): regression ANOVA F = 89.57 on 1 and 48 df",
  await resultsHas(/F \(1, 48\) = 89\.5[67]/)
  && /Regression\s+21(19|18)\d/.test(await page.locator(".anova-table").innerText()),
  (await page.locator(".anova-table").innerText().catch(() => "")).replace(/\s+/g, " "));
const carsText = await page.locator(".pane-results").innerText();
expect("linear regression (R cars): slope 3.932, intercept -17.58, R² 0.6511, Sy.x 15.38",
  /Slope\s+3\.932/.test(carsText) && /Y intercept\s+-17\.58/.test(carsText)
  && /R squared\s+0\.6511/.test(carsText) && /Sy\.x\s+15\.38/.test(carsText),
  carsText.split("\n").slice(0, 12).join(" | "));
expect("linear regression graph draws the points and the line",
  await page.locator(".plot .scatterlayer .trace").count() === 2);
await page.getByLabel(/Force the line through the origin/).check();
expect("through the origin: uncentred R² and the ANOVA about Y = 0",
  await resultsHas(/R squared \(about Y = 0\)/) && await resultsHas(/Total \(uncorrected\)/));

// straight-line data: "Choose a model" → Linear regression switches the sheet
await xyNew("Straight line");
await xyPaste("X,Y\n1,2.1\n2,3.9\n3,6.2\n4,7.8\n5,10.3\n6,11.9");
expect("straight-line data shows Choose a model, not a curve fit",
  await appears(page.locator(".choose-model")));
await page.locator(".choose-model").getByRole("button", { name: "Linear regression" }).click();
expect("Choose a model → Linear regression: the results sheet becomes a linear regression (slope 1.994)",
  await resultsHas(/Slope\s+1\.994/) && await navRow("Linear regression of Straight line").count() === 1
  && (await page.locator(".mode-switch [role=tab]").allInnerTexts()).join("|") === "Linear regression");

// compare fits: one curve for both data sets vs a separate curve for each
const cfX = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"];
const cfA = [99.6, 97.6, 92.1, 80.4, 50.3, 23.9, 8.9, 3.2, 1.2];
const cfB = [100.8, 99.1, 97.3, 91.0, 79.2, 52.4, 24.8, 9.6, 2.9];
await xyNew("Two curves");
await xyPaste(["Dose,Control,Treated", ...cfX.map((x, i) => `${x},${cfA[i]},${cfB[i]}`)].join("\n"));
await page.getByRole("button", { name: "Analyze", exact: true }).click();
await page.getByRole("menuitem", { name: /^Compare fits/ }).click();
expect("compare fits (3PL vs 4PL on each data set): an F test and a P value per data set",
  await resultsHas(/F \(1, 5\) = [\d.]+[\s\S]*P value[\s\S]*F \(1, 5\) = /)
  && await page.locator(".compare-table").count() === 2);
await page.getByLabel(/One curve for all data sets vs/).check();
expect("compare fits (one curve vs separate curves): F (3, 12), P, AICc and the preferred model",
  await resultsHas(/F \(3, 12\) = [\d.]+/) && await resultsHas(/P value\s+(< ?)?[\d.e-]+/)
  && await resultsHas(/separate curve for each data set\) is preferred/)
  && await resultsHas(/Probability correct/));
expect("compare fits graph draws the separate curves and the shared curve",
  await page.locator(".plot .scatterlayer .trace").count() === 5);

// --- responsiveness: the engine runs in a worker. A one-way ANOVA on 9
// groups × 2,001 values (the size of NIST SmLs09) leaves the grid
// editable while it computes, the results show "Computing… s" with
// Cancel, Cancel stops it (the worker is replaced) and the engine goes
// on working afterwards.
{
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.locator('input[name="table-type"][value="column"]').check();
  await dlg.getByLabel("Table name").fill("Nine groups");
  await dlg.getByLabel("Groups (columns)", { exact: true }).fill("9");
  await dlg.getByLabel("Rows (values per group)", { exact: true }).fill("2001");
  await dlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const csv = [Array.from({ length: 9 }, (_, g) => `G${g + 1}`).join(","),
    ...Array.from({ length: 2001 }, () => Array.from({ length: 9 },
      (_, g) => (1000000.4 + g * 0.01 + 0.1 * rnd()).toFixed(4)).join(","))].join("\n");
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const imp9 = page.locator(".import-dialog");
  await imp9.getByLabel("Pasted text").check();
  await imp9.getByLabel("Text to import").fill(csv);
  const titles = imp9.getByLabel(/holds column titles/);
  if (!(await titles.isChecked())) await titles.check();
  await imp9.getByRole("tab", { name: "Placement" }).click();
  await imp9.getByLabel(/In place of the table/).check();
  await imp9.getByRole("button", { name: "Import", exact: true }).click();
  await imp9.waitFor({ state: "detached", timeout: 60000 });
  await page.waitForFunction(() => Number(document.querySelector(".data-table table")?.dataset.rows) >= 2001,
    null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  // Typing 9 characters costs what it costs the grid to re-render (a
  // 18,000-cell grid is not free, least of all in a dev build); the
  // engine must add nothing to it. Baseline first (column statistics,
  // quick), then the same typing while the ANOVA computes.
  const typeInto = async (label, text) => {
    const cell = page.locator(`.data-table input[aria-label="${label}"]`);
    await cell.click({ timeout: 120000 });
    const t0 = Date.now();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(text);
    const ms = Date.now() - t0;
    return { ms, ok: (await cell.inputValue()) === text };
  };
  const base = await typeInto("G2, row 1", "1000000.6");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(3000);
  await page.locator(".analysis-select").first().selectOption("anova");
  await page.waitForTimeout(300);
  const during = await typeInto("G1, row 1", "1000000.5");
  expect("the grid takes typing while the ANOVA computes, as fast as without it",
    during.ok && during.ms <= 1.5 * base.ms + 1000,
    `9 keys: ${during.ms} ms during the ANOVA, ${base.ms} ms without`);
  await page.keyboard.press("Enter");
  expect("the ANOVA result arrives (live)", await page.waitForFunction(() =>
    /Source of variation|F \(/.test(document.querySelector(".pane-results")?.textContent ?? "")
    && !!document.querySelector('.pane-results[data-live="true"]'), null, { timeout: 180000 })
    .then(() => true, () => false));
}

// --- a long job: busy line, typing meanwhile, Cancel. Twelve straight
// lines over a wide range fitted with the automatic sigmoid: every
// multi-start runs to its time budget, several seconds in all.
{
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.locator('input[name="table-type"][value="xy"]').check();
  await dlg.getByLabel("Table name").fill("Twelve lines");
  await dlg.getByLabel("Y datasets", { exact: true }).fill("12");
  await dlg.getByLabel("Replicates per X", { exact: true }).fill("1");
  await dlg.getByLabel("Rows (X values)", { exact: true }).fill("10");
  await dlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  const xs = Array.from({ length: 10 }, (_, i) => 2 ** i);
  const csv = [["X", ...Array.from({ length: 12 }, (_, k) => `L${k + 1}`)].join(","),
    ...xs.map((x, i) => [x, ...Array.from({ length: 12 }, (_, k) => (3 + k + 0.5 * x + (i % 3) * 0.01).toFixed(3))].join(","))]
    .join("\n");
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const impL = page.locator(".import-dialog");
  await impL.getByLabel("Pasted text").check();
  await impL.getByLabel("Text to import").fill(csv);
  const titlesL = impL.getByLabel(/holds column titles/);
  if (!(await titlesL.isChecked())) await titlesL.check();
  await impL.getByRole("tab", { name: "Placement" }).click();
  await impL.getByLabel(/In place of the table/).check();
  await impL.getByRole("button", { name: "Import", exact: true }).click();
  await impL.waitFor({ state: "detached", timeout: 60000 });
  const busy = page.locator(".pane-results .analysis-busy");
  const shown = await busy.waitFor({ timeout: 20000 }).then(() => true, () => false);
  const line = shown ? await busy.innerText() : "";
  expect("a long fit shows the busy line: Computing… with seconds and Cancel",
    shown && /Computing…/.test(line) && /\d+\.\d s/.test(line)
    && await busy.getByRole("button", { name: "Cancel" }).count() === 1, line.replace(/\s+/g, " "));
  // the grid takes typing meanwhile (a newer input replaces the job)
  const cell = page.locator('.data-table input[aria-label="L1, row 1"]');
  await cell.click();
  const k0 = Date.now();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("3.25");
  const typedMs = Date.now() - k0;
  await page.keyboard.press("Enter");
  expect("typing during the fit is immediate (4 keys in < 1.5 s)",
    typedMs < 1500 && await cell.inputValue() === "3.25", `${typedMs} ms`);
  if (shown) {
    // the newer input's job, once it runs (typing retired the old worker)
    await page.waitForFunction(() => /Computing…/.test(
      document.querySelector(".pane-results .analysis-busy")?.textContent ?? ""), null, { timeout: 60000 });
    const restarts = await page.evaluate(() => globalThis.__opendoseEngine.stats.restarts);
    await busy.getByRole("button", { name: "Cancel" }).click({ timeout: 20000 });
    const cancelled = await page.locator(".pane-results .analysis-busy.cancelled")
      .waitFor({ timeout: 5000 }).then(() => true, () => false);
    expect("Cancel stops the computation and says the results are out of date", cancelled
      && /cancelled/i.test(await page.locator(".pane-results .analysis-busy").innerText()));
    // Python cannot be interrupted: the cancelled fit's worker is retired
    // as soon as a warm spare is up (or the fit ends by itself first)
    const freed = await page.waitForFunction(() => !globalThis.__opendoseEngine.draining, null,
      { timeout: 120000 }).then(() => true, () => false);
    const after = await page.evaluate(() => globalThis.__opendoseEngine.stats.restarts);
    expect("after Cancel the engine is free again (the cancelled job's worker retired)",
      freed && after >= restarts, `restarts ${restarts} → ${after}`);
  }
  // the engine computes again after the cancel: a straight-line fit
  await navRow("Nine groups").click();
  await page.locator(".analysis-select").first().selectOption("column_statistics");
  const back = await page.waitForSelector('.pane-results[data-live="true"] .stat-cols', { timeout: 120000 })
    .then(() => true, () => false);
  expect("after a cancel the engine computes again (column statistics)", back);
}

// --- multiple-comparisons transparency, Dunn's / planned families,
// residual plots, IC50 not reached (needs adjusted-vs-raw-labelled,
// nonparametric-posthoc, planned-comparisons-family,
// assumption-checks-residuals, incomplete-curve-flags) ------------------
{
  const liveText = (re, timeout = 60000) => page.waitForFunction((src) => {
    const el = document.querySelector('.pane-results[data-live="true"]');
    return !!el && new RegExp(src).test(el.textContent ?? "");
  }, re.source, { timeout }).then(() => true, () => false);
  // (a) Tukey after one-way ANOVA on the column example: unadjusted P
  // beside the adjusted one, and the family in the header line
  await newExampleTable("column");
  await page.waitForSelector(".stat-cols", { timeout: 30000 });
  await page.locator(".pane-controls select.analysis-select").selectOption("anova");
  await liveText(/adjusted for 3 comparisons \(Tukey\)/);
  const famLine = await page.locator(".pane-results .family-line").first().innerText().catch(() => "");
  expect("Tukey table header: 'P values adjusted for 3 comparisons (Tukey)'",
    famLine.includes("adjusted for 3 comparisons (Tukey)"), famLine);
  const heads = await page.locator(".pane-results .comparisons-table").first()
    .locator("thead th").allInnerTexts();
  expect("Tukey table has an 'Unadjusted P' column beside 'Adjusted P'",
    heads.includes("Unadjusted P") && heads.indexOf("Unadjusted P") === heads.indexOf("Adjusted P") + 1,
    heads.join(" | "));
  const ps = await page.locator(".pane-results .comparisons-table tbody tr").first()
    .locator("td[data-p]").evaluateAll((tds) => tds.map((td) => Number(td.getAttribute("data-p"))));
  expect("first row: the unadjusted P is ≤ the adjusted P", ps.length === 2 && ps[1] <= ps[0],
    `adjusted ${ps[0]}, unadjusted ${ps[1]}`);
  // the legend and methods name the family too
  const methodsA = await page.locator(".methods-text").first().innerText().catch(() => "");
  expect("methods text: Tukey's correction for 3 comparisons",
    /Tukey's correction for 3 comparisons/.test(methodsA), methodsA.slice(0, 300));

  const legendOk = await page.waitForFunction(() => /with P values adjusted for 3 comparisons \(Tukey\)/
    .test(document.querySelector(".report-legend")?.textContent ?? ""), null, { timeout: 30000 })
    .then(() => true, () => false);
  expect("figure legend: 'with P values adjusted for 3 comparisons (Tukey)'", legendOk,
    (await page.locator(".report-legend").first().innerText().catch(() => "")).slice(0, 300));

  // (c) Residuals of the ANOVA: QQ plot and residuals vs. fitted
  await page.getByRole("button", { name: /Residuals: QQ plot/ }).click();
  const qqOk = await appears(page.locator('.resid-plot[data-plot="qq"] .scatterlayer .trace'), 30000);
  const rvOk = await appears(page.locator('.resid-plot[data-plot="resid-fitted"] .scatterlayer .trace'), 30000);
  const qqTraces = await page.locator('.resid-plot[data-plot="qq"] .scatterlayer .trace').count();
  expect("Residuals: a QQ plot and a residual-vs-fitted plot, each with traces",
    qqOk && rvOk && qqTraces === 3, `${qqTraces} QQ traces (one per group)`);
  const advice = await page.locator(".resid-advice").innerText().catch(() => "");
  expect("Residuals: the advice depends on n ('With 18 residuals ...') and cites its source",
    /With 18 residuals/.test(advice) && /Source:/.test(advice), advice.slice(0, 120));
  const shapiro = await page.locator(".resid-shapiro").innerText().catch(() => "");
  expect("Residuals: Shapiro-Wilk on the pooled residuals as a secondary line",
    /Shapiro-Wilk on the 18 pooled residuals: W = /.test(shapiro), shapiro);

  // (b) four groups, Kruskal-Wallis with Dunn's test against the control
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="column"]').check();
  await nd.getByLabel("Table name").fill("Four groups");
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  const four = "Control,Dose 1,Dose 2,Dose 3\n" + [
    [23.1, 28.4, 35.2, 24.2], [25.4, 30.2, 33.9, 26.4], [21.8, 27.1, 37.4, 22.8],
    [24.9, 31.5, 34.1, 25.9], [22.6, 29.0, 36.6, 23.6], [26.0, 28.8, 35.8, 27.0],
  ].map((r) => r.join(",")).join("\n");
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const imp = page.locator(".import-dialog");
  await imp.getByLabel("Pasted text").check();
  await imp.getByLabel("Text to import").fill(four);
  const t4 = imp.getByLabel(/holds column titles/);
  if (!(await t4.isChecked())) await t4.check();
  await imp.getByRole("tab", { name: "Placement" }).click();
  await imp.getByLabel(/In place of the table/).check();
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 30000 });
  const ctl = page.locator(".pane-controls");
  // a select inside its <label> (its name includes the chosen option)
  const labelled = (text) => ctl.locator("label.check-row", { has: page.locator(`span:text-is("${text}")`) })
    .locator("select");
  await ctl.locator("select.analysis-select").selectOption("anova");
  await labelled("Type").selectOption("nonparametric");
  await ctl.getByLabel("Comparisons", { exact: true }).selectOption("control");
  const dunnOk = await liveText(/adjusted for 3 comparisons \(Dunn\)/);
  const dunnRows = await page.locator(".pane-results .comparisons-table tbody tr").allInnerTexts();
  expect("Kruskal-Wallis, each vs. control: exactly 3 Dunn's comparisons, adjusted for 3",
    dunnOk && dunnRows.length === 3 && dunnRows.every((r) => r.includes("vs. Control")),
    dunnRows.map((r) => r.split("\t")[0]).join("; "));
  const dunnFam = await page.locator(".pane-results .family-line").first().innerText().catch(() => "");
  expect("Dunn's header: 'adjusted for 3 comparisons (Dunn)', each vs. the control",
    dunnFam.includes("adjusted for 3 comparisons (Dunn)") && dunnFam.includes("vs. the control Control"), dunnFam);
  // one-way ANOVA with Šídák on two planned pairs
  await labelled("Type").selectOption("parametric");
  await labelled("Multiple comparisons").selectOption("sidak");
  await ctl.getByLabel("Comparisons", { exact: true }).selectOption("pairs");
  await ctl.getByRole("checkbox", { name: "Control vs. Dose 1" }).check();
  await ctl.getByRole("checkbox", { name: "Control vs. Dose 3" }).check();
  const plannedOk = await liveText(/adjusted for 2 planned comparisons \(Šídák\)/);
  const plannedRows = await page.locator(".pane-results .comparisons-table tbody tr").count();
  expect("Šídák on two ticked pairs: 2 comparisons, adjusted for 2 planned comparisons",
    plannedOk && plannedRows === 2, `${plannedRows} rows`);
  const methodsB = await page.waitForFunction(() => [...document.querySelectorAll(".methods-text")]
    .some((m) => /Šídák correction for 2 planned comparisons/.test(m.textContent ?? "")), null,
  { timeout: 30000 }).then(() => true, () => false);
  expect("methods text: 'Šídák correction for 2 planned comparisons'", methodsB,
    await page.locator(".methods-text").first().innerText().catch(() => ""));

  // (d) a curve that never falls below 60%: IC50 > 30 µM, not 337
  await fileMenu(page, "New data table…");
  const xd = page.locator(".new-table-dialog");
  await xd.locator('input[name="table-type"][value="xy"]').check();
  await xd.getByLabel("Table name").fill("Weak inhibitor");
  await xd.getByLabel("Y datasets", { exact: true }).fill("1");
  await xd.getByLabel("Replicates per X", { exact: true }).fill("3");
  await xd.getByLabel("Rows (X values)", { exact: true }).fill("6");
  await xd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  const weak = "Concentration (µM),Drug,Drug,Drug\n0.1,100.8,98.9,100.4\n0.3,98.4,100.2,98.7\n"
    + "1,99.0,97.6,98.7\n3,93.7,95.5,95.9\n10,85.6,84.2,86.1\n30,61.5,62.9,61.0";
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const impX = page.locator(".import-dialog");
  await impX.getByLabel("Pasted text").check();
  await impX.getByLabel("Text to import").fill(weak);
  const tX = impX.getByLabel(/holds column titles/);
  if (!(await tX.isChecked())) await tX.check();
  await impX.getByRole("tab", { name: "Placement" }).click();
  await impX.getByLabel(/In place of the table/).check();
  await impX.getByRole("button", { name: "Import", exact: true }).click();
  await impX.waitFor({ state: "detached", timeout: 30000 });
  const boundOk = await liveText(/not reached in the range tested/, 120000);
  const icRow = await page.locator(".pane-results .results-table tr", { hasText: /^IC50/ }).first()
    .innerText().catch(() => "");
  expect("IC50 cell reads '> 30 (not reached in the range tested)' with µM from the X title",
    boundOk && /^IC50 \(µM\)\s+> 30 \(not reached in the range tested\)/.test(icRow.trim()),
    icRow.replace(/\s+/g, " "));
  expect("the chip says the curve never reaches 50% in the tested range",
    (await page.locator(".range-chip").innerText().catch(() => "")).includes("never reaches 50% in the tested range"));
  const sentOk = await page.waitForFunction(() => /IC50 > 30 µM \(not reached in the range tested\)/
    .test(document.querySelector(".report-sentence p")?.textContent ?? ""), null, { timeout: 30000 })
    .then(() => true, () => false);
  const sentence = await page.locator(".report-sentence p").first().innerText().catch(() => "");
  expect("the results sentence reads 'IC50 > 30 µM (not reached in the range tested)', not 337",
    sentOk && !/IC50 = 337/.test(sentence), sentence.slice(0, 240));
  await page.getByLabel("Report extrapolated IC50 as").selectOption("fitted");
  const fittedOk = await liveText(/⚑ extrapolated/, 60000);
  const icFitted = await page.locator(".pane-results .results-table tr", { hasText: /^IC50/ }).first()
    .innerText().catch(() => "");
  expect("switched to the fitted number: a number with the extrapolated flag",
    fittedOk && /^IC50 \(µM\)\s+\d[\d.,e+]*\s+⚑ extrapolated \(above the range tested\)/.test(icFitted.trim()),
    icFitted.replace(/\s+/g, " "));
}

// axe-core (WCAG 2 A / AA) on parts of a page, for the blocks below.
const axeOn = async (pg, sel) => {
  await pg.evaluate(readFileSync(createRequire(join(here, "e2e-check.mjs")).resolve("axe-core/axe.min.js"), "utf8"))
    .catch(() => {});
  return pg.evaluate(async (s) => {
    const el = document.querySelector(s);
    if (!el) return [`${s}: missing`];
    // eslint-disable-next-line no-undef
    const r = await axe.run(el, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 70)}`));
  }, sel);
};
// --- exclusions with reasons (exclusion-log): one mouse of eight excluded
// for tumour ulceration; the results' Exclusions block, the legend and the
// methods state n enrolled / analysed with the reason; the results with
// the excluded value included come as a second block with another P.
{
  await fileMenu(page, "New data table…");
  const dlg = page.locator(".new-table-dialog");
  await dlg.locator('input[name="table-type"][value="column"]').check();
  await dlg.getByLabel("Table name").fill("Tumour volume");
  await dlg.getByLabel("Groups (columns)", { exact: true }).fill("2");
  await dlg.getByLabel("Rows (values per group)", { exact: true }).fill("8");
  await dlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  const control = ["12", "14", "11", "13", "15", "12", "14", "13"];
  const treated = ["20", "22", "41", "21", "23", "19", "22", "24"];
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const imp = page.locator(".import-dialog");
  await imp.getByLabel("Pasted text").check();
  await imp.getByLabel("Text to import").fill(["Control,Treated",
    ...control.map((c, i) => `${c},${treated[i]}`)].join("\n"));
  const titles = imp.getByLabel(/holds column titles/);
  if (!(await titles.isChecked())) await titles.check();
  await imp.getByRole("tab", { name: "Placement" }).click();
  await imp.getByLabel(/In place of the table/).check();
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 60000 });
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  await page.waitForFunction(() => /t test/i.test(document.querySelector(".pane-results")?.textContent ?? "")
    && !!document.querySelector('.pane-results[data-live="true"]'), null, { timeout: 120000 });
  const pOf = (s) => (s.match(/P\s*[=<]\s*([\d.e-]+)/) ?? [])[1] ?? "";
  const sentenceBefore = await page.locator(".report-sentence p").innerText();
  // Ctrl+E on Treated, row 3 (the 41): the reason prompt, never blocking
  const cell = page.locator('.data-table input[aria-label="Treated, row 3"]');
  await cell.click();
  await page.keyboard.press("Control+e");
  const prompt = page.getByRole("region", { name: "Exclusion reason" });
  expect("Ctrl+E asks for a reason (usual reasons offered, skippable)",
    await appears(prompt) && await prompt.getByRole("button", { name: "animal welfare endpoint" }).count() === 1
    && await prompt.getByRole("button", { name: "Skip" }).count() === 1
    && /Excluded 1 value \(Treated, row 3\)/.test(await prompt.innerText()));
  const axPrompt = await axeOn(page, ".exclusion-reason");
  expect("axe-core: the reason prompt passes", axPrompt.length === 0, axPrompt.join(" | "));
  await prompt.getByLabel("Other reason for excluding").fill("tumour ulceration");
  await prompt.getByRole("button", { name: "Save reason" }).click();
  expect("the reason is kept with the value (cell tooltip) and the prompt closes",
    /Excluded from analyses and graphs: tumour ulceration/.test(await cell.getAttribute("title") ?? "")
    && await prompt.count() === 0);
  await page.waitForFunction((before) => {
    const s = document.querySelector(".report-sentence p")?.textContent ?? "";
    return s && s !== before && !!document.querySelector('.pane-results[data-live="true"]');
  }, sentenceBefore, { timeout: 60000 });
  const card = page.getByRole("region", { name: "Exclusions" });
  const row = await card.locator(".exc-groups tbody tr", { hasText: "Treated" }).innerText();
  expect("Exclusions block: Treated 8 entered, 1 excluded, 7 analysed, tumour ulceration",
    /Treated\s+8\s+1\s+7\s+tumour ulceration/.test(row), row.replace(/\s+/g, " "));
  const sentence = "Treated, n = 8 enrolled, 7 analysed (1 excluded: tumour ulceration); no exclusions in Control";
  expect("Exclusions block states the methods / legend sentence",
    (await card.locator(".exc-sentence").innerText()).trim() === `${sentence}.`);
  const legend = await page.locator(".report-legend p").innerText();
  expect("the figure legend states n enrolled, analysed and the reason",
    legend.includes("n = 8 enrolled, 7 analysed (1 excluded: tumour ulceration)"), legend);
  const methods = await page.locator(".stats-methods p").innerText();
  expect("the methods paragraph states the exclusions with n enrolled and analysed",
    methods.includes(`Exclusions: ${sentence}.`), methods);
  // one click: the results with the excluded value included, as a second block
  const pStored = pOf(await page.locator(".report-sentence p").innerText());
  await card.getByRole("button", { name: "Show results with excluded values included" }).click();
  const both = card.getByRole("group", { name: "Results with excluded values included" });
  await both.waitFor({ timeout: 60000 });
  const asIs = pOf(await both.locator(".exc-as-is").innerText());
  const all = pOf(await both.locator(".exc-all").innerText());
  expect("the results with the excluded value included give another P; the stored P is unchanged",
    !!asIs && !!all && asIs !== all && asIs === pStored
    && pOf(await page.locator(".report-sentence p").innerText()) === pStored,
    `as analysed P = ${asIs}, included P = ${all}, stored P = ${pStored}`);
  const axCard = await axeOn(page, ".exclusions-card");
  expect("axe-core: the Exclusions block with the comparison passes", axCard.length === 0, axCard.join(" | "));
  expect("the second block lists the numbers that change (n 7 → 8)",
    /n \(Treated\): 7 → 8/.test(await both.locator(".exc-changes").innerText()), await both.locator(".exc-changes").innerText());
  // reasons can be edited from the results; the tidy CSV of the bundle
  // carries them (share/tidy.ts, unit-tested)
  await card.getByLabel("Reason for excluding Treated, row 3").fill("tumour ulceration (day 12)");
  await card.getByLabel("Reason for excluding Treated, row 3").press("Enter");
  expect("a reason edited in the Exclusions block reaches the methods",
    await page.waitForFunction(() => (document.querySelector(".stats-methods p")?.textContent ?? "")
      .includes("(1 excluded: tumour ulceration (day 12))"), null, { timeout: 10000 }).then(() => true, () => false));
}

// --- reopening a project saved by another version (stable-results-
// versions): every saved result is recomputed and compared at display
// precision; the strip says all reproduced, or lists what changed with
// both values and the engine change log as the why. A fresh page with the
// example project (deterministic results).
{
  const p4 = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  p4.on("pageerror", (e) => errors.push(`pageerror (reproduce): ${e.message}`));
  await p4.goto(url, { waitUntil: "domcontentloaded" });
  await p4.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  // save once every result is live (each carries its input fingerprint)
  let saved = null;
  for (let i = 0; i < 20 && !saved; i++) {
    const [dl] = await Promise.all([p4.waitForEvent("download", { timeout: 30000 }),
      fileMenu(p4, "Save project")]);
    const f = join(tmp, `reproduce-${i}.json`);
    await dl.saveAs(f);
    const j = JSON.parse(readFileSync(f, "utf8"));
    if (j.sheets.filter((s) => s.kind === "results").every((s) => s.cachedKey)) saved = j;
    else await p4.waitForTimeout(1500);
  }
  checkSchema("Save project (example, every result live)", saved);
  expect("a saved project records the software that saved it",
    !!saved && typeof saved.savedWith?.app === "string" && !!saved.savedWith.engine,
    JSON.stringify(saved?.savedWith ?? null));
  const nResults = saved.sheets.filter((s) => s.kind === "results").length;
  const older = { ...saved, savedWith: { ...saved.savedWith, app: "0.2.0" } };
  const OLD = join(tmp, "saved-with-0.2.0.json");
  writeFileSync(OLD, JSON.stringify(older));
  await p4.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', OLD);
  const strip = p4.getByRole("region", { name: "Reproducing saved results" });
  await strip.waitFor({ timeout: 30000 });
  const done = await p4.waitForFunction(() => /reproduced with|changed with/.test(
    document.querySelector(".reproduce-strip .rs-headline")?.textContent ?? ""), null, { timeout: 180000 })
    .then(() => true, () => false);
  const head = done ? await strip.locator(".rs-headline").innerText() : await strip.innerText();
  const m = head.match(/^All (\d+) results reproduced with OpenDose ([\w.-]+) \(saved with 0\.2\.0\)\.$/);
  const N = m ? Number(m[1]) : 0;
  expect(`reopening a file saved with 0.2.0 recomputes the ${nResults} analyses and says all reproduced`,
    !!m && N > 20, head);
  await strip.getByRole("button", { name: "History" }).click();
  const hist = p4.getByRole("dialog", { name: "History" });
  expect("the History panel records the comparison",
    await appears(hist.locator(".history-reproduction"))
    && (await hist.locator(".history-reproduction").first().innerText()).includes(`All ${N} results reproduced`));
  await hist.getByRole("button", { name: "Close" }).click();
  // P-58, the acceptance test as written: open a project, let
  // reproduce-on-open run, save, reopen: the History panel shows the
  // earlier record (saved in the file; this build reopening its own file
  // runs no new check).
  {
    const [dlR] = await Promise.all([p4.waitForEvent("download", { timeout: 30000 }),
      fileMenu(p4, "Save project")]);
    const WITH = join(tmp, "with-reproduction.json");
    await dlR.saveAs(WITH);
    const withRec = JSON.parse(readFileSync(WITH, "utf8"));
    checkSchema("Save project (with a reproduction record)", withRec);
    const rec = withRec.reproductions?.[0];
    expect("P-58: the saved file keeps the reproduction record (file, versions, every sheet compared)",
      withRec.reproductions?.length === 1 && rec.file === "saved-with-0.2.0.json"
      && rec.savedWith?.app === "0.2.0" && rec.current?.app === m?.[2] && rec.source === undefined
      && rec.sheets.length === nResults && rec.sheets.reduce((a, s) => a + s.compared, 0) === N,
      JSON.stringify(rec ?? null).slice(0, 200));
    await p4.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', WITH);
    await p4.waitForFunction(() => /Opened “with-reproduction\.json”/.test(document.body.innerText), null,
      { timeout: 30000 }).catch(() => {});
    expect("P-58: reopening the file in the build that saved it runs no new check",
      await strip.waitFor({ state: "detached", timeout: 10000 }).then(() => true, () => false));
    await p4.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
    await p4.getByRole("button", { name: "History", exact: true }).first().click();
    const hist2 = p4.getByRole("dialog", { name: "History" });
    const recText = await appears(hist2.locator(".history-reproduction"))
      ? await hist2.locator(".history-reproduction").first().innerText() : "";
    expect("P-58: after save and reopen, History shows the earlier record",
      await hist2.locator(".history-reproduction").count() === 1
      && recText.includes("Reproduced on reopening “saved-with-0.2.0.json”")
      && recText.includes(`All ${N} results reproduced with OpenDose ${m?.[2]} (saved with 0.2.0)`),
      recText.slice(0, 200));
    await hist2.getByRole("button", { name: "Close" }).click();
  }
  // one stored number off: the strip lists it with both values
  const ct = older.sheets.find((s) => s.kind === "results" && s.cached?.analysis === "contingency");
  const truth = ct.cached.chi_square.p;
  ct.cached.chi_square.p = 0.0234;
  const OLD2 = join(tmp, "saved-with-0.2.0-patched.json");
  writeFileSync(OLD2, JSON.stringify(older));
  await p4.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', OLD2);
  const changed = await p4.waitForFunction(() => /changed with/.test(
    document.querySelector(".reproduce-strip .rs-headline")?.textContent ?? ""), null, { timeout: 180000 })
    .then(() => true, () => false);
  const head2 = changed ? await strip.locator(".rs-headline").innerText() : "";
  const list = changed ? await strip.getByRole("list", { name: "Changed results" }).innerText() : "";
  expect("a changed stored number: '1 of N results changed' with that number listed, both values",
    head2 === `1 of ${N} results changed with OpenDose ${m?.[2]} (saved with 0.2.0).`
    && list.includes(`chi-square test P (${ct.name}) 0.0234 → ${truth.toPrecision(4)}`)
    && /Why:/.test(await strip.innerText()), `${head2} | ${list}`);
  const axStrip = await axeOn(p4, ".reproduce-strip");
  expect("axe-core: the reproduction strip passes", axStrip.length === 0, axStrip.join(" | "));
  await strip.getByRole("button", { name: "Dismiss" }).click();
  expect("the strip is dismissable", await strip.count() === 0);
  await p4.close();

  // P-58: an autosave session and a share link written by another build
  // (the same project, savedWith 0.2.0) are checked the same way, and the
  // record says how the project was opened.
  const oldText = readFileSync(OLD, "utf8");
  const oldJson = JSON.parse(oldText);
  const checkedOn = async (pg, label, how) => {
    const st = pg.getByRole("region", { name: "Reproducing saved results" });
    const ok = await pg.waitForFunction(() => /reproduced with|changed with/.test(
      document.querySelector(".reproduce-strip .rs-headline")?.textContent ?? ""), null, { timeout: 180000 })
      .then(() => true, () => false);
    const h = ok ? await st.locator(".rs-headline").innerText() : "";
    expect(`P-58: ${label} saved with 0.2.0 is recomputed and all ${N} results reproduced`,
      h === `All ${N} results reproduced with OpenDose ${m?.[2]} (saved with 0.2.0).`, h);
    await st.getByRole("button", { name: "History" }).click();
    const hd = pg.getByRole("dialog", { name: "History" });
    const t = await appears(hd.locator(".history-reproduction"))
      ? await hd.locator(".history-reproduction").first().innerText() : "";
    expect(`P-58: History records the check of the ${label}`, t.includes(`Reproduced on ${how}`), t.slice(0, 160));
    await hd.getByRole("button", { name: "Close" }).click();
  };
  {
    const ctxA = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
    const pa = await ctxA.newPage();
    pa.on("pageerror", (e) => errors.push(`pageerror (reproduce autosave): ${e.message}`));
    await pa.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await pa.waitForFunction(() => !!globalThis.__opendoseAutosave, null, { timeout: 60000 });
    // A closed tab's session, written by 0.2.0 (the record shape of project/autosave.ts).
    await pa.evaluate(async (json) => {
      const db = await new Promise((res, rej) => {
        // as project/autosave.ts opens it (version 1, one store)
        const r = indexedDB.open("opendose", 1);
        r.onupgradeneeded = () => { try { r.result.createObjectStore("autosave"); } catch { /* exists */ } };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      await new Promise((res, rej) => {
        const tx = db.transaction("autosave", "readwrite");
        tx.objectStore("autosave").put({ id: "old-build", savedAt: Date.now() - 60000,
          title: "Example from 0.2.0", sheets: JSON.parse(json).sheets.length, json }, "session:old-build");
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    }, JSON.stringify({ ...oldJson, title: "Example from 0.2.0" }));
    await pa.reload({ waitUntil: "domcontentloaded" });
    const banner = pa.locator(".restore-banner").first();
    const stA = pa.getByRole("region", { name: "Reproducing saved results" });
    await Promise.race([banner.waitFor({ timeout: 60000 }), stA.waitFor({ timeout: 60000 })]).catch(() => {});
    if (await banner.count()) await banner.getByRole("button", { name: /^Restore/ }).first().click();
    const progress = await stA.waitFor({ timeout: 30000 }).then(() => true, () => false);
    expect("P-58: restoring an autosave written by another build starts the check",
      progress && /of your last session “Example from 0\.2\.0”|reproduced with/.test(await stA.innerText()),
      progress ? (await stA.innerText()).slice(0, 160) : "no strip");
    await checkedOn(pa, "restored autosave", "restoring the autosave of “Example from 0.2.0”");
    await ctxA.close();
  }
  {
    const linkJson = { ...oldJson, title: "Shared from 0.2.0" };
    delete linkJson.prefs;
    const payload = Buffer.from(deflateSync(strToU8(JSON.stringify(linkJson)), { level: 9 }))
      .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const pl = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
    pl.on("pageerror", (e) => errors.push(`pageerror (reproduce link): ${e.message}`));
    await pl.goto(`${baseUrl.replace(/#.*$/, "")}#p=${payload}`, { waitUntil: "domcontentloaded" });
    const stL = pl.getByRole("region", { name: "Reproducing saved results" });
    const shown = await stL.waitFor({ timeout: 60000 }).then(() => true, () => false);
    expect("P-58: a share link made by another build is checked too (read-only, nothing to copy first)",
      shown && /of the shared project “Shared from 0\.2\.0”|reproduced with/.test(await stL.innerText()),
      shown ? (await stL.innerText()).slice(0, 160) : "no strip");
    await checkedOn(pl, "share link", "opening the share link of “Shared from 0.2.0”");
    await pl.close();
  }
}

// --- Survival entry and extras (needs survival-data-entry,
// median-survival-explained, pairwise-logrank). Alive mice per day for
// two groups become one row per mouse with a "read as" preview; the drug
// group never falls below 50% ("not reached: 80% survived to day 30");
// RMST up to day 30: Drug minus Vehicle 12.4 (95% CI 3.927 to 20.87).
// Four dose groups: six pairwise log-rank tests adjusted by Holm-Šídák
// (Vehicle vs High P 0.001724 -> 1 - (1 - P)^6 = 0.0103) and the
// log-rank test for trend chi-square 13.80 (P 0.0002035), as the
// engine's survival_pairwise computes on the same subjects.
{
  const newSurvival = async (name, groups) => {
    await fileMenu(page, "New data table…");
    const dlg = page.locator(".new-table-dialog");
    await dlg.locator('input[name="table-type"][value="survival"]').check();
    await dlg.getByLabel("Table name").fill(name);
    await dlg.getByLabel("Groups", { exact: true }).fill(String(groups));
    await dlg.getByLabel("Rows (subjects)").fill("3");
    await dlg.getByRole("button", { name: "Create table" }).click();
    await page.waitForSelector(".grid-toolbar");
  };
  const fillFromCounts = async (text) => {
    await page.getByRole("button", { name: "Survival data from…" }).click();
    const dlg = page.getByRole("dialog", { name: "Survival data from counts or dates" });
    await dlg.getByLabel("Pasted table").fill(text);
    return dlg;
  };
  const resultsText = () => page.locator(".pane-results").innerText().catch(() => "");
  const waitResults = (re, timeout = 90000) => page.waitForFunction((src) =>
    new RegExp(src).test(document.querySelector('.pane-results[data-live="true"]')?.innerText ?? ""),
  re.source, { timeout }).then(() => true, () => false);

  await newSurvival("Mouse survival", 2);
  const dlg = await fillFromCounts("Day\tVehicle\tDrug\n0\t5\t5\n4\t4\t5\n12\t2\t5\n20\t1\t4\n30\t1\t4");
  const preview = dlg.getByLabel("Preview: how each subject is read");
  const row12 = await preview.locator("tbody tr", { hasText: "Vehicle" }).nth(1).innerText().catch(() => "");
  expect("survival from alive per day: the preview reads a fall from 4 to 2 as deaths on day 12",
    /Vehicle\s+12\s+1\s+death on day 12/.test(row12), row12.replace(/\s+/g, " "));
  const lastDrug = await preview.locator("tbody tr", { hasText: "Drug" }).last().innerText().catch(() => "");
  expect("survival from alive per day: mice alive at the last day are censored there",
    /censored on day 30/.test(lastDrug), lastDrug.replace(/\s+/g, " "));
  expect("survival from alive per day: summary 2 groups, 10 subjects: 5 deaths, 5 censored",
    /2 groups, 10 subjects: 5 deaths, 5 censored/.test(await dlg.innerText()));
  await dlg.getByRole("button", { name: "Fill the table" }).click();
  await dlg.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  const groupsLine = await page.getByRole("list", { name: "How each group is read" }).innerText().catch(() => "");
  expect("the table holds one row per mouse: Vehicle 4 events, 1 censored; Drug 1 event, 4 censored",
    /Vehicle: 4 events, 1 censored/.test(groupsLine) && /Drug: 1 event, 4 censored/.test(groupsLine)
    && await page.locator('.data-table input[aria-label="Vehicle, Time, row 5"]').inputValue() === "30"
    && await page.locator('.data-table input[aria-label="Drug, Event, row 1"]').inputValue() === "1",
    groupsLine.replace(/\s+/g, " "));
  await page.getByLabel("Show how each row is read").check();
  const readList = await page.getByLabel("Read as: every row").innerText().catch(() => "");
  expect("Read as list: row 2 of Vehicle is an event on day 12", /row 2\s+event on day 12/.test(readList),
    readList.replace(/\s+/g, " ").slice(0, 80));

  expect("median not reached is explained: 80% survived to day 30",
    await waitResults(/not reached: 80% survived to day 30 \(last follow-up\)/));
  const txt = await resultsText();
  expect("few-events warning from the engine (5 events in total)", /Only 5 events in total/.test(txt));
  const rmstDiff = await page.locator(".surv-rmst-diff tr", { hasText: "Drug minus Vehicle" }).innerText().catch(() => "");
  expect("RMST up to day 30: Drug minus Vehicle 12.4 (95% CI 3.927 to 20.87)",
    /12\.4\s+3\.927 to 20\.87/.test(rmstDiff), rmstDiff.replace(/\s+/g, " "));
  await page.getByLabel("Survival at time").fill("12");
  await page.getByLabel("Survival at time").press("Enter");
  expect("survival at a chosen time: day 12, Vehicle 40%",
    await waitResults(/Survival at day 12[^]*Vehicle\s+5\s+40%/));

  await newSurvival("Dose groups", 4);
  const dlg4 = await fillFromCounts("Day\tVehicle\tLow\tMid\tHigh\n0\t8\t8\t8\t8\n5\t6\t8\t8\t8\n10\t4\t6\t7\t8\n"
    + "15\t2\t5\t6\t7\n20\t1\t3\t5\t7\n30\t0\t2\t4\t6");
  await dlg4.getByRole("button", { name: "Fill the table" }).click();
  expect("four groups: pairwise log-rank header adjusted for 6 comparisons (Holm-Šídák)",
    await waitResults(/adjusted for 6 comparisons \(Holm-Šídák\)/));
  const pwTable = page.locator(".surv-block", { hasText: "Pairwise comparisons (log-rank)" }).locator("table.clin-grid");
  expect("pairwise table: 6 rows (all pairs)", await pwTable.locator("tbody tr").count() === 6);
  const vh = (await pwTable.locator("tr", { hasText: "Vehicle vs. High" }).innerText().catch(() => ""))
    .replace(/\s+/g, " ");
  const nums = vh.match(/High ([\d.]+) 1 ([\d.]+) ([\d.]+)/);
  const pu = Number(nums?.[2]);
  const pa = Number(nums?.[3]);
  expect("Vehicle vs High: unadjusted P 0.001724, Holm-Šídák adjusted 1 - (1 - P)^6 = 0.0103 (>= unadjusted)",
    !!nums && Math.abs(pu - 0.001724) < 5e-6 && Math.abs(pa - (1 - (1 - pu) ** 6)) < 2e-4
    && Math.abs(pa - 0.0103) < 1e-4 && pa >= pu, vh);
  await page.getByLabel("Groups are ordered (e.g. doses): log-rank test for trend").check();
  expect("log-rank test for trend: chi-square 13.8, P = 0.0002035",
    await waitResults(/Log-rank test for trend\s+χ² = 13\.8\d*, df 1, P = (0\.000203|2\.035e-4)/));
  const legend = await page.locator(".methods-text").first().innerText().catch(() => "");
  expect("methods text names the pairwise tests, the correction and the trend test",
    /adjusted for 6 comparisons with the Holm-Šídák method/.test(legend) && /log-rank test for trend was used/.test(legend));
  await page.getByLabel("Compare groups").selectOption("control");
  expect("each group vs. control: 3 comparisons, adjusted for 3 (Holm-Šídák)",
    await waitResults(/adjusted for 3 comparisons \(Holm-Šídák\)/)
    && await pwTable.locator("tbody tr").count() === 3);
  // axe-core on the survival aside and the extras blocks (labels, names, contrast)
  const axeFile = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
  await page.evaluate(readFileSync(axeFile, "utf8")).catch(() => {});
  const survViolations = await page.evaluate(async () => {
    const out = [];
    for (const sel of [".surv-aside", ".surv-extras", ".surv-notes"]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      // eslint-disable-next-line no-undef
      const r = await axe.run(el, { runOnly: { type: "rule", values: ["select-name", "label",
        "aria-input-field-name", "button-name", "input-button-name", "aria-required-children",
        "aria-required-parent", "color-contrast"] } });
      out.push(...r.violations.flatMap((x) => x.nodes.map((n) => `${sel} ${x.id}: ${n.html.slice(0, 80)}`)));
    }
    return out;
  });
  expect("axe-core: survival aside and extras have no label / name / contrast violations",
    survViolations.length === 0, survViolations.join(" | "));
}

// --- n-awareness (needs small-n-honesty, declare-experimental-unit,
// experiment-as-block, multiplicity-by-default) ---
// Native engine: power t_two_sample, solve effect, n1 = n2 = 3 → d = 3.071,
// critical t(4) = 2.776 → CI half-width 2.776 × √(2/3) = 2.27 SD; solve n
// for d = 1 / 1.5 / 2 → 17 / 9 / 6 per group. RM one-way ANOVA of Control
// 10 14 8 12, A 12 17 9 15, B 15 19 12 18 (rows = days): SS subjects
// 84.92 of 136.92 (62%). Holm-Šídák of the three t tests vs Control:
// C 0.002632 → 0.007874.
{
  const newColumnPaste = async (text) => {
    await fileMenu(page, "New data table…");
    const nd = page.locator(".new-table-dialog");
    await nd.locator('input[name="table-type"][value="column"]').check();
    await nd.getByRole("button", { name: "Create table" }).click();
    await page.waitForTimeout(500);
    await page.evaluate((t) => {
      const el = document.querySelector(".data-table tbody input[data-r='0']:not([aria-label$='title'])");
      const dt = new DataTransfer();
      dt.setData("text/plain", t);
      el.focus();
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, text);
    const imp = page.locator(".import-dialog");
    await imp.waitFor({ timeout: 10000 });
    await imp.getByRole("button", { name: "Import", exact: true }).click();
    await imp.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
  };
  const resultsText = (re, timeout = 60000) => page.waitForFunction((src) =>
    new RegExp(src).test(document.querySelector(".pane-results")?.innerText ?? ""),
  re.source, { timeout }).then(() => true, () => false);

  // (a) one pooled value per group: no P, description only
  await newColumnPaste("Control\tTreated\n10\t14\n");
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  expect("n = 1 per group: P withheld, the results are descriptive",
    await resultsText(/P value\s+withheld: one value per group gives no estimate of the variability/));
  // the n needed comes from the power engine a moment later
  await page.waitForFunction(() => document.querySelector('[data-banner="p-withheld"]')?.textContent
    ?.includes("to detect d = 2"), null, { timeout: 60000 }).catch(() => {});
  const whBanner = await page.locator('[data-banner="p-withheld"]').innerText().catch(() => "");
  expect("n = 1 per group: 'one value per group allows description only' with the replication needed",
    whBanner.includes("No P value: one value per group allows description only")
    && whBanner.includes("17 to detect d = 1, 9 to detect d = 1.5, 6 to detect d = 2")
    && whBanner.includes("Handbook of Biological Statistics: Independence"), whBanner.slice(0, 300));
  const whSentence = await page.locator(".report-sentence p").innerText().catch(() => "");
  const whLegend = await page.locator(".report-legend p").innerText().catch(() => "");
  expect("results sentence and legend say exploratory (one value per group), no P",
    whSentence.startsWith("Descriptive results only, exploratory (one value per group)")
    && whLegend.includes("exploratory (one value per group)") && !/P = /.test(whSentence + whLegend),
    `${whSentence} | ${whLegend}`);

  // (b) n = 3 per group: the detectable effect from the power engine
  await newColumnPaste("Control\tTreated\n10\t14\n11\t15\n12\t17\n");
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  expect("n = 3 per group: chip 'can detect only d ≥ 3.07 at 80% power (CI ≈ ±2.27 SD)'",
    await page.waitForFunction(() => document.querySelector(".guide-chips")?.textContent
      ?.includes("n = 3 per group: can detect only d ≥ 3.07 at 80% power (CI ≈ ±2.27 SD); plan replication"),
    null, { timeout: 60000 }).then(() => true, () => false),
    await page.locator(".guide-chips").innerText().catch(() => ""));
  await openChecks();
  await page.locator(".guide-chip", { hasText: "can detect only" }).click();
  expect("the detectable-effect chip offers the power tool and cites Zhang et al. 2019",
    await page.locator(".guide-chip-detail").getByRole("button", { name: /power tool/ }).count() === 1
    && (await page.locator(".guide-chip-detail").innerText()).includes("Zhang et al. 2019"));

  // (c) triplicate wells from three experiments: asked before any P
  await newColumnPaste("Control\tTreated\n10\t12\n11\t13\n12\t14\n20\t23\n21\t24\n22\t25\n30\t33\n31\t34\n32\t35\n");
  await openChecks();
  const uq = page.getByRole("region", { name: "What does each value represent?" });
  expect("a pasted table of 9 values per group is asked what each value represents",
    await appears(uq, 30000));
  await page.getByRole("button", { name: /Each value is: Technical repeat/ }).click();
  expect("technical repeats: blocks of 3 rows, 3 experiments with 9 wells per group",
    (await uq.innerText()).includes("3 independent experiments, 9 wells per group"),
    await uq.innerText());
  await uq.getByRole("button", { name: "Use these experiments" }).click();
  expect("the legend reads n = 3 independent experiments (9 wells)",
    await page.waitForFunction(() => document.querySelector(".report-legend p")?.textContent
      ?.includes("n = 3 independent experiments (9 wells) per group, paired"), null, { timeout: 60000 })
      .then(() => true, () => false),
    await page.locator(".report-legend p").innerText().catch(() => ""));
  expect("the question is answered once per table",
    await page.getByRole("region", { name: "What does each value represent?" }).count() === 0);

  // (d) control, A and B once on each of four days: matched by day
  await newColumnPaste("Control\tA\tB\n10\t12\t15\n14\t17\t19\n8\t9\t12\n12\t15\t18\n");
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Help me choose/ }).click();
  const wtb = page.locator("dialog.which-test");
  await wtb.waitFor({ timeout: 10000 });
  await wtb.getByRole("group", { name: /run once per experiment, on different days/ })
    .getByRole("radio", { name: "Yes" }).check();
  expect("wizard: run once per experiment on different days → repeated-measures ANOVA",
    (await wtb.locator(".wt-test").innerText()) === "Repeated-measures one-way ANOVA"
    && (await wtb.locator(".wt-result").innerText()).includes("experiment is a block"));
  await wtb.getByRole("button", { name: /^Open on/ }).click();
  await openChecks();
  const blockNote = await page.locator('[data-banner="block-removed"]').waitFor({ timeout: 60000 })
    .then(() => page.locator('[data-banner="block-removed"]').innerText(), () => "");
  expect("RM ANOVA by day: 'Day-to-day (between-experiment) differences removed: SS = 84.92, 62%'",
    blockNote.includes("Day-to-day (between-experiment) differences removed: SS = 84.92, 62% of the total")
    && blockNote.includes("Festing 2014"), blockNote.slice(0, 200));

  // (e) three t tests against one control on one table
  await newColumnPaste("Control\tA\tB\tC\n10\t12\t11\t13\n11\t13\t12\t15\n12\t14\t13\t14\n"
    + "10.5\t12.5\t14\t16\n11.5\t13.5\t10\t12\n12.5\t11\t12\t14\n");
  for (const [i, b] of [1, 2, 3].entries()) {
    if (i > 0) {
      await page.getByRole("button", { name: "Analyze", exact: true }).click();
      await page.getByRole("menuitem", { name: /Column analyses/ }).click();
      await page.waitForTimeout(800);
    }
    await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
    await page.locator(".pane-controls").getByLabel("Group B").selectOption(String(b));
    await page.waitForTimeout(800);
  }
  await openChecks();
  const mChip = page.locator(".guide-chip", { hasText: "t tests on this table" });
  expect("three t tests: chip with the familywise error 1−0.95³ = 14% (Bonferroni 15%)",
    await appears(mChip, 30000) && (await mChip.innerText())
      .includes("3 t tests on this table: familywise error ≈ 1−0.95³ = 14% (Bonferroni bound 15%)"),
    await mChip.innerText().catch(() => ""));
  await mChip.click();
  await page.getByRole("button", { name: "Adjust these 3 P values (Holm-Šídák)" }).click();
  const holm = await page.locator(".guide-holm").waitFor({ timeout: 60000 })
    .then(() => page.locator(".guide-holm").innerText(), () => "");
  expect("Holm-Šídák across the three: Control vs. C 0.002632 → 0.007874",
    /Control vs\. C\s+0\.002632\s+0\.007874/.test(holm), holm.replace(/\s+/g, " "));
  await page.getByRole("button", { name: "One-way ANOVA with Dunnett vs Control" }).click();
  expect("one click: ordinary one-way ANOVA with Dunnett's comparisons against Control",
    await resultsText(/Ordinary one-way ANOVA[\s\S]*C vs\. Control/)
    && await page.locator(".pane-controls").getByLabel("Multiple comparisons").inputValue() === "dunnett");
}

// --- discoverability (user-needs catalogue, Wave 0): features users look
// for where they look. "Help me choose…" first in Analyze, worded with the
// table's own rows, landing on the test with its reason; "Plan next
// experiment" from a pilot t test with the pilot SD filled in (no post
// hoc power); "How this is validated" on a Dunnett ANOVA; Cox regression
// from the survival results; Compare fits from a curve fit; the Save
// menu's .pzfx export and Prism-to-CSV conversion; the start screen's
// Prism note with a dropped .pzfx file.
{
  // axe-core (WCAG 2 A/AA, contrast included) on the new parts of a page.
  const axeFile = createRequire(join(here, "e2e-check.mjs")).resolve("axe-core/axe.min.js");
  const axeViolations = async (pg, selectors) => {
    await pg.evaluate(readFileSync(axeFile, "utf8")).catch(() => {});
    return pg.evaluate(async (sels) => {
      const out = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) { out.push(`${sel}: missing`); continue; }
        // eslint-disable-next-line no-undef
        const r = await axe.run(el, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
        out.push(...r.violations.flatMap((x) => x.nodes.map((n) => `${sel} ${x.id}: ${n.html.slice(0, 70)}`)));
      }
      return out;
    }, selectors);
  };
  const pasteInto = async (csv) => {
    await page.getByRole("button", { name: "Import…", exact: true }).click();
    const imp = page.locator(".import-dialog");
    await imp.getByLabel("Pasted text").check();
    await imp.getByLabel("Text to import").fill(csv);
    const titles = imp.getByLabel(/holds column titles/);
    if (!(await titles.isChecked())) await titles.check();
    await imp.getByRole("tab", { name: "Placement" }).click();
    await imp.getByLabel(/In place of the table/).check();
    await imp.getByRole("button", { name: "Import", exact: true }).click();
    await imp.waitFor({ state: "detached", timeout: 60000 });
  };
  // A two-group pilot: Control vs Treated, 6 animals each.
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="column"]').check();
  await nd.getByLabel("Table name").fill("Pilot");
  await nd.getByLabel("Groups (columns)", { exact: true }).fill("2");
  await nd.getByLabel("Rows (values per group)", { exact: true }).fill("6");
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await pasteInto("Control,Treated\n10.2,13.4\n11.5,14.1\n9.8,12.8\n12.1,15.0\n10.9,13.9\n11.3,14.6");
  await page.waitForSelector('.pane-results[data-live="true"]', { timeout: 120000 });

  // (a) Help me choose… is the first entry of Analyze; three questions
  // about the user's own rows; lands on the test with its reason.
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  const firstItem = page.getByRole("menu", { name: "Add an analysis" }).getByRole("menuitem").first();
  expect("Analyze: Help me choose… is the first entry",
    (await firstItem.innerText()).startsWith("Help me choose…"), await firstItem.innerText());
  await firstItem.click();
  const hm = page.getByRole("dialog", { name: "Help me choose a test" });
  await hm.waitFor({ timeout: 10000 });
  expect("Help me choose: two groups pre-filled from the table",
    await hm.getByRole("radio", { name: "Two", exact: true }).isChecked()
    && (await hm.innerText()).includes("Your table has 2 data sets: Control and Treated."));
  const pairQ = "Is row 1 of Control (10.2) the same animal, culture or experiment as row 1 of Treated (13.4)?";
  const pairGroup = hm.getByRole("group", { name: pairQ });
  expect("the pairing question uses the table's own first row", await pairGroup.count() === 1);
  await pairGroup.getByRole("radio", { name: "No" }).check();
  await hm.getByRole("group", { name: "What is each value in Control?" })
    .getByRole("radio", { name: "One independent subject or experiment" }).check();
  await hm.getByRole("group", { name: "Do you expect the groups to have equal SDs?" })
    .getByRole("radio", { name: "Yes, by design" }).check();
  const recTest = await hm.locator(".wt-test").innerText();
  const recReason = await hm.locator(".wt-test + p").innerText();
  expect("Help me choose recommends the unpaired t test with a one-paragraph reason, to the user",
    recTest === "Unpaired t test" && recReason.length > 80 && /\byou know\b/.test(recReason),
    `${recTest}: ${recReason.slice(0, 80)}`);
  // What is saved for the methods paragraph is the outcome's third-person
  // wording (guide/methodsWording.ts), pinned here (ruling 10).
  const savedWhy = "The unpaired t test with a pooled SD was chosen because the two groups were "
    + "independent, roughly Gaussian and known from the design or earlier data to have equal SDs; "
    + "it has slightly more power than Welch's t test when that holds.";
  await hm.getByRole("button", { name: "Open on “Pilot”" }).click();
  await openChecks();
  const why = page.getByRole("note", { name: "Why this test" });
  const whyShown = await why.waitFor({ timeout: 30000 }).then(() => true, () => false);
  expect("lands on the t test with the reason (Why Unpaired t test.)", whyShown &&
    (await why.innerText()).startsWith(`Why Unpaired t test. ${savedWhy}`),
    await why.innerText().catch(() => ""));
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });

  // P-32, the acceptance test as written: choose a test in Help me choose,
  // save, reload the file: the methods text still includes the reason
  // (and the saved file holds it on the results sheet).
  const methodsWhy = `Choice of test (OpenDose Help me choose): ${savedWhy}`;
  const methodsHas = () => page.waitForFunction((t) => (document.querySelector(".stats-methods p")
    ?.textContent ?? "").includes(t), methodsWhy, { timeout: 30000 }).then(() => true, () => false);
  expect("P-32: the methods paragraph gives the chooser's reason", await methodsHas(),
    await page.locator(".stats-methods p").first().innerText().catch(() => "no methods text"));
  const [dlWhy] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }),
    fileMenu(page, "Save project")]);
  const WHY = join(tmp, "why-this-test.json");
  await dlWhy.saveAs(WHY);
  const whySaved = JSON.parse(readFileSync(WHY, "utf8"));
  checkSchema("Save project (Help me choose)", whySaved);
  // (an earlier Help me choose in this suite left a one-way ANOVA with its own reason)
  const whySheet = whySaved.sheets.find((s) => s.kind === "results" && s.chosen?.reason === savedWhy);
  expect("P-32: the saved results sheet keeps the reason, in the methods wording, with the options the chooser set",
    whySheet?.chosen?.test === "Unpaired t test" && whySheet.chosen.reason === savedWhy
    && whySheet.chosen.options?.ttestKind === "unpaired", JSON.stringify(whySheet?.chosen ?? null).slice(0, 160));
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', WHY);
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  await openChecks();
  expect("P-32: after reopening the file the methods text still includes the reason, and the note is back",
    await methodsHas() && await appears(page.getByRole("note", { name: "Why this test" })));
  // Removing the reason takes it out of the methods too, says so, and
  // Undo brings it back.
  await page.getByRole("button", { name: "Remove why this test" }).click();
  const whyGone = await page.getByRole("note", { name: "Why this test" })
    .waitFor({ state: "detached", timeout: 10000 }).then(() => true, () => false);
  expect("P-32: Remove why this test drops the note and the methods sentence, with a toast",
    whyGone && !(await page.locator(".stats-methods p").first().innerText()).includes("Choice of test")
    && await appears(page.getByText("Removed why this test from this sheet and its methods paragraph.")));
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  expect("P-32: Undo brings the reason back", await methodsHas()
    && await appears(page.getByRole("note", { name: "Why this test" })));
  // A project saved before the methods wording (the chooser's words,
  // "unless you know the SDs are equal") reads in the methods wording.
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]',
    join(here, "..", "e2e-fixtures", "stage", "why-history.json"));
  const oldWhy = "Choice of test (OpenDose Help me choose): Welch's t test was chosen for the two "
    + "independent groups because it does not assume equal SDs and loses little power when they are equal.";
  const oldRead = await page.waitForFunction((t) => (document.querySelector(".stats-methods p")
    ?.textContent ?? "").includes(t), oldWhy, { timeout: 60000 }).then(() => true, () => false);
  expect("P-32: a project saved with the chooser's words gets the methods wording, without \"you\"",
    oldRead && !/\byou\b/.test(await page.locator(".stats-methods p").first().innerText()),
    await page.locator(".stats-methods p").first().innerText().catch(() => "no methods text"));
  await page.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', WHY);
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  await openChecks();

  // (b) Plan next experiment: the pilot SD (pooled, 0.825) filled in; the
  // effect to detect is chosen (1 unit): 12 per group for 80% power.
  await page.getByRole("button", { name: "Sample size for the next experiment…" }).click();
  const pw = page.locator("dialog.power-dialog");
  await pw.waitFor({ timeout: 15000 });
  const sdLine = await pw.locator(".power-pilot-sd").innerText();
  expect("Plan next experiment: pilot SD 0.825 (pooled SD of Control and Treated, n = 6 per group)",
    /Pilot SD: 0\.825 \(pooled SD of Control and Treated; unpaired t test, n = 6 per group\)/.test(sdLine),
    sdLine);
  expect("the pilot SD is filled in as the common SD",
    await pw.getByLabel("SD (common)").first().inputValue().catch(() => "") === "0.825"
    || await pw.locator('input[aria-label="SD (common)"]').first().inputValue() === "0.825");
  expect("no observed (post hoc) power: the note cites Zhang et al. 2019",
    await pw.getByRole("link", { name: /Zhang et al\. \(2019\)/ }).count() === 1);
  await pw.getByLabel("Difference to detect").fill("1");
  const just = await page.waitForFunction(() => {
    const t = document.querySelector("dialog.power-dialog .power-sentence")?.textContent ?? "";
    return t.includes("12 animals per group (24 in total)") && t.includes("pooled SD of Control and Treated in the pilot experiment “Pilot” (0.825") ? t : null;
  }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("justification: 12 animals per group for 80% power, citing the pilot SD", !!just, String(just).slice(0, 160));
  const axePower = await axeViolations(page, ["dialog.power-dialog .power-pilot", ".results-links", ".results-why"]);
  expect("axe-core: the pilot card and the results links pass WCAG 2 A/AA", axePower.length === 0,
    axePower.join(" | "));
  await pw.getByRole("button", { name: "Done" }).click();

  // (d) How this is validated, on a one-way ANOVA with Dunnett's test.
  await newExampleTable("column");
  await page.waitForSelector(".stat-cols", { timeout: 30000 });
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Help me choose/ }).click();
  const hm2 = page.getByRole("dialog", { name: "Help me choose a test" });
  await hm2.getByText("Each vs a control", { exact: true }).click();
  await hm2.getByRole("button", { name: /^Open on/ }).click();
  await page.waitForSelector(".result-card h3:has-text('Ordinary one-way ANOVA')", { timeout: 30000 });
  await openChecks();
  const valLink = page.getByRole("navigation", { name: "About these results" });
  expect("results sheet: How this is validated, with its count sentence",
    await valLink.getByRole("button", { name: "How this is validated" }).count() === 1
    && await page.waitForFunction(() => /checked against SciPy, \d published tables?/.test(
      document.querySelector(".results-links")?.textContent ?? ""), null, { timeout: 15000 })
      .then(() => true, () => false),
    await valLink.innerText());
  await valLink.getByRole("button", { name: "How this is validated" }).click();
  const val = page.getByRole("dialog", { name: "How OpenDose is validated" });
  await val.waitFor({ timeout: 15000 });
  const scopeText = await val.getByRole("note", { name: "Checks for this analysis" }).innerText();
  const rows = await val.locator(".validation-table tbody tr").allInnerTexts();
  expect("the validation page opens on the Dunnett checks only (published critical values 2.23, 2.57, 2.76…)",
    scopeText.includes("Checks for one-way ANOVA with Dunnett's test") && rows.length >= 5
    && rows.every((r) => r.includes("Dunnett")) && rows.some((r) => r.includes("2.23, 2.57, 2.76"))
    && rows.some((r) => r.includes("scipy.stats.dunnett")), `${rows.length} rows; ${scopeText.slice(0, 120)}`);
  const axeVal = await axeViolations(page, [".validation-scope"]);
  expect("axe-core: the validation page's analysis note passes", axeVal.length === 0, axeVal.join(" | "));
  await val.getByRole("button", { name: /^Show all \d+ checks$/ }).click();
  expect("Show all lists every check again",
    (await val.locator(".validation-table tbody tr").count()) > rows.length + 50);
  await val.getByRole("button", { name: "Close" }).click();

  // (c) Survival results link to Cox regression on the same table.
  await newExampleTable("survival");
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  await page.getByRole("button", { name: "Cox regression (hazard ratios with covariates)" }).click();
  const coxRow = await cardRow("Cox proportional hazards", "Group: Treated vs Control");
  // statsmodels PHReg (Efron ties) on the same 20 subjects: HR 0.4513,
  // 95% CI 0.1510 to 1.348.
  expect("the Cox link opens Cox regression on the same table: HR 0.4513 (0.151 to 1.348)",
    await page.getByRole("tab", { name: "Cox" }).count() === 1 && coxRow.includes("0.4513")
    && coxRow.includes("0.151 to 1.348"), coxRow);

  // (g) Curve-fit results offer Compare fits, set up from the fit.
  await newExampleTable("xy");
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  const cmpModel = page.getByRole("button", { name: "Compare with another model…" });
  expect("fit results show the compare-fits links",
    await appears(cmpModel) && await page.getByRole("button", { name: "Compare with another data set…" }).count() <= 1);
  await cmpModel.click();
  expect("Compare fits opens on the same table (F test and AICc, 3PL vs 4PL)",
    await page.waitForFunction(() => {
      const t = document.querySelector(".pane-results")?.textContent ?? "";
      return /AICc/.test(t) && /is preferred/.test(t);
    }, null, { timeout: 60000 }).then(() => true, () => false)
    && await page.getByRole("tab", { name: "Compare fits" }).count() === 1);

  // (f) The Save menu: the .pzfx export by its plain label, and Prism
  // files converted to CSV (two files, every table, in one zip).
  await page.locator("header").getByRole("button", { name: "File", exact: true }).click();
  expect("Save menu lists the .pzfx export plainly",
    await page.getByRole("menuitem", { name: "Export tables as .pzfx (opens in GraphPad Prism)" }).count() === 1);
  const PRISMF = join(here, "..", "..", "engine", "tests", "fixtures", "synthetic_project.prism");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 10000 }),
    page.getByRole("menuitem", { name: "Convert Prism files to CSV…" }).click(),
  ]);
  const [zipDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    chooser.setFiles([join(here, "..", "e2e-fixtures", "sample.pzfx"), PRISMF]),
  ]);
  const zipPath = join(tmp, zipDl.suggestedFilename());
  await zipDl.saveAs(zipPath);
  const zip = unzipSync(readFileSync(zipPath));
  const entries = Object.keys(zip).sort();
  expect("Prism files to CSV: one folder per file, every data table, a README",
    zipDl.suggestedFilename() === "prism-tables-csv.zip" && entries.includes("README.txt")
    && entries.includes("sample/dose-response.csv") && entries.includes("sample/groups.csv")
    && entries.some((e) => e.startsWith("synthetic-project/")), entries.join(", "));
  expect("the converted dose-response CSV starts with its titles row",
    /^X|^log\[Dose\]/.test(strFromU8(zip["sample/dose-response.csv"] ?? new Uint8Array())),
    strFromU8(zip["sample/dose-response.csv"] ?? new Uint8Array()).split("\n")[0]);

  // (e) and the results empty state: a .pzfx dropped anywhere on the
  // first visit's page offers its data tables as a checklist; importing
  // them replaces the example.
  const ctx3 = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const p3 = await ctx3.newPage();
  p3.on("pageerror", (e) => errors.push(`pageerror (prism drop): ${e.message}`));
  await p3.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await p3.locator(".example-banner").waitFor({ timeout: 60000 });
  await p3.locator("header").getByRole("button", { name: "File", exact: true }).click();
  const fileItems = (await p3.getByRole("menuitem").allInnerTexts()).join("|");
  await p3.keyboard.press("Escape");
  expect("File menu: Open, the example, Describe and Plan, Convert Prism files to CSV",
    ["Open…", "Open the example project…", "Describe your experiment…", "Plan an experiment…",
      "Convert Prism files to CSV…"].every((x) => fileItems.includes(x)), fileItems);
  const b64 = readFileSync(join(here, "..", "e2e-fixtures", "sample.pzfx")).toString("base64");
  const dt = await p3.evaluateHandle((b) => {
    const bin = atob(b);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const d = new DataTransfer();
    d.items.add(new File([u], "sample.pzfx", { type: "application/xml" }));
    return d;
  }, b64);
  await p3.dispatchEvent("main.workspace", "dragover", { dataTransfer: dt });
  await p3.dispatchEvent("main.workspace", "drop", { dataTransfer: dt });
  const ch = p3.locator(".pzfx-chooser");
  await ch.waitFor({ timeout: 180000 });
  expect("dropped .pzfx: the chooser lists both data tables, ticked, and says analyses are recomputed",
    (await ch.innerText()).includes("analyses are recomputed here")
    && await ch.getByRole("checkbox", { name: /Dose response/ }).isChecked()
    && await ch.getByRole("checkbox", { name: /Groups/ }).isChecked());
  const axeChooser = await axeViolations(p3, [".pzfx-chooser"]);
  expect("axe-core: the Prism chooser passes", axeChooser.length === 0, axeChooser.join(" | "));
  await ch.getByRole("checkbox", { name: /Groups/ }).uncheck();
  expect("unticking a table changes the import to a count",
    await ch.getByRole("button", { name: "Import 1 table" }).count() === 1);
  await ch.getByRole("checkbox", { name: /Groups/ }).check();
  await ch.getByRole("button", { name: "Import all" }).click();
  expect("Import all: every data table arrives in place of the example, with the recompute note in a toast",
    await p3.getByRole("treeitem", { name: "Groups", exact: true }).waitFor({ timeout: 30000 })
      .then(() => true, () => false)
    && await p3.getByRole("treeitem", { name: "Dose response", exact: true }).count() === 1
    && await p3.getByRole("treeitem", { name: "Survival example", exact: true }).count() === 0
    && (await p3.getByRole("region", { name: "Notifications (F6)" }).innerText()).includes("analyses are recomputed here"));
  // A table whose results and graphs are deleted lists where to start.
  const groupsItem = p3.getByRole("treeitem", { name: "Groups", exact: true });
  for (let i = 0; i < 6; i++) {
    const kids = groupsItem.getByRole("treeitem");
    if (!(await kids.count())) break;
    await kids.first().locator(":scope > .nav-row").click({ button: "right" });
    await p3.getByRole("menuitem", { name: /Delete/ }).click();
    await p3.getByRole("alertdialog").getByRole("button", { name: "Delete" })
      .click({ timeout: 2000 }).catch(() => {});
    await p3.waitForTimeout(300);
  }
  await groupsItem.locator(":scope > .nav-row").click();
  const empty = p3.getByRole("list", { name: "Where to start" });
  expect("results empty state lists Help me choose, Plan an experiment and validation",
    await appears(empty) && (await empty.getByRole("button").allInnerTexts()).join("|")
      === "Help me choose…|Plan an experiment…|Sample size (power)…|How OpenDose is validated",
    await empty.innerText().catch(() => ""));
  const axeEmpty = await axeViolations(p3, [".results-empty-links"]);
  expect("axe-core: the empty results' entry points pass", axeEmpty.length === 0, axeEmpty.join(" | "));
  await ctx3.close();
}

// --- Compare a parameter (compare-curves-ec50): the LogIC50 of Control
// and Treated compared in one step. Engine (compare_parameter, 4PL):
// LogIC50 -6.983 vs -6.458, IC50 ratio 3.345 (95% CI 2.981 to 3.754),
// F(1, 10) = 528.9, P < 0.0001 for one shared LogIC50.
{
  await page.keyboard.press("Escape");
  const pX = ["1e-9", "3.162e-9", "1e-8", "3.162e-8", "1e-7", "3.162e-7", "1e-6", "3.162e-6", "1e-5"];
  const pA = [99.6, 97.6, 92.1, 80.4, 50.3, 23.9, 8.9, 3.2, 1.2];
  const pB = [100.8, 99.1, 97.3, 91.0, 79.2, 52.4, 24.8, 9.6, 2.9];
  await xyNew("Potency shift");
  await xyPaste(["Dose,Control,Treated", ...pX.map((x, i) => `${x},${pA[i]},${pB[i]}`)].join("\n"));
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  const potencyLink = page.getByRole("button", { name: "Compare a parameter (EC50 ratio)…" });
  expect("fit results link to Compare a parameter", await appears(potencyLink));
  await potencyLink.click();
  await page.locator(".controls").getByRole("combobox", { name: /^Model/ })
    .selectOption("log_inhibitor_vs_response_4pl");
  expect("Compare a parameter: the mode is chosen and LogIC50 is the default parameter",
    await page.getByLabel(/^Compare a parameter/).isChecked()
    && await page.locator(".controls").getByRole("combobox", { name: /^Parameter/ }).inputValue() === "LogIC50");
  const ok = await page.waitForFunction(() => /F\(1, 10\) = 528\.9/
    .test(document.querySelector(".compare-parameter")?.textContent ?? ""), null, { timeout: 60000 })
    .then(() => true, () => false);
  const card = (await page.locator(".compare-parameter").innerText().catch(() => "")).replace(/\s+/g, " ");
  const head = card.match(/IC50 shifted ([\d.]+)-fold \(95% CI ([\d.]+)–([\d.]+)\), P < 0\.0001/);
  expect("Compare a parameter: IC50 shifted 3.35-fold (95% CI 2.98–3.75), P < 0.0001",
    ok && !!head && head[1] === "3.35" && head[2] === "2.98" && head[3] === "3.75", card.slice(0, 200));
  const sep = await page.locator(".compare-parameter .results-table tbody tr").allInnerTexts();
  const logOf = (name) => Number((sep.find((r) => r.startsWith(name)) ?? "").split("\t")[1]);
  const shown = 10 ** (logOf("Treated") - logOf("Control"));
  const tableRatio = Number(card.match(/relative potency ([\d.]+)-fold/)?.[1]);
  expect("the ratio (3.345) equals 10^(difference of the shown LogIC50s) to 2 significant digits",
    tableRatio === 3.345 && shown.toPrecision(2) === tableRatio.toPrecision(2),
    `${logOf("Control")} / ${logOf("Treated")} -> ${shown} vs ${tableRatio}`);
  expect("F test for one shared LogIC50 and AICc are reported",
    /F test for one shared LogIC50 F\(1, 10\) = 528\.9, P < 0\.0001/.test(card)
    && card.includes("AICc favours separate LogIC50 values"));
  const sentence = await page.locator(".report-sentence p").innerText().catch(() => "");
  expect("results sentence: the IC50 ratio with its CI and the F test",
    sentence.includes("The IC50 of Treated was 3.35-fold that of Control (IC50 ratio, 95% CI 2.98 to 3.75")
    && sentence.includes("F(1, 10) = 528.9, P < 0.0001"), sentence);
  expect("legend: what was compared and how",
    (await page.locator(".report-legend p").innerText().catch(() => ""))
      .includes("LogIC50 was compared between them by the extra-sum-of-squares F test"));
  await page.evaluate(readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8"))
    .catch(() => {});
  const axeCp = await page.evaluate(async (sels) => {
    const out = [];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) { out.push(`${sel}: missing`); continue; }
      // eslint-disable-next-line no-undef
      const r = await axe.run(el, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
      out.push(...r.violations.flatMap((x) => x.nodes.map((n) => `${sel} ${x.id}: ${n.html.slice(0, 70)}`)));
    }
    return out;
  }, [".compare-parameter", ".controls"]);
  expect("axe-core: Compare a parameter passes", axeCp.length === 0, axeCp.join(" | "));
}

// --- paste report, Notes strip and Analysed line, Convert table to…,
// Describe the experiment (needs: excel-paste-fidelity, fail-loudly,
// missing-values-handling, table-layout-chooser). A pasted block with
// #DIV/0!, a blank and IDs in the row titles is reported cell by cell
// with nothing read as 0; a text cell in a t test is named in the Notes;
// a paired t test with two incomplete pairs reads "n = 10 pairs analysed;
// 2 incomplete pairs (rows 4, 9) left out"; the paired table converts to
// a grouped table with every value in its row.
{
  // axe-core (WCAG 2 A / AA, contrast included) on one part of the page
  const axeOn = async (selector) => {
    const req = createRequire(import.meta.url);
    await page.evaluate(readFileSync(req.resolve("axe-core/axe.min.js"), "utf8")).catch(() => {});
    return page.evaluate(async (sel) => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document.querySelector(sel), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
      return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 70)}`));
    }, selector);
  };
  const axeFound = [];
  const pasteInto = (label, text) => page.evaluate(([l, t]) => {
    const el = document.querySelector(`.data-table input[aria-label='${l}']`);
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [label, text]);
  const cellVal = (label) => page.locator(`.data-table input[aria-label='${label}']`).inputValue();
  const newColumnTable = async (name) => {
    await fileMenu(page, "New data table…");
    const dlg = page.locator(".new-table-dialog");
    await dlg.locator('input[name="table-type"][value="column"]').check();
    await dlg.getByLabel("Table name").fill(name);
    await dlg.getByRole("button", { name: "Create table" }).click();
    await page.waitForSelector(".grid-toolbar");
    await page.waitForTimeout(400);
  };

  // (a) paste report
  await newColumnTable("Pasted IDs");
  await pasteInto("Row 1 title", "0001234\t1.5\t#DIV/0!\n0001235\t\t2.5\n1E5\t3.5\t4.5\n");
  const strip = page.locator(".paste-report");
  const stripShown = await appears(strip, 5000);
  const stripText = stripShown ? (await strip.innerText()).replace(/\s+/g, " ") : "";
  expect("a paste is reported: 4 numbers, the blank B2 and #DIV/0! in C1 kept as missing, nothing read as 0",
    /4 numbers/.test(stripText) && /1 blank kept as missing: B2/.test(stripText)
    && /1 spreadsheet error kept as missing: C1/.test(stripText)
    && /3 labels kept exactly as typed/.test(stripText) && /nothing was converted to 0/.test(stripText), stripText);
  axeFound.push(...(await axeOn(".paste-report")).map((v) => `paste report: ${v}`));
  const ids = [await cellVal("Row 1 title"), await cellVal("Row 2 title"), await cellVal("Row 3 title")];
  const gridVals = await page.locator(".data-table tbody input").evaluateAll((els) => els.map((e) => e.value));
  expect("identifiers stay as typed (0001234, 1E5), the error text stays, and no cell holds 0",
    ids.join(",") === "0001234,0001235,1E5" && await cellVal("Group B, row 1") === "#DIV/0!"
    && await cellVal("Group A, row 2") === "" && !gridVals.some((v) => v.trim() === "0"),
    `${ids.join(",")} | ${gridVals.filter(Boolean).join(",")}`);
  await strip.getByRole("button", { name: "Go to cell C1, “#DIV/0!”" }).click();
  expect("a cell named in the report is one click away",
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Group B, row 1");

  // (c) a text cell in a t test: named in the Notes, n says so
  await page.locator(".data-table input[aria-label='Group A, row 4']").fill("high");
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  const notes = page.locator(".pane-results .notes-strip");
  const textNoted0 = page.waitForFunction(() => {
    const t = document.querySelector('.pane-results[data-live="true"] .notes-strip')?.textContent ?? "";
    return /1 cell is not a number and was skipped: Group A, row 4 \(“high”\)/.test(t)
      && /n = 2, 2 analysed \(Group A, Group B\)/.test(t);
  }, null, { timeout: 60000 }).then(() => true, () => false);
  const textNoted = await textNoted0;
  if (textNoted) axeFound.push(...(await axeOn(".pane-results .notes-strip")).map((v) => `notes: ${v}`));
  expect("a text cell in a numeric column: the Notes say it was skipped and give n per group", textNoted,
    (await notes.innerText().catch(() => "")).replace(/\s+/g, " "));

  // (d) paired t test with two incomplete pairs
  await newColumnTable("Paired mice");
  await pasteInto("Group A, row 1", "1\t1.5\n2\t2.4\n3\t3.6\n\t4.1\n5\t5.2\n6\t6.9\n7\t7.1\n8\t8.8\n"
    + "9\t\n10\t10.2\n11\t11.1\n12\t12.9\n");
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  await page.locator(".pane-controls").getByLabel("Test", { exact: true }).selectOption("paired");
  const analysedOk = await page.waitForFunction(() => /Analysed: n = 10 pairs analysed; 2 incomplete pairs \(rows 4, 9\) left out/
    .test(document.querySelector('.pane-results[data-live="true"] .notes-strip .analysed-line')?.textContent ?? ""),
  null, { timeout: 60000 }).then(() => true, () => false);
  expect("paired t test with two incomplete pairs: n = 10 pairs analysed; 2 incomplete pairs (rows 4, 9) left out",
    analysedOk, await page.locator(".notes-strip .analysed-line").innerText().catch(() => ""));
  const meanDiff = await page.locator(".pane-results").innerText();
  expect("the paired t test pairs row by row (mean difference -0.47 over the 10 complete pairs)",
    /[-−]0\.47/.test(meanDiff), meanDiff.split("\n").find((l) => /difference/i.test(l)) ?? "");

  // (b) Convert table to… grouped, same rows: values and pairing kept
  await tableCommand("Convert table to…");
  const conv = page.locator(".convert-type-dialog");
  await conv.getByLabel("Grouped table, same rows").check();
  const checkLine = await conv.locator(".convert-check").innerText();
  axeFound.push(...(await axeOn(".convert-type-dialog")).map((v) => `convert: ${v}`));
  expect("Convert table to… checks every value against the original", /All 22 values carried over/.test(checkLine),
    checkLine);
  await conv.getByRole("button", { name: "Create new table" }).click();
  await conv.waitFor({ state: "detached", timeout: 10000 });
  await page.waitForTimeout(600);
  const placed = [await cellVal("Group A, row 4"), await cellVal("Group B, row 4"),
    await cellVal("Group A, row 9"), await cellVal("Group B, row 9"), await cellVal("Group B, row 12")];
  expect("the grouped table keeps every value in its row (pairs and gaps where they were)",
    await page.getByRole("treeitem", { name: "Paired mice (grouped)" }).count() >= 1
    && placed.join("|") === "|4.1|9||12.9"
    && await page.locator(".data-table th.group-head input.ds-name").evaluateAll((e) => e.map((x) => x.value).join(","))
      === "Group A,Group B", placed.join("|"));

  // Describe the experiment -> the table and its layout
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.getByRole("button", { name: "Not sure? Describe the experiment…" }).click();
  const dd = page.locator(".design-dialog");
  await dd.getByRole("button", { name: "I measured the same mice (WT and KO) at 4 times" }).click();
  const ddText = await dd.locator(".design-result").innerText();
  axeFound.push(...(await axeOn(".design-dialog")).map((v) => `design: ${v}`));
  await dd.getByRole("button", { name: "Use this table" }).click();
  await dd.waitFor({ state: "detached", timeout: 5000 });
  expect("describing the experiment picks a grouped table with subjects as subcolumns (4 rows, 4 subcolumns)",
    /Grouped table, subjects as subcolumns/.test(ddText)
    && await nd.locator('input[name="table-type"][value="grouped"]').isChecked()
    && await nd.getByLabel("Replicates", { exact: true }).inputValue() === "4"
    && await nd.getByLabel("Rows (levels of the row factor)", { exact: true }).inputValue() === "4"
    && await nd.isVisible(), ddText.replace(/\s+/g, " "));
  await nd.getByRole("button", { name: "Cancel" }).click();
  expect("axe-core: the paste report, Notes strip and the convert / design dialogs pass WCAG 2 AA",
    axeFound.length === 0, axeFound.join(" | "));
}

// --- full-precision paste (P-05). Clipboards in e2e-fixtures/clipboard/
// (constructed from each app's documented HTML, see make_fixtures.py)
// pasted with text/plain and text/html: the acceptance column (Excel shows
// 0.12, 0.23, 0.35 for 0.123456, 0.234567, 0.345678) and a mixed block
// from Excel (Windows, Mac), Google Sheets and LibreOffice Calc, checked
// cell by cell against openpyxl's reading of the same workbook
// (expected.json): plain numbers hold openpyxl's exact float, percents,
// dates and text keep their shown text. A text-only paste is today's
// paste; an HTML table that does not line up falls back to the text, and
// says so; a block with a titles row opens Import with the full values.
{
  const CLIP = join(here, "..", "e2e-fixtures", "clipboard");
  const clip = (f) => readFileSync(join(CLIP, f), "utf8");
  const ref = JSON.parse(clip("expected.json"));
  const pasteClip = (label, text, html) => page.evaluate(([l, t, h]) => {
    const el = document.querySelector(`.data-table input[aria-label='${l}']`);
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    if (h) dt.setData("text/html", h);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [label, text, html]);
  const cellVal = (label) => page.locator(`.data-table input[aria-label='${label}']`).inputValue();
  const strip = page.locator(".paste-report");
  const stripText = async () => (await appears(strip, 5000)) ? (await strip.innerText()).replace(/\s+/g, " ") : "";
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="column"]').check();
  await nd.getByLabel("Table name").fill("Full values");
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.waitForTimeout(400);

  // the acceptance test, as written (Excel 365 on Windows)
  await pasteClip("Group A, row 1", clip("column.excel-windows.txt"), clip("column.excel-windows.html"));
  const acc = [await cellVal("Group A, row 1"), await cellVal("Group A, row 2"), await cellVal("Group A, row 3")];
  const accText = await stripText();
  expect("Excel shows 0.12, 0.23, 0.35: the pasted cells hold 0.123456, 0.234567, 0.345678",
    acc.join(",") === "0.123456,0.234567,0.345678", acc.join(","));
  expect("the paste report says 3 cells were shown rounded in Excel; the full values were used",
    /3 cells were shown rounded in Excel; the full values were used: B1, B2, B3/.test(accText)
    && /nothing was converted to 0/.test(accText), accText);

  // a text editor's paste (text/plain only) behaves as today
  await pasteClip("Group A, row 1", "0.12\n0.23\n0.35\n", null);
  const plain = [await cellVal("Group A, row 1"), await cellVal("Group A, row 2"), await cellVal("Group A, row 3")];
  const plainText = await stripText();
  expect("a text-only paste keeps the text as typed (0.12, 0.23, 0.35) and says nothing about rounding",
    plain.join(",") === "0.12,0.23,0.35" && /^Pasted: 3 numbers[ ·;]+nothing was converted to 0$/.test(plainText)
    && !/rounded/.test(plainText), `${plain.join(",")} | ${plainText}`);

  // HTML that does not line up with the text: the text, and the report says so
  await pasteClip("Group A, row 1", clip("column.excel-windows.txt"), clip("column.mismatch.html"));
  const mis = [await cellVal("Group A, row 1"), await cellVal("Group A, row 2"), await cellVal("Group A, row 3")];
  const misText = await stripText();
  expect("an HTML table with a row the text lacks: the values as shown, and the report says why",
    mis.join(",") === "0.12,0.23,0.35"
    && /the full values from Excel did not line up with the pasted text, so the values as shown were used/.test(misText),
    `${mis.join(",")} | ${misText}`);

  // every app, the column and the mixed block, cell by cell against openpyxl
  const labels = ["Group A", "Group B"];
  for (const app of [["excel-windows", "Excel"], ["excel-mac", "Excel"], ["sheets", "Google Sheets"],
    ["calc", "LibreOffice Calc"]]) {
    for (const sheet of ["column", "mixed"]) {
      await page.locator(".data-table input[aria-label='Group A, row 1']").focus();
      await pasteClip("Group A, row 1", clip(`${sheet}.${app[0]}.txt`), clip(`${sheet}.${app[0]}.html`));
      const text = await stripText();
      const bad = [];
      for (const [r, row] of ref[sheet].entries()) {
        for (const [k, c] of row.entries()) {
          const v = await cellVal(`${labels[k]}, row ${r + 1}`);
          const ok = c.kind === "number" ? v.trim() !== "" && Number(v) === c.value : v === c.shown;
          if (!ok) bad.push(`${c.addr} ${c.kind} ${JSON.stringify(c.value)} → “${v}”`);
        }
      }
      const rounded = ref[sheet].flat().filter((c) => c.kind === "number" && Number(c.shown) !== c.value).length;
      expect(`${app[0]} ${sheet}: every cell matches openpyxl (numbers exact, percent/date/text as shown), ${rounded} reported rounded in ${app[1]}`,
        bad.length === 0 && new RegExp(`${rounded} cells were shown rounded in ${app[1]}; the full values were used`).test(text),
        `${bad.join("; ")} | ${text}`);
    }
  }

  // a block with a titles row opens Import, already holding the full values
  await pasteClip("Group A, row 1", "Dose\tResp\r\n0.12\t1\r\n0.23\t2\r\n",
    "<table><tr><td x:str>Dose</td><td x:str>Resp</td></tr><tr><td x:num=\"0.123456\">0.12</td>"
    + "<td x:num>1</td></tr><tr><td x:num=\"0.234567\">0.23</td><td x:num>2</td></tr></table>");
  const imp = page.getByRole("dialog", { name: "Import data" });
  const impOpen = await appears(imp, 5000);
  const impNote = impOpen ? await imp.locator("[data-part='rounded']").innerText().catch(() => "") : "";
  const impText = impOpen ? await imp.getByLabel("Text to import").inputValue() : "";
  expect("a titled block from Excel opens Import with the full values and says 2 cells were shown rounded",
    /2 cells were shown rounded in Excel; the full values are used\./.test(impNote)
    && /0\.123456\t1\n0\.234567\t2/.test(impText), `${impNote} | ${JSON.stringify(impText)}`);
  if (impOpen) await imp.getByRole("button", { name: "Cancel" }).click();
}

// --- the xlsx import report (P-06). Workbooks from
// e2e-fixtures/xlsx/make_fixtures.py, reference in its expected.json
// (openpyxl, normal mode and data_only=True). A: five =A2*2 formulas saved
// without values are named as reading blank. B: an AutoFilter hides rows 4
// to 6: "3 rows are hidden by a filter in the workbook", left out by
// default as copying the filtered range in Excel or LibreOffice Calc does,
// kept in one click; a sheet with a row hidden by hand keeps it by default.
{
  const XL = join(here, "..", "e2e-fixtures", "xlsx");
  const ref = JSON.parse(readFileSync(join(XL, "expected.json"), "utf8"));
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="xy"]').check();
  await nd.getByLabel("Table name").fill("Workbook report");
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.getByRole("button", { name: "Import…", exact: true }).click();
  const imp = page.locator(".import-dialog");
  const report = imp.locator(".workbook-report");
  const reportText = async () => ((await appears(report, 60000)) ? (await report.innerText()).replace(/\s+/g, " ") : "");
  const firstCol = () => imp.locator(".import-preview tbody tr td:nth-child(2)").allInnerTexts();
  const summary = () => imp.locator(".import-summary").innerText();

  await imp.locator('input[aria-label="File to import"]').setInputFiles(join(XL, "formulas-uncached.xlsx"));
  const a = await reportText();
  const blank = ref["formulas-uncached.xlsx"].doubled.blankFormulas;
  expect("workbook A: the report names the 5 formula cells that read as blank (openpyxl: B2 to B6)",
    new RegExp(`5 formula cells have no saved value and read as blank: ${blank.join(", ")}\\. Open the workbook in Excel, save it, then import it again`).test(a)
    && await report.getAttribute("data-tone") === "warn", a);

  await imp.locator('input[aria-label="File to import"]').setInputFiles(join(XL, "filter-hidden.xlsx"));
  await page.waitForFunction(() => /hidden by a filter/.test(document.querySelector(".workbook-report")?.textContent ?? ""),
    null, { timeout: 60000 }).catch(() => {});
  const b = await reportText();
  const visible = ref["filter-hidden.xlsx"].filtered.rows.slice(1)
    .filter((_, i) => !ref["filter-hidden.xlsx"].filtered.hiddenRows.includes(i + 2)).map((r) => String(r[0]));
  const shownB = await firstCol();
  const sumB = await summary();
  expect("workbook B: \"3 rows are hidden by a filter in the workbook\", left out by default (the visible rows, as Excel copies them)",
    /3 rows are hidden by a filter in the workbook \(rows 4, 5, 6\): left out, as copying the filtered range in Excel or LibreOffice Calc leaves them out/.test(b)
    && shownB.join(",") === visible.join(",") && /^6 of 6 rows/.test(sumB), `${b} | ${shownB.join(",")} | ${sumB}`);
  await report.getByRole("button", { name: "Keep the filtered rows" }).click();
  const all = ref["filter-hidden.xlsx"].filtered.rows.slice(1).map((r) => String(r[0]));
  const kept = await reportText();
  const sumKept = await summary();
  expect("one click keeps the 3 filtered rows: 9 of 9 rows, and the report says they are imported",
    /3 rows are hidden by a filter in the workbook \(rows 4, 5, 6\): imported/.test(kept) && /^9 of 9 rows/.test(sumKept)
    && (await firstCol()).join(",") === all.slice(0, 8).join(","), `${kept} | ${sumKept}`);

  // the sheet with a row hidden by hand: kept by default, one click leaves it out
  await imp.getByLabel("Worksheet").selectOption({ label: "by hand" });
  const h = await reportText();
  const sumH = await summary();
  await report.getByRole("button", { name: "Leave out the hidden rows" }).click();
  const sumH2 = await summary();
  expect("a row hidden by hand is imported by default (as Excel copies it) and left out in one click",
    /1 row is hidden in the workbook \(row 3\): imported, as copying the range in Excel or LibreOffice Calc copies it/.test(h)
    && /^4 of 4 rows/.test(sumH) && /^3 of 3 rows/.test(sumH2), `${h} | ${sumH} | ${sumH2}`);
  await page.evaluate(readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8")).catch(() => {});
  const axeFound = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document.querySelector(".import-dialog"), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
    return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 70)}`));
  });
  expect("axe-core: the Import dialog with its workbook report passes WCAG 2 AA", axeFound.length === 0, axeFound.join(" | "));

  // back to the filtered sheet with the rows kept, and import
  await imp.getByLabel("Worksheet").selectOption({ label: "filtered" });
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  const xs = await page.locator(".data-table input[aria-label^='X, row ']").evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
  expect("the kept rows are imported: X = every dose of the filtered sheet",
    xs.join(",") === all.join(","), xs.join(","));
}

// --- log-scale analysis and comparisons after repeated-measures ANOVA
// (needs log-scale-analysis, rm-posthoc). (a) Cytokine concentrations
// whose SD grows with the mean: the chip "SD grows with the mean (SD
// ratio 3.6): analyse on the log scale?", one click, then the ratio of
// geometric means Treated/Control = 2.85-fold (95% CI 1.69–4.8), P =
// 0.0012 (engine ttest log_scale), "geometric means" in the methods, and
// the log10 Y axis in one click. (b) The same mice at baseline, day 7 and
// day 14: RM one-way ANOVA with Dunnett vs. baseline gives exactly two
// rows "vs. Baseline" with adjusted P (per-pair error: 0.00018 and
// 0.00019), the family line "adjusted for 2 comparisons (Dunnett)", the
// methods sentence and two brackets on the graph.
{
  const liveText = (re, timeout = 60000) => page.waitForFunction((src) => {
    const el = document.querySelector('.pane-results[data-live="true"]');
    return !!el && new RegExp(src).test(el.textContent ?? "");
  }, re.source, { timeout }).then(() => true, () => false);
  const importTable = async (name, csv) => {
    await fileMenu(page, "New data table…");
    const nd = page.locator(".new-table-dialog");
    await nd.locator('input[name="table-type"][value="column"]').check();
    await nd.getByLabel("Table name").fill(name);
    await nd.getByRole("button", { name: "Create table" }).click();
    await page.waitForSelector(".grid-toolbar");
    await page.getByRole("button", { name: "Import…", exact: true }).click();
    const imp = page.locator(".import-dialog");
    await imp.getByLabel("Pasted text").check();
    await imp.getByLabel("Text to import").fill(csv);
    const titles = imp.getByLabel(/holds column titles/);
    if (!(await titles.isChecked())) await titles.check();
    await imp.getByRole("tab", { name: "Placement" }).click();
    await imp.getByLabel(/In place of the table/).check();
    await imp.getByRole("button", { name: "Import", exact: true }).click();
    await imp.waitFor({ state: "detached", timeout: 30000 });
  };
  const ctl = page.locator(".pane-controls");
  const labelled = (text) => ctl.locator("label.check-row", { has: page.locator(`span:text-is("${text}")`) })
    .locator("select");

  // (a) two groups, SD rising with the mean
  await importTable("Cytokine IL-6", "Control,Treated\n12,30\n18,55\n9,24\n25,80\n15,41\n11,33");
  await ctl.locator("select.analysis-select").selectOption("ttest");
  await labelled("Group A").selectOption({ label: "Treated" });
  await labelled("Group B").selectOption({ label: "Control" });
  const chipOk = await liveText(/SD grows with the mean \(SD ratio 3\.6\): analyse on the log scale\?/);
  const chip = page.locator('.pane-results .log-chip[data-chip="scale-check"]');
  expect("chip: 'SD grows with the mean (SD ratio 3.6): analyse on the log scale?' with its sources",
    chipOk && /Bland & Altman 1996/.test(await chip.innerText().catch(() => "")),
    (await chip.innerText().catch(() => "")).slice(0, 160));
  const axeLog = await axeOn(page, ".pane-results .log-chips").catch((e) => [String(e)]);
  await chip.getByRole("button", { name: "Analyse on the log scale" }).click();
  const foldOk = await liveText(/Treated\/Control = 2\.85-fold \(95% CI 1\.69–4\.8\)/);
  const fold = await page.locator(".pane-results .log-fold").first().innerText().catch(() => "");
  expect("one click: the ratio of geometric means Treated/Control = 2.85-fold (95% CI 1.69–4.8)",
    foldOk && fold === "Treated/Control = 2.85-fold (95% CI 1.69–4.8)", fold);
  expect("the option is now ticked in the controls",
    await ctl.getByRole("checkbox", { name: /Analyse on the log scale/ }).isChecked());
  const pRow = await page.locator(".pane-results tr", { hasText: "test on log10 values" }).first()
    .innerText().catch(() => "");
  expect("P of the t test on the logs: 0.00119", /0\.00119/.test(pRow), pRow.replace(/\s+/g, " "));
  const gmRows = await page.locator(".pane-results .geometric-means tbody tr").count();
  expect("geometric means with CIs for both groups", gmRows === 2, `${gmRows} rows`);
  const methodsLog = await page.waitForFunction(() => [...document.querySelectorAll(".methods-text")]
    .some((m) => /log10-transformed values; back-transformed geometric means and ratios of geometric means/
      .test(m.textContent ?? "")), null, { timeout: 30000 }).then(() => true, () => false);
  expect("methods text: analysed on log10-transformed values, geometric means reported", methodsLog,
    (await page.locator(".methods-text").first().innerText().catch(() => "")).slice(0, 300));
  const sentOk = await page.waitForFunction(() => /Treated\/Control = 2\.85-fold/
    .test(document.querySelector(".report-sentence p")?.textContent ?? ""), null, { timeout: 30000 })
    .then(() => true, () => false);
  expect("results sentence: 'Treated/Control = 2.85-fold (95% CI 1.69–4.8) ...'", sentOk,
    (await page.locator(".report-sentence p").first().innerText().catch(() => "")).slice(0, 200));
  const axisChip = page.locator('.pane-results .log-chip[data-chip="log-axis"]');
  if (await appears(axisChip, 15000)) {
    await axisChip.getByRole("button", { name: "Use a log10 Y axis" }).click();
    await page.waitForTimeout(800);
  }
  const yType = await page.evaluate(() => document.querySelector(".plot-card .plot")?.layout?.yaxis?.type ?? "");
  expect("one click puts the column graph on a log10 Y axis", yType === "log", yType);
  const axeCtl = await axeOn(page, ".pane-controls").catch((e) => [String(e)]);
  expect("axe-core: the log-scale chip and the controls pass WCAG 2 AA",
    [...axeLog, ...axeCtl].length === 0, [...axeLog, ...axeCtl].join(" | "));

  // (b) the same mice at baseline, day 7 and day 14
  await importTable("Mice over time", "Baseline,Day 7,Day 14\n10,14,18\n12,15,16\n9,12,15\n11,16,19\n13,17,20\n10,13,17");
  await ctl.locator("select.analysis-select").selectOption("rm_anova");
  await ctl.getByLabel("Multiple comparisons", { exact: true }).selectOption("dunnett");
  expect("Dunnett's baseline defaults to the first column",
    await ctl.getByLabel("Baseline (control)").locator("option:checked").innerText() === "Baseline");
  const rmOk = await liveText(/adjusted for 2 comparisons \(Dunnett\)/);
  const rows = await page.locator(".pane-results .rm-comparisons tbody tr").allInnerTexts();
  const pAdj = await page.locator(".pane-results .rm-comparisons tbody tr td[data-p]:nth-of-type(3)")
    .evaluateAll((tds) => tds.map((td) => Number(td.getAttribute("data-p"))));
  expect("RM ANOVA + Dunnett vs. baseline: two rows 'vs. Baseline' with adjusted P (0.00018, 0.00019)",
    rmOk && rows.length === 2 && rows.every((r) => r.includes("vs. Baseline"))
    && Math.abs(pAdj[0] - 0.000178) < 2e-6 && Math.abs(pAdj[1] - 0.000190) < 2e-6,
    `${rows.map((r) => r.split("\t")[0]).join("; ")} | ${pAdj.join(", ")}`);
  const fam = await page.locator(".pane-results .family-line").first().innerText().catch(() => "");
  expect("family header: 'adjusted for 2 comparisons (Dunnett)', each vs. Baseline",
    fam.includes("adjusted for 2 comparisons (Dunnett)") && fam.includes("Baseline"), fam);
  const head = await page.locator(".pane-results .rm-comparisons").first()
    .locator("xpath=preceding-sibling::h4[1]").textContent().catch(() => "");
  expect("the table says each pair uses its own paired differences (Geisser-Greenhouse)",
    /Dunnett multiple comparisons vs\. Baseline \(each pair's own paired differences/.test(head), head);
  const methodsRm = await page.waitForFunction(() => [...document.querySelectorAll(".methods-text")]
    .some((m) => /repeated-measures one-way ANOVA with the Geisser-Greenhouse correction, followed by Dunnett's test vs\. Baseline/
      .test(m.textContent ?? "")), null, { timeout: 30000 }).then(() => true, () => false);
  expect("methods: Dunnett's test vs. Baseline after RM one-way ANOVA with the Geisser-Greenhouse correction",
    methodsRm, (await page.locator(".methods-text").first().innerText().catch(() => "")).slice(0, 300));
  const pop = await graphSettings();
  await pop.getByRole("button", { name: "Pairwise comparisons…" }).click();
  const cd = page.locator("dialog.fmt-dialog");
  await cd.getByLabel("Show comparison brackets on the graph").check();
  await cd.getByRole("button", { name: "Apply and close" }).click();
  await page.waitForTimeout(800);
  const br = (await plotLayoutOf()).brackets;
  expect("graph: two brackets from the RM comparisons", br.length === 2, br.join(" "));
  const legendOk = await page.waitForFunction(() => /with P values adjusted for 2 comparisons \(Dunnett\)/
    .test(document.querySelector(".report-legend")?.textContent ?? ""), null, { timeout: 30000 })
    .then(() => true, () => false);
  expect("figure legend: 'with P values adjusted for 2 comparisons (Dunnett)'", legendOk,
    (await page.locator(".report-legend").first().innerText().catch(() => "")).slice(0, 300));

  // (c) a mouse missing its day-7 value: the mixed-effects model keeps it
  await importTable("Mice with a gap", "Baseline,Day 7,Day 14\n10,14,18\n12,15,16\n9,12,15\n11,,19\n13,17,20\n10,13,17");
  await ctl.locator("select.analysis-select").selectOption("rm_anova");
  await ctl.getByLabel("Multiple comparisons", { exact: true }).selectOption("dunnett");
  await ctl.getByRole("checkbox", { name: /Keep the 1 subject with missing values/ }).check();
  const mixedOk = await liveText(/mixed-effects model[\s\S]*1 missing value of 18/);
  const mixedRows = await page.locator(".pane-results .rm-comparisons tbody tr").count();
  expect("missing value: the mixed-effects model keeps all 6 mice, with 2 Dunnett comparisons",
    mixedOk && mixedRows === 2, `${mixedRows} rows`);
  const keptOk = await liveText(/n = 6 rows \(subjects\) analysed by the mixed-effects model; 1 incomplete row \(row 4\) kept/);
  expect("Analysed line: 6 subjects by the mixed-effects model, the incomplete row kept", keptOk,
    await page.locator(".pane-results .analysed-line").first().innerText().catch(() => ""));
}

// --- analysis plan, Plan an experiment, the interaction question (needs:
// preregistration-plan, design-stage-checks, interaction-question). (a) A
// two-tailed Welch t test with n = 8 per group made the plan and locked;
// switching to a paired t test raises the deviation chip, the methods text
// records the deviation, a reason is recorded, and Revert restores the
// plan. (b) Plan an experiment with one pooled sample per group is told
// n = 1 before any data, with the a priori n from the power engine and the
// plan saved with its design notes. (c) A hand-made 2 × 2 (Vehicle/Drug ×
// WT/KO, 3 mice per cell, each cell mean ± 1, so MS residual = 1 on 8 df):
// "Are you asking whether the treatment effect differs between groups?"
// opens two-way ANOVA with the Interaction block first: interaction
// F(1, 8) = 12, P = 0.008516, drug effect 3 in WT and 7 in KO, difference
// 4 with 95% CI 4 ± t(0.975, 8) × √(4/3) = 1.337 to 6.663, the warning
// against two separate tests, and an interaction plot with two lines; one
// t test per row on the same table raises the separate-tests chip.
{
  const axeAt = async (selector) => {
    const req = createRequire(import.meta.url);
    await page.evaluate(readFileSync(req.resolve("axe-core/axe.min.js"), "utf8")).catch(() => {});
    return page.evaluate(async (sel) => {
      const el = document.querySelector(sel);
      if (!el) return [`${sel}: missing`];
      // eslint-disable-next-line no-undef
      // Plotly figures (the graph layer's role="img" div around the mode
      // bar) are checked with the graphs, not here.
      const r = await axe.run({ include: [el], exclude: [...el.querySelectorAll(".js-plotly-plot")] },
        { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
      return r.violations.flatMap((x) => x.nodes.map((n) => `${sel} ${x.id}: ${n.html.slice(0, 70)}`));
    }, selector);
  };
  const axeHits = [];
  const pasteAt = (label, text) => page.evaluate(([l, t]) => {
    const el = document.querySelector(`.data-table input[aria-label='${l}']`);
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [label, text]);
  const newTable = async (type, name, shape) => {
    await fileMenu(page, "New data table…");
    const dlg = page.locator(".new-table-dialog");
    await dlg.locator(`input[name="table-type"][value="${type}"]`).check();
    await dlg.getByLabel("Table name").fill(name);
    if (Array.isArray(shape)) {
      const nums = dlg.locator(".field-num input");
      for (let i = 0; i < shape.length; i++) await nums.nth(i).fill(String(shape[i]));
    } else {
      for (const [label, v] of Object.entries(shape)) await dlg.getByLabel(label, { exact: true }).fill(String(v));
    }
    await dlg.getByRole("button", { name: "Create table" }).click();
    await page.waitForSelector(".grid-toolbar");
    await page.waitForTimeout(400);
  };
  const planChip = page.getByRole("region", { name: "Analysis plan check" }).locator(".plan-chip");
  const chipSays = (re) => page.waitForFunction((src) => new RegExp(src).test(
    (document.querySelector('.pane-results[data-live="true"]')
      && document.querySelector(".pane-answer .plan-chip")?.textContent) || ""), re.source,
  { timeout: 60000 }).then(() => true, () => false);

  // (a) the plan: two-tailed Welch t test, Treated vs Control, n = 8
  await newTable("column", "Planned mice", { "Groups (columns)": 2, "Rows (values per group)": 8 });
  await pasteAt("Group A, row 1", "10.1\t13.9\n11.4\t15.2\n9.6\t12.8\n10.8\t14.4\n11.9\t13.1\n"
    + "10.2\t15.8\n9.9\t14.0\n11.0\t13.6\n");
  await page.locator('input[aria-label="Group 1 title"], input[aria-label="Dataset 1 title"]').first().fill("Control");
  await page.locator('input[aria-label="Group 2 title"], input[aria-label="Dataset 2 title"]').first().fill("Treated");
  await page.locator(".pane-controls select.analysis-select").selectOption("ttest");
  await page.locator(".pane-controls").getByLabel("Test", { exact: true }).selectOption("welch");
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  await openChecks();
  await page.getByRole("button", { name: "Make this the plan" }).click();
  expect("Make this the plan: the results read “As planned: two-tailed Welch t test, n = 8 per group.”",
    await chipSays(/^✓\s*(OK: |Note: )?As planned: two-tailed Welch t test, n = 8 per group\.$/),
    await planChip.innerText().catch(() => ""));
  await planChip.click();
  await page.getByRole("button", { name: "Lock the plan" }).click();
  // the analysis departs from the plan
  await page.locator(".pane-controls").getByLabel("Test", { exact: true }).selectOption("paired");
  const flagged = await chipSays(/Planned: two-tailed Welch t test, n = 8 per group\. Now: paired t test\. Add a reason or revert\./);
  expect("deviation chip: Planned: two-tailed Welch t test, n = 8 per group. Now: paired t test. Add a reason or revert.",
    flagged, await planChip.innerText().catch(() => ""));
  const methodsDev = await page.waitForFunction(() => {
    const t = document.querySelector(".stats-methods p")?.textContent ?? "";
    return /Pre-specified analysis plan \(written \d{4}-\d\d-\d\d\): two-tailed Welch t test comparing Treated with Control, n = 8 per group, α = 0\.05; exclusions: none planned\. Deviations from the plan: paired t test instead of the planned Welch t test \(reason not recorded\)\./.test(t) ? t : null;
  }, null, { timeout: 30000 }).then((h) => h.jsonValue(), () => "");
  expect("methods text: the pre-specified plan and the deviation (reason not recorded)", !!methodsDev,
    String(methodsDev || await page.locator(".stats-methods p").innerText().catch(() => "")).slice(-260));
  if (!(await page.locator(".plan-detail").count())) await planChip.click();
  await page.getByLabel("Reason for: paired t test instead of the planned Welch t test")
    .fill("littermates were matched by cage");
  await page.getByRole("button", { name: "Record reason" }).click();
  expect("the recorded reason is in the methods text and the chip says so",
    await page.waitForFunction(() => /\(reason: littermates were matched by cage\)\./.test(
      document.querySelector(".stats-methods p")?.textContent ?? ""), null, { timeout: 30000 })
      .then(() => true, () => false) && await chipSays(/Reasons recorded\.$/));
  axeHits.push(...await axeAt(".plan-check"));
  await page.getByRole("button", { name: "Revert to the plan" }).click();
  expect("Revert to the plan: back to the Welch t test, as planned",
    await chipSays(/As planned: two-tailed Welch t test, n = 8 per group\./)
    && await page.locator(".pane-controls").getByLabel("Test", { exact: true }).inputValue() === "welch");
  await page.getByRole("button", { name: "Open the analysis plan" }).click().catch(async () => {
    await planChip.click();
    await page.getByRole("button", { name: "Open the analysis plan" }).click();
  });
  const planSheet = page.locator(".plan-sheet");
  expect("the plan sheet: locked, Welch t test, n = 8, in the methods text",
    await appears(planSheet) && /Locked/.test(await planSheet.locator(".plan-badge").innerText())
    && await planSheet.getByLabel("n per group (independent units)").inputValue() === "8"
    && /two-tailed Welch t test comparing Treated with Control/.test(await planSheet.locator(".plan-methods").innerText()));
  // a locked plan is not edited silently
  await planSheet.getByLabel("n per group (independent units)").fill("10");
  expect("locked plan: a change waits for its reason",
    await planSheet.getByRole("button", { name: "Save the change" }).isDisabled());
  await planSheet.getByLabel(/Reason for the change/).fill("pilot SD larger than expected");
  await planSheet.getByRole("button", { name: "Save the change" }).click();
  expect("the change is logged with its reason",
    /n per group: 8 → 10 \(reason: pilot SD larger than expected\)/.test(
      await planSheet.getByRole("list", { name: "Change log" }).innerText().catch(() => "")));
  axeHits.push(...await axeAt(".plan-sheet"));

  // (b) Plan an experiment: one pooled sample per group is n = 1
  await navRow("Planned mice").click();
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Plan an experiment…/ }).click();
  const pe = page.getByRole("dialog", { name: "Plan an experiment" });
  await pe.waitFor({ timeout: 15000 });
  await pe.getByLabel("Primary outcome").fill("Serum IL-6 (pg/mL)");
  await pe.getByRole("group", { name: "Are the samples of a group pooled before measuring?" })
    .getByRole("radio", { name: "Yes, one pooled sample per group" }).check();
  const pooled = pe.locator('.plan-checks li[data-check="pooled"]');
  expect("Plan an experiment: one pooled sample per group is told n = 1 before the experiment",
    await appears(pooled, 5000) && /One pooled sample per group gives n = 1/.test(await pooled.innerText())
    && /Lazic 2010/.test(await pooled.innerText()), await pooled.innerText().catch(() => ""));
  expect("design checks: randomisation and blinding plans are asked for (ARRIVE 2.0 items 4 and 5)",
    await pe.locator('.plan-checks li[data-check="random"]').count() === 1
    && await pe.locator('.plan-checks li[data-check="blind"]').count() === 1
    && await pe.getByRole("button", { name: "Make a randomisation list…" }).count() === 1);
  await pe.getByLabel("Smallest difference that matters").fill("1");
  await pe.getByLabel("Expected SD (earlier work, literature)").fill("0.825");
  const nLine = await page.waitForFunction(() => {
    const t = document.querySelector('.plan-exp [aria-label="Suggested sample size"]')?.textContent ?? "";
    return /Suggested: 12 per group/.test(t) ? t : null;
  }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("a priori n from the power engine: 12 per group for a difference of 1 with SD 0.825", !!nLine,
    String(nLine).slice(0, 160));
  axeHits.push(...await axeAt(".plan-exp"));
  await pe.getByRole("button", { name: "Save as analysis plan" }).click();
  await pe.waitFor({ state: "detached", timeout: 10000 });
  const saved = page.locator(".plan-sheet");
  expect("the planned table and its plan: Welch t test, n = 12, the pooled-sample check in the design notes",
    await appears(saved) && await saved.getByLabel("n per group (independent units)").inputValue() === "12"
    && /Problem: One pooled sample per group gives n = 1\./.test(await saved.innerText())
    && await page.getByRole("treeitem", { name: "Serum IL-6 (pg/mL) (planned)" }).count() >= 1
    && await page.getByRole("treeitem", { name: "t test of Serum IL-6 (pg/mL) (planned)" }).count() >= 1,
    (await saved.innerText().catch(() => "")).slice(0, 200));

  // (b2) P-97 dose series (engine/tests/test_doseplan.py): 8 half-log
  // concentrations from 56.2 µM around an expected IC50 of 1 µM, Hill 1,
  // plateaus 100 and 0, SD 5, triplicates: expected 95% CI 0.772 to
  // 1.3 µM (1.68-fold), both plateaus defined; from 1778 µM the top
  // plateau is missed: 28.2-fold and a flag.
  await navRow("Planned mice").click();
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Plan an experiment…/ }).click();
  const pd = page.getByRole("dialog", { name: "Plan an experiment" });
  await pd.waitFor({ timeout: 15000 });
  await pd.getByRole("group", { name: "What did you measure?" })
    .getByRole("radio", { name: "A dose-response or other curve" }).check();
  const doseCi = (re) => page.waitForFunction((src) => new RegExp(src).test(
    document.querySelector(".plan-exp .dose-plan-answer")?.innerText ?? ""), re.source, { timeout: 60000 })
    .then(() => true, () => false);
  expect("dose series (acceptance): expected IC50 CI 0.772 to 1.3 µM, 1.68-fold, both plateaus defined",
    await doseCi(/Expected 95% CI of the IC50: 0\.772 to 1\.3\sµM, a 1\.68-fold range[\s\S]*The top plateau is defined[\s\S]*The bottom plateau is defined/),
    await pd.locator(".dose-plan-answer").innerText().catch(() => ""));
  await pd.getByLabel("Highest concentration").fill("1778");
  expect("dose series: missing the top plateau widens the CI to 28.2-fold and flags it (Sebaugh 2011)",
    await doseCi(/0\.188 to 5\.31\sµM, a 28\.2-fold range[\s\S]*The top plateau will not be defined[\s\S]*0 concentrations beyond/),
    await pd.locator(".dose-plan-answer").innerText().catch(() => ""));
  await pd.getByLabel("Highest concentration").fill("56.2");
  await doseCi(/1\.68-fold/);
  await pd.getByLabel("Simulated experiments").fill("30");
  await pd.locator(".dose-plan-sim").getByLabel("Seed", { exact: true }).fill("3");
  await pd.getByRole("button", { name: "Simulate the series" }).click();
  const doseSim = await pd.locator(".dose-plan-sim .power-kv").innerText({ timeout: 180000 }).catch(() => "");
  const medFold = Number(/Median CI of the IC50 \(fold range\)\s+([\d.]+)-fold/.exec(doseSim)?.[1]);
  expect("dose series simulation: 30 fitted experiments, median CI near the expected 1.68-fold",
    /Simulated experiments\s+30/.test(doseSim) && medFold > 1.5 && medFold < 1.9
    && /Expected \(from the information matrix\)\s+1\.68-fold/.test(doseSim), doseSim);
  axeHits.push(...await axeAt(".plan-exp"));
  await pd.getByRole("button", { name: "Cancel" }).click();
  await pd.waitFor({ state: "detached", timeout: 10000 });

  // (b3) P-125: 4 groups x 6 units on 2 plates of 96 wells, 4 vehicle wells
  // per plate, seed 20261213 (engine/tests/test_plate_layout.py checks
  // the balance by enumeration): every plate holds 3 wells of each group
  // and 4 vehicle wells; the same seed gives the same layout; the plan
  // records the method and the seed in the study design (P-61).
  await navRow("Planned mice").click();
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Plan an experiment…/ }).click();
  const pp = page.getByRole("dialog", { name: "Plan an experiment" });
  await pp.waitFor({ timeout: 15000 });
  await pp.getByLabel("Primary outcome").fill("Cell count");
  await pp.getByLabel("Groups", { exact: true }).fill("WT, KO, Het, Rescue");
  await pp.getByLabel("Independent units per group (animals, cultures, experiments)").fill("6");
  await pp.getByRole("checkbox", { name: /The units go on plates/ }).check();
  await pp.getByLabel("Seed", { exact: true }).fill("20261213");
  await pp.getByRole("button", { name: "Make the layout" }).click();
  await pp.locator(".plate-plan-grid").nth(1).waitFor({ timeout: 60000 });
  const plateStatus = await pp.locator(".plate-plan [role=status]").innerText();
  expect("P-125 layout: each plate holds 3 wells of each group and 4 vehicle wells, seed 20261213",
    plateStatus.startsWith("Each plate holds 3 wells of each group and 4 vehicle wells. Seed 20261213"), plateStatus);
  const tally = () => pp.locator(".plate-plan-grid").evaluateAll((ts) => ts.map((t) => {
    const n = {};
    for (const code of t.querySelectorAll("tbody td [aria-hidden]")) n[code.textContent] = (n[code.textContent] ?? 0) + 1;
    return JSON.stringify(Object.keys(n).sort().map((k) => [k, n[k]]));
  }));
  const counts = await tally();
  const want = JSON.stringify([["1", 3], ["2", 3], ["3", 3], ["4", 3], ["V", 4]]);
  expect("P-125 acceptance: both plates balanced (3 of each of the 4 groups, 4 vehicle wells)",
    counts.length === 2 && counts.every((c) => c === want), counts.join(" | "));
  const gridText = await pp.locator(".plate-plan-plates").innerText();
  await pp.getByRole("button", { name: "Make the layout" }).click();
  await page.waitForTimeout(800);
  expect("P-125: the same seed gives the same layout", await pp.locator(".plate-plan-plates").innerText() === gridText);
  axeHits.push(...await axeAt(".plan-exp"));
  await pp.getByRole("button", { name: "Save as analysis plan" }).click();
  await pp.waitFor({ state: "detached", timeout: 10000 });
  const designCard = page.locator(".design-sheet");
  await designCard.waitFor({ timeout: 10000 }).catch(() => {});
  const designMethod = await designCard.getByLabel("Randomisation method").inputValue().catch(() => "");
  expect("P-125: the study design records the plate randomisation and its seed",
    designMethod.startsWith("randomised plate layout (OpenDose): randomised complete blocks, one block per plate (2 plates of 96 wells)")
    && await designCard.getByLabel("Seed", { exact: true }).inputValue() === "20261213", designMethod);

  // (c) the interaction question on a 2 × 2 grouped table
  await newTable("grouped", "Drug by genotype", [2, 3, 2]);
  await pasteAt("Row 1 title", "Vehicle\t9\t10\t11\t9\t10\t11\nDrug\t12\t13\t14\t16\t17\t18\n");
  await page.locator('input[aria-label="Dataset 1 title"]').fill("WT");
  await page.locator('input[aria-label="Dataset 2 title"]').fill("KO");
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Help me choose…/ }).click();
  const hw = page.getByRole("dialog", { name: "Help me choose a test" });
  await hw.waitFor({ timeout: 10000 });
  await hw.getByRole("group", { name: "Are you asking whether the treatment effect differs between groups?" })
    .getByRole("radio", { name: /^Yes/ }).check();
  expect("the differential-effect question recommends two-way ANOVA, interaction first, and warns against two t tests",
    await hw.locator(".wt-test").innerText() === "Two-way ANOVA, interaction first"
    && /Do not compare two separate t tests/.test(await hw.locator(".wt-notes").innerText()));
  await hw.getByRole("button", { name: "Open on “Drug by genotype”" }).click();
  const block = page.locator(".pane-results .interaction-block");
  const testLine = await page.waitForFunction(() => {
    const t = document.querySelector('.pane-results[data-live="true"] .interaction-test')?.textContent ?? "";
    return /F\(1, 8\) = 12(\.0+)?, P = 0\.008516/.test(t) ? t : null;
  }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("Interaction block first: interaction F(1, 8) = 12, P = 0.008516", !!testLine
    && await page.evaluate(() => {
      const b = document.querySelector(".pane-results .interaction-block");
      const anova = [...document.querySelectorAll(".pane-results .result-card h3")].find((h) => h.textContent === "Two-way ANOVA");
      return !!b && !!anova && !!(b.compareDocumentPosition(anova) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), String(testLine || await block.innerText().catch(() => "")).slice(0, 200));
  const dod = await block.locator(".interaction-dod").innerText().catch(() => "");
  expect("difference of differences: drug effect 3 in WT, 7 in KO, difference 4 (95% CI 1.337 to 6.663)",
    dod.includes("The effect (Drug − Vehicle) is 3 in WT and 7 in KO: the difference between these effects is 4 (95% CI 1.337 to 6.663), P = 0.008516"), dod);
  expect("the warning: significant in one group, not in the other, is not a difference; sources cited",
    /Significant in one group, not in the other, is not evidence of a difference\s+between groups\./
      .test(await block.getByRole("note").innerText())
    && await block.getByRole("link", { name: /Gelman & Stern 2006/ }).count() === 1
    && await block.getByRole("link", { name: /Nieuwenhuis/ }).count() === 1);
  expect("simple effects: Drug − Vehicle within WT (3) and KO (7)",
    /WT\s+Drug − Vehicle\s+3\b[\s\S]*KO\s+Drug − Vehicle\s+7\b/.test(
      await block.getByRole("table", { name: /Simple effects: .* within each/ }).first().innerText()));
  const lines = await page.waitForFunction(() => {
    const d = document.querySelector(".interaction-plot .plot");
    const ls = (d?.data ?? []).filter((t) => String(t.mode ?? "").includes("lines"));
    return ls.length ? ls.map((t) => `${t.name}:${t.y.join(",")}`).join(" | ") : null;
  }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
  expect("interaction plot: two lines (WT 10 → 13, KO 10 → 17) with 95% CIs", lines === "WT:10,13 | KO:10,17",
    String(lines));
  axeHits.push(...await axeAt(".interaction-block"));
  // one t test per row instead: the chip says it is not a test of a difference
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Multiple t tests/ }).click();
  await page.waitForSelector(".result-card h3:has-text('Multiple t tests')", { timeout: 30000 });
  const sep = page.getByRole("button", { name: /Significant in one row, not in another: that is not a test of a difference/ });
  expect("multiple t tests on the 2 × 2 (P = 1 in Vehicle, P < 0.05 in Drug): the separate-tests chip",
    await appears(sep, 60000));
  await sep.click();
  const sepDetail = page.getByRole("region", { name: /Significant in one row, not in another/ });
  expect("the chip explains the interaction and opens the two-way ANOVA already there",
    /Test the interaction instead/.test(await sepDetail.innerText())
    && await sepDetail.getByRole("link", { name: /Gelman & Stern 2006/ }).count() === 1
    && await sepDetail.getByRole("button", { name: /^Open “/ }).count() === 1);
  await sepDetail.getByRole("button", { name: /^Open “/ }).click();
  expect("one click back to the Interaction block", await appears(page.locator(".pane-results .interaction-test"), 30000));

  // (d) P-61: the study design record (ARRIVE 2.0 items 4, 5 and 8)
  const arriveItem = (dlg, n) => dlg.locator(".checklist li")
    .filter({ has: page.locator(".ck-text", { hasText: new RegExp(`^${n}\\. `) }) });
  const openArrive = async () => {
    await navRow("Planned mice").click();
    await page.getByRole("button", { name: "Journal checklists" }).click();
    const dlg = page.getByRole("dialog", { name: "Journal checklists" });
    await dlg.waitFor({ timeout: 15000 });
    await dlg.getByRole("tab", { name: /ARRIVE/ }).click();
    return dlg;
  };
  let ck2 = await openArrive();
  expect("ARRIVE items 4, 5 and 8 are not met without a study design record, and say so",
    await arriveItem(ck2, 4).getAttribute("data-status") === "unmet"
    && await arriveItem(ck2, 5).getAttribute("data-status") === "unmet"
    && await arriveItem(ck2, 8).getAttribute("data-status") === "unmet"
    && /No study design recorded/.test(await arriveItem(ck2, 4).innerText()));
  await arriveItem(ck2, 4).getByRole("button", { name: "Record the study design" }).click();
  const design = page.locator(".design-sheet");
  expect("Record the study design: the record opens on the table's analysis plan sheet",
    await appears(design) && await page.locator(".plan-sheet").count() === 1);
  await design.getByRole("radio", { name: "At random", exact: true }).check();
  await design.getByLabel("Randomisation method").fill("block randomisation (blocks of 4)");
  await design.getByLabel("Seed", { exact: true }).fill("20261123");
  for (const [stage, v] of [["Allocation to groups", "Blinded"], ["Conduct of the experiment", "Not blinded"],
    ["Outcome assessment", "Blinded"], ["Data analysis", "Blinded"]]) {
    await design.getByRole("group", { name: stage, exact: true }).getByRole("radio", { name: v, exact: true }).check();
  }
  await design.getByRole("group", { name: "Sex", exact: true }).getByRole("radio", { name: "Female and male", exact: true }).check();
  await design.getByLabel("Species and strain").fill("C57BL/6J mice");
  await design.getByLabel("Age", { exact: true }).fill("8 to 10 weeks");
  const randomSentence = "Experimental units were allocated to groups at random (block randomisation (blocks of 4); seed 20261123).";
  expect("the record's methods preview names the method and the seed",
    (await design.locator(".plan-methods").innerText()).startsWith(randomSentence),
    await design.locator(".plan-methods").innerText());
  axeHits.push(...await axeAt(".design-sheet"));
  ck2 = await openArrive();
  expect("ARRIVE items 4, 5 and 8 are met from the record",
    await arriveItem(ck2, 4).getAttribute("data-status") === "met"
    && await arriveItem(ck2, 5).getAttribute("data-status") === "met"
    && await arriveItem(ck2, 8).getAttribute("data-status") === "met"
    && /block randomisation \(blocks of 4\), seed 20261123/.test(await arriveItem(ck2, 4).innerText()),
    (await arriveItem(ck2, 4).innerText()).replace(/\s+/g, " "));
  await ck2.getByRole("button", { name: "Close" }).last().click();
  const designMethods = await page.waitForFunction((want) => {
    const t = document.querySelector(".stats-methods p")?.textContent ?? "";
    return t.includes(want) ? t : null;
  }, randomSentence, { timeout: 30000 }).then((h) => h.jsonValue(), () => "");
  expect("the methods paragraph names the randomisation method and seed, and the animals", !!designMethods
    && designMethods.includes("Animals: C57BL/6J mice; sex female and male; age 8 to 10 weeks."),
    String(designMethods || await page.locator(".stats-methods p").innerText().catch(() => "")).slice(0, 300));

  // (e) P-62: rows F and M of a grouped table are asked about as sex
  await newTable("grouped", "Body weight by sex", [2, 3, 2]);
  await pasteAt("Row 1 title", "F\t20\t21\t22\t23\t24\t25\nM\t26\t27\t28\t30\t31\t32\n");
  await page.locator('input[aria-label="Dataset 1 title"]').fill("Vehicle");
  await page.locator('input[aria-label="Dataset 2 title"]').fill("Drug");
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 60000 });
  const sexItem = async () => {
    await page.getByRole("button", { name: "Journal checklists" }).click();
    const dlg = page.getByRole("dialog", { name: "Journal checklists" });
    await dlg.getByRole("tab", { name: /ARRIVE/ }).click();
    const li = dlg.locator(".checklist li").filter({ has: page.locator(".ck-text", { hasText: /^Sex as a biological variable/ }) });
    const out = { status: await li.getAttribute("data-status"), text: (await li.innerText()).replace(/\s+/g, " ") };
    await dlg.getByRole("button", { name: "Close" }).last().click();
    return out;
  };
  // the table's own two-way ANOVA has the rows as a factor
  await openChecks();
  expect("on the two-way ANOVA the chip says sex is a factor",
    await appears(page.getByRole("button", { name: /Sex is a factor of this analysis/ }), 60000));
  const withTwoWay = await sexItem();
  expect("the checklist gains a sex item, met while a two-way ANOVA has sex as a factor",
    withTwoWay.status === "met" && /Rows F and M look like sex, and “Two-way ANOVA/.test(withTwoWay.text),
    withTwoWay.text.slice(0, 200));
  // without it, the item is not met and other analyses ask the question
  const twoWayName = withTwoWay.text.match(/“(Two-way ANOVA[^”]*)”/)?.[1] ?? "";
  await navRow(twoWayName).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Multiple t tests/ }).click();
  await page.waitForSelector(".result-card h3:has-text('Multiple t tests')", { timeout: 30000 });
  await openChecks();
  const sexChipBtn = page.getByRole("button", { name: /Are rows F and M sex\? Include sex as a factor/ });
  expect("rows F and M: the Checks row asks whether they are sex", await appears(sexChipBtn, 60000));
  await sexChipBtn.click();
  const sexDetail = page.getByRole("region", { name: /Are rows F and M sex\?/ });
  const sexText = (await sexDetail.innerText().catch(() => "")).replace(/\s+/g, " ");
  expect("the question suggests two-way ANOVA with sex and the interaction, cites SAGER and NIH SABV",
    /^Are rows F and M the sex of the animals or subjects\? If so, analyse sex as a factor: two-way ANOVA with sex and the interaction/.test(sexText)
    && await sexDetail.getByRole("link", { name: /Heidari et al\. 2016/ }).count() === 1
    && await sexDetail.getByRole("link", { name: /Clayton & Collins 2014/ }).count() === 1
    && await sexDetail.getByRole("button", { name: "Two-way ANOVA with sex and the interaction" }).count() === 1,
    sexText.slice(0, 200));
  axeHits.push(...await axeAt(".pane-answer .checks"));
  const before = await sexItem();
  expect("the sex item is not met while no analysis has sex as a factor",
    before.status === "unmet" && /Rows F and M look like sex\. If they are, analyse with sex as a factor/.test(before.text),
    before.text.slice(0, 200));
  await openChecks();
  if (!(await sexDetail.count())) await sexChipBtn.click();
  await sexDetail.getByRole("button", { name: "Two-way ANOVA with sex and the interaction" }).click();
  await page.waitForSelector('.pane-results[data-live="true"] .interaction-test', { timeout: 60000 });
  expect("one click: two-way ANOVA, interaction first, with Sex as the row factor",
    /Sex/.test(await page.locator(".pane-results .interaction-block").innerText()),
    (await page.locator(".pane-results .interaction-test").innerText()).slice(0, 120));
  const after = await sexItem();
  expect("the sex item is met again", after.status === "met", after.text.slice(0, 200));
  // an unrelated grouped table (rows Vehicle and Drug) is never asked
  await navRow("Drug by genotype").click();
  await page.waitForSelector('.pane-results[data-live="true"]', { timeout: 60000 });
  await openChecks();
  expect("rows Vehicle and Drug: no sex question",
    await page.locator(".pane-answer details.checks").getByRole("button", { name: /\bsex\b/i }).count() === 0
    && await page.locator(".pane-answer details.checks").count() > 0);

  expect("axe-core: the plan chip, the plan sheet, Plan an experiment and the Interaction block pass WCAG 2 AA",
    axeHits.length === 0, axeHits.join(" | "));
}

// --- nested mixed models (need nested-mixed-models): cells nested in mice
// in a WT/KO × vehicle/drug design, the literal data set of
// engine/tests/test_mixed_nested.py (3 mice per cell, 4 values per mouse).
// Hand-written classical nested ANOVA (pinned in the engine tests):
// Genotype F = 6.30811 on (1, 8), P = 0.036281; ICC 0.748744; cell SE
// 0.909117. The same records on a multiple-variables table with the mouse
// as the grouping column give the same Genotype test.
{
  const DATA = [
    ["WT", "Vehicle", "WV1", [11.4, 11.3, 9.5, 9.7]], ["WT", "Vehicle", "WV2", [9.9, 9.3, 10.1, 7.5]],
    ["WT", "Vehicle", "WV3", [11.8, 12.6, 11.7, 11.5]], ["WT", "Drug", "WD1", [12.2, 11.2, 11.2, 12.0]],
    ["WT", "Drug", "WD2", [8.2, 10.2, 9.1, 7.8]], ["WT", "Drug", "WD3", [9.4, 8.6, 8.3, 9.9]],
    ["KO", "Vehicle", "KV1", [12.3, 11.8, 13.0, 13.3]], ["KO", "Vehicle", "KV2", [11.7, 12.2, 10.9, 10.3]],
    ["KO", "Vehicle", "KV3", [12.2, 13.0, 10.6, 11.3]], ["KO", "Drug", "KD1", [10.6, 12.4, 12.8, 11.6]],
    ["KO", "Drug", "KD2", [15.8, 15.6, 15.4, 15.9]], ["KO", "Drug", "KD3", [12.3, 12.3, 9.9, 12.0]],
  ];
  const LONG = "Mouse\tGenotype\tTreatment\tSoma area\n"
    + DATA.flatMap(([a, b, u, v]) => v.map((x) => `${u}\t${a}\t${b}\t${x}`)).join("\n");
  const resultsHas = (re, timeout = 90000) => page.waitForFunction((src) =>
    new RegExp(src).test(document.querySelector('.pane-results[data-live="true"]')?.innerText ?? ""),
  re.source, { timeout }).then(() => true, () => false);
  const anovaRow = async (term) => (await page.locator(".mixed-anova tbody tr", {
    has: page.locator("th", { hasText: new RegExp(`^${term}$`) }) }).first().innerText().catch(() => ""))
    .replace(/\s+/g, " ");
  const axeOn = async (selectors) => {
    const axeFile = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
    await page.evaluate(readFileSync(axeFile, "utf8")).catch(() => {});
    return page.evaluate(async (sels) => {
      const out = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) continue;
        // eslint-disable-next-line no-undef
        const r = await axe.run(el, { runOnly: { type: "rule", values: ["select-name", "label",
          "aria-input-field-name", "button-name", "color-contrast", "th-has-data-cells"] } });
        out.push(...r.violations.flatMap((x) => x.nodes.map((n) => `${sel} ${x.id}: ${n.html.slice(0, 80)}`)));
      }
      return out;
    }, selectors);
  };

  // (a) grouped table, nested two-way ANOVA, filled from long records
  await fileMenu(page, "New data table…");
  const nd = page.locator(".new-table-dialog");
  await nd.locator('input[name="table-type"][value="grouped"]').check();
  await nd.getByLabel("Table name").fill("Soma nested");
  await nd.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".controls h3:has-text('Design')", { timeout: 10000 });
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Nested two-way ANOVA \(mixed model: units random\)/ }).click();
  expect("nested two-way: an empty table asks for blocks of rows, one subcolumn per unit",
    await resultsHas(/Enter values: rows titled with a level of the row factor/, 30000));
  await page.getByRole("button", { name: "From long table…" }).click();
  const ld = page.getByRole("dialog", { name: "Nested two-factor data from a long table" });
  await ld.getByLabel("Long table text").fill(LONG);
  expect("From long table: 2 levels × 2 data sets, 12 units, 48 values",
    (await ld.locator(".import-summary").innerText().catch(() => "")).includes("2 levels × 2 data sets, 12 units, 48 values"));
  await ld.getByRole("button", { name: "Fill the table" }).click();
  expect("the design note says where the df come from: 12 mice, not 48 values",
    await resultsHas(/df come from 12 mice, not from 48 values/));
  const geno = await anovaRow("Genotype");
  expect("nested two-way: Genotype F = 6.308 on (1, 8), P = 0.0363 (hand-written nested ANOVA)",
    /F\(1, 8\) = 6\.308 0\.036(28|3)\b/.test(geno), geno);
  // New sheets use Kenward-Roger df (sheets/common/ddf.ts); with complete,
  // balanced data they equal the containment df checked further down.
  expect("nested two-way: interaction F(1, 8) = 1.035, Kenward-Roger df from the mice",
    /F\(1, 8\) = 1\.035 0\.3387 ns Kenward-Roger df \(mice\)/.test(await anovaRow("Genotype × Treatment")),
    await anovaRow("Genotype × Treatment"));
  const res = (await page.locator(".pane-results").innerText()).replace(/\s+/g, " ");
  expect("variance components: ICC 0.749 with the design-effect sentence (Aarts 2014)",
    res.includes("Intraclass correlation (ICC) 0.749") && res.includes("ICC = 0.749: 75% of the variation lies between mice")
    && res.includes("Aarts et al. 2014"));
  expect("cell means: KO · Drug 13.05, SE 0.9091, 3 mice, 12 values",
    /KO Drug 13\.05 0\.9091 10\.95 to 15\.15 8 3 12/.test(res));
  expect("comparisons header names the family: Treatment within each Genotype, adjusted per family (Tukey)",
    res.includes("Compared: Treatment within each level of Genotype. P values adjusted for 1 comparison within each of 2 families (Tukey)"));
  await page.getByLabel("Multiple comparisons method").selectOption("sidak");
  expect("Šídák: P values adjusted for the 2 comparisons together",
    await resultsHas(/P values adjusted for 2 comparisons \(Šídák\)/));
  const brackets = await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?.layout
    ?.annotations ?? []).filter((a) => a.name === "bracket-label").length === 2, null, { timeout: 30000 })
    .then(() => true, () => false);
  const unitPoints = await page.evaluate(() => (document.querySelector(".plot-card .plot")?.data ?? [])
    .filter((t) => t.meta?.odTag?.role === "points").reduce((a, t) => a + t.y.length, 0));
  expect("nested scatter: 12 mouse means and a bracket per genotype from the comparisons",
    brackets && unitPoints === 12, String(unitPoints));
  const legendText = await page.locator(".methods-text").first().innerText().catch(() => "");
  expect("methods text: mouse as a random intercept, Kenward-Roger df from the 12 mice",
    legendText.includes("mouse as a random intercept")
    && legendText.includes("denominator degrees of freedom were computed by the Kenward-Roger method from the 12 mice and 48 individual values")
    && legendText.includes("Denominator degrees of freedom and standard errors were computed by the Kenward-Roger method (Kenward & Roger 1997)"),
    legendText.slice(0, 400));
  // The containment method (Prism's Legacy) stays available and gives the
  // hand-written nested ANOVA's df: 12 mice − 4 cells.
  await page.getByLabel("Degrees of freedom (mixed model)").selectOption("containment");
  expect("containment df: interaction F(1, 8) = 1.035, tested against mice (8 df)",
    await resultsHas(/Genotype × Treatment\s+F\(1, 8\) = 1\.035\s+0\.3387\s+ns\s+mice \(8 df\)/),
    await anovaRow("Genotype × Treatment"));
  await page.waitForFunction(() => document.querySelector(".methods-text")?.innerText.includes("containment method"),
    null, { timeout: 30000 }).catch(() => {});
  const legendContainment = await page.locator(".methods-text").first().innerText().catch(() => "");
  expect("containment df: methods text, mouse as a random intercept, df from the 12 mice",
    legendContainment.includes("mouse as a random intercept") && legendContainment.includes("12 mice − 4 cells = 8 df"),
    legendContainment.slice(0, 400));
  const axeNested = await axeOn([".mixed-results", ".pane-controls .controls"]);
  expect("axe-core: nested two-way results and controls pass", axeNested.length === 0, axeNested.join(" | "));

  // (b) the same records on a multiple-variables table, mouse as grouping
  await fileMenu(page, "New data table…");
  const nm = page.locator(".new-table-dialog");
  await nm.locator('input[name="table-type"][value="multivariable"]').check();
  await nm.getByLabel("Table name").fill("Soma long");
  await nm.getByRole("button", { name: "Create table" }).click();
  await page.waitForTimeout(500);
  await page.evaluate((t) => {
    const el = document.querySelector(".data-table tbody input[data-r='0']:not([aria-label$='title'])");
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, LONG);
  const imp = page.locator(".import-dialog");
  await imp.waitFor({ timeout: 10000 });
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  await page.getByRole("button", { name: "Analyze", exact: true }).click();
  await page.getByRole("menuitem", { name: /Mixed model with a grouping column/ }).click();
  expect("grouping column: the same design note (12 mice, 48 values)",
    await resultsHas(/df come from 12 mice, not from 48 values/));
  const geno2 = await anovaRow("Genotype");
  expect("grouping column: the same Genotype test, F(1, 8) = 6.308, P = 0.0363",
    /F\(1, 8\) = 6\.308 0\.036(28|3)\b/.test(geno2), geno2);
  expect("grouping column: the model line names the outcome and the mouse",
    (await page.locator(".pane-results").innerText()).includes("Soma area ~ Genotype * Treatment + (1 | mouse)"));
}

// --- potency across experiments (P-08): 8 concentrations, 3 experiments of
// 3 wells (engine/tests/reference/potency_across_experiments.py: scipy
// curve_fit per experiment, then the t interval on the logIC50 values).
// The pooled fit's chip, the replicate map assigned through the dialog,
// the Across experiments headline and table, the linked logIC50 table,
// and a live edit of one well.
{
  // in a page of its own, so the project the later sections build on stays
  const pg = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  pg.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await pg.goto(url, { waitUntil: "domcontentloaded" });
  await pg.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  const REFP = JSON.parse(readFileSync(join(here, "..", "..", "engine", "tests", "reference",
    "potency_across_experiments.json"), "utf8"));
  const sig4 = (v) => (Math.abs(v) < 1e-3 ? v.toExponential(3) : String(Number(v.toPrecision(4))));
  const S = REFP.summary;
  await pg.keyboard.press("Escape");
  await pg.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]',
    join(here, "..", "e2e-fixtures", "potency-experiments.json"));
  await pg.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 120000 });
  await openChecks(pg);
  const pooled = pg.locator(".guide-chip", { hasText: "CI counts wells, not experiments" });
  // The live-results wait above can still match the previous project's
  // results; wait for the opened project's Checks row to show its chips.
  await pooled.first().waitFor({ timeout: 60000 }).catch(() => {});
  expect("pooled fit: the Checks row says its CI counts wells, not experiments", await pooled.count() === 1);
  await pooled.click();
  const chipText = await pg.locator(".guide-chip-detail").innerText();
  expect("the chip counts the 72 values and cites Lazic 2010",
    chipText.includes("every one of the 72 values") && chipText.includes("Lazic 2010"), chipText.slice(0, 160));
  await pg.locator(".guide-chip-detail").getByRole("button", { name: "Assign replicates…" }).click();
  const rep = pg.getByRole("dialog", { name: /Assign replicates/ });
  await rep.waitFor({ timeout: 10000 });
  for (let k = 0; k < 9; k++) {
    await rep.getByLabel(`Subcolumn ${"ABCDEFGHI"[k]} is`).selectOption(String(Math.floor(k / 3)));
  }
  await rep.getByLabel("Each value is one").fill("wells");
  expect("the dialog reads 3 experiments", (await rep.innerText()).includes("3 experiments: Experiment 1, Experiment 2, Experiment 3"));
  await rep.getByRole("button", { name: "Save" }).click();
  const across = pg.locator(".pane-answer .answer-group");
  await across.waitFor({ timeout: 120000 });
  const acrossText = (await across.innerText()).replace(/\s+/g, " ");
  expect(`Across experiments: mean pIC50 ${sig4(S.p_mean)}, 95% CI ${sig4(S.p_ci95[0])} to ${sig4(S.p_ci95[1])} on 2 df, SD ${sig4(S.sd_log)}, n = 3 experiments (scipy reference)`,
    acrossText.includes("Across experiments") && acrossText.includes(`Mean pIC50 ${sig4(S.p_mean)}`)
    && acrossText.includes(`95% CI ${sig4(S.p_ci95[0])} to ${sig4(S.p_ci95[1])} (t, 2 df)`)
    && acrossText.includes(`SD ${sig4(S.sd_log)} · n = 3 experiments`), acrossText);
  expect(`geometric mean IC50 ${sig4(S.geomean)} M, 95% CI ${sig4(S.geomean_ci95[0])} to ${sig4(S.geomean_ci95[1])}`,
    acrossText.includes(`Geometric mean IC50 ${sig4(S.geomean)} M, 95% CI ${sig4(S.geomean_ci95[0])} to ${sig4(S.geomean_ci95[1])}`));
  const perExp = REFP.experiments.map((e) => sig4(e.ic50));
  expect(`three per-experiment IC50 values ${perExp.join(", ")}`,
    acrossText.includes(`IC50 per experiment: ${perExp.join(", ")} M`));
  const card = (await pg.locator(".experiments-card").first().innerText()).replace(/\s+/g, " ");
  expect("the typeset table: each experiment's LogIC50 and the t interval on 2 df",
    REFP.experiments.every((e) => card.includes(`${e.name} ${sig4(e.log_ic50)} ${sig4(e.ic50)}`))
    && card.includes(`95% CI of mean LogIC50 (t, 2 df) ${sig4(S.ci95_log[0])} to ${sig4(S.ci95_log[1])}`), card.slice(0, 400));
  await openChecks(pg);
  if (await pooled.getAttribute("aria-expanded") !== "true") await pooled.click();
  expect("with the map, the chip points to the summary on 3 experiments",
    (await pg.locator(".guide-chip-detail").innerText().catch(() => "")).includes("n = 3 experiments"));
  // the linked column table of logIC50 values
  await pg.getByRole("button", { name: "Make a linked table of LogIC50 values" }).click();
  const linkedName = "LogIC50 per experiment of Three experiments";
  await pg.waitForSelector(".grid-toolbar", { timeout: 30000 });
  const linkedRow = pg.getByRole("treeitem", { name: new RegExp(`^${linkedName}`) }).first()
    .locator(":scope > .nav-row");
  expect("the linked table is made and selected", await linkedRow.count() === 1
    && (await pg.locator('[role=treeitem][aria-selected="true"]').first().getAttribute("aria-label") ?? "")
      .startsWith(linkedName),
    await pg.locator('[role=treeitem][aria-selected="true"]').first().getAttribute("aria-label"));
  const linkedCell = (r) => pg.locator(`.data-table input[aria-label^="Compound A"][aria-label$="row ${r}"]`).first();
  const linkedVals = [];
  for (let r = 1; r <= 3; r++) linkedVals.push(Number(await linkedCell(r).inputValue()));
  expect("the linked table holds the three logIC50 values",
    linkedVals.every((v, i) => Math.abs(v - REFP.experiments[i].log_ic50) < 1e-4), linkedVals.join(", "));
  // a live edit: experiment 3's first well at 100 nM typed as 5.0
  const ED = REFP.edited;
  await pg.getByRole("treeitem", { name: /^Nonlin fit/ }).first().locator(":scope > .nav-row").click();
  await pg.locator(`.data-table input[aria-label="Compound A, Y${ED.sub + 1}, row ${ED.row + 1}"]`).fill(String(ED.value));
  await pg.keyboard.press("Enter");
  const EP = ED.summary;
  const updated = await pg.waitForFunction((want) => (document.querySelector(".pane-answer .answer-group")
    ?.textContent ?? "").replace(/\s+/g, " ").includes(want), `Mean pIC50${sig4(EP.p_mean)}`, { timeout: 120000 })
    .then(() => true, () => false);
  const acrossNow = (await across.innerText().catch(() => "")).replace(/\s+/g, " ");
  expect(`one Y value edited: the summary updates to pIC50 ${sig4(EP.p_mean)}, 95% CI ${sig4(EP.p_ci95[0])} to ${sig4(EP.p_ci95[1])}`,
    updated && acrossNow.includes(`95% CI ${sig4(EP.p_ci95[0])} to ${sig4(EP.p_ci95[1])} (t, 2 df)`), acrossNow);
  await linkedRow.click();
  await pg.waitForFunction((want) => {
    const el = document.querySelector(`.data-table input[aria-label^="Compound A"][aria-label$="row 3"]`);
    return !!el && Math.abs(Number(el.value) - want) < 1e-4;
  }, ED.experiment_3.log_ic50, { timeout: 60000 }).then(() => true, () => false)
    .then((ok) => expect(`the linked table follows: experiment 3 logIC50 ${sig4(ED.experiment_3.log_ic50)}`, ok));
  await pg.close();
}

// --- "What this means" under every result (plain-language-results,
// nonsig-wording) and large data (large-data): 100,000 pasted rows, a
// virtualised grid, a WebGL graph and a t test on all of them.
{
  const req = createRequire(import.meta.url);
  const axeOn = async (selector) => {
    await page.evaluate(readFileSync(req.resolve("axe-core/axe.min.js"), "utf8")).catch(() => {});
    return page.evaluate(async (sel) => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document.querySelector(sel), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
      return r.violations.flatMap((x) => x.nodes.map((n) => `${x.id}: ${n.html.slice(0, 70)}`));
    }, selector);
  };
  const live = () => page.waitForSelector('.pane-results[data-live="true"]', { timeout: 240000 });
  const meaningText = async () => {
    const m = page.locator(".pane-answer .meaning-line").first();
    return (await appears(m, 60000)) ? (await m.innerText()).replace(/\s+/g, " ") : "";
  };
  const newColumn = async (name, example) => {
    await fileMenu(page, "New data table…");
    const dlg = page.locator(".new-table-dialog");
    await dlg.locator('input[name="table-type"][value="column"]').check();
    await dlg.getByLabel("Table name").fill(name);
    if (example) await dlg.getByLabel("Example data").check();
    await dlg.getByRole("button", { name: "Create table" }).click();
    await page.waitForSelector(".grid-toolbar");
    await page.waitForTimeout(400);
  };

  // (a) the example t test: groups, difference, CI and what P means
  await newColumn("Meaning t test", true);
  await page.locator(".analysis-select").first().selectOption("ttest");
  await page.waitForTimeout(400);
  await live();
  await page.waitForFunction(() => /Treated A/.test(document.querySelector(".pane-answer .meaning-line")?.textContent ?? ""),
    null, { timeout: 60000 }).catch(() => {});
  const tMeaning = await meaningText();
  expect("What this means under the t test: the groups, the difference with its 95% CI, what P means",
    /On average Treated A was 5\.2 higher than Control/.test(tMeaning) && /95% CI 3\.129 to 7\.271 higher/.test(tMeaning)
    && /would be unusual \(P = 0\.0002\) if the groups did not differ/.test(tMeaning), tMeaning);
  expect("the t test's line names the common misreading of P, the test that was run and its sources",
    /Often misread as/i.test(tMeaning) && /not the probability that there is none/.test(tMeaning)
    && /Unpaired t test: compares the means of two independent groups/.test(tMeaning)
    && /Greenland et al\. 2016/.test(tMeaning), tMeaning);
  const axeMeaning = await axeOn(".pane-answer .meaning-line");
  expect("axe-core: the What this means line passes WCAG 2 AA", axeMeaning.length === 0, axeMeaning.join(" | "));

  // (b) the survival example: a hazard ratio in the user's own groups
  await fileMenu(page, "New data table…");
  const sdlg = page.locator(".new-table-dialog");
  await sdlg.locator('input[name="table-type"][value="survival"]').check();
  await sdlg.getByLabel("Table name").fill("Meaning survival");
  await sdlg.getByLabel("Example data").check();
  await sdlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.waitForTimeout(400);
  await live();
  const sMeaning = await meaningText();
  expect("What this means under the survival example: the hazard ratio in Control and Treated, the CI including 1",
    /Control's rate of the event \(hazard\) was 2\.251 times Treated's \(95% CI 0\.739 to 6\.859\)/.test(sMeaning)
    && /the CI includes 1, so the data do not show a difference in risk/.test(sMeaning)
    && !/no difference between|proves?\b/.test(sMeaning), sMeaning);
  // and under the Cox regression of R's lung data (made earlier)
  if (await page.getByRole("treeitem", { name: "Lung", exact: true }).count()) {
    await navRow("Lung").click();
    await live();
    const cMeaning = await meaningText();
    expect("What this means under the Cox regression: Female's hazard as a share of Male's, adjusted for age",
      /in Female was 60% of that in Male \(hazard ratio 0\.5986, 95% CI 0\.4311 to 0\.8311\)/.test(cMeaning)
      && /holding Age constant/.test(cMeaning), cMeaning);
  }

  // (c) 100,000 rows pasted into a column table
  await newColumn("Hundred thousand", false);
  const N = 100000;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const big = Array.from({ length: N }, () => `${(10 + 3 * rnd()).toFixed(3)}\t${(10.4 + 3 * rnd()).toFixed(3)}`).join("\n");
  const t0 = Date.now();
  await page.evaluate((t) => {
    const el = document.querySelector(".data-table input[aria-label='Group A, row 1']");
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, big);
  const imp = page.locator(".import-dialog");
  await imp.waitFor({ timeout: 60000 });
  await imp.getByRole("tab", { name: "Placement" }).click();
  await imp.getByLabel(/In place of the table/).check();
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await imp.waitFor({ state: "detached", timeout: 120000 });
  const pasted = await page.waitForFunction((n) => Number(document.querySelector(".data-table table")?.dataset.rows) === n,
    N, { timeout: 120000 }).then(() => true, () => false);
  const pasteMs = Date.now() - t0;
  const rendered = await page.locator(".data-table tbody tr[data-row]").count();
  expect("100,000 pasted rows reach the grid within 30 s, and only the rows in view are rendered",
    pasted && pasteMs < 30000 && rendered > 10 && rendered < 200,
    `${pasteMs} ms (Ctrl+V → Import → grid); ${rendered} rows rendered of ${N}`);

  // the graph draws its 200,000 points with WebGL
  const g0 = Date.now();
  const gl = await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?._fullData ?? [])
    .some((t) => t.type === "scattergl"), null, { timeout: 120000 }).then(() => true, () => false);
  expect("the column scatter of 200,000 values draws with WebGL (scattergl)", gl,
    `${Date.now() - t0} ms after Ctrl+V (${Date.now() - g0} ms after the grid)`);

  // the grid scrolls: scrollTop changes and the rows in view follow
  const scroll = await page.evaluate(async () => {
    const w = document.querySelector(".data-table");
    const before = w.scrollTop;
    const frames = [];
    let last = performance.now();
    for (let i = 0; i < 40; i++) {
      w.scrollTop += 1500;
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now(); frames.push(now - last); last = now;
    }
    w.scrollTop = Math.round(w.scrollHeight / 2);
    await new Promise((r) => setTimeout(r, 400));
    const rows = [...document.querySelectorAll(".data-table tbody tr[data-row]")].map((tr) => Number(tr.dataset.row));
    frames.sort((a, b) => a - b);
    return { before, after: w.scrollTop, rows, median: Math.round(frames[20]) };
  });
  const mid = scroll.rows.filter((r) => r > 1000);
  expect("the 100,000-row grid scrolls: scrollTop moves and the rows around the middle are rendered",
    scroll.after > scroll.before && mid.length > 10 && mid[0] > 40000 && mid[0] < 60000
    && await page.locator(`.data-table input[aria-label="Group B, row ${mid[5] + 1}"]`).count() === 1,
    `scrollTop ${scroll.before} → ${scroll.after}; rows ${mid[0] + 1}–${mid[mid.length - 1] + 1} rendered; median frame ${scroll.median} ms while scrolling`);
  // keyboard navigation past the rendered rows keeps the focus
  await page.locator(`.data-table input[aria-label="Group A, row ${mid[10] + 1}"]`).click();
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowDown");
  const focused = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
  expect("arrow keys move through the virtualised rows (40 rows down)", focused === `Group A, row ${mid[10] + 41}`, focused);
  for (let i = 0; i < 60; i++) await page.keyboard.press("Shift+ArrowDown");
  const scope = await page.locator(".data-inspector .inspector-scope").innerText().catch(() => "");
  const corner = await page.locator(`.data-table td.sel input[aria-label="Group A, row ${mid[10] + 101}"]`).isVisible().catch(() => false);
  expect("Shift+arrows select a block past the rendered rows, kept in view, summarised by the Data Inspector",
    scope.startsWith("61 × 1 cells") && corner, `${scope}; far corner visible: ${corner}`);
  await page.keyboard.press("Escape");

  await page.getByLabel("Export format").selectOption("svg");
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }).catch(() => null),
    page.locator(".plot-card").getByRole("button", { name: "Download", exact: true }).click()]);
  const note = await page.locator(".plot-card .export-note").innerText().catch(() => "");
  let svgHasImage = false;
  if (dl) {
    const f = join(tmp, "dense.svg");
    await dl.saveAs(f);
    svgHasImage = readFileSync(f, "utf8").includes("<image");
  }
  expect("an SVG export of the WebGL graph says its points are one embedded image (and the file holds it)",
    /drawn with WebGL/.test(note) && svgHasImage, note);
  await page.getByLabel("Export format").selectOption("png");

  // a t test on all of it returns live results
  const tt0 = Date.now();
  await page.locator(".analysis-select").first().selectOption("ttest");
  await page.waitForTimeout(400);
  const tLive = await page.waitForFunction(() => /P value \(two-tailed\)/.test(document.querySelector(".pane-results")?.textContent ?? "")
    && !!document.querySelector('.pane-results[data-live="true"]'), null, { timeout: 240000 }).then(() => true, () => false);
  expect("a t test on 2 × 100,000 values returns live results", tLive, `${Date.now() - tt0} ms`);

  // the documented limit is in Help
  await page.keyboard.press("Control+/");
  const help = page.getByRole("complementary", { name: "Help" });
  if (await appears(help, 5000)) {
    await help.getByRole("searchbox", { name: "Search help" }).fill("limits");
    await help.getByRole("button", { name: /Limits: how much data/ }).click();
    const helpText = (await help.innerText()).replace(/\s+/g, " ");
    expect("Help states the tested limits (500,000 rows with their graph, WebGL above 5,000 points)",
      /500,000 rows/.test(helpText) && /5,000 points/.test(helpText) && !/100,000 rows/.test(helpText), helpText.slice(0, 200));
    await page.keyboard.press("Escape");
  } else {
    expect("Help opens with Ctrl+/", false);
  }
}

// --- the Schild plot of the EC50-shift example (P-49): control and five
// antagonist curves (engine/tests/reference/schild_plot.py: scipy
// least_squares for each curve's EC50, statsmodels OLS for the line).
// The results card shows the dose ratios and the slope with its CI, a
// linked XY table holds log[B] and log(DR - 1), and the Schild plot draws
// them with the line; pA2 and KB stay the global fit's.
{
  const pg = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  pg.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await pg.goto(url, { waitUntil: "domcontentloaded" });
  await pg.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  const REF = JSON.parse(readFileSync(join(here, "..", "..", "engine", "tests", "reference",
    "schild_example.json"), "utf8"));
  const D = REF.data, O = REF.ols;
  const sig4 = (v) => (Math.abs(v) < 1e-3 ? v.toExponential(3) : String(Number(v.toPrecision(4))));
  const file = join(mkdtempSync(join(tmpdir(), "opendose-schild-")), "schild.json");
  writeFileSync(file, JSON.stringify({ version: 2, title: "EC50 shift",
    prefs: { defaultTableType: "xy", errorBars: "sd", ciMethod: "asymptotic", scheme: "default", digits: 4 },
    sheets: [
      { id: "sd", kind: "data", name: "EC50 shift", table: {
        type: "xy", x: D.x.map(String), xTitle: "log[Agonist]", xFormat: "numbers", xUnit: "M", yTitle: "Response",
        rowTitles: D.x.map(() => ""), subcolumnFormat: "replicates", replicateLayout: "side_by_side",
        datasets: D.names.map((n, i) => ({ name: n, subTitles: ["", ""],
          rows: D.ys[i].map((r) => r.map(String)) })) } },
      { id: "sr", kind: "results", parentId: "sd", name: "Nonlin fit of EC50 shift", analysis: "nonlin",
        options: { model: "ec50_shift", xIsLog: true, autoFit: "requested", schildSlopeUnity: false,
          antagonist: D.antagonist.join(", ") } },
      { id: "sg", kind: "graph", parentId: "sd", resultsId: "sr", graphType: "xy", name: "Graph of EC50 shift",
        settings: { titles: { x: "", y: "" }, scheme: "default" } },
    ] }));
  await pg.keyboard.press("Escape");
  await pg.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]', file);
  await pg.getByRole("treeitem", { name: /^Nonlin fit of EC50 shift/ }).first().locator(":scope > .nav-row").click();
  const card = pg.locator(".schild-card");
  await card.waitFor({ timeout: 180000 });
  const text = (await card.innerText()).replace(/\s+/g, " ");
  expect(`Schild card: slope ${sig4(O.slope)}, 95% CI ${sig4(O.slope_ci95[0])} to ${sig4(O.slope_ci95[1])} (statsmodels OLS)`,
    text.includes(`Schild slope ${sig4(O.slope)}`)
    && text.includes(`95% CI of the slope (t, 3 df) ${sig4(O.slope_ci95[0])} to ${sig4(O.slope_ci95[1])}`), text.slice(0, 600));
  expect(`Schild card: pA2 from the plot ${sig4(O.pA2_from_plot)}, R squared ${sig4(O.r_squared)}, P (slope = 1) ${sig4(O.p_slope_1)}`,
    text.includes(`pA2 from the plot (X intercept) ${sig4(O.pA2_from_plot)}`) && text.includes(`R squared ${sig4(O.r_squared)}`)
    && text.includes(`P (slope = 1) ${sig4(O.p_slope_1)}`));
  expect(`Schild card: dose ratios ${REF.dose_ratio.map(sig4).join(", ")} (scipy, parallel curves)`,
    REF.dose_ratio.every((dr, i) => text.includes(`${D.names[i + 1]} ${sig4(D.antagonist[i + 1])}`) && text.includes(sig4(dr))));
  expect("Schild card: the CI includes 1, said next to the number",
    text.includes("the interval includes 1, as simple competitive antagonism predicts"));
  const fitRows = await pg.evaluate(() => [...document.querySelectorAll(".pane-results tr")]
    .filter((r) => !r.closest(".schild-card"))
    .map((r) => [...r.cells].map((c) => c.textContent.trim())));
  const pa2 = fitRows.find((r) => /^pA2\b/.test(r[0] ?? ""));
  const kb = fitRows.find((r) => /^KB\b/.test(r[0] ?? ""));
  expect("pA2 and KB are still the global fit's (pA2 about 7.5, KB about 10^-7.5)",
    !!pa2 && Math.abs(parseFloat(pa2[1]) - 7.5) < 0.15 && !!kb && Math.abs(Math.log10(parseFloat(kb[1])) + 7.5) < 0.15,
    JSON.stringify([pa2, kb, fitRows.slice(0, 12)]));
  // the linked XY table
  await card.getByRole("button", { name: "Make a linked table of log(DR − 1)" }).click();
  await pg.waitForSelector(".grid-toolbar", { timeout: 30000 });
  const cell = async (label) => Number(await pg.locator(`.data-table input[aria-label="${label}"]`).first()
    .inputValue().catch(() => "NaN"));
  const xs = [], ys = [];
  for (let r = 1; r <= 5; r++) {
    xs.push(await cell(`X, row ${r}`));
    ys.push(await cell(`log(DR − 1), row ${r}`));
  }
  expect("linked XY table: log[B] and log(DR − 1) of the five antagonist curves (to 1e-6)",
    xs.every((v, i) => Math.abs(v - REF.log_antagonist[i]) < 1e-9)
    && ys.every((v, i) => Math.abs(v - REF.log_dr_minus_1[i]) < 1e-6), JSON.stringify([xs, ys]));
  // the Schild plot
  await pg.getByRole("treeitem", { name: /^Nonlin fit of EC50 shift/ }).first().locator(":scope > .nav-row").click();
  await card.getByRole("button", { name: "Make a Schild plot" }).click();
  await pg.waitForFunction(() => (document.querySelector(".plot-card .plot")?.data ?? [])
    .some((t) => t.meta?.odTag?.role === "fit"), null, { timeout: 60000 });
  const fig = await pg.evaluate(() => {
    const gd = document.querySelector(".plot-card .plot");
    const pts = gd.data.find((t) => t.meta?.odTag?.role === "points");
    const fit = gd.data.find((t) => t.meta?.odTag?.role === "fit");
    return { x: [...pts.x], y: [...pts.y], fx: [...fit.x], fy: [...fit.y],
      notes: (gd.layout.annotations ?? []).map((a) => a.text) };
  });
  const slope = (fig.fy[1] - fig.fy[0]) / (fig.fx[1] - fig.fx[0]);
  expect(`Schild plot: five points at (log[B], log(DR − 1)), the line of slope ${O.slope.toFixed(4)}`,
    fig.x.length === 5 && fig.y.every((v, i) => Math.abs(v - REF.log_dr_minus_1[i]) < 1e-6)
    && Math.abs(slope - O.slope) < 1e-6, `slope ${slope}`);
  expect("Schild plot states the slope's CI and the plot's pA2",
    fig.notes.some((t) => t.includes(`Slope ${sig4(O.slope)} (95% CI ${sig4(O.slope_ci95[0])} to ${sig4(O.slope_ci95[1])})`)
      && t.includes(`pA2 from the plot ${sig4(O.pA2_from_plot)}`)), fig.notes.join(" | "));
  await pg.close();
}

// --- P-125 acceptance: a table where every KO sample ran on day 2 (and
// every WT on day 1), under multiple regression on Genotype
// (e2e-fixtures/stage/batch-confounded.json): the Checks row warns that the
// genotype coincides with the day and cites Leek et al. 2010.
{
  const pg = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  pg.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  await pg.goto(url, { waitUntil: "domcontentloaded" });
  await pg.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  await pg.keyboard.press("Escape");
  await pg.setInputFiles('input[aria-label="Open an OpenDose project or a Prism file"]',
    join(here, "..", "e2e-fixtures", "stage", "batch-confounded.json"));
  await pg.waitForSelector('.pane-results[data-live="true"]', { timeout: 120000 });
  await openChecks(pg);
  const chip = pg.getByRole("button", { name: /WT coincides with Day 1/ });
  expect("P-125: all KO samples on day 2 raise a Checks chip", await chip.waitFor({ timeout: 60000 }).then(() => true, () => false));
  await chip.click();
  const region = pg.getByRole("region", { name: /WT coincides with Day 1/ });
  const said = (await region.innerText().catch(() => "")).replace(/\s+/g, " ");
  expect("P-125: the chip says no analysis can separate the day from the genotype, and cites its sources",
    said.includes("Every WT value comes from Day 1, which holds no other level of Genotype.")
    && said.includes("So is KO.")
    && await region.getByRole("link", { name: /Leek et al\. 2010/ }).count() === 1
    && await region.getByRole("link", { name: /Festing 2014/ }).count() === 1, said.slice(0, 240));
  await pg.close();
}

await page.screenshot({
  path: join(here, "app.png"),
  fullPage: true,
});
console.log("errors:", errors.length ? errors : "none");
await browser.close();
if (fail.length || errors.length) {
  console.error("FAILURES:", [...fail, ...errors]);
  process.exit(1);
}
console.log("e2e OK");
