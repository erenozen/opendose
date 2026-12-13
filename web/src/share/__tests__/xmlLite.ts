// A small XML reader for unit tests (node has no DOMParser): elements,
// attributes, text, CDATA, comments, the declaration and a DOCTYPE, the
// five named entities and character references. It gives the XmlEl
// shape the RDML reader uses; the browser runs the same reader on
// DOMParser (scripts/e2e-assays.mjs imports an RDML file).
import type { XmlEl } from "../recipes/rdml.ts";

interface Node extends XmlEl { kids: Node[]; texts: string[]; attrs: Record<string, string> }

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"", apos: "'" };
const unescape = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  if (!(e in ENT)) throw new Error(`unknown entity ${m}`);
  return ENT[e];
});

function node(name: string, attrs: Record<string, string>): Node {
  const n: Node = {
    localName: name.includes(":") ? name.slice(name.indexOf(":") + 1) : name,
    kids: [], texts: [], attrs,
    getAttribute: (a) => (a in attrs ? attrs[a] : null),
    get children() { return n.kids; },
    get textContent() { return n.texts.join(""); },
  };
  return n;
}

export function parseXml(xml: string): XmlEl {
  const stack: Node[] = [];
  let root: Node | null = null;
  let i = 0;
  const addText = (t: string) => { for (const n of stack) n.texts.push(t); };
  while (i < xml.length) {
    if (xml.startsWith("<!--", i)) { i = xml.indexOf("-->", i) + 3; continue; }
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i);
      addText(xml.slice(i + 9, end));
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<?", i) || xml.startsWith("<!", i)) { i = xml.indexOf(">", i) + 1; continue; }
    if (xml[i] === "<") {
      const end = xml.indexOf(">", i);
      if (end < 0) throw new Error("unclosed tag");
      const tag = xml.slice(i + 1, end);
      i = end + 1;
      if (tag[0] === "/") {
        const open = stack.pop();
        if (!open || open.attrs.__name !== tag.slice(1).trim()) throw new Error(`mismatched </${tag.slice(1)}>`);
        continue;
      }
      const self = tag.endsWith("/");
      const body = self ? tag.slice(0, -1) : tag;
      const name = body.trim().split(/\s/)[0];
      const attrs: Record<string, string> = { __name: name };
      for (const m of body.slice(name.length).matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
        attrs[m[1]] = unescape(m[3] ?? m[4] ?? "");
      }
      const n = node(name, attrs);
      if (stack.length) stack[stack.length - 1].kids.push(n);
      else if (root) throw new Error("two root elements");
      else root = n;
      if (!self) stack.push(n);
      continue;
    }
    const next = xml.indexOf("<", i);
    const t = xml.slice(i, next < 0 ? xml.length : next);
    if (stack.length) addText(unescape(t));
    else if (t.trim()) throw new Error("text outside the root element");
    i = next < 0 ? xml.length : next;
  }
  if (stack.length || !root) throw new Error("unclosed element");
  return root;
}
