// Vector PDF from SVG (jsPDF + svg2pdf.js, loaded only when a PDF is
// asked for). Paths stay paths and text stays selectable text. Labels in
// the app's fonts are set in embedded subsets of Inter and of an
// Arial-compatible sans (export/pdfFonts.ts), so every character comes
// out as typed; labels in other families use the PDF's built-in
// Helvetica/Times/Courier, which cover Western European characters only,
// so there a few symbols are spelled with their closest equivalents (the
// minus sign as a hyphen, Greek letters by name) rather than coming out
// as wrong glyphs.
import { CP1252_EXTRA, faceKey, loadPdfFonts, pdfFace, type PdfFontHost } from "./pdfFonts.ts";
import { RECIPE_FILE } from "./recipe.ts";
const SUBSTITUTES: Record<string, string> = {
  "−": "-", "‐": "-", "‑": "-", " ": " ", " ": " ",
  " ": " ", " ": " ", " ": " ", " ": " ", " ": " ",
  "≤": "<=", "≥": ">=", "≠": "!=", "≈": "~", "∞": "inf", "√": "sqrt", "→": "->",
  "μ": "µ", "Ω": "Ohm", "Δ": "Delta ", "α": "alpha", "β": "beta", "γ": "gamma",
  "δ": "delta", "ε": "epsilon", "κ": "kappa", "λ": "lambda", "π": "pi",
  "ρ": "rho", "σ": "sigma", "τ": "tau", "φ": "phi", "χ": "chi", "ω": "omega",
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6",
  "₇": "7", "₈": "8", "₉": "9", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7",
  "⁸": "8", "⁹": "9", "⁰": "0", "⁻": "-",
};

export function toWinAnsi(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252_EXTRA.includes(ch)
      || ch === "\n") out += ch;
    else out += SUBSTITUTES[ch] ?? "?";
  }
  return out;
}

export interface PdfPage {
  svg: string;     // SVG markup
  width: number;   // CSS px
  height: number;
}

/** Choose each label's PDF font (pdfFonts.ts) from its computed style
 *  (the SVG must be in the document); adds the embedded faces used. */
function setFaces(svg: Element, used: Set<string>) {
  svg.querySelectorAll<SVGElement>("text, tspan").forEach((t) => {
    const own = [...t.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
    const text = own.map((n) => n.nodeValue ?? "").join("");
    const cs = getComputedStyle(t);
    // svg2pdf reads a relative size (Plotly's super- and subscripts are
    // "font-size:70%", shifted by dy in em) as 0: give it the px the
    // browser computed
    const px = parseFloat(cs.fontSize);
    if (/%|em$/.test(t.style.getPropertyValue("font-size"))) t.style.setProperty("font-size", `${px}px`);
    const dy = t.getAttribute("dy");
    if (dy && /em$/.test(dy)) t.setAttribute("dy", String(parseFloat(dy) * px));
    const face = pdfFace(cs.fontFamily, cs.fontWeight, cs.fontStyle, text);
    if (face.family) {
      t.style.setProperty("font-family", face.family);
      if (text.trim()) used.add(faceKey(face));
    }
    t.style.setProperty("font-weight", String(face.weight));
    t.style.setProperty("font-style", face.italic ? "italic" : "normal");
    if (!face.family) for (const n of own) n.nodeValue = toWinAnsi(n.nodeValue ?? "");
  });
}

/** One PDF with a page per SVG, each page the SVG's own size. `recipe`
 *  (P-112, export/recipe.ts) is attached as the embedded file
 *  opendose-recipe.json; without it the PDF is written as before. */
export async function svgPagesToPdf(pages: PdfPage[], recipe?: string): Promise<Blob> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const pt = (px: number) => px * 0.75;
  const first = pages[0];
  const doc = new jsPDF({
    unit: "pt",
    format: [pt(first.width), pt(first.height)],
    orientation: first.width > first.height ? "landscape" : "portrait",
    compress: true,
  });
  doc.setProperties({ creator: "OpenDose" });
  if (recipe !== undefined) attachRecipe(doc as unknown as PdfEvents, recipe);
  // svg2pdf measures text through the DOM, so the SVG is attached
  // (invisibly) while it converts.
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;";
  document.body.appendChild(host);
  try {
    // first every page's faces, so only the fonts used are embedded
    const used = new Set<string>();
    const svgs = pages.map((pg) => {
      const el = new DOMParser().parseFromString(pg.svg, "image/svg+xml").documentElement;
      host.replaceChildren(el);
      setFaces(el, used);
      return el;
    });
    // jsPDF's typings leave out internal.getFont, which it has
    await loadPdfFonts(doc as unknown as PdfFontHost, used);
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      if (i > 0) {
        doc.addPage([pt(pg.width), pt(pg.height)], pg.width > pg.height ? "landscape" : "portrait");
      }
      host.replaceChildren(svgs[i]);
      await svg2pdf(svgs[i], doc, { x: 0, y: 0, width: pt(pg.width), height: pt(pg.height) });
    }
  } finally {
    host.remove();
  }
  return doc.output("blob");
}

/** jsPDF's plugin hooks (its typings leave them out). */
interface PdfEvents {
  internal: {
    events: { subscribe(name: string, fn: () => void): void };
    newObject(): number;
    out(line: string): void;
  };
}

/** The recipe as an embedded file (ISO 32000-1 7.11.4): a stored
 *  EmbeddedFile stream, its file specification, and the catalog's
 *  EmbeddedFiles name tree, written through jsPDF's own plugin events. */
function attachRecipe(doc: PdfEvents, text: string) {
  const bytes = new TextEncoder().encode(text);
  let data = "";
  for (let i = 0; i < bytes.length; i += 0x8000) data += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const name = `(${RECIPE_FILE})`;
  let spec = 0;
  const pdf = doc.internal;
  pdf.events.subscribe("postPutResources", () => {
    const file = pdf.newObject();
    pdf.out(`<< /Type /EmbeddedFile /Subtype /application#2Fjson /Length ${bytes.length} >>`);
    pdf.out("stream");
    pdf.out(data);
    pdf.out("endstream");
    pdf.out("endobj");
    spec = pdf.newObject();
    pdf.out(`<< /Type /Filespec /F ${name} /UF ${name} /Desc (OpenDose figure recipe) /EF << /F ${file} 0 R >> >>`);
    pdf.out("endobj");
  });
  pdf.events.subscribe("putCatalog", () => {
    pdf.out(`/Names << /EmbeddedFiles << /Names [${name} ${spec} 0 R] >> >>`);
  });
}
