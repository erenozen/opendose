// The .eln file (P-128): the export bundle (share/bundle.ts) wrapped as an
// RO-Crate in a zip, the format the ELN Consortium specifies for moving
// experiments between electronic lab notebooks (eLabFTW, RSpace,
// Kadi4Mat, Chemotion, openBIS import it). A file only: OpenDose never
// calls a notebook's API.
//
// Layout, per "The ELN file format" (The ELN Consortium,
// https://github.com/TheELNConsortium/TheELNFileFormat, SPECIFICATION.md,
// spec 1.2 of 2026-09-23, which follows RO-Crate 1.2): one root folder,
// named as the archive, holding ro-crate-metadata.json and one Dataset
// folder (the project) with every bundle file. The metadata descriptor
// names OpenDose as sdPublisher; every File carries name, encodingFormat,
// contentSize (bytes, as a string) and sha256; text files are UTF-8.
// Pure apart from Web Crypto.
import { strToU8, zipSync } from "fflate";
import { sha256Hex } from "../lib/sha256.ts";

export const ELN_MIME = "application/vnd.eln+zip";
export const RO_CRATE = "https://w3id.org/ro/crate/1.2";
export const ELN_SPEC = "https://purl.org/elnconsortium/eln-spec/1.2+20260923";

export interface ElnFile { name: string; data: Uint8Array; about?: string }

export interface ElnInput {
  /** The project title ("" for an untitled project). */
  title: string;
  /** File-name stem of the archive (its root folder has the same name). */
  stem: string;
  /** The bundle's files, paths relative to the project folder. */
  files: ElnFile[];
  /** ISO 8601 time of the export. */
  date: string;
  /** "OpenDose 0.4.0 (abc1234)". */
  app: string;
}

const MIME: Record<string, string> = {
  csv: "text/csv", txt: "text/plain", json: "application/json", svg: "image/svg+xml",
  png: "image/png", pdf: "application/pdf", html: "text/html", py: "text/x-python",
  r: "text/x-r", pzfx: "application/xml",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export function encodingFormat(name: string): string {
  const ext = /\.([^./]+)$/.exec(name)?.[1].toLowerCase() ?? "";
  return MIME[ext] ?? "application/octet-stream";
}

/** ro-crate-metadata.json for the files, with their SHA-256 (same order). */
export function elnMetadata(b: ElnInput, sha256: string[]): Record<string, unknown> {
  // @ids are URI paths: letters stay as written (RO-Crate 1.2 wants
  // UTF-8, not percent-encoding); the few characters a path cannot hold
  // raw are encoded (bundle stems never contain them)
  const uri = (path: string) => path.replace(/[%#? ]/g, encodeURIComponent);
  const folder = `./${uri(b.stem)}/`;
  const title = b.title || "OpenDose project";
  const files = b.files.map((f, i) => ({
    "@id": `${folder}${uri(f.name)}`,
    "@type": "File",
    name: f.name.split("/").pop(),
    encodingFormat: encodingFormat(f.name),
    contentSize: String(f.data.length),
    sha256: sha256[i],
    ...(f.about ? { description: f.about } : {}),
  }));
  return {
    "@context": `${RO_CRATE}/context`,
    "@graph": [
      {
        "@id": "ro-crate-metadata.json",
        "@type": "CreativeWork",
        about: { "@id": "./" },
        conformsTo: { "@id": RO_CRATE },
        dateCreated: b.date,
        sdPublisher: { "@id": "#publisher" },
      },
      {
        "@id": "#publisher",
        "@type": "Organization",
        name: "OpenDose",
        url: "https://opendose.erenozen.dev",
      },
      {
        "@id": "./",
        "@type": "Dataset",
        conformsTo: { "@id": ELN_SPEC },
        name: `${b.stem}.eln`,
        description: `“${title}” exported from ${b.app}: the project file, data tables, results, `
          + "graphs, methods and citation (README.txt lists every file).",
        datePublished: b.date,
        license: { "@id": "#license" },
        hasPart: [{ "@id": folder }],
      },
      {
        "@id": ELN_SPEC,
        "@type": ["CreativeWork", "Profile"],
        name: "The ELN file format",
        url: "https://github.com/TheELNConsortium/TheELNFileFormat",
      },
      {
        // RO-Crate 1.2 asks the root for a license; the data's license is
        // the authors' to choose, so this says none was stated
        "@id": "#license",
        "@type": "CreativeWork",
        name: "No license stated",
        description: "OpenDose does not choose a license for your data. State one in your notebook before you share it.",
      },
      {
        "@id": folder,
        "@type": "Dataset",
        name: title,
        description: `Analysed in ${b.app}. README.txt lists every file; project.json reopens the `
          + "project in OpenDose.",
        dateCreated: b.date,
        keywords: "OpenDose",
        hasPart: files.map((f) => ({ "@id": f["@id"] })),
      },
      ...files,
    ],
  };
}

/** The .eln archive: text deflated, PNG, PDF and workbooks stored. */
export async function elnArchive(b: ElnInput): Promise<Uint8Array> {
  const sha = await Promise.all(b.files.map((f) => sha256Hex(f.data)));
  const meta = `${JSON.stringify(elnMetadata(b, sha), null, 2)}\n`;
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {
    [`${b.stem}/ro-crate-metadata.json`]: [strToU8(meta), { level: 6 }],
  };
  for (const f of b.files) {
    entries[`${b.stem}/${b.stem}/${f.name}`] = [f.data, { level: /\.(png|pdf|xlsx)$/i.test(f.name) ? 0 : 6 }];
  }
  return zipSync(entries);
}

export interface ElnCopy {
  /** The graph sheet's name. */
  name: string;
  /** The figure as PNG, and the size it is shown at (CSS px). */
  png: Uint8Array;
  width: number;
  height: number;
  legend: string | null;
  /** The results sentence of the graph's analysis. */
  sentence: string | null;
  methods: string | null;
  /** "OpenDose 0.4.0 (abc1234)". */
  app: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** "Copy for ELN": one rich-text item (HTML with the figure inline, and
 *  the same text plain) that a notebook's editor pastes as one block.
 *  Parts the graph does not have are left out, never invented. */
export function elnClipboard(c: ElnCopy): { html: string; plain: string } {
  const parts: [string, string | null][] = [
    ["Figure legend", c.legend], ["Results", c.sentence], ["Methods", c.methods],
  ];
  const html = [
    `<h3>${esc(c.name)}</h3>`,
    `<p><img src="data:image/png;base64,${base64(c.png)}" width="${Math.round(c.width)}" `
      + `height="${Math.round(c.height)}" alt="${esc(c.name)}"></p>`,
    ...parts.filter(([, t]) => t).map(([h, t]) => `<p><b>${h}.</b> ${esc(t!).replace(/\n+/g, "<br>")}</p>`),
    `<p><i>Made with ${esc(c.app)}.</i></p>`,
  ].join("\n");
  const plain = [
    c.name,
    ...parts.filter(([, t]) => t).map(([h, t]) => `${h}. ${t}`),
    `Made with ${c.app}.`,
  ].join("\n\n");
  return { html, plain };
}
