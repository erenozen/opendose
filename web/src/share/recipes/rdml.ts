// RDML qPCR runs (P-117): the Real-time PCR Data Markup Language of the
// RDML consortium (rdml.org; Lefever et al. 2009, Nucleic Acids Res
// 37:2065; schema RDML_v1_3_REC.xsd), written by CFX Maestro,
// LightCycler, QuantStudio Design & Analysis, Rotor-Gene and qbase+.
// A .rdml (or .rdm) file is a zip holding rdml_data.xml; a bare .xml is
// read too, as the format notes ask.
//
// Versions 1.1, 1.2 and 1.3 are read; anything else is refused with the
// version named, and so is a file missing what the schema requires
// (experiment, run and react ids, a run's pcrFormat, a react's sample, a
// data element's target, ids that point at declared samples and targets).
//
// What becomes a row of the qPCR table, one per data element (a well
// and a target; a multiplex well gives one row per target):
// - Cq as written; -1 ("not available" in the schema) reads as
//   "Undetermined"; a data element without a Cq stays blank.
// - A data element with <excl> (any text but "false") is left out: the
//   schema says it "should not be evaluated". The count and the reasons
//   are reported.
// - Sample type per target (1.3 allows one per target): unkn and std
//   are read (a std sample without a quantity is left out); ntc and nrt are read with the group "NTC" / "No RT", so the
//   qPCR module checks them as controls; nac, ntp, pos and opt wells are
//   not quantified and are left out, with a count per type.
// - Group: a sample annotation (1.2+) named Group, Condition, Treatment
//   or Biological set; otherwise blank (the importer may take it from
//   the sample name).
// - Quantity: a std sample's quantity for that target, else its quantity
//   for all targets; a dilution (unit "dil", 10 = 1:10) is read as its
//   inverse, so larger means more template, as for copies or ng.
// - Well: from the react id and the run's pcrFormat (rows first,
//   left to right, as the schema numbers them): A1 … for plates, the
//   position number for rotors and free formats. With several runs the
//   run is named after the well, "A1 (Plate 2)".
// Amplification and melting curves are not read: the Cq is what the
// qPCR module uses. Pure apart from DOMParser (domXml), which the
// caller may replace.
import { unzipSync } from "fflate";
import { RDML_FILE } from "./dropKind.ts";

export { RDML_ACCEPT, RDML_FILE } from "./dropKind.ts";

/** The part of a DOM element the reader uses. */
export interface XmlEl {
  localName: string;
  getAttribute(name: string): string | null;
  readonly children: ArrayLike<XmlEl>;
  textContent: string | null;
}

export type XmlParse = (text: string) => XmlEl;

const VERSIONS = ["1.1", "1.2", "1.3"];
const KEPT_TYPES = new Set(["unkn", "std", "ntc", "nrt"]);
const SAMPLE_TYPES = new Set(["unkn", "ntc", "nac", "std", "ntp", "nrt", "pos", "opt"]);
const TYPE_NAMES: Record<string, string> = {
  nac: "no amplification control", ntp: "no target present", pos: "positive control",
  opt: "optical calibrator", std: "standard (no quantity given)",
};
const GROUP_PROPS = /^(group|condition|treatment|biological[ _]?group|bio[ _]?group|biological[ _]?set([ _]?name)?|sample[ _]?group)$/i;
const MAX_XML_BYTES = 512 * 1024 * 1024;

/** One data element of one react. */
export interface RdmlReaction {
  run: string;
  well: string;
  sample: string;
  /** The sample's type for this target. */
  sampleType: string;
  target: string;
  /** Cq as written ("" when absent). */
  cq: string;
  /** The sample's quantity for this target, or null. */
  quantity: { value: number; unit: string } | null;
  /** From a sample annotation ("" when none). */
  group: string;
  /** The <excl> reason ("" when the reaction counts). */
  excluded: string;
}

export interface RdmlFile {
  version: string;
  /** Run labels, in file order (the experiment is added when two runs
   *  share an id). */
  runs: string[];
  reactions: RdmlReaction[];
  /** Reacts with partitions (digital PCR) and no Cq data. */
  digital: number;
}

