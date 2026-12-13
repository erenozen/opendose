// An XY point's hover names its error bar and n (sheets/xy/pointHover.ts),
// as a column bar's does (P-57). Reference: Python's statistics.stdev and
// scipy.stats.t.ppf(0.975, 2) on the replicates 51.2, 48.7, 50.9 (mean
// 50.2667, SD 1.36504, SEM 0.788106, 95% CI 46.8757 to 53.6576).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointFacts } from "../pointHover.ts";

const mean = 50.266666666666666;
const bar = (lo: number | null, hi: number | null, n = 3) => ({ mean, lo, hi, n });

test("the error bar as drawn, then n", () => {
  assert.equal(pointFacts(bar(mean - 1.3650396819628836, mean + 1.3650396819628836), "sd"), "SD 1.365, n = 3");
  assert.equal(pointFacts(bar(mean - 0.7881060278357921, mean + 0.7881060278357921), "sem"), "SEM 0.7881, n = 3");
  assert.equal(pointFacts(bar(46.87572011466699, 53.65761321866634), "ci95"), "95% CI 46.88 to 53.66, n = 3");
  assert.equal(pointFacts(bar(48.7, 51.2), "range"), "range 48.70 to 51.20, n = 3");
});

test("no error bar: one value, error bars off, or no mean", () => {
  assert.equal(pointFacts(bar(null, null, 1), "sd"), "n = 1");
  assert.equal(pointFacts(bar(48.7, 51.2), "none"), "n = 3");
  assert.equal(pointFacts({ mean: null, lo: null, hi: null, n: 0 }, "sem"), "n = 0");
});
