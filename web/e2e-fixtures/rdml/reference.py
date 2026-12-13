"""RDML fixtures and their reference tables (P-117).

Inputs
- example_1_1.rdml, example_1_2.rdml, example_1_3.rdml: the example run
  published by the RDML consortium at rdml.org (files/rdml/, MIT licence,
  Lefever et al. 2009, Nucleic Acids Res 37:2065), the same 96-well run
  written as RDML 1.1, 1.2 and 1.3.
- assay_1_3.rdml: built here, valid against RDML_v1_3_REC.xsd (checked
  below with rdmlpython's schema validation). It covers what the
  examples do not: two runs (96 and 384 wells), a multiplex well, a
  standard series with per-target quantities (copies and a dilution),
  NTC, minus-RT, positive-control and no-target-present samples, a
  per-target sample type, a group in a sample annotation, a Cq of -1
  (not available), a reaction without a Cq and an exclusion with a
  reason.

Independent parser: rdmlpython 1.7.2 (RDML consortium,
https://github.com/RDML-consortium/rdmlpython). Each run's text export
(Run.export_table("amp"), the RDES table: Well, Sample, Sample Type,
Target, Target Type, Dye, Cq) is written to <name>.export.tsv, with two
columns added from rdmlpython's parsed objects: Excluded (the data
element's excl text) and Quantity (the sample's quantity for that
target, "value unit"). The OpenDose qPCR table these rows should become
(rules in web/src/share/recipes/rdml.ts) is written to
<name>.table.tsv.

Run (rdmlpython is a test oracle, not an OpenDose dependency):
  pip install --target /tmp/rdmlpy rdmlpython==1.7.2 lxml matplotlib
  PYTHONPATH=/tmp/rdmlpy python web/e2e-fixtures/rdml/reference.py
"""

import io
import os
import re
import zipfile

import rdmlpython.rdml as rdml

HERE = os.path.dirname(os.path.abspath(__file__))


def _react(rid, sample, datas):
    out = [f'   <react id="{rid}">', f'    <sample id="{sample}"/>']
    for d in datas:
        out.append("    <data>")
        out.append(f'     <tar id="{d["tar"]}"/>')
        if "cq" in d:
            out.append(f'     <cq>{d["cq"]}</cq>')
        if "excl" in d:
            out.append(f'     <excl>{d["excl"]}</excl>')
        out.append("    </data>")
    out.append("   </react>")
    return "\n".join(out)


def _run(rid, rows, cols, reacts):
    return "\n".join([
        f'  <run id="{rid}">',
        "   <pcrFormat>",
        f"    <rows>{rows}</rows>",
        f"    <columns>{cols}</columns>",
        "    <rowLabel>ABC</rowLabel>",
        "    <columnLabel>123</columnLabel>",
        "   </pcrFormat>",
        *reacts,
        "  </run>",
    ])


def _sample(sid, types=(), quantities=(), annotations=()):
    out = [f' <sample id="{sid}">']
    for prop, val in annotations:
        out.append(f"  <annotation><property>{prop}</property><value>{val}</value></annotation>")
    for t, tar in types:
        attr = f' targetId="{tar}"' if tar else ""
        out.append(f"  <type{attr}>{t}</type>")
    for val, unit, tar in quantities:
        attr = f' targetId="{tar}"' if tar else ""
        out.append(f"  <quantity{attr}><value>{val}</value><unit>{unit}</unit></quantity>")
    out.append(" </sample>")
    return "\n".join(out)


def _target(tid, ttype, dye):
    return f' <target id="{tid}">\n  <type>{ttype}</type>\n  <dyeId id="{dye}"/>\n </target>'