/** Thrown with a sentence for the user (what is wrong, what to do). */
export class RdmlError extends Error {}

const kids = (el: XmlEl, name: string): XmlEl[] =>
  Array.from(el.children).filter((c) => c.localName === name);
const kid = (el: XmlEl, name: string): XmlEl | undefined => kids(el, name)[0];
const text = (el: XmlEl | undefined): string => (el?.textContent ?? "").trim();
const idOf = (el: XmlEl | undefined): string => (el?.getAttribute("id") ?? "").trim();

/** The parser of the browser. */
export const domXml: XmlParse = (s) => {
  const doc = new DOMParser().parseFromString(s, "application/xml");
  if (doc.documentElement.localName === "parsererror" || doc.getElementsByTagName("parsererror").length) {
    throw new RdmlError("its XML is not well formed (the file may be damaged)");
  }
  return doc.documentElement as unknown as XmlEl;
};

/** Whether these bytes start a zip archive. */
const isZip = (b: Uint8Array) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;

/** The XML text of an RDML file: rdml_data.xml of the archive, or the
 *  bytes themselves when they are XML. */
export function rdmlXml(bytes: Uint8Array): string {
  if (!isZip(bytes)) return new TextDecoder("utf-8").decode(bytes);
  let found: Uint8Array | undefined;
  let tooBig = false;
  try {
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (!/(^|\/)rdml_data\.xml$/i.test(f.name)) return false;
        if (f.originalSize > MAX_XML_BYTES) { tooBig = true; return false; }
        return true;
      },
    });
    found = Object.values(files)[0];
  } catch {
    throw new RdmlError("the archive could not be unpacked (the file may be damaged)");
  }
  if (tooBig) throw new RdmlError("its rdml_data.xml is larger than 512 MB");
  if (!found) throw new RdmlError("the archive holds no rdml_data.xml, so it is not an RDML file");
  return new TextDecoder("utf-8").decode(found);
}

/** Well label of react `id` in a run of `rows` x `cols` (schema
 *  pcrFormatType: positions numbered rows first, left to right). */
