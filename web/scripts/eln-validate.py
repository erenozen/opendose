"""Check an .eln file OpenDose wrote (P-128), as e2e-export runs it.

    python scripts/eln-validate.py FILE.eln

1. The layout "The ELN file format" asks for (The ELN Consortium,
   https://github.com/TheELNConsortium/TheELNFileFormat, SPECIFICATION.md):
   a zip with a single root folder named as the archive, holding
   ro-crate-metadata.json; every File in the metadata is in the zip with
   the contentSize and sha256 it states; every entity is listed in its
   Dataset's hasPart, and the project Dataset in the root's.
2. rocrate-validator (roc-validator on PyPI, a test-only oracle installed
   in the project venv: pip install roc-validator), at REQUIRED severity,
   on the extracted root folder. It reads a crate with its metadata at the
   top of the zip, while an .eln keeps it one folder down, so the folder
   is what it validates.

Prints one line per check and exits 1 on any failure.
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import zipfile
from urllib.parse import unquote


def main(path: str) -> int:
    fails = []

    def check(label: str, ok: bool, detail: str = "") -> None:
        print(f"{'ok  ' if ok else 'FAIL'} {label}{': ' + detail if detail else ''}")
        if not ok:
            fails.append(label)

    z = zipfile.ZipFile(path)
    names = z.namelist()
    roots = {n.split("/")[0] for n in names}
    stem = os.path.basename(path)[: -len(".eln")]
    check("one root folder, named as the archive", roots == {stem}, ", ".join(sorted(roots)))
    meta_name = f"{stem}/ro-crate-metadata.json"
    check("ro-crate-metadata.json in the root folder", meta_name in names)
    if fails:
        return 1
    meta = json.loads(z.read(meta_name))
    graph = {n["@id"]: n for n in meta["@graph"]}
    check("@graph ids are unique", len(graph) == len(meta["@graph"]))
    desc = graph.get("ro-crate-metadata.json", {})
    check("descriptor conforms to RO-Crate 1.2 and names its sdPublisher",
          desc.get("conformsTo", {}).get("@id") == "https://w3id.org/ro/crate/1.2"
          and desc.get("sdPublisher", {}).get("@id") in graph)
    root = graph.get("./", {})
    datasets = [p["@id"] for p in root.get("hasPart", [])]
    check("the root lists the project Dataset", len(datasets) == 1
          and graph.get(datasets[0], {}).get("@type") == "Dataset", str(datasets))
    files = [n for n in meta["@graph"] if n.get("@type") == "File"]
    listed = {p["@id"] for d in datasets for p in graph[d].get("hasPart", [])}
    bad = []
    for f in files:
        member = f"{stem}/{unquote(f['@id'][2:])}"
        if member not in names:
            bad.append(f"{f['@id']}: not in the zip")
            continue
        data = z.read(member)
        if f.get("contentSize") != str(len(data)):
            bad.append(f"{f['@id']}: size {f.get('contentSize')} != {len(data)}")
        if f.get("sha256") != hashlib.sha256(data).hexdigest():
            bad.append(f"{f['@id']}: sha256 differs")
        if f["@id"] not in listed:
            bad.append(f"{f['@id']}: not in its Dataset's hasPart")
    in_zip = {n for n in names if not n.endswith("/") and n != meta_name}
    described = {f"{stem}/{unquote(f['@id'][2:])}" for f in files}
    check(f"every file ({len(files)}) is in the zip with its stated size and sha256, and listed",
          not bad, "; ".join(bad[:5]))
    check("every file in the zip is described", in_zip == described,
          ", ".join(sorted(in_zip ^ described))[:300])

    with tempfile.TemporaryDirectory(prefix="eln-") as tmp:
        z.extractall(tmp)
        exe = os.path.join(os.path.dirname(sys.executable), "rocrate-validator")
        out = os.path.join(tmp, "report.json")
        r = subprocess.run([exe, "-y", "--disable-color", "validate", "--no-paging", "-f", "json",
                            "-o", out, os.path.join(tmp, stem)], capture_output=True, text=True)
        if not os.path.exists(out):
            check("rocrate-validator ran", False, (r.stderr or r.stdout)[-400:])
        else:
            rep = json.load(open(out))
            st = rep["statistics"]
            issues = "; ".join(i.get("message", "")[:160] for i in rep.get("issues", []))
            check(f"rocrate-validator {rep['meta']['version']} passes at REQUIRED severity "
                  f"({', '.join(st['profiles'])}: {st['total_passed_checks']} of {st['total_checks']} checks, "
                  f"{st['total_skipped_checks']} skipped)", rep["passed"], issues)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
