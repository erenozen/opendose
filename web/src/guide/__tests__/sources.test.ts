// The explanations cite papers and free handbooks, not the guides of paid
// statistics programs, and each source once.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SRC, type Source } from "../sources.ts";
import { EXPLAINERS } from "../explainers.ts";
import { DEFAULT_DESIGN, recommend, type Design } from "../recommend.ts";
import { meaningOf, MEANING_SOURCES } from "../../report/meaning.ts";
import { TOST_SOURCES } from "../../report/equivalence.ts";
import { POST_HOC_SOURCES } from "../../power/pilot.ts";
import { EXCLUSION_SOURCES } from "../../project/exclusions.ts";
import { MIXED_SRC } from "../../sheets/common/mixedModel.ts";
import { LOG_SOURCES, RM_POSTHOC_SOURCES } from "../../sheets/column/logScaleSources.ts";
import { COMPARE_LINES_SOURCES } from "../../sheets/xy/compareLines.ts";
import { COMPARE_PARAMETER_SOURCE } from "../../sheets/xy/compareParameter.ts";

const PAID = /graphpad|prism|\bSAS\b|\bSPSS\b|\bStata\b|\bJMP\b|minitab|medcalc|sigmaplot/i;

test("no source is the guide of a paid statistics program", () => {
  const all: Source[] = [SRC, MEANING_SOURCES, MIXED_SRC].flatMap((o) => Object.values(o) as Source[])
    .concat(TOST_SOURCES, POST_HOC_SOURCES, EXCLUSION_SOURCES, LOG_SOURCES, RM_POSTHOC_SOURCES,
      COMPARE_LINES_SOURCES, COMPARE_PARAMETER_SOURCE);
  assert.ok(all.length > 100);
  for (const s of all) assert.doesNotMatch(`${s.label} ${s.url}`, PAID);
});

test("every explanation cites a source, and none twice", () => {
  for (const e of EXPLAINERS) {
    const urls = e.sources.map((s) => s.url);
    assert.ok(urls.length > 0, e.id);
    assert.equal(new Set(urls).size, urls.length, e.id);
  }
});

const clean = (sources: Source[], where: string) => {
  const urls = sources.map((s) => s.url || s.label);
  assert.equal(new Set(urls).size, urls.length, `${where}: ${urls.join(" ")}`);
  for (const s of sources) assert.doesNotMatch(`${s.label} ${s.url}`, PAID, where);
};

test("the test chooser, for every combination of answers", () => {
  const bool = [false, true];
  const axes: { [K in keyof Design]?: Design[K][] } = {
    outcome: ["continuous", "counts", "survival", "curve", "scores"],
    groups: ["one", "two", "three_plus"], factors: ["one", "two", "three"], repeated: ["none", "one", "both"],
    replicates: ["independent", "technical", "cells"], curveGoal: ["ic50", "standard", "compare", "other"],
    distribution: ["unsure", "normal", "lognormal", "not_normal"],
    paired: bool, ratioEffect: bool, normalised: bool, ordered: bool, blocked: bool, baseline: bool,
  };
  let designs: Design[] = [DEFAULT_DESIGN];
  for (const [k, values] of Object.entries(axes)) {
    designs = designs.flatMap((d) => (values as unknown[]).map((v) => ({ ...d, [k]: v })));
  }
  const rules = new Set<string>();
  for (const d of designs) {
    const r = recommend(d);
    rules.add(r.rule);
    clean(r.sources, r.rule);
  }
  assert.ok(rules.size > 20, `${rules.size} rules reached`);
});

test("what this means, for every saved result", () => {
  let n = 0;
  for (const f of ["fixtures", "meaning-fixtures", "stats-fixtures", "kinds-fixtures"]) {
    const all = JSON.parse(readFileSync(new URL(`../../report/__tests__/${f}.json`, import.meta.url), "utf8"));
    for (const [k, v] of Object.entries(all) as [string, Record<string, unknown>][]) {
      const m = v.result ? meaningOf({ result: v.result as Record<string, unknown>, options: v.options, table: null }) : null;
      if (m) { clean(m.sources, `${f} ${k}`); n++; }
    }
  }
  assert.ok(n > 40, `${n} meanings`);
});