export function wellLabel(id: number, rows: number, cols: number): string {
  if (rows <= 1 || cols <= 1) return String(id);
  const r = Math.floor((id - 1) / cols);
  const c = ((id - 1) % cols) + 1;
  let letters = "";
  for (let n = r + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${letters}${c}`;
}

/** Read an RDML file. Throws RdmlError for anything not understood. */
export function readRdml(bytes: Uint8Array, parse: XmlParse = domXml): RdmlFile {
  const xml = rdmlXml(bytes);
  let root: XmlEl;
  try {
    root = parse(xml);
  } catch (e) {
    throw e instanceof RdmlError ? e : new RdmlError("its XML is not well formed (the file may be damaged)");
  }
  if (root.localName !== "rdml") throw new RdmlError("it is XML but not RDML (no rdml root element)");
  const version = (root.getAttribute("version") ?? "").trim();
  if (!VERSIONS.includes(version)) {
    throw new RdmlError(`it is RDML ${version || "of no stated version"}, and OpenDose reads RDML 1.1, 1.2 `
      + "and 1.3. RDML-Tools (rdml.org) converts it to 1.3");
  }

  const samples = new Map<string, XmlEl>();
  for (const s of kids(root, "sample")) {
    const id = idOf(s);
    if (!id) throw new RdmlError("a sample has no id");
    samples.set(id, s);
  }
  const targets = new Set(kids(root, "target").map((t) => idOf(t)).filter(Boolean));

  const typeOf = (sample: XmlEl, target: string): string => {
    const types = kids(sample, "type");
    const own = types.find((t) => (t.getAttribute("targetId") ?? "") === target)
      ?? types.find((t) => !t.getAttribute("targetId"));
    const t = text(own) || "unkn";
    if (!SAMPLE_TYPES.has(t)) throw new RdmlError(`sample “${idOf(sample)}” has the unknown type “${t}”`);
    return t;
  };
  const quantityOf = (sample: XmlEl, target: string): RdmlReaction["quantity"] => {
    const qs = kids(sample, "quantity");
    const q = qs.find((x) => (x.getAttribute("targetId") ?? "") === target)
      ?? qs.find((x) => !x.getAttribute("targetId"));
    if (!q) return null;
    const value = Number(text(kid(q, "value")));
    const unit = text(kid(q, "unit"));
    if (!Number.isFinite(value) || !unit) {
      throw new RdmlError(`the quantity of sample “${idOf(sample)}” has no number or no unit`);
    }
    return { value, unit };
  };
  const groupOf = (sample: XmlEl): string => {
    const a = kids(sample, "annotation").find((x) => GROUP_PROPS.test(text(kid(x, "property")).replace(/\s+/g, " ")));
    return a ? text(kid(a, "value")) : "";
  };

  const runEls = kids(root, "experiment").flatMap((exp) => {
    const expId = idOf(exp);
    if (!expId) throw new RdmlError("an experiment has no id");
    return kids(exp, "run").map((run) => ({ expId, run }));
  });
  const runIds = runEls.map((r) => idOf(r.run));
  const reactions: RdmlReaction[] = [];
  const runs: string[] = [];
  let digital = 0;
  for (const { expId, run } of runEls) {
    const runId = idOf(run);
    if (!runId) throw new RdmlError(`a run of experiment “${expId}” has no id`);
    const label = runIds.filter((x) => x === runId).length > 1 ? `${expId} ${runId}` : runId;
    runs.push(label);
    const fmt = kid(run, "pcrFormat");
    const rows = Number(text(kid(fmt ?? run, "rows")));
    const cols = Number(text(kid(fmt ?? run, "columns")));
    if (!fmt || !Number.isInteger(rows) || !Number.isInteger(cols) || cols < 1) {
      throw new RdmlError(`run “${runId}” has no plate format (pcrFormat rows and columns)`);
    }
    const reacts = kids(run, "react").map((react) => {
      const raw = (react.getAttribute("id") ?? "").trim();
      const id = Number(raw);
      if (!/^\d+$/.test(raw) || id < 1) {
        throw new RdmlError(`run “${runId}” has a reaction whose id “${raw}” is not a position number`);
      }
      return { react, id };
    }).sort((a, b) => a.id - b.id);
    for (const { react, id } of reacts) {
      const sampleId = idOf(kid(react, "sample"));
      const sample = samples.get(sampleId);
      if (!sample) {
        throw new RdmlError(sampleId ? `reaction ${id} of run “${runId}” names the sample “${sampleId}”, which the file does not declare`
          : `reaction ${id} of run “${runId}” names no sample`);
      }
      const datas = kids(react, "data");
      if (!datas.length && kid(react, "partitions")) digital++;
      for (const d of datas) {
        const target = idOf(kid(d, "tar"));
        if (!target || !targets.has(target)) {
          throw new RdmlError(target ? `reaction ${id} of run “${runId}” names the target “${target}”, which the file does not declare`
            : `reaction ${id} of run “${runId}” has data without a target`);
        }
        const excl = text(kid(d, "excl"));
        const sampleType = typeOf(sample, target);
        reactions.push({
          run: label, well: wellLabel(id, rows, cols), sample: sampleId, sampleType, target,
          cq: text(kid(d, "cq")), quantity: quantityOf(sample, target), group: groupOf(sample),
          excluded: excl && excl.toLowerCase() !== "false" ? excl : "",
        });
      }
    }
  }
  if (!reactions.length) {
    throw new RdmlError(digital ? "it holds digital PCR partitions only, and OpenDose reads Cq values"
      : "it holds no reactions with data");
  }
  if (!reactions.some((r) => r.cq !== "")) {
    throw new RdmlError("it holds amplification data but no Cq values. Determine the Cq in the instrument "
      + "software (or LinRegPCR) and export the RDML file again");
  }
  return { version, runs, reactions, digital };
}

/** The rows of the qPCR table, before a group is taken from the name. */
export interface RdmlCqRows {
  /** Well, Sample, Group, Target, Cq, Quantity. */
  headers: string[];
  rows: string[][];
  /** What was read and what was left out, in sentences. */
  notes: string[];
  /** Any row with a quantity (a standard series). */
  quantities: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A number as the shortest text that reads back to it. */
const numText = (v: number) => String(v);

/** The reactions as rows of a Cq export (rules at the top of the file). */
export function rdmlCqRows(f: RdmlFile): RdmlCqRows {
  const rows: string[][] = [];
  const excluded: RdmlReaction[] = [];
  const typed = new Map<string, number>();
  let undetermined = 0;
  let blank = 0;
  for (const r of f.reactions) {
    if (r.excluded) { excluded.push(r); continue; }
    const unquantified = r.sampleType === "std" && !(r.quantity && r.quantity.value > 0);
    if (!KEPT_TYPES.has(r.sampleType) || unquantified) {
      const kind = unquantified ? "std" : r.sampleType;
      typed.set(kind, (typed.get(kind) ?? 0) + 1);
      continue;
    }
    const cqNum = Number(r.cq);
    const cq = r.cq !== "" && Number.isFinite(cqNum) && cqNum < 0 ? "Undetermined" : r.cq;
    if (cq === "Undetermined") undetermined++;
    if (cq === "") blank++;
    const group = r.sampleType === "ntc" ? "NTC" : r.sampleType === "nrt" ? "No RT" : r.group;
    const q = r.sampleType === "std" && r.quantity
      ? numText(r.quantity.unit === "dil" ? 1 / r.quantity.value : r.quantity.value) : "";
    rows.push([f.runs.length > 1 ? `${r.well} (${r.run})` : r.well, r.sample, group, r.target, cq, q]);
  }
  const notes = [`RDML ${f.version}, ${plural(f.runs.length, "run")}`
    + `${f.runs.length > 1 ? ` (${f.runs.map((x) => `“${x}”`).join(", ")}; Cq values as stored, no inter-run calibration)` : ""}`
    + `: ${plural(rows.length, "reaction")} read.`];
  if (excluded.length) {
    // "TRUE" is a flag, not a reason
    const reasons = [...new Set(excluded.map((r) => r.excluded))].filter((x) => !/^true$/i.test(x));
    notes.push(`${plural(excluded.length, "reaction")} marked excluded in the file ${excluded.length === 1 ? "is" : "are"} left out`
      + (reasons.length ? ` (${reasons.slice(0, 3).map((x) => `“${x}”`).join(", ")}${reasons.length > 3 ? " …" : ""})` : "")
      + ".");
  }
  if (typed.size) {
    notes.push(`Not quantified, left out: ${[...typed].map(([t, n]) => `${plural(n, "well")} of ${TYPE_NAMES[t] ?? t} samples`)
      .join(", ")}.`);
  }
  if (undetermined) notes.push(`${plural(undetermined, "Cq")} of −1 (not available) read as Undetermined.`);
  if (blank) notes.push(`${plural(blank, "reaction")} without a Cq kept blank.`);
  if (f.digital) notes.push(`${plural(f.digital, "digital PCR reaction")} (partitions) not read.`);
  const quantities = rows.some((r) => r[5] !== "");
  return { headers: ["Well", "Sample", "Group", "Target", "Cq", "Quantity"], rows, notes, quantities };
}

/** The file as the matrix a recipe reads: a header row, then the rows. */
export function rdmlMatrix(f: RdmlFile): string[][] {
  const t = rdmlCqRows(f);
  return t.quantities ? [t.headers, ...t.rows] : [t.headers.slice(0, 5), ...t.rows.map((r) => r.slice(0, 5))];
}

/** Whether a picked file is RDML: by name, or an .xml file whose root is rdml. */
export function isRdmlFile(name: string, bytes: Uint8Array): boolean {
  if (RDML_FILE.test(name)) return true;
  if (!/\.xml$/i.test(name)) return false;
  const head = new TextDecoder("utf-8").decode(bytes.subarray(0, 4096));
  return /<(\w+:)?rdml[\s>]/.test(head);
}
