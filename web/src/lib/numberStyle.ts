// How numbers are written on screen and in figures (P-80): the decimal
// mark and the thousands style chosen in Preferences › Reporting. Every
// results formatter keeps writing "1.234" (ruling 10: the digits and the
// e2e pins never change); this module changes only the separators, at
// the last step, in text that is shown. "." with no grouping is the
// default and is never rewritten. Pure, unit-tested.
//
// Rules and their sources:
// - Decimal mark: a point or a comma on the line (SI Brochure, 9th ed.,
//   2019, sec. 5.4.4; ISO 80000-1:2009, 7.3.2).
// - Thousands: digits in groups of three separated by a thin space, never
//   by a point or a comma (SI Brochure sec. 5.4.4), or by the mark the
//   decimal does not use (12,345.6 / 12.345,6) as many journals and
//   spreadsheets write it. Only numbers of five or more integer digits
//   are grouped: a four-digit number, a year among them, keeps its digits
//   together (SI Brochure sec. 5.4.4: "it is customary not to use a
//   space to isolate a single digit"). Decimal places are never grouped.
// - With a decimal comma, a list of numbers that holds a decimal is
//   separated by semicolons ("0,8; 1,2"), so "0,8, 1,2" cannot be read as
//   four numbers.

export type DecimalMark = "." | ",";
export type ThousandsStyle = "none" | "space" | "mark";

export interface NumberStyle {
  decimal: DecimalMark;
  thousands: ThousandsStyle;
}

export const DEFAULT_NUMBER_STYLE: NumberStyle = { decimal: ".", thousands: "none" };

/** U+202F narrow no-break space: the SI thin space that never breaks. */
export const THIN_SPACE = " ";

export function isDefaultStyle(s: NumberStyle): boolean {
  return s.decimal === "." && s.thousands === "none";
}

/** The character between groups of three digits ("" when none). */
export function groupMark(s: NumberStyle): string {
  if (s.thousands === "space") return THIN_SPACE;
  if (s.thousands === "mark") return s.decimal === "," ? "." : ",";
  return "";
}

/** The style a project's reporting preferences ask for. */
export function numberStyleOf(r: { decimal?: unknown; thousands?: unknown } | null | undefined): NumberStyle {
  return {
    decimal: r?.decimal === "," ? "," : ".",
    thousands: r?.thousands === "space" || r?.thousands === "mark" ? r.thousands : "none",
  };
}

const LETTER = /[\p{L}_]/u;
const DIGIT = /\d/;
// One number as the formatters write it: integer digits (maybe grouped
// by toLocaleString("en-US") as 5,000), a fraction, an exponent; or a
// fraction alone (APA's ".032").
const NUMBER = /(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?:[eE][-+−]?\d+)?|\.\d+(?:[eE][-+−]?\d+)?/g;
// A list of numbers joined by ", " (a CI as a pair, the X of ROUT outliers).
const ITEM = String.raw`[-−+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+−]?\d+)?%?`;
const LIST = new RegExp(String.raw`(?<![\p{L}\d.])` + `${ITEM}(?:, ${ITEM})+`, "gu");

function group(int: string, mark: string): string {
  if (!mark || int.length < 5) return int;
  let out = "";
  for (let i = 0; i < int.length; i++) {
    if (i > 0 && (int.length - i) % 3 === 0) out += mark;
    out += int[i];
  }
  return out;
}

/** The ", " positions of `text` that separate numbers of a list holding
 *  a decimal: they become "; " under a decimal comma. */
function listCommas(text: string): Set<number> {
  const at = new Set<number>();
  for (const m of text.matchAll(LIST)) {
    const i = m.index ?? 0;
    const items = m[0].split(", ");
    if (!items.some((s) => s.includes("."))) continue;
    let k = i;
    for (let j = 0; j < items.length - 1; j++) {
      k += items[j].length;
      at.add(k);
      k += 2;
    }
  }
  return at;
}

