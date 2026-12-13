// Where a curve fit's or a linear regression's points and curve sit on X
// (P-133): data sets of several XY tables share a graph only when their X
// is the same quantity on the same scale. The engine draws a log(X) model
// at log10 of X as entered, in the table's own unit, so a fit on µM and a
// fit on nM, or a log model and a linear one, are refused, not rescaled.
import type { SpaceAnswer } from "../../graph/dataSets.ts";
import { modelMeta, USER_MODEL_ID } from "../../lib/modelLibrary.ts";
import { defaultTimeUnit } from "../../project/xformat.ts";
import type { DataTableModel } from "../../project/types.ts";
import type { OptionsState } from "../../types.ts";
import { concentrationUnit } from "./rangeReport.ts";

/** X as the table holds it, or why it cannot share an axis. */
function baseX(table: DataTableModel): { key: string; label: string } | { refused: string } {
  if (table.xFormat === "dates") {
    return { refused: "Its X holds dates, counted from each table's first date, so two tables' dates cannot share an axis." };
  }
  if (table.xFormat === "elapsed") {
    const unit = table.xTimeUnit ?? defaultTimeUnit(table.xFormat);
    return { key: `elapsed|${unit}`, label: `elapsed time in ${unit}` };
  }
  const unit = concentrationUnit(table);
  return { key: `x|${unit}`, label: unit ? `X in ${unit}` : "X without a unit" };
}

/** A result with nothing to draw (null while it is computed: no answer
 *  about the result then). */
function resultRefusal(result: unknown): { refused: string } | null {
  const r = result as { error?: unknown } | null;
  if (r && typeof r === "object" && r.error) {
    return { refused: "Its analysis reports an error, so there is nothing to draw." };
  }
  return null;
}

export function fitSpace(table: DataTableModel, options: OptionsState | null,
  result: unknown): SpaceAnswer {
  const bad = resultRefusal(result);
  if (bad) return bad;
  // run.ts chooseModelOf (not imported: it brings the engine requests)
  if ((result as { choose_model?: unknown } | null)?.choose_model) {
    return { refused: "Its curve fit waits for a model: choose one on its results first." };
  }
  const x = baseX(table);
  if ("refused" in x) return x;
  const user = options?.model === USER_MODEL_ID;
  const logX = user ? !!options?.userEquation?.xIsLog : modelMeta(options?.model).needsLogX;
  if (!logX) return x;
  if (options?.xIsLog) return { key: `entered-log|${x.key}`, label: "X entered as logarithms" };
  return { key: `log|${x.key}`, label: `the logarithm of ${x.label}` };
}

export function linregSpace(table: DataTableModel, _options: unknown, result: unknown): SpaceAnswer {
  return resultRefusal(result) ?? baseX(table);
}