def assay_xml():
    """A two-plate relative-quantification run (synthetic Cq values)."""
    samples = [
        _sample("Ctrl 1", [("unkn", "")], annotations=[("Group", "Control")]),
        _sample("Ctrl 2", [("unkn", "")], annotations=[("Group", "Control")]),
        _sample("LPS 1", [("unkn", "")], annotations=[("Group", "LPS")]),
        _sample("LPS 2", [("unkn", "")], annotations=[("Group", "LPS")]),
        # no annotation: the group comes from the name
        _sample("KO 1", [("unkn", ""), ("ntp", "IL6")]),
        _sample("Std 1", [("std", "")], [("100000", "cop", "IL6"), ("1", "dil", "")]),
        _sample("Std 2", [("std", "")], [("10000", "cop", "IL6"), ("10", "dil", "")]),
        _sample("Std 3", [("std", "")], [("1000", "cop", "IL6"), ("100", "dil", "")]),
        _sample("Water", [("ntc", "")]),
        _sample("RT minus", [("nrt", "")]),
        _sample("Pos", [("pos", "")]),
    ]
    run1 = [
        _react(1, "Ctrl 1", [{"tar": "GAPDH", "cq": "18.12"}]),
        _react(2, "Ctrl 1", [{"tar": "GAPDH", "cq": "18.20"}]),
        _react(3, "Ctrl 1", [{"tar": "IL6", "cq": "27.31"}]),
        _react(4, "Ctrl 1", [{"tar": "IL6", "cq": "27.44"}]),
        _react(5, "Ctrl 2", [{"tar": "GAPDH", "cq": "17.95"}]),
        _react(6, "Ctrl 2", [{"tar": "GAPDH", "cq": "18.01"}]),
        _react(7, "Ctrl 2", [{"tar": "IL6", "cq": "27.02"}]),
        _react(8, "Ctrl 2", [{"tar": "IL6", "cq": "-1"}]),
        _react(13, "LPS 1", [{"tar": "GAPDH", "cq": "18.33"}]),
        _react(14, "LPS 1", [{"tar": "GAPDH", "cq": "18.29"}]),
        _react(15, "LPS 1", [{"tar": "IL6", "cq": "23.80"}]),
        _react(16, "LPS 1", [{"tar": "IL6", "cq": "23.71", "excl": "pipetting error"}]),
        _react(17, "Std 1", [{"tar": "GAPDH", "cq": "15.10"}, {"tar": "IL6", "cq": "19.92"}]),
        _react(18, "Std 2", [{"tar": "GAPDH", "cq": "18.45"}, {"tar": "IL6", "cq": "23.30"}]),
        _react(19, "Std 3", [{"tar": "GAPDH", "cq": "21.80"}, {"tar": "IL6", "cq": "26.71"}]),
        _react(25, "Water", [{"tar": "GAPDH", "cq": "-1"}]),
        _react(26, "Water", [{"tar": "IL6", "cq": "38.40"}]),
        _react(27, "RT minus", [{"tar": "GAPDH", "cq": "36.90"}]),
        _react(28, "Pos", [{"tar": "IL6", "cq": "22.00"}]),
        _react(29, "KO 1", [{"tar": "GAPDH", "cq": "18.40"}]),
        _react(30, "KO 1", [{"tar": "IL6"}]),
    ]
    run2 = [
        _react(1, "LPS 2", [{"tar": "GAPDH", "cq": "18.05"}]),
        _react(2, "LPS 2", [{"tar": "GAPDH", "cq": "18.11"}]),
        _react(25, "LPS 2", [{"tar": "IL6", "cq": "23.95"}]),
        _react(26, "LPS 2", [{"tar": "IL6", "cq": "24.02"}]),
        _react(384, "KO 1", [{"tar": "GAPDH", "cq": "18.52"}]),
    ]
    return "\n".join([
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rdml xmlns:rdml="http://www.rdml.org" xmlns="http://www.rdml.org" version="1.3">',
        " <dateMade>2026-12-13T12:00:00</dateMade>",
        ' <dye id="SYBR"/>',
        ' <dye id="FAM"/>',
        *samples,
        _target("GAPDH", "ref", "SYBR"),
        _target("IL6", "toi", "FAM"),
        ' <experiment id="LPS time course">',
        _run("Plate 1", 8, 12, run1),
        _run("Plate 2", 16, 24, run2),
        " </experiment>",
        "</rdml>",
        "",
    ])


