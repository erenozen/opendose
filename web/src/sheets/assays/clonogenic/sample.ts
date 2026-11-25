// Example clonogenic assay (synthetic, Poisson counts, numpy seed 5): a
// control line and the same line with a radiosensitizer, 0-8 Gy, three
// flasks per dose. The engine gives alpha 0.172 / Gy and beta 0.0325 /
// Gy² for the control, a dose enhancement ratio of 1.43 at SF 0.1
// (checked against R lm(-log(SF) ~ 0 + D + I(D^2))).
import { longTable } from "../kit/columns.ts";

const SEEDED: Record<number, number> = { 0: 200, 2: 400, 4: 1000, 6: 4000, 8: 10000 };
const COUNTS: [string, number[][]][] = [
  ["Control", [[131, 120, 96], [139, 148, 140], [186, 163, 174], [248, 267, 254], [166, 195, 186]]],
  ["+ Drug", [[100, 90, 110], [74, 83, 77], [73, 65, 52], [55, 56, 59], [27, 26, 19]]],
];

export function clonoSample() {
  const rows: string[][] = [];
  for (const [name, byDose] of COUNTS) {
    [0, 2, 4, 6, 8].forEach((d, k) => byDose[k].forEach((n) => rows.push([name, String(d), String(SEEDED[d]), String(n)])));
  }
  return longTable([
    { name: "Condition", varType: "categorical", values: rows.map((r) => r[0]) },
    { name: "Dose (Gy)", varType: "continuous", values: rows.map((r) => r[1]) },
    { name: "Cells seeded", varType: "continuous", values: rows.map((r) => r[2]) },
    { name: "Colonies", varType: "continuous", values: rows.map((r) => r[3]) },
  ]);
}
