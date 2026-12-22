// End-to-end check of large pasted tables (P-10): ROWS rows (default
// 500,000, the plan's acceptance size; anything above the ~126,000 values
// a Math.min(...values) spread can take tests the loop helpers) pasted
// into a new column table and into a new XY table, then the graph drawn
// on the WebGL path and the analysis run, with no page error. At 500,000
// rows the numbers shown (t test, slope, runs test) are checked against
// engine/tests/reference/large_tables.json. Each phase prints its time,
// the page's JavaScript heap and the run's peak memory.
//   node scripts/e2e-large.mjs http://localhost:5173/ [ROWS]
// Run it alone, through the memory-capped slot where one exists: 500,000
// rows peak at about 3.7 GB (browser and this script) in the analysis.
import { readFileSync } from "node:fs";
import { chromium } from "./full-view.mjs";

const baseUrl = process.argv[2] ?? "http://localhost:5173/";
const N = Number(process.argv[3] ?? 500000);
const url = (() => {
  const u = new URL(baseUrl);
  u.searchParams.set("example", "1");
  return u.toString();
})();
const errors = [];
const fail = [];
const expect = (label, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) fail.push(label);
};

// Memory of the whole run (this node process and the browser) as the
// memory-capped scope sees it: the cgroup's memory.current, sampled every
// 200 ms, its maximum kept per phase. n/a outside a cgroup v2 scope.
const cgroup = (() => {
  try {
    const rel = readFileSync("/proc/self/cgroup", "utf8").trim().split("\n")
      .find((l) => l.startsWith("0::"))?.slice(3);
    const dir = `/sys/fs/cgroup${rel}`;
    readFileSync(`${dir}/memory.current`, "utf8");
    return dir;
  } catch { return null; }
})();
const memNow = () => (cgroup ? Number(readFileSync(`${cgroup}/memory.current`, "utf8")) : NaN);
let phasePeak = 0;
setInterval(() => { phasePeak = Math.max(phasePeak, memNow()); }, 200).unref();
const mb = (b) => (Number.isFinite(b) ? `${(b / 2 ** 20).toFixed(0)} MB` : "n/a");
/** The highest memory since the last call (the phase that just ended),
 *  and the resident memory now of each kind of process in the scope. */
const peak = () => {
  const p = Math.max(phasePeak, memNow());
  phasePeak = memNow();
  const kinds = {};
  try {
    for (const pid of readFileSync(`${cgroup}/cgroup.procs`, "utf8").trim().split("\n")) {
      try {
        const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
        const kind = /--type=([\w-]+)/.exec(cmd)?.[1] ?? (/node/.test(cmd) ? "node" : "browser");
        const kb = Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0);
        kinds[kind] = (kinds[kind] ?? 0) + kb * 1024;
      } catch { /* exited */ }
    }
  } catch { /* no cgroup */ }
  const by = Object.entries(kinds).filter(([, b]) => b > 50 * 2 ** 20)
    .map(([k, b]) => `${k} ${mb(b)}`).join(", ");
  return `peak ${mb(p)}${by ? ` (now: ${by})` : ""}`;
};

const REF = JSON.parse(readFileSync(new URL("../../engine/tests/reference/large_tables.json",
  import.meta.url), "utf8"));
