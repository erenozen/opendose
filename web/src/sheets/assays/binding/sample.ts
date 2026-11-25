// Example saturation binding (synthetic, numpy seed 11): Bmax 2000, Kd
// 1.5 nM, nonspecific 40 per nM, triplicates. The engine gives Bmax 1988,
// Kd 1.462 nM (R nls agrees to 1e-6).
import { normalizeTable } from "../../../project/table.ts";

const L = [0.1, 0.25, 0.5, 1.0, 2.0, 4.0, 8.0, 16.0];
const TOTAL: number[][] = [[130.4, 183.4, 178.0], [275.3, 283.8, 274.6], [542.8, 517.8, 549.9], [766.1, 902.7, 836.1], [1250.1, 1217.4, 1207.7], [1633.1, 1647.5, 1606.4], [1998.1, 2031.6, 1969.4], [2408.0, 2484.4, 2441.7]];
const NSB: number[][] = [[-24.8, -8.2, -3.0], [-7.9, -12.4, 10.5], [33.5, 16.5, 8.8], [45.8, 50.8, 35.5], [88.2, 95.6, 76.9], [147.8, 165.2, 163.7], [336.5, 300.7, 310.1], [627.4, 614.0, 641.9]];

export function bindingSample() {
  return normalizeTable({
    type: "xy", xTitle: "[Radioligand] (nM)", yTitle: "Binding (cpm)",
    x: L.map(String),
    datasets: [{ name: "Total", rows: TOTAL.map((r) => r.map(String)) },
      { name: "Nonspecific", rows: NSB.map((r) => r.map(String)) }],
  });
}
