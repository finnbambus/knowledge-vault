#!/usr/bin/env python3
"""Cross-course connection pass helpers for the Knowledge vault. Run from the vault root.

  python3 _meta/scripts/connect.py export            # writes _meta/connect/*.tsv|txt
  python3 _meta/scripts/connect.py show "<card>"     # print one card
  python3 _meta/scripts/connect.py relate "<A>" "<B>"      # mutual link in related + Connections
  python3 _meta/scripts/connect.py merge "<FROM>" "<INTO>" # fold a duplicate card into another
  python3 _meta/scripts/connect.py unalias "<card>" "<alias>"
  python3 _meta/scripts/connect.py alias "<card>" "<alias>"
  python3 _meta/scripts/connect.py log "<text>"     # append to _meta/connect/log.md
"""
import re
import sys
import shutil
import itertools
from collections import defaultdict
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import note_tool as nt  # noqa: E402

ROOT = Path(".")
OUT = ROOT / "_meta/connect"
# course groups for link suggestions: the config's own "domains" if set, otherwise the subject areas ("categories")
DOMAINS = nt.config().get("domains") or {
    re.sub(r"[^a-z0-9]+", "-", str(a.get("name", "")).lower()).strip("-"): a.get("courses", [])
    for a in nt.config().get("categories", []) if a.get("name")}
STOP = set("and the of in on a an to for with by from as at or its their is are be into".split()) | set(nt.config().get("stopwords", []))


def cards():
    return nt.topic_cards()


def links(lst):
    return [str(x).strip("[]") for x in (lst or [])]


def course_degree():
    m = {}
    for p in ROOT.glob("Degrees/*/*/*/*.md"):
        if p.stem == p.parent.name:
            m[p.stem] = "MSc" if "M.Sc." in p.parts[1] else "BSc"
    for p in ROOT.glob("Projects/*/*.md"):
        if p.stem == p.parent.name:
            meta, _ = nt.read(p)
            m[p.stem] = "MSc" if "M.Sc." in str(meta.get("degree")) else "BSc"
    return m


def toks(s):
    return {w for w in re.findall(r"[a-z0-9]+", nt.nfc(s).lower()) if w not in STOP and len(w) > 2}


def export(_a):
    OUT.mkdir(parents=True, exist_ok=True)
    cs = cards()
    deg = course_degree()
    rows, bydom = [], defaultdict(list)
    for t, (p, m, body) in sorted(cs.items()):
        courses = links(m.get("courses")) + links(m.get("projects"))
        degs = sorted({deg.get(c, "?") for c in courses})
        ol = re.search(r"\*\*In one line:\*\*\s*(.*)", body)
        row = "\t".join([t, ", ".join(m.get("aliases") or []), ",".join(degs), "; ".join(courses),
                         ol.group(1).strip() if ol else "", "; ".join(links(m.get("related")))])
        rows.append(row)
        doms = {d for d, cl in DOMAINS.items() if any(c in cl for c in courses)} or {"other"}
        for d in doms:
            bydom[d].append(row)
    hdr = "title\taliases\tdegrees\tcourses\tone_line\trelated"
    (OUT / "cards.tsv").write_text(hdr + "\n" + "\n".join(rows) + "\n", encoding="utf-8")
    (OUT / "titles.txt").write_text("\n".join(sorted(cs)) + "\n", encoding="utf-8")
    for d, r in bydom.items():
        (OUT / f"domain-{d}.tsv").write_text(hdr + "\n" + "\n".join(r) + "\n", encoding="utf-8")
    # duplicate aliases (an alias on two cards, or an alias equal to another card's title)
    owner = defaultdict(set)
    for t, (p, m, _) in cs.items():
        owner[nt.k(t)].add(f"{t} (title)")
        for a in m.get("aliases") or []:
            owner[nt.k(a)].add(t)
    dups = [f"{key}: {sorted(v)}" for key, v in owner.items() if len({x.replace(' (title)', '') for x in v}) > 1]
    (OUT / "dup_aliases.txt").write_text("\n".join(sorted(dups)) + "\n", encoding="utf-8")
    # candidate pairs: token overlap of title+aliases, from different courses, not yet related
    info = {}
    for t, (p, m, body) in cs.items():
        info[t] = (toks(t) | set().union(*[toks(a) for a in (m.get("aliases") or [])] or [set()]),
                   set(links(m.get("courses")) + links(m.get("projects"))), set(links(m.get("related"))))
    cand = []
    for a, b in itertools.combinations(sorted(cs), 2):
        ta, ca, ra = info[a]
        tb, cb, rb = info[b]
        if not ta or not tb or b in ra or a in rb or (ca and ca == cb):
            continue
        j = len(ta & tb) / len(ta | tb)
        if j >= 0.25 and len(ta & tb) >= 1:
            cand.append((round(j, 2), a, b, ",".join(sorted(ta & tb))))
    cand.sort(reverse=True)
    (OUT / "candidates.txt").write_text("\n".join(f"{j}\t{a}\t{b}\t{w}" for j, a, b, w in cand) + "\n", encoding="utf-8")
    print(f"{len(rows)} cards; domains: " + ", ".join(f"{d}={len(r)}" for d, r in sorted(bydom.items()))
          + f"; dup aliases {len(dups)}; candidate pairs {len(cand)}")


