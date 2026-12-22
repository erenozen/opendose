import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { commonFirst, SIMPLE_FILE } from "../simpleView.ts";

const all = (...ids: string[]) => ids.map((id) => ({ id }));

test("the simple view offers the common analyses first and loses none", () => {
  const list = all("nonlin", "linear_regression", "compare_fits", "deming", "smooth_xy");
  const { common, more } = commonFirst("xy", list);
  assert.deepEqual(common.map((a) => a.id), ["nonlin", "linear_regression", "compare_fits"]);
  assert.deepEqual(more.map((a) => a.id), ["deming", "smooth_xy"]);
});

test("a table type without a list shows every analysis", () => {
  const list = all("nested_anova", "nested_ttest");
  assert.deepEqual(commonFirst("nested", list), { common: list, more: [] });
});

test("every command of the simple File menu is in the registry", () => {
  const registry = readFileSync(new URL("../commandRegistry.ts", import.meta.url), "utf8");
  for (const id of SIMPLE_FILE) assert.ok(registry.includes(`id: "${id}"`), id);
});

test("every common analysis id is one a sheet module defines", () => {
  const view = readFileSync(new URL("../simpleView.ts", import.meta.url), "utf8");
  const block = view.slice(view.indexOf("const COMMON"), view.indexOf("};", view.indexOf("const COMMON")));
  const ids = [...block.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 10);
  const src = new URL("../../", import.meta.url);
  const defined = ["sheets/", "project/", "report/"].map((d) => new URL(d, src)).flatMap((dir) =>
    (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
      .map((f) => readFileSync(new URL(f, dir), "utf8"))).join("\n");
  for (const id of ids) assert.match(defined, new RegExp(`(const [A-Z_]+ =|\\bid:) "${id}"`), id);
});