/** `text` with every number's separators in `style`; the digits, the
 *  signs, the exponents and every other character are left as they are.
 *  Numbers inside words ("IC50", "pH7.4") and dotted sequences such as
 *  version numbers ("3.12.7") are not numbers here and keep their text. */
export function localizeText(text: string, style: NumberStyle): string {
  if (isDefaultStyle(style) || !/\d/.test(text)) return text;
  const mark = groupMark(style);
  const commas = style.decimal === "," ? listCommas(text) : new Set<number>();
  let out = "";
  let at = 0;
  const copyTo = (end: number) => {
    for (let i = at; i < end; i++) out += commas.has(i) ? ";" : text[i];
    at = end;
  };
  for (const m of text.matchAll(NUMBER)) {
    const i = m.index ?? 0;
    const end = i + m[0].length;
    const prev = text[i - 1] ?? "";
    const next = text[end] ?? "";
    const dotted = (prev === "." && DIGIT.test(text[i - 2] ?? ""))
      || (next === "." && DIGIT.test(text[end + 1] ?? ""));
    if (LETTER.test(prev) || DIGIT.test(prev) || dotted) continue;
    const parts = /^([\d,]*)(\.\d+)?(.*)$/.exec(m[0]);
    if (!parts) continue;
    const int = parts[1].replace(/,/g, "");
    const frac = parts[2] ? style.decimal + parts[2].slice(1) : "";
    // a code such as "12345ab" is not a quantity: its digits stay together
    const grouped = LETTER.test(next) ? int : group(int, mark);
    copyTo(i);
    out += grouped + frac + parts[3];
    at = end;
  }
  copyTo(text.length);
  return out;
}

/** One cell's text back to a plain decimal number ("12 345,6" ->
 *  "12345.6") when the whole cell is a number written in `style`;
 *  anything else is returned as it is. For exports that store numbers
 *  as numbers (the .xlsx workbook). */
export function delocalizeNumber(cell: string, style: NumberStyle): string {
  if (isDefaultStyle(style)) return cell;
  const d = style.decimal === "," ? "," : "\\.";
  const g = groupMark(style).replace(".", "\\.");
  const int = g ? String.raw`(?:\d{1,3}(?:${g}\d{3})+|\d+)` : String.raw`\d+`;
  const re = new RegExp(String.raw`^([-−+]?)(${int})(?:${d}(\d+))?([eE][-+−]?\d+)?$`);
  const m = re.exec(cell.trim());
  if (!m) return cell;
  const digits = g ? m[2].split(groupMark(style)).join("") : m[2];
  if (g && m[2].includes(groupMark(style)) && digits.length < 5) return cell;
  return `${m[1]}${digits}${m[3] !== undefined ? `.${m[3]}` : ""}${m[4] ?? ""}`;
}

/** Plotly's `separators` layout attribute: the decimal mark, then the
 *  thousands mark (a thin space when none is chosen, for the tick
 *  formats that group). */
export function plotlySeparators(style: NumberStyle): string {
  return style.decimal + (groupMark(style) || THIN_SPACE);
}

// ---- the open project's style, for code outside React's tree (the
// figure renderers read it when they draw). ProjectContext sets it while
// rendering, as it sets the results digits, and notifies after commit.
let current: NumberStyle = DEFAULT_NUMBER_STYLE;
const listeners = new Set<() => void>();

/** Sets the style; true when it changed. */
export function setNumberStyle(s: NumberStyle): boolean {
  if (s.decimal === current.decimal && s.thousands === current.thousands) return false;
  current = isDefaultStyle(s) ? DEFAULT_NUMBER_STYLE : { decimal: s.decimal, thousands: s.thousands };
  return true;
}

export function getNumberStyle(): NumberStyle {
  return current;
}

export function subscribeNumberStyle(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function notifyNumberStyle(): void {
  for (const fn of [...listeners]) fn();
}