def get(cs, t):
    if t not in cs:
        sys.exit(f"no card titled '{t}'")
    return cs[t]


def show(a):
    p, m, body = get(cards(), a[0])
    print(p.read_text(encoding="utf-8"))


def add_connection(p, m, body, other):
    lk = f"[[{other}]]"
    if lk not in (m.get("related") or []):
        m["related"] = (m.get("related") or []) + [lk]
    if f"- {lk}" not in body:
        if "## Connections" in body:
            body = re.sub(r"(## Connections\n\n(?:- .*\n)*)", lambda x: x.group(1) + f"- {lk}\n", body, count=1)
        else:
            body = body.rstrip("\n") + f"\n\n## Connections\n\n- {lk}\n"
    nt.write(p, m, body)


def relate(a):
    A, B = a[0], a[1]
    if A == B:
        sys.exit("same card")
    cs = cards()
    pa, ma, ba = get(cs, A)
    pb, mb, bb = get(cs, B)
    add_connection(pa, ma, ba, B)
    add_connection(pb, mb, bb, A)
    print(f"related: {A} <-> {B}")


def section_items(body, name):
    m = re.search(rf"## {re.escape(name)}\n\n((?:- .*\n)*)", body)
    return m.group(1).splitlines() if m else []


def merge(a):
    F, I = a[0], a[1]
    if F == I:
        sys.exit("same card")
    cs = cards()
    pf, mf, bf = get(cs, F)
    pi, mi, bi = get(cs, I)
    al = list(dict.fromkeys((mi.get("aliases") or []) + (mf.get("aliases") or []) + [F]))
    mi["aliases"] = sorted({x for x in al if nt.k(x) != nt.k(I)}, key=str.lower)
    also = links(mi.get("also_in")) + ([mf["introduced_in"].strip("[]")] if mf.get("introduced_in") else []) + links(mf.get("also_in"))
    intro = str(mi.get("introduced_in") or "").strip("[]")
    mi["also_in"] = [f"[[{x}]]" for x in dict.fromkeys(also) if x and x != intro]
    for key in ("courses", "projects", "related"):
        vals = links(mi.get(key)) + links(mf.get(key))
        mi[key] = [f"[[{x}]]" for x in dict.fromkeys(vals) if x not in (F, I)]
    for sec in ("Core truths", "Where I met it", "Connections"):
        have = section_items(bi, sec)
        new = [x for x in section_items(bf, sec) if x not in have and x not in (f"- [[{F}]]", f"- [[{I}]]")]
        if new:
            bi = re.sub(rf"(## {re.escape(sec)}\n\n(?:- .*\n)*)", lambda x: x.group(1) + "\n".join(new) + "\n", bi, count=1)
    nt.write(pi, mi, bi)
    dest = ROOT / "_meta/connect/superseded"
    dest.mkdir(parents=True, exist_ok=True)
    shutil.move(str(pf), str(dest / pf.name))
    n = rewrite_links(F, I)
    print(f"merged '{F}' into '{I}'; links rewritten in {n} files")


def rewrite_links(old, new):
    pat = re.compile(r"\[\[" + re.escape(old) + r"(?=[\]|#])")
    n = 0
    for p in list(ROOT.glob("Degrees/**/*.md")) + list(ROOT.glob("Projects/**/*.md")) + list(ROOT.glob("Topics/*.md")) + list(ROOT.glob("Sessions/**/*.md")):
        t = p.read_text(encoding="utf-8")
        if not pat.search(t):
            continue
        p.write_text(pat.sub("[[" + new, t), encoding="utf-8")
        m, body = nt.read(p)
        changed = False
        for key in ("topics", "related", "also_in", "courses", "projects"):
            if isinstance(m.get(key), list):
                d = list(dict.fromkeys(m[key]))
                if p.stem == new:
                    d = [x for x in d if x != f"[[{new}]]"]
                if d != m[key]:
                    m[key], changed = d, True
        if changed:
            nt.write(p, m, body)
        n += 1
    return n


def unalias(a):
    cs = cards()
    p, m, body = get(cs, a[0])
    m["aliases"] = [x for x in (m.get("aliases") or []) if x != a[1]]
    nt.write(p, m, body)
    print(f"removed alias '{a[1]}' from '{a[0]}'")


def alias(a):
    cs = cards()
    p, m, body = get(cs, a[0])
    if a[1] not in (m.get("aliases") or []):
        m["aliases"] = (m.get("aliases") or []) + [a[1]]
    nt.write(p, m, body)
    print(f"added alias '{a[1]}' to '{a[0]}'")


def log(a):
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / "log.md", "a", encoding="utf-8") as f:
        f.write(f"- {date.today().isoformat()} · {' '.join(a)}\n")
    print("logged")


if __name__ == "__main__":
    cmds = {"export": export, "show": show, "relate": relate, "merge": merge, "unalias": unalias,
            "alias": alias, "log": log}
    if len(sys.argv) < 2 or sys.argv[1] not in cmds:
        sys.exit(__doc__)
    cmds[sys.argv[1]](sys.argv[2:])
