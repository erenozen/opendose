// Simple view: the data, the answer and the graph, with every other
// control one step away behind a labelled fold or a menu's last item.
// It hides controls, never a warning: checks, notes, exclusions and errors
// show in both views, and no number changes. A choice of this browser
// (localStorage), never saved in a project.
import { useSyncExternalStore } from "react";
import type { TableType } from "../project/types.ts";

export type ViewMode = "simple" | "full";

const KEY = "opendose-view";
/** What a browser that never chose gets. */
export const DEFAULT_VIEW: ViewMode = "simple";

function read(): ViewMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "simple" || v === "full" ? v : DEFAULT_VIEW;
  } catch { return DEFAULT_VIEW; }
}

let mode: ViewMode | null = null;
const listeners = new Set<() => void>();

export function viewMode(): ViewMode {
  mode ??= read();
  return mode;
}

export function setViewMode(next: ViewMode): void {
  mode = next;
  try { localStorage.setItem(KEY, next); } catch { /* this visit only */ }
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export function useSimpleView(): boolean {
  return useSyncExternalStore(subscribe, viewMode) === "simple";
}

/** The File menu of the simple view; every other command is in the
 *  palette, which its last item opens. */
export const SIMPLE_FILE: ReadonlySet<string> = new Set([
  "new-project", "open", "example", "save", "assay", "new-table", "share-link", "report", "xlsx", "print",
]);

/** The analyses most tables of a type need; the rest follow "All analyses". */
const COMMON: Partial<Record<TableType, readonly string[]>> = {
  xy: ["nonlin", "linear_regression", "compare_fits"],
  column: ["column", "estimation"],
  grouped: ["grouped_two_way", "grouped_multiple_t"],
  contingency: ["contingency", "mcnemar"],
  survival: ["survival", "cox"],
  multivariable: ["mv_descriptive", "mv_correlation", "mv_regression", "mv_logistic"],
};

/** Splits a table type's analyses into the common ones and the rest. With
 *  no list for the type (or nothing left over), all of them are common. */
export function commonFirst<A extends { id: string }>(type: TableType, all: readonly A[]): { common: A[]; more: A[] } {
  const ids = COMMON[type];
  const common = ids ? all.filter((a) => ids.includes(a.id)) : [];
  if (!common.length) return { common: [...all], more: [] };
  return { common, more: all.filter((a) => !ids!.includes(a.id)) };
}
