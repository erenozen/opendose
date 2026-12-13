// P-128: the .eln file and "Copy for ELN". The layout is checked against
// The ELN file format (one root folder named as the archive, with
// ro-crate-metadata.json in it), sizes and SHA-256 against node:crypto,
// and the clipboard item for escaping and for parts left out.
// rocrate-validator runs on the e2e-exported file (scripts/eln-validate.py).
// Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { ELN_SPEC, RO_CRATE, elnArchive, elnClipboard, elnMetadata, encodingFormat } from "../eln.ts";

const enc = new TextEncoder();
const FILES = [
  { name: "README.txt", data: enc.encode("Contents\n"), about: "What each file is." },
  { name: "project.json", data: enc.encode('{"opendose_project":2}'), about: "The project file." },
  { name: "data/zellviabilität.csv", data: enc.encode("Dose,Response\n1,2\n") },
  { name: "graphs/graph-of-dose-response.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
];
const INPUT = { title: "Assay 3 <draft>", stem: "assay-3", files: FILES, date: "2026-12-13T10:00:00.000Z",
  app: "OpenDose 0.4.0" };

type Node = Record<string, any>;

test("the archive: one root folder named as the archive, the metadata in it, the files under the project folder", async () => {
  const zip = unzipSync(await elnArchive(INPUT));
  const names = Object.keys(zip).sort();
  assert.deepEqual(names, [
    "assay-3/assay-3/README.txt", "assay-3/assay-3/data/zellviabilität.csv",
    "assay-3/assay-3/graphs/graph-of-dose-response.png", "assay-3/assay-3/project.json",
    "assay-3/ro-crate-metadata.json",
  ]);
  assert.deepEqual(zip["assay-3/assay-3/data/zellviabilität.csv"], FILES[2].data, "bytes kept");
  const meta = JSON.parse(strFromU8(zip["assay-3/ro-crate-metadata.json"]));
  const graph: Node[] = meta["@graph"];
  for (const f of FILES) {
    const node = graph.find((n) => n["@id"] === `./assay-3/${f.name}`)!;
    assert.ok(node, f.name);
    assert.equal(node["@type"], "File");
    assert.equal(node.contentSize, String(f.data.length));
    assert.equal(node.sha256, createHash("sha256").update(f.data).digest("hex"), `${f.name} sha256`);
    assert.equal(node.name, f.name.split("/").pop());
  }
});

test("the metadata: RO-Crate 1.2 descriptor, sdPublisher, root and project datasets, every file listed", () => {
  const meta = elnMetadata(INPUT, FILES.map(() => "0".repeat(64)));
  assert.equal(meta["@context"], "https://w3id.org/ro/crate/1.2/context");
  const graph = meta["@graph"] as Node[];
  const byId = (id: string) => graph.find((n) => n["@id"] === id)!;
  const desc = byId("ro-crate-metadata.json");
  assert.deepEqual(desc.about, { "@id": "./" });
  assert.deepEqual(desc.conformsTo, { "@id": RO_CRATE });
  assert.deepEqual(desc.sdPublisher, { "@id": "#publisher" });
  assert.equal(byId("#publisher")["@type"], "Organization");
  assert.equal(byId("#publisher").name, "OpenDose");
  const root = byId("./");
  assert.equal(root["@type"], "Dataset");
  assert.deepEqual(root.conformsTo, { "@id": ELN_SPEC });
  assert.equal(root.name, "assay-3.eln");
  assert.equal(root.datePublished, INPUT.date);
  assert.deepEqual(root.hasPart, [{ "@id": "./assay-3/" }]);
  assert.deepEqual(byId(ELN_SPEC)["@type"], ["CreativeWork", "Profile"]);
  assert.equal(byId("#license").name, "No license stated", "no license is chosen for the user");
  const project = byId("./assay-3/");
  assert.equal(project["@type"], "Dataset");
  assert.equal(project.name, "Assay 3 <draft>");
  assert.equal(typeof project.keywords, "string", "keywords are one comma-separated string (ELN spec)");
  assert.deepEqual(project.hasPart, FILES.map((f) => ({ "@id": `./assay-3/${f.name}` })));
  assert.equal(byId("./assay-3/README.txt").description, "What each file is.");
  assert.equal(byId("./assay-3/data/zellviabilität.csv").description, undefined);
  // every contextual entity appears once
  const ids = graph.map((n) => n["@id"]);
  assert.equal(new Set(ids).size, ids.length);
  // an untitled project still has a name
  assert.equal((elnMetadata({ ...INPUT, title: "" }, []) ["@graph"] as Node[])
    .find((n) => n["@id"] === "./assay-3/")!.name, "OpenDose project");
});

test("encodingFormat: IANA types by extension, octet-stream when unknown", () => {
  assert.equal(encodingFormat("data/a.csv"), "text/csv");
  assert.equal(encodingFormat("graphs/a.SVG"), "image/svg+xml");
  assert.equal(encodingFormat("workbook.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(encodingFormat("analysis.R"), "text/x-r");
  assert.equal(encodingFormat("data.pzfx"), "application/xml");
  assert.equal(encodingFormat("LICENSE"), "application/octet-stream");
});

test("Copy for ELN: the figure inline, the parts in order, text escaped, missing parts left out", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const c = elnClipboard({ name: "Graph <A> & B", png, width: 800.4, height: 600, legend: "Mean ± SD, n = 3.",
    sentence: "IC50 = 1.04e-7 M (95% CI 9.69e-8 to 1.12e-7).", methods: "Fitted by least squares.\nP < 0.05.",
    app: "OpenDose 0.4.0" });
  assert.match(c.html, /^<h3>Graph &lt;A&gt; &amp; B<\/h3>/);
  assert.ok(c.html.includes(`src="data:image/png;base64,${Buffer.from(png).toString("base64")}"`));
  assert.ok(c.html.includes('width="800" height="600" alt="Graph &lt;A&gt; &amp; B"'));
  const order = ["Figure legend.", "Results.", "Methods.", "Made with OpenDose 0.4.0."].map((s) => c.html.indexOf(s));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), String(order));
  assert.ok(c.html.includes("Fitted by least squares.<br>P &lt; 0.05."));
  assert.equal(c.plain, "Graph <A> & B\n\nFigure legend. Mean ± SD, n = 3.\n\n"
    + "Results. IC50 = 1.04e-7 M (95% CI 9.69e-8 to 1.12e-7).\n\nMethods. Fitted by least squares.\nP < 0.05."
    + "\n\nMade with OpenDose 0.4.0.");
  const bare = elnClipboard({ name: "G", png, width: 1, height: 1, legend: null, sentence: null, methods: null,
    app: "OpenDose" });
  assert.ok(!/Results|Methods|legend/.test(bare.html + bare.plain));
  assert.equal(bare.plain, "G\n\nMade with OpenDose.");
});
