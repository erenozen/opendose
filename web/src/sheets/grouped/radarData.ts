// Radar (spider) chart of a grouped table: one spoke per row, one closed
// polygon per data set through its mean on each spoke. Pure: plotted by
// radar.tsx.
import { withExclusionsBlanked } from "../../project/table.ts";
import type { DataTableModel } from "../../project/types.ts";
import { cellStats } from "./stats.ts";

export const G_RADAR = "grouped_radar";

export function radarData(table: DataTableModel): { spokes: string[]; series: { name: string; r: (number | null)[] }[] } {
  const t = withExclusionsBlanked(table);
  const cells = cellStats(t);
  const rows = t.rowTitles.map((_, r) => r).filter((r) => cells[r]?.some((c) => c !== null));
  return {
    spokes: rows.map((r) => t.rowTitles[r]?.trim() || `Row ${r + 1}`),
    series: t.datasets.map((d, k) => ({
      name: d.name?.trim() || `Data set ${k + 1}`,
      r: rows.map((r) => cells[r]?.[k]?.mean ?? null),
    })),
  };
}