/** formatSig (src/types.ts) at the default four digits. */
const sig = (v) => {
  if (v === 0) return "0";
  const abs = Math.abs(v);
  if (abs >= 1e5 || abs < 1e-3) return v.toExponential(3);
  return Number(v.toPrecision(4)).toString();
};

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// each table type in a fresh browser, so one run's memory does not carry over
for (const type of ["column", "xy"]) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 300)}`); });
  // engine workers (one Python runtime each) alive, and the most at once
  await page.addInitScript(() => {
    const W = window.Worker;
    const live = { now: 0, most: 0 };
    window.__workers = live;
    window.Worker = class extends W {
      constructor(...a) { super(...a); live.now++; live.most = Math.max(live.most, live.now); }
      terminate() { live.now--; super.terminate(); }
    };
  });
  const heap = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const w = await page.evaluate(() => {
      const live = window.__workers;
      const was = { ...live };
      live.most = live.now;
      return was;
    }).catch(() => null);
    const workers = w ? `, web workers ${w.now} (at most ${w.most} in the phase)` : "";
    const m = (name) => metrics.find((x) => x.name === name)?.value ?? NaN;
    return `${(m("JSHeapUsedSize") / 2 ** 20).toFixed(0)} MB heap (of ${(m("JSHeapTotalSize") / 2 ** 20).toFixed(0)} MB), `
      + `${m("Nodes")} DOM nodes${workers}, ${peak()}`;
  };
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('.pane-results[data-live="true"] .results-table', { timeout: 180000 });
  await page.locator("header").getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: "New data table…" }).click();
  const dlg = page.locator(".new-table-dialog");
  await dlg.locator(`input[name="table-type"][value="${type}"]`).check();
  await dlg.getByLabel("Table name").fill(`Large ${type}`);
  await dlg.getByRole("button", { name: "Create table" }).click();
  await page.waitForSelector(".grid-toolbar");
  await page.waitForTimeout(400);
  // column: two groups; XY: X and one Y (a line with noise)
  const text = Array.from({ length: N }, (_, i) => (type === "xy"
    ? `${(i / 1000).toFixed(3)}\t${(2 + 0.5 * i / 1000 + rnd()).toFixed(3)}`
    : `${(10 + 3 * rnd()).toFixed(3)}\t${(10.4 + 3 * rnd()).toFixed(3)}`)).join("\n");
  console.log(`     ${type}: app ready, ${await heap()}`);
  const t0 = Date.now();
  await page.evaluate((txt) => {
    const el = document.querySelector('.data-table tbody input[aria-label$=", row 1"]');
    const dt = new DataTransfer();
    dt.setData("text/plain", txt);
    el.focus();
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
  const imp = page.locator(".import-dialog");
  await imp.waitFor({ timeout: 300000 });
  console.log(`     ${type}: Import dialog open after ${Date.now() - t0} ms, ${await heap()}`);
  await imp.getByRole("tab", { name: "Placement" }).click({ timeout: 300000 });
  await imp.getByLabel(/In place of the table/).check({ timeout: 300000 });
  await imp.getByRole("button", { name: "Import", exact: true }).click({ timeout: 300000, noWaitAfter: true });
  const pasted = await page.waitForFunction((n) => Number(document.querySelector(".data-table table")?.dataset.rows) >= n,
    N, { timeout: 600000, polling: 1000 }).then(() => true, () => false);
  expect(`${type}: ${N.toLocaleString("en")} pasted rows reach the grid`, pasted,
    `${Date.now() - t0} ms, ${await heap()}`);
  const g0 = Date.now();
  const gl = await page.waitForFunction(() => (document.querySelector(".plot-card .plot")?._fullData ?? [])
    .some((t) => t.type === "scattergl"), null, { timeout: 600000, polling: 1000 }).then(() => true, () => false);
  expect(`${type}: the graph draws on the WebGL path (scattergl)`, gl, `${Date.now() - g0} ms, ${await heap()}`);
  const a0 = Date.now();
  if (type === "column") await page.locator(".analysis-select").first().selectOption("ttest");
  else {
    // a new XY table of non-dose data asks for a model: Analyze › Linear regression
    await page.getByRole("button", { name: "Analyze", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Linear regression/ }).click();
  }
  const want = type === "column" ? /P value \(two-tailed\)/ : /Slope/;
  const live = await page.waitForFunction((re) => new RegExp(re).test(document.querySelector(".pane-results")?.textContent ?? "")
    && !!document.querySelector('.pane-results[data-live="true"]'), want.source,
  { timeout: 900000, polling: 1000 }).then(() => true, () => false);
  expect(`${type}: the analysis (${type === "column" ? "unpaired t test" : "linear regression"}) returns live results`,
    live, `${Date.now() - a0} ms, ${await heap()}`);
  // The numbers shown, against engine/tests/reference/large_tables.py
  // (statsmodels OLS, scipy's t test, 60-digit sums of the exact runs
  // distribution), for the 500,000 rows that script rebuilds.
  if (live && N === REF.e2e_xy.rows) {
    const cell = (label) => page.evaluate((l) => [...document.querySelectorAll(".pane-results tr")]
      .find((tr) => tr.querySelector("th")?.textContent?.trim().startsWith(l))
      ?.querySelector("td")?.textContent?.trim() ?? "", label);
    if (type === "xy") {
      const r = REF.e2e_xy;
      const runs = await cell("Runs test");
      expect("xy: runs test, exact P summed in floating point (reference 249903 runs, P = 0.3926)",
        runs.startsWith(`${r.n_runs} runs, P = ${sig(r.p)}`), runs);
      const slope = await cell("Slope");
      expect(`xy: slope ${sig(r.slope)} (statsmodels OLS ${r.slope})`, slope === sig(r.slope), slope);
      const n = await cell("Number of points");
      expect("xy: n = 500000", n === String(r.rows), n);
    } else {
      const r = REF.e2e_column;
      const t = await cell("t, df");
      expect(`column: t = ${sig(r.t)}, df = ${sig(r.df)} (scipy ttest_ind)`,
        t.startsWith(`t=${sig(r.t)}, df=${sig(r.df)}`), t);
      const d = await cell("Difference between means");
      expect(`column: difference ${sig(r.difference)} ± ${sig(r.se_difference)}`,
        d === `${sig(r.difference)} ± ${sig(r.se_difference)}`, d);
      // the residual plots are withheld above 50,000 values, with the limit named
      await page.getByRole("button", { name: /Residuals: QQ plot/ }).click();
      const why = await page.locator(".residuals-card .hint-block").first().textContent();
      expect("column: the residual plots say why they are not drawn (limit and count)",
        /up to 50,000 values; these residuals number 1,000,000/.test(why ?? ""), why);
    }
  }
  const range = errors.filter((e) => /RangeError|call stack/i.test(e));
  expect(`${type}: no RangeError (call stack) anywhere on the way`, range.length === 0, range.join(" | "));
  await browser.close();
}

console.log(errors.length ? errors.join("\n") : "no page errors");
if (fail.length || errors.length) {
  console.log(`\n${fail.length} check(s) failed${errors.length ? `, ${errors.length} page error(s)` : ""}`);
  process.exit(1);
}
console.log("\nall large-data checks passed");
