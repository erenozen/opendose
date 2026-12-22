import { test } from "node:test";
import assert from "node:assert/strict";
import { columnChars } from "../compactColumns.ts";
import { longTable } from "../../assays/kit/columns.ts";

test("a column is as wide as its name or its longest value, within limits", () => {
  const t = longTable([
    { name: "Type", varType: "categorical", values: ["Standard", "Blank"] },
    { name: "Signal 1", varType: "continuous", values: ["2.008", "0.1"] },
    { name: "A", varType: "continuous", values: ["1", "2"] },
    { name: "Note", varType: "categorical", values: ["a note longer than any column should be"] },
  ]);
  assert.deepEqual(columnChars(t), { title: 3, columns: [8.2, 7, 5, 18] });
});