def write_rdml(path, xml):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        info = zipfile.ZipInfo("rdml_data.xml", date_time=(2026, 12, 13, 12, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, xml)
    with open(path, "wb") as f:
        f.write(buf.getvalue())


# ---------------------------------------------------------------- oracle

def _sample_info(doc):
    """sample id -> (types [(type, targetId)], quantities [(value, unit, targetId)],
    annotations [(property, value)]), from rdmlpython's parsed samples."""
    out = {}
    for s in doc.samples():
        j = s.tojson()
        types = [(t["type"], t.get("targetId", "")) for t in j.get("types", [])]
        quants = [(q["value"], q["unit"], q.get("targetId", "")) for q in j.get("quantitys", [])]
        notes = [(a["property"], a["value"]) for a in j.get("annotations", [])]
        out[j["id"]] = (types, quants, notes)
    return out


def _for_target(entries, target):
    hit = [e for e in entries if e[-1] == target]
    return hit[0] if hit else next((e for e in entries if e[-1] == ""), None)


def export_rows(path):
    """rdmlpython's text export of every run, with Excluded and Quantity."""
    doc = rdml.Rdml(path)
    ok = doc.validate()
    assert "RDML file is valid." in ok, ok
    info = _sample_info(doc)
    rows = []
    for exp in doc.experiments():
        for run in exp.runs():
            lines = run.export_table("amp").rstrip("\n").split("\n")
            assert lines[0].startswith("Well\tSample\tSample Type\tTarget\tTarget Type\tDye\tCq")
            excl = {}
            for r in run.getreactjson()["reacts"]:
                for k, d in enumerate(r["datas"]):
                    excl[(r["id"], k)] = d.get("excl", "")
            seen = {}
            # export_table sorts its lines by react id; a react's data keep their order
            ids = sorted((int(r["id"]) for r in run.getreactjson()["reacts"]))
            order = []
            for rid in ids:
                react = next(r for r in run.getreactjson()["reacts"] if int(r["id"]) == rid)
                order += [(react["id"], k) for k in range(len(react["datas"]))]
            for line, key in zip(lines[1:], order):
                cells = line.split("\t")[:7]
                seen[key] = True
                q = _for_target(info.get(cells[1], ((), (), ()))[1], cells[3])
                rows.append([exp["id"], run["id"], *cells, excl[key],
                             f"{q[0]} {q[1]}" if q else ""])
    return rows


EXPORT_HEAD = ["Experiment", "Run", "Well", "Sample", "Sample Type", "Target", "Target Type",
               "Dye", "Cq", "Excluded", "Quantity"]
TABLE_HEAD = ["Well", "Sample", "Group", "Target", "Cq", "Quantity"]
KEEP = {"unkn", "std", "ntc", "nrt"}
GROUP_KEYS = {"group", "condition", "treatment", "biological group", "biogroup",
              "biological set name", "biological set", "sample group"}


def _num(v):
    f = float(v)
    return str(int(f)) if f == int(f) else repr(f)


def table_rows(export, annotations, runs):
    """The rows OpenDose's qPCR table should hold, by the documented rules."""
    out = []
    for exp, run, well, sample, stype, target, _tt, _dye, cq, excl, qty in export:
        if excl or stype not in KEEP or (stype == "std" and not (qty and float(qty.split(" ")[0]) > 0)):
            continue
        group = next((v for p, v in annotations.get(sample, ())
                      if re.sub(r"[_\-./:#]+", " ", p.lower()).strip() in GROUP_KEYS), "")
        if stype == "ntc":
            group = "NTC"
        elif stype == "nrt":
            group = "No RT"
        if cq.strip() != "" and float(cq) < 0:
            cq = "Undetermined"
        quantity = ""
        if stype == "std" and qty:
            value, unit = qty.split(" ")
            quantity = _num(1 / float(value)) if unit == "dil" else _num(value)
        label = well if runs == 1 else f"{well} ({run})"
        out.append([label, sample, group, target, cq, quantity])
    return out


def write_tsv(path, head, rows):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\t".join(head) + "\n")
        for r in rows:
            f.write("\t".join(r) + "\n")


def main():
    write_rdml(os.path.join(HERE, "assay_1_3.rdml"), assay_xml())
    for name in ["example_1_1", "example_1_2", "example_1_3", "assay_1_3"]:
        path = os.path.join(HERE, f"{name}.rdml")
        export = export_rows(path)
        doc = rdml.Rdml(path)
        notes = {k: v[2] for k, v in _sample_info(doc).items()}
        runs = len({(r[0], r[1]) for r in export})
        write_tsv(os.path.join(HERE, f"{name}.export.tsv"), EXPORT_HEAD, export)
        write_tsv(os.path.join(HERE, f"{name}.table.tsv"), TABLE_HEAD, table_rows(export, notes, runs))
        print(name, doc.version(), len(export), "reactions")


if __name__ == "__main__":
    main()
