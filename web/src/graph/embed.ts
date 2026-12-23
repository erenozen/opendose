// A small table drawn on a graph (Format graph > Embedded table): the
// data table or the analysis results. The cells are worked out here from
// the table / result (graph hosts call embedCells) and drawn by apply.ts
// (drawEmbedded). Pure.
import { parseCell } from "../project/table.ts";
import type { DataTableModel } from "../project/types.ts";
import { formatSig } from "../types.ts";

export type EmbedSource = "data" | "results";
export type EmbedCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface EmbedFormat {
  source: EmbedSource;
  corner?: EmbedCorner;
  maxRows?: number;
}

/** The embedded table as drawn: its cells filled in by the graph host
 *  (withEmbedCells). Never saved: hosts strip them (withoutEmbedCells). */
export type DrawnEmbed = EmbedFormat & { cells?: string[][] };

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Rows of cells (the first row is the header). */
export function embedCells(e: EmbedFormat, table: DataTableModel, result: unknown): string[][] {
  const max = Math.min(50, Math.max(1, e.maxRows ?? 10));
  if (e.source === "data") {
    const hasX = table.type === "xy";
    const head = [hasX ? (table.xTitle || "X") : "", ...table.datasets.map((d, i) => d.name || `Data set ${i + 1}`)];
    const rows: string[][] = [];
    for (let r = 0; r < table.x.length && rows.length < max; r++) {
      const cells = table.datasets.map((d) => {
        const vals = (d.rows[r] ?? []).map(parseCell).filter((v): v is number => v !== null);
        if (!vals.length) return "";
        if (vals.length === 1) return (d.rows[r] ?? []).find((c) => parseCell(c) !== null)?.trim() ?? "";
        return formatSig(vals.reduce((a, b) => a + b, 0) / vals.length, 4);
      });
      if (cells.every((c) => !c)) continue;
      rows.push([hasX ? table.x[r] : (table.rowTitles[r] ?? ""), ...cells]);
    }
    return rows.length ? [head, ...rows] : [];
  }
  const r = result as Any;
  if (!r || typeof r !== "object" || r.error) return [];
  if (Array.isArray(r.datasets) && r.datasets.some((d: Any) => d?.fit)) {
    const fits = r.datasets.filter((d: Any) => d?.fit);
    const order: string[] = fits[0].fit.param_order ?? Object.keys(fits[0].fit.params ?? {});
    const head = ["", ...fits.map((d: Any) => String(d.name ?? ""))];
    const rows = order.slice(0, max).map((k) => [k, ...fits.map((d: Any) =>
      (d.fit.params?.[k]?.value != null ? formatSig(d.fit.params[k].value, 4) : ""))]);
    if (fits.some((d: Any) => d.fit.goodness?.r_squared != null) && rows.length < max) {
      rows.push(["R²", ...fits.map((d: Any) => (d.fit.goodness?.r_squared != null ? formatSig(d.fit.goodness.r_squared, 4) : ""))]);
    }
    return [head, ...rows];
  }
  if (Array.isArray(r.group_summaries)) {
    return [["", "Mean", "SD", "n"], ...r.group_summaries.slice(0, max).map((g: Any) => [String(g.name),
      g.mean != null ? formatSig(g.mean, 4) : "", g.sd != null ? formatSig(g.sd, 3) : "", g.n != null ? String(g.n) : ""])];
  }
  return [];
}

/** The format with its embedded table's cells filled in (unchanged when
 *  there is none). */
export function withEmbedCells<F extends { embed?: EmbedFormat }>(f: F, table: DataTableModel | null,
  result: unknown): F {
  if (!f.embed || !table) return f;
  const embed: DrawnEmbed = { ...f.embed, cells: embedCells(f.embed, table, result) };
  return { ...f, embed };
}

/** The format as saved: an embedded table's cells left out. */
export function withoutEmbedCells<F extends { embed?: EmbedFormat }>(f: F): F {
  if (!f.embed || !("cells" in f.embed)) return f;
  const { cells: _cells, ...embed } = f.embed as DrawnEmbed;
  void _cells;
  return { ...f, embed };
}
