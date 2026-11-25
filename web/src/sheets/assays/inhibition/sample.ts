// Example enzyme inhibition (synthetic: competitive inhibition, Vmax 100,
// Km 8 µM, Ki 6 µM, 3% noise, numpy seed 3). The engine prefers the
// competitive model (Akaike weight 0.71), Ki 6.18 µM (95% CI 5.62 to
// 6.75), as R nls gives.
import { normalizeTable } from "../../../project/table.ts";

const S = [1, 2, 5, 10, 20, 50];
const RATES: [string, number[]][] = [["0 µM", [11.7914, 18.4666, 38.944, 54.6093, 70.4586, 85.6493]], ["5 µM", [5.9962, 11.9165, 24.7638, 44.582, 58.0831, 76.5016]], ["10 µM", [4.4398, 8.3996, 18.3863, 31.5407, 49.0867, 69.5918]], ["20 µM", [2.8843, 5.4219, 12.6142, 23.4263, 37.1837, 58.16]]];

export function inhibitionSample() {
  return normalizeTable({
    type: "xy", xTitle: "[Substrate] (µM)", yTitle: "Rate",
    x: S.map(String),
    datasets: RATES.map(([name, v]) => ({ name, rows: v.map((y) => [String(y)]) })),
  });
}
