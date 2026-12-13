"""Read back a project report OpenDose wrote as .docx (P-134).

    python docx-readback.py REPORT.docx [--pdf OUTDIR]

Opens the file with python-docx (an independent reader; install it into
the interpreter as a test-only oracle: pip install python-docx) and prints
one JSON object: every block of the body in order (headings with their
level, paragraphs with their style, tables cell by cell, pictures with
their PNG size), so e2e-export.mjs can compare it with the HTML report.
With --pdf it also converts the file with LibreOffice
(soffice --headless --convert-to pdf) and reports the page count and the
text of the PDF (pypdf), or why it could not.
"""
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys

import docx
from docx.oxml.ns import qn

NS_PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture"
NS_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
NS_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def png_size(blob):
    if blob[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return list(struct.unpack(">II", blob[16:24]))


def blocks(document):
    out = []
    body = document.element.body
    for child in body.iterchildren():
        if child.tag == qn("w:p"):
            p = docx.text.paragraph.Paragraph(child, document)
            blips = child.findall(f".//{{{NS_PIC}}}pic//{{{NS_A}}}blip")
            for b in blips:
                rid = b.get(f"{{{NS_R}}}embed")
                part = document.part.related_parts[rid]
                out.append({"type": "picture", "content_type": part.content_type,
                            "bytes": len(part.blob), "png": png_size(part.blob),
                            "sha256": hashlib.sha256(part.blob).hexdigest()})
            style = p.style.name if p.style is not None else ""
            if not p.text.strip():
                continue
            if style.startswith("Heading "):
                out.append({"type": "heading", "level": int(style.split()[1]), "text": p.text})
            else:
                out.append({"type": "p", "style": style, "text": p.text})
        elif child.tag == qn("w:tbl"):
            t = docx.table.Table(child, document)
            rows = []
            for r in t.rows:
                cells = []
                seen = set()
                for c in r.cells:
                    # a merged (gridSpan) cell repeats in python-docx's list
                    if id(c._tc) in seen:
                        continue
                    seen.add(id(c._tc))
                    cells.append(c.text)
                rows.append(cells)
            out.append({"type": "table", "rows": rows})
    return out


def to_pdf(path, outdir):
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return {"skipped": "LibreOffice (soffice) is not installed"}
    os.makedirs(outdir, exist_ok=True)
    env = dict(os.environ, HOME=outdir)  # its own profile: no clash with a running LibreOffice
    r = subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", outdir, path],
                       capture_output=True, text=True, timeout=180, env=env)
    pdf = os.path.join(outdir, os.path.splitext(os.path.basename(path))[0] + ".pdf")
    if r.returncode != 0 or not os.path.exists(pdf):
        return {"error": (r.stderr or r.stdout).strip()[-500:] or f"exit {r.returncode}"}
    try:
        import pypdf
    except ImportError:
        return {"pdf": pdf, "bytes": os.path.getsize(pdf)}
    reader = pypdf.PdfReader(pdf)
    return {"pdf": pdf, "bytes": os.path.getsize(pdf), "pages": len(reader.pages),
            "text": "\n".join(page.extract_text() or "" for page in reader.pages)}


def main():
    path = sys.argv[1]
    document = docx.Document(path)
    out = {
        "title": document.core_properties.title,
        "styles": sorted(s.name for s in document.styles if s.name.startswith("Heading ")),
        "blocks": blocks(document),
    }
    if "--pdf" in sys.argv:
        out["libreoffice"] = to_pdf(path, sys.argv[sys.argv.index("--pdf") + 1])
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
