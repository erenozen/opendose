// The TIFF writer's LZW (P-108): decoded by an independent reader written
// from TIFF 6.0 section 13 (not from the writer), over inputs that force
// every code width, the table reset at 4094 entries and the end cases;
// the file's compression tag. Pillow decodes the same files in
// scripts/e2e-tiff.mjs. Run: npm run test:unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeTiff, lzw } from "../tiff.ts";

/** TIFF 6.0 section 13 decoder, with the "early change" every TIFF
 *  reader uses: the width grows when the table holds 511, 1023 and 2047
 *  entries. */
function unlzw(bytes: Uint8Array): Uint8Array {
  let bitPos = 0;
  const read = (w: number) => {
    let v = 0;
    for (let i = 0; i < w; i++) {
      const byte = bytes[(bitPos + i) >> 3] ?? 0;
      v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1);
    }
    bitPos += w;
    return v;
  };
  const out: number[] = [];
  let table: number[][] = [];
  const reset = () => { table = Array.from({ length: 258 }, (_, i) => [i]); };
  reset();
  let width = 9, old: number[] | null = null;
  for (;;) {
    if (bitPos + width > bytes.length * 8) throw new Error("no EOI");
    const code = read(width);
    if (code === 257) break;
    if (code === 256) { reset(); width = 9; old = null; continue; }
    let entry: number[];
    if (code < table.length) entry = table[code];
    else if (code === table.length && old) entry = [...old, old[0]];
    else throw new Error(`bad code ${code}`);
    out.push(...entry);
    if (old) table.push([...old, entry[0]]);
    old = entry;
    if (table.length + 1 >= (1 << width) && width < 12) width++;
  }
  return Uint8Array.from(out);
}

function rng(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed >>> 24; };
}

test("LZW round-trips: empty, one byte, runs, plot-like rows and noise", () => {
  const r = rng(7);
  const cases: Uint8Array[] = [
    new Uint8Array(0),
    Uint8Array.of(42),
    Uint8Array.of(1, 1, 1, 1, 1, 1),
    new Uint8Array(50_000).fill(255),
    // white paper with a few coloured lines, as a plot's RGB rows
    Uint8Array.from({ length: 120_000 }, (_, i) => (i % 3000 < 30 ? (i * 7) & 255 : 255)),
    // noise fills the table: every width to 12 bits and several resets
    Uint8Array.from({ length: 60_000 }, () => r()),
    Uint8Array.from({ length: 30_000 }, () => r() & 3),
  ];
  for (const c of cases) assert.deepEqual(unlzw(lzw(c)), c, `${c.length} bytes`);
});

test("LZW starts with Clear (256 in 9 bits) and shrinks a flat image", () => {
  const z = lzw(new Uint8Array(30_000).fill(255));
  assert.equal(z[0], 0x80);              // 1000 0000 0...: code 256 high bit first
  assert.ok(z.length < 1_000, `${z.length} bytes`);
});

test("encodeTiff writes compression 5 for LZW and its strip decodes to the RGB pixels", async () => {
  const w = 40, h = 30;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([i % 256, (i * 3) % 256, 200, 255], i * 4);
  const buf = new Uint8Array(await (await encodeTiff({ data, width: w, height: h }, 600, "lzw")).arrayBuffer());
  const v = new DataView(buf.buffer);
  const ifd = v.getUint32(4, true);
  const tags = new Map<number, number>();
  for (let k = 0; k < v.getUint16(ifd, true); k++) {
    const p = ifd + 2 + k * 12;
    const type = v.getUint16(p + 2, true);
    tags.set(v.getUint16(p, true), type === 3 ? v.getUint16(p + 8, true) : v.getUint32(p + 8, true));
  }
  assert.equal(tags.get(259), 5);
  const xres = tags.get(282)!;
  assert.equal(v.getUint32(xres, true) / v.getUint32(xres + 4, true), 600);
  const strip = buf.subarray(tags.get(273)!, tags.get(273)! + tags.get(279)!);
  const rgb = unlzw(strip);
  assert.equal(rgb.length, w * h * 3);
  for (let i = 0; i < w * h; i++) assert.deepEqual([...rgb.subarray(i * 3, i * 3 + 3)], [i % 256, (i * 3) % 256, 200]);
  // the default stays Deflate (tag 8)
  const def = new Uint8Array(await (await encodeTiff({ data, width: w, height: h })).arrayBuffer());
  const dv = new DataView(def.buffer);
  const d0 = dv.getUint32(4, true);
  const comp = [...Array(dv.getUint16(d0, true)).keys()].map((k) => d0 + 2 + k * 12)
    .find((p) => dv.getUint16(p, true) === 259)!;
  assert.equal(dv.getUint16(comp + 8, true), 8);
});
