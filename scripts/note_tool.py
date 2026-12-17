#!/usr/bin/env python3
"""Tools for /process (lecture and assignment notes → topic cards). Run from the vault root. No dependencies.

  packet <course>             what to process for one course: notes, sizes, slide files, pending state
  slides <pdf> [a-b]          full extracted slide text of a deck (optionally a page range)
  topics                      compact index of existing topic cards (title | aliases | courses)
  apply <result.json>         write one lecture's model output into the vault (validated, all or nothing)
  project <result.json>       write a project's model output
  course-done <course>        finish a course: topic list on the course note, mark done
  check                       unresolved links / broken frontmatter

apply JSON (one lecture):
{
  "note": "<note file name without .md>",
  "topics": ["Topic A", "Topic B"],                       # English card titles
  "key_terms": [["Topic A", "term as in my notes"]],
  "digest": ["What the slides cover ({p:3-14})", "..."],  # {p:N} / {p:N-M} = page link into the lecture's
                                                          # first deck; {p:File.pdf:N-M} for another deck
  "ai_summary": "…" | null,                               # when the notes have no or thin summary
  "corrections": [{"section": "Summary", "old": "exact text", "new": "fixed text", "why": "reason ({p:12})"}],
  "cards": [{"title": "Topic A", "aliases": ["German term"], "one_line": "…", "core_truths": ["…"],
             "related": ["Topic B"], "introduced_here": true}]   # new cards need one_line + core_truths;
                                                                 # existing cards are merged, never overwritten
}
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from datetime import date
from pathlib import Path

ROOT = Path(".")
CONFIG_FILE = ROOT / "_meta/kv-config.json"  # personal settings, kept in the vault (see config.example.json)


def config():
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8")) or {}
    except (OSError, ValueError):
        return {}


ORDER = config().get("degreeOrder", [])     # degree folder prefixes, newest first; then semester number
TODAY = date.today().isoformat()


def nfc(s): return unicodedata.normalize("NFC", s)


def textbooks() -> set[str]:
    f = ROOT / "_meta/process/textbooks.json"
    return set(json.loads(f.read_text(encoding="utf-8"))) if f.exists() else set()
# processed: lecture/assignment/course turned into cards (was `migration: done` before 2026-10-25)
def is_done(m: dict) -> bool: return m.get("processed") in (True, "true", "True") or m.get("migration") == "done"


def k(s): return re.sub(r"[^0-9a-zäöüß]", "", nfc(s).lower())


# ------------------------------------------------------------------ frontmatter
def read(path: Path) -> tuple[dict, str]:
    t = path.read_text(encoding="utf-8")
    if not t.startswith("---\n"):
        return {}, t
    head, body = t[4:].split("\n---\n", 1)
    try:  # real YAML (Obsidian's property editor may rewrite frontmatter as block lists)
        import yaml, datetime
        y = yaml.safe_load(head) or {}
        if isinstance(y, dict):
            fix = lambda v: v.isoformat() if isinstance(v, (datetime.date, datetime.datetime)) else (
                [fix(x) for x in v] if isinstance(v, list) else v)
            return {k_: fix(v) for k_, v in y.items()}, body
    except Exception:
        pass
    meta = {}
    for line in head.splitlines():
        if ":" not in line:
            continue
        key, v = line.split(":", 1)
        v = v.strip()
        try:
            meta[key.strip()] = json.loads(v) if v else None
        except json.JSONDecodeError:
            meta[key.strip()] = v
    return meta, body


def write(path: Path, meta: dict, body: str):
    lines = ["---"]
    for key, v in meta.items():
        if v is None:
            lines.append(f"{key}:")
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            lines.append(f"{key}: {v}")
        elif isinstance(v, str) and re.fullmatch(r"[A-Za-z0-9_.\-]+", v) and v not in ("true", "false", "null"):
            lines.append(f"{key}: {v}")
        else:
            lines.append(f"{key}: {json.dumps(v, ensure_ascii=False)}")
    path.write_text("\n".join(lines) + "\n---\n" + body.lstrip("\n"), encoding="utf-8")


def notes(kind: str | None = None):
    for p in ROOT.glob("Degrees/**/*.md"):
        m, _ = read(p)
        if kind is None or m.get("type") == kind:
            yield p, m


def find_note(name: str) -> Path:
    hits = [p for p in list(ROOT.glob("Degrees/**/*.md")) + list(ROOT.glob("Projects/**/*.md")) if nfc(p.stem) == nfc(name)]
    if len(hits) != 1:
        sys.exit(f"note not found or ambiguous: {name} ({len(hits)} hits)")
    return hits[0]


def sem_key(m: dict):
    deg = str(m.get("degree", "")).strip("[]")
    di = next((i for i, d in enumerate(ORDER) if deg.startswith(d)), 9)
    return (di, m.get("semester_no") or 0, m.get("semester", ""))


# ------------------------------------------------------------------ commands

def packet(args):
    course = nfc(" ".join(args))
    cdir = next((p.parent for p in ROOT.glob("Degrees/**/*.md") if nfc(p.stem) == course), None)
    if not cdir:
        sys.exit(f"course not found: {course}")
    print(f"COURSE {course}  ({cdir})")
    for p in sorted(cdir.glob("*.md")):
        m, body = read(p)
        if m.get("type") == "course":
            continue
        decks, books = [], textbooks()
        for s in m.get("slides") or []:
            name = s.strip("[]")
            if Path(name).name in books:
                decks.append(f"{name} (textbook, not digested)")
                continue
            st = ROOT / "_meta/slides-text" / (Path(name).stem + ".md")
            pages = read(st)[0].get("pages") if st.exists() else "?"
            ocr = read(st)[0].get("ocr") in (True, "true", "True") if st.exists() else None
            decks.append(f"{name} ({pages} p{', OCR' if ocr else ''})")
        print(f"- [{'processed' if is_done(m) else 'pending'}] {p.stem}\n    type={m.get('type')} lang={m.get('language')} "
              f"notes_words={m.get('notes_words')} summary={m.get('summary_source')}\n    slides: {', '.join(decks) or '—'}")
    pr = [p for p in ROOT.glob("Projects/*/*.md") if read(p)[0].get("type") == "project"
          and read(p)[0].get("semester") == read(next(cdir.glob(f'{course}.md')))[0].get("semester")
          and not is_done(read(p)[0])]
    if pr:
        print("Projects from the same semester, pending:", ", ".join(p.parent.name for p in pr))


def extract_slides(name, st):
    import subprocess
    hits = [p for p in ROOT.glob("Slides/**/*.pdf") if nfc(p.name) == nfc(Path(name).name)]
    if not hits:
        sys.exit(f"slide PDF not found under Slides/: {name}")
    pdf = hits[0]
    raw = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True, text=True).stdout
    pages = raw.split("\f")
    if pages and not pages[-1].strip():
        pages = pages[:-1]
    head = ["---", 'type: "slides-text"', f'slides: "[[{pdf.name}]]"', f'course: "[[{pdf.parent.name}]]"', f"pages: {len(pages)}", "ocr: false", "---", ""]
    body = "\n".join(f"## p. {i}\n{pg.strip()}\n" for i, pg in enumerate(pages, 1))
    st.parent.mkdir(parents=True, exist_ok=True)
    st.write_text("\n".join(head) + body, encoding="utf-8")
    if sum(len(pg.strip()) for pg in pages) < 30 * max(1, len(pages)):
        print(f"[note] {pdf.name}: little extractable text, the deck may be scanned: look at its pages directly", file=sys.stderr)


def slides(args):
    name = args[0]
    st = ROOT / "_meta/slides-text" / (Path(name).stem + ".md")
    if not st.exists():  # new-format (current semester) notes: extract the slide text on first use
        extract_slides(name, st)
    text = st.read_text(encoding="utf-8")
    if len(args) > 1:
        a, _, b = args[1].partition("-")
        a, b = int(a), int(b or a)
        parts = re.split(r"(?m)^## p\. (\d+)\n", text)
        out = [f"## p. {parts[i]}\n{parts[i + 1]}" for i in range(1, len(parts), 2) if a <= int(parts[i]) <= b]
        text = "\n".join(out)
    print(text)


def topic_cards():
    cards = {}
    for p in ROOT.glob("Topics/*.md"):
        m, body = read(p)
        cards[p.stem] = (p, m, body)
    return cards


def topics(_args):
    for title, (p, m, _) in sorted(topic_cards().items()):
        al = ", ".join(m.get("aliases") or [])
        cs = ", ".join(c.strip("[]") for c in (m.get("courses") or []))
        print(f"{title} | {al} | {cs}")


def expand_pages(text: str, default_pdf: str | None) -> str:
    def rep(mt):
        spec = mt.group(1)
        parts = spec.split(":")
        pdf, rng = (parts[0], parts[1]) if len(parts) == 2 else (default_pdf, parts[0])
        if not pdf:
            raise ValueError(f"page link {{p:{spec}}} but the note has no slides")
        a, _, b = rng.partition("-")
        label = f"p. {a}" if not b else f"pp. {a}–{b}"
        return f"[[{pdf}#page={a}|{label}]]"
    return re.sub(r"\{p:([^}]+)\}", rep, text)


def section_replace(body: str, heading: str, content: str) -> str:
    pat = re.compile(rf"(^## {re.escape(heading)}\n)(.*?)(?=^## |\Z)", re.S | re.M)
    if not pat.search(body):
        raise ValueError(f"section '{heading}' missing")
    return pat.sub(lambda m: m.group(1) + "\n" + content.strip() + "\n\n", body, count=1)


def short(s, n=160):
    s = " ".join(s.split())
    return s if len(s) <= n else s[: n - 1] + "…"


def clean_title(t: str) -> str:
    """Card titles become file names: '/' and '\\' turn into '-', link-breaking characters are dropped."""
    return re.sub(r"[/\\]", "-", re.sub(r"[#^|:?*\[\]]", "", str(t))).strip()


def clean_data(data: dict) -> dict:
    for c in data.get("cards") or []:
        c["title"] = clean_title(c["title"])
        c["related"] = [clean_title(r) for r in c.get("related") or []]
    data["topics"] = [clean_title(t) for t in data.get("topics") or []]
    data["key_terms"] = [[clean_title(t), g] for t, g in data.get("key_terms") or []]
    data["where_used"] = [[clean_title(t), w] for t, w in data.get("where_used") or []]
    return data


def upsert_card(c: dict, note: str, course: str, projects: list[str], cards: dict, new_files: dict):
    title = c["title"].strip()
    match = next((t for t in cards if k(t) == k(title)), None)
    if match is None and not c.get("one_line"):  # a reference to an existing card, possibly by alias
        match = next((t for t, (p, m, _) in cards.items()
                      if k(title) in {k(a) for a in (m.get("aliases") or [])}), None)
    if match is None:  # a new card whose title is another card's alias: take the alias away from that card
        for t, (p, m, b) in list(cards.items()):
            al = m.get("aliases") or []
            if any(k(x) == k(title) for x in al):
                m["aliases"] = [x for x in al if k(x) != k(title)]
                new_files[p] = (m, b)
                cards[t] = (p, m, b)
    link, clink = f"[[{note}]]", f"[[{course}]]" if course else None
    if match:
        p, m, body = cards[match]
        m["aliases"] = sorted(set(m.get("aliases") or []) | set(c.get("aliases") or []) - {match}, key=str.lower)
        if link != m.get("introduced_in") and link not in (m.get("also_in") or []):
            if c.get("introduced_here") and not m.get("introduced_in"):
                m["introduced_in"] = link
            else:
                m["also_in"] = (m.get("also_in") or []) + [link]
        if clink and clink not in (m.get("courses") or []):
            m["courses"] = (m.get("courses") or []) + [clink]
        for pj in projects:
            if f"[[{pj}]]" not in (m.get("projects") or []):
                m["projects"] = (m.get("projects") or []) + [f"[[{pj}]]"]
        rel_new = [f"[[{r}]]" for r in c.get("related") or [] if f"[[{r}]]" not in (m.get("related") or []) and k(r) != k(match)]
        m["related"] = (m.get("related") or []) + rel_new
        if f"- {link}" not in body:
            body = re.sub(r"(## Where I met it\n\n(?:- .*\n)*)", lambda x: x.group(1) + f"- {link}\n", body, count=1)
        for r in rel_new:
            body = re.sub(r"(## Connections\n\n(?:- .*\n)*)", lambda x: x.group(1) + f"- {r}\n", body, count=1)
        for t in c.get("add_truths") or []:
            body = re.sub(r"(## Core truths\n\n(?:- .*\n)*)", lambda x: x.group(1) + f"- {t}\n", body, count=1)
        new_files[p] = (m, body)
        cards[match] = (p, m, body)
        return match
    if not c.get("one_line") or not c.get("core_truths"):
        raise ValueError(f"new topic card '{title}' needs one_line and core_truths")
    m = {"type": "topic", "aliases": c.get("aliases") or [], "introduced_in": link, "also_in": [],
         "courses": [clink] if clink else [], "projects": [f"[[{x}]]" for x in projects],
         "related": [f"[[{r}]]" for r in c.get("related") or []], "origin": "course", "interest": "normal",
         "review_due": None, "review_interval_days": 0, "review_last_score": None, "review_count": 0,
         "created": TODAY}
    body = "\n".join([f"# {title}", "", f"**In one line:** {c['one_line']}", "", "## Core truths", ""] +
                     [f"- {t}" for t in c["core_truths"]] + ["", "## Where I met it", "", f"- {link}", "",
                                                             "## Connections", ""] +
                     [f"- [[{r}]]" for r in c.get("related") or []] +
                     ["", "## Sessions", "", "_Linked session files appear in backlinks._", ""])
    fname = re.sub(r"[#^|:/\\?*]", "", title)
    p = ROOT / "Topics" / f"{fname}.md"
    new_files[p] = (m, body)
    cards[title] = (p, m, body)
    return title


def apply(args, project=False):
    data = clean_data(json.loads(Path(args[0]).read_text(encoding="utf-8")))
    path = find_note(data["note"])
    meta, body = read(path)
    if meta.get("status") == "draft" and "--force" not in args:
        sys.exit(f"still a draft: {path.stem} (mark it finished in the dashboard first, or use --force)")
    if is_done(meta) and "--force" not in args:
        sys.exit(f"already done: {path.stem} (use --force to re-apply)")
    books = textbooks()
    first_pdf = next((s.strip("[]") for s in meta.get("slides") or [] if Path(s.strip("[]")).name not in books), None)
    x = lambda s: expand_pages(s, first_pdf)  # noqa: E731
    cards = topic_cards()
    new_files: dict = {}
    course = str(meta.get("course") or "").strip("[]")

    # corrections first (exact text, outside the log)
    log = []
    for c in data.get("corrections") or []:
        n = body.count(c["old"])
        if n != 1:
            raise SystemExit(f"correction not applied, '{short(c['old'], 60)}' found {n}× in {path.stem}")
        body = body.replace(c["old"], c["new"])
        log.append(f"> - **{c['section']}:** ~~{short(c['old'])}~~ → {short(c['new'])}  \n>   *Why:* {x(c['why'])}")

    if project:
        course = ""  # a project's own note is not a course
    titles = [upsert_card(c, path.stem, course, [] if not project else [path.parent.name], cards, new_files)
              for c in data.get("cards") or []]
    if project:  # every topic a project used links back to the project
        for t in data.get("topics") or []:
            if not any(k(t) == k(x) for x in titles):
                titles.append(upsert_card({"title": t}, path.stem, "", [path.parent.name], cards, new_files))
    def canon(t):
        for ct in cards:
            if k(t) == k(ct):
                return ct
        for ct, (_, cm, _) in cards.items():
            if k(t) in {k(a) for a in (cm.get("aliases") or [])}:
                return ct
        return None
    topic_titles = list(dict.fromkeys(titles + [canon(t) or t for t in data.get("topics") or []]))
    missing = [t for t in topic_titles if canon(t) is None]
    if missing:
        raise SystemExit(f"topics without a card (add them to 'cards'): {missing}")
    meta["topics"] = [f"[[{t}]]" for t in topic_titles]

    if project:
        if data.get("one_line"):
            body = re.sub(r"\*\*In one line:\*\*.*", f"**In one line:** {data['one_line']}", body, count=1)
        if data.get("where_used"):
            wu = "\n".join(f"- [[{t}]]: {w}" for t, w in data["where_used"])
            body = re.sub(r"(\*\*Where each topic was used:\*\*\n)\n?", lambda m: m.group(1) + wu + "\n\n", body, count=1)
    elif meta.get("type") == "lecture":
        if data.get("key_terms"):
            body = section_replace(body, "Key terms", "\n".join(f"- [[{t}]]: {g}" for t, g in data["key_terms"]))
        if data.get("digest"):
            body = section_replace(body, "Slides digest", "\n".join(f"- {x(d)}" for d in data["digest"]))
        if data.get("ai_summary"):
            src = "the slides and my notes" if meta.get("notes_words") or "notes_words" not in meta else "the slides"  # new-format notes have no notes_words
            call = (f"> [!abstract] AI-generated summary (from {src}, {TODAY})\n" +
                    "\n".join("> " + l if l.strip() else ">" for l in x(data["ai_summary"]).splitlines()))
            m = re.search(r"(^## Summary\n)(.*?)(?=^## )", body, re.S | re.M)
            old = m.group(2).strip()
            old = "" if old.startswith("> [!todo]") else old
            body = body[:m.start(2)] + "\n" + call + ("\n\n" + old if old else "") + "\n\n" + body[m.end(2):]
            meta["summary_source"] = "ai" if not old else "notes+ai"
    else:  # exam-prep / course-page: linked topics section
        body = re.sub(r"\n## Linked topics\n.*?(?=^## |\Z)", "\n", body, flags=re.S | re.M).rstrip("\n")
        body += "\n\n## Linked topics\n\n" + "\n".join(f"- [[{t}]]" for t in topic_titles) + "\n"

    if log:
        body = re.sub(r"\n## Corrections\n.*\Z", "\n", body, flags=re.S).rstrip("\n")
        body += ("\n\n## Corrections\n\n> [!warning]- " + f"{len(log)} correction{'s' if len(log) > 1 else ''} "
                 "made while processing (original shown struck through)\n" + "\n".join(log) + "\n")
        meta["corrections"] = len(log)
    meta.pop("migration", None); meta.pop("migrated", None)
    meta["processed"] = True
    meta["processed_on"] = TODAY

    # all validated: write
    n_new = sum(1 for p in new_files if not p.exists())
    for p, (m, b) in new_files.items():
        write(p, m, b)
    write(path, meta, body)
    print(f"ok {path.stem}: {len(topic_titles)} topics ({n_new} new cards), "
          f"{len(log)} corrections, ai_summary={'yes' if data.get('ai_summary') else 'no'}")


def course_done(args):
    course = nfc(" ".join(args))
    cpath = next(p for p in ROOT.glob("Degrees/**/*.md") if nfc(p.stem) == course)
    meta, body = read(cpath)
    pend, topics_ = [], []
    for p in cpath.parent.glob("*.md"):
        m, _ = read(p)
        if p == cpath:
            continue
        if not is_done(m):
            pend.append(p.stem)
        topics_ += [t for t in m.get("topics") or [] if t not in topics_]
    if pend:
        sys.exit(f"not finished, pending: {pend}")
    body = re.sub(r"\n## Topics\n.*?(?=^## |\Z)", "\n", body, flags=re.S | re.M).rstrip("\n")
    body += "\n\n## Topics\n\n" + "\n".join(f"- {t}" for t in topics_) + "\n"
    meta.pop("migration", None); meta.pop("migrated", None)
    meta["processed"] = True
    meta["processed_on"] = TODAY
    write(cpath, meta, body)
    print(f"course done: {course} ({len(topics_)} topics)")


def check(_args):
    """Unresolved links and unreadable frontmatter in Degrees/, Topics/, Projects/."""
    md = [p for d in ("Degrees", "Topics", "Projects") for p in ROOT.glob(f"{d}/**/*.md")]
    names = {nfc(p.stem) for p in md} | {nfc(p.stem) for p in ROOT.glob("Sessions/**/*.md")}  # session logs are link targets too
    files = {nfc(p.relative_to(ROOT).as_posix()) for p in ROOT.rglob("*") if p.is_file()}
    base = {nfc(f.rsplit("/", 1)[-1]) for f in files}
    bad, fmbad = [], []
    for p in md:
        t = p.read_text(encoding="utf-8")
        if t.startswith("---\n") and "\n---\n" not in t[3:]:
            fmbad.append(p.stem)
        t = re.sub(r"(?ms)^[ \t]*```.*?^[ \t]*```", "", t)  # links inside code are not links
        t = re.sub(r"`[^`\n]*`", "", t)
        for tgt in re.findall(r"\[\[([^\]]+)\]\]", t):
            x = nfc(tgt.split("|")[0].split("#")[0].strip())
            if x and x not in names and x not in files and x not in base:
                bad.append((p.stem, x))
    print(f"{len(md)} notes checked; unresolved links: {len(bad)}; broken frontmatter: {len(fmbad)}")
    for b_ in bad[:40]:
        print("  link", b_)
    for f in fmbad[:20]:
        print("  frontmatter", f)




if __name__ == "__main__":
    cmd, *rest = sys.argv[1:] or ["check"]
    {"packet": packet, "slides": slides, "topics": topics,
     "apply": apply, "project": lambda a: apply(a, project=True),
     "course-done": course_done, "check": check}[cmd](rest)
