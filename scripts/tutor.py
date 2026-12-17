#!/usr/bin/env python3
"""Tutor bookkeeping for the Knowledge vault. Run from the vault root.

  python3 _meta/scripts/tutor.py today                       # today's queue / exam sets / edge pick (from the dashboard)
  python3 _meta/scripts/tutor.py card "<title or alias>"     # path, review state and connections of one card
  python3 _meta/scripts/tutor.py course "<course>"           # lectures, slides and cards of a course
  python3 _meta/scripts/tutor.py start <kind> "<title>" [--structure hub|chain] [--cards "A|B|C"] [--course "<course>"]
                                                             # create the session log Sessions/<date> <title>.md, print its path
  python3 _meta/scripts/tutor.py log "<session path>" --file _meta/tmp/log.md   # append the drafted markdown to the session log (draft is deleted)
  python3 _meta/scripts/tutor.py log "<session path>" <<'EOF'   # (same, from stdin)
  ...markdown...
  EOF
  python3 _meta/scripts/tutor.py review "<card>" <points 0-15> [--session "<path>"] [--cap <days>] [--note "<text>"] [--conf unsure|fairly|sure]
                                                             # schedule the card (first back after 3–7 days, then × ease) and record the score in the session log
  python3 _meta/scripts/tutor.py finish "<session path>" --file _meta/tmp/log.md   # closing summary from the draft; marks the session complete
  python3 _meta/scripts/tutor.py finish "<session path>" <<'EOF'   # (same, from stdin)
  ...summary markdown...
  EOF
  python3 _meta/scripts/tutor.py beyond "<card>" --file _meta/tmp/log.md   # edge: add facts (with sources) to ## Beyond my notes, mark the card frontier
  python3 _meta/scripts/tutor.py pocket                         # Pocket (Pocket.md on the phone): count its answers lightly into the schedule (runs by itself before today/start/day)
  python3 _meta/scripts/tutor.py canvas "<session path>" now|board --file _meta/tmp/log.md   # live canvas: set the Now / Board block
  python3 _meta/scripts/tutor.py canvas "<session path>" status "<line>" [--card "<card>"]  # status line + current card
  python3 _meta/scripts/tutor.py canvas "<session path>" park "<tangent>"   # add to the parking lot
  python3 _meta/scripts/tutor.py canvas "<session path>" answer             # read (and clear) what the student typed in Your answer
  python3 _meta/scripts/tutor.py time "<session path>"           # (re)compute the study time from the Claude Code transcript
  python3 _meta/scripts/tutor.py break "<session path>"          # /break: start a break, or end the running one (break time is not study time)
  python3 _meta/scripts/tutor.py interest "<card>" starred|normal|less|ignored
  python3 _meta/scripts/tutor.py day [YYYY-MM-DD|today|yesterday]   # what was studied that day: sessions, cards, scores, log outline (for /recap)
  python3 _meta/scripts/tutor.py start recap "Recap <date>" --of <date> --cards "A|B"   # recap log, linked to that day's sessions
  python3 _meta/scripts/tutor.py digest-day [YYYY-MM-DD|today|yesterday]   # lectures with notes to digest that day (/digest day mode)
  python3 _meta/scripts/tutor.py digest-show "<lecture>"     # the not-yet-digested part of a lecture's notes, earlier summary parts
  python3 _meta/scripts/tutor.py digest-save "<lecture>" --file _meta/tmp/log.md [--session "<path>"] [--upto "<heading>"]   # --upto: mark digested only up to that notes heading (stopping early)
                                                             # add the drafted summary as the next Summary part; marks the notes digested up to here
  python3 _meta/scripts/tutor.py digest-theme "<lecture>" --theme "<notes heading>" --file _meta/tmp/log.md   # save one corrected theme into today's Summary part; progress moves past that theme
  python3 _meta/scripts/tutor.py digest-check "<lecture>" <right 0-3>   # after a digest part: 3 retrieval questions → weak/good/strong (caps its cards' first interval at 3/5/7 days)
  python3 _meta/scripts/tutor.py lecture-finish "<lecture>"  # status: finished, slide PDFs filed under Slides/<course>/ (idempotent)
  python3 _meta/scripts/tutor.py lecture-recapped "<lecture>"   # mark a lecture recapped today (after a one-lecture /exam recap)
  python3 _meta/scripts/tutor.py reschedule [--dry]               # one-off: move cards still on the old 1-day step to the new first interval
  python3 _meta/scripts/tutor.py commands                    # list the tutor's slash commands
"""
import hashlib
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import note_tool as nt  # noqa: E402


def atomic_write(path, text, encoding="utf-8"):
    """Write to a temporary file next to `path`, check it, then swap it in, so a crash never leaves half a note."""
    import os, tempfile
    path = Path(path)
    fd, tmp = tempfile.mkstemp(prefix="." + path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding=encoding, newline="") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        if Path(tmp).read_text(encoding=encoding) != text:
            raise IOError(f"read-back mismatch for {path}")
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)

ROOT = Path(".")
TODAY = date.today().isoformat()
STATE = ROOT / "_meta/dashboard/state.json"


def find_card(name: str):
    cards = nt.topic_cards()
    key = nt.k(name.strip().strip("[]"))
    for t, v in cards.items():
        if nt.k(t) == key:
            return t, v
    for t, (p, m, b) in cards.items():
        if key in {nt.k(a) for a in (m.get("aliases") or [])}:
            return t, (p, m, b)
    sys.exit(f"no topic card found for '{name}'")


def set_line(path: Path, key: str, value):
    """Edit one frontmatter line in place, keeping the JSON-style values the vault uses."""
    t = path.read_text(encoding="utf-8")
    head, sep, body = t[4:].partition("\n---\n")
    v = "" if value is None else (str(value) if isinstance(value, (int, float)) or re.fullmatch(r"[A-Za-z0-9_.\-]+", str(value)) else json.dumps(value, ensure_ascii=False))
    line = f"{key}: {v}".rstrip()
    if re.search(rf"(?m)^{re.escape(key)}:.*$", head):
        head = re.sub(rf"(?m)^{re.escape(key)}:.*$", lambda _: line, head, count=1)
    else:
        head = head + "\n" + line
    atomic_write(path, "---\n" + head + sep + body, encoding="utf-8")


# ------------------------------------------------------------------ today
def today(_a):
    if STATE.exists():
        s = json.loads(STATE.read_text(encoding="utf-8"))
        if s.get("date") == TODAY:
            print(json.dumps(s, ensure_ascii=False, indent=1))
            return
        print(f"# note: the dashboard state is from {s.get('date')}; open the dashboard once to refresh today's queue. Fallback below.\n")
    cards = nt.topic_cards()
    due, new = [], []
    for t, (p, m, b) in cards.items():
        if m.get("interest") == "ignored":
            continue
        d = str(m.get("review_due") or "")
        if d and d <= TODAY:
            due.append((d, t))
        elif not d and not m.get("review_count"):
            new.append(t)
    due.sort()
    print(json.dumps({"date": TODAY, "fallback": True, "due": [t for _, t in due][:15], "new_sample": new[:10]}, ensure_ascii=False, indent=1))


# ------------------------------------------------------------------ card / course
def card(a):
    t, (p, m, b) = find_card(a[0])
    print(f"# {t}\npath: {p}")
    for k in ("interest", "review_due", "review_interval_days", "review_last_score", "review_count", "review_ease", "introduced_in", "courses", "projects", "related"):
        print(f"{k}: {json.dumps(m.get(k), ensure_ascii=False)}")


def course(a):
    name = a[0].strip("[]")
    hits = [p for p in ROOT.glob("Degrees/**/*.md") if p.stem == name]
    if not hits:
        sys.exit(f"course not found: {name}")
    cp = hits[0]
    cm, _ = nt.read(cp)
    print(f"# {name}\npath: {cp}\nexam_date: {cm.get('exam_date')}\n")
    lects = []
    for p in cp.parent.glob("*.md"):
        m, _ = nt.read(p)
        if m.get("type") == "lecture":
            lects.append((m.get("lecture") or 0, p, m))
    skipped = set()
    for no, p, m in sorted(lects, key=lambda x: x[0]):
        aside = str(m.get("ignored")).lower() == "true"  # set aside on the dashboard: no digest, processing or exam prep
        if aside:
            skipped.add(p.stem)
        print(f"L{int(no):02d} [{'set aside' if aside else (m.get('status') or ('processed' if str(m.get('processed')).lower() == 'true' else ''))}] {p.stem}\n    slides: {m.get('slides')}\n    topics: {m.get('topics')}")
    keep_topics = {str(x).strip("[]") for no, p, m in lects if p.stem not in skipped for x in (m.get("topics") or [])}
    aside_topics = {str(x).strip("[]") for no, p, m in lects if p.stem in skipped for x in (m.get("topics") or [])} - keep_topics
    cards = [t for t, (p, m, b) in nt.topic_cards().items() if f"[[{name}]]" in (m.get("courses") or []) and t not in aside_topics]
    if skipped:
        print(f"\nset aside (leave out of exam prep, mocks and recaps): {', '.join(sorted(skipped))}")
    print(f"\ncards ({len(cards)}): " + ", ".join(sorted(cards)))
    # old exams and resources added on the course card (exam_files / resources on the course note), then old exams
    # recognised by their file name in Slides/<course>/
    def files_of(key):
        v = cm.get(key) or []
        names = [str(x).strip().strip('"').removeprefix("[[").removesuffix("]]").split("|")[0] for x in (v if isinstance(v, list) else [v])]
        out = []
        for n in names:
            hit = next(iter(ROOT.glob(f"Slides/**/{n}")), None) or next(iter(ROOT.glob(f"**/{n}")), None)
            out.append(str(hit.relative_to(ROOT)) if hit else f"{n} (not found)")
        return out
    tagged, resources = files_of("exam_files"), files_of("resources")
    sd = ROOT / "Slides" / name
    named = [str((sd / f.name).relative_to(ROOT)) for f in sd.glob("*") if re.search(r"exam|klausur|mock|probe|past", f.name, re.I)] if sd.exists() else []
    exams = tagged + [x for x in named if x not in tagged and x not in resources]
    print("old exams: " + (", ".join(exams) or "none"))
    print("resources: " + (", ".join(resources) or "none"))


# ------------------------------------------------------------------ session log
def opt(a, flag, default=None):
    if flag in a:
        i = a.index(flag)
        return a[i + 1] if i + 1 < len(a) else default
    return default


DRAFT = Path("_meta/tmp/log.md")


def text_in(a):
    """Text to append: from --file (default draft, deleted after reading), else from stdin."""
    f = opt(a, "--file")
    if f is not None or (sys.stdin.isatty() and DRAFT.exists()):
        fp = Path(f) if f else DRAFT
        if not fp.exists():
            sys.exit(f"no draft at {fp}: write the text there first")
        txt = fp.read_text(encoding="utf-8").strip()
        fp.unlink()
        return txt
    return "" if sys.stdin.isatty() else sys.stdin.read().strip()


def find_planned(kind: str, cards):
    """Today's canvas the dashboard opened for this kind of session (status: planned), best card overlap first."""
    best = None
    for p in (ROOT / "Sessions").glob(f"{TODAY} *.md") if (ROOT / "Sessions").exists() else []:
        m, _ = nt.read(p)
        if m.get("status") != "planned" or str(m.get("kind")) != kind:
            continue
        topics = {str(t).strip("[]") for t in m.get("topics") or []}
        key = (len(topics & set(cards)), p.stat().st_mtime)
        if best is None or key > best[0]:
            best = (key, p)
    return best[1] if best else None


def start(a):
    kind, title = a[0], a[1]
    structure = opt(a, "--structure")
    cards = [c.strip() for c in (opt(a, "--cards") or "").split("|") if c.strip()]
    crs = opt(a, "--course")
    of = opt(a, "--of")
    lects = [x.strip() for x in (opt(a, "--lectures") or "").split("|") if x.strip()]
    planned = find_planned(kind, cards)
    if planned:  # the dashboard already opened this session's canvas: start in that file
        set_line(planned, "status", "running")
        set_line(planned, "started", datetime.now().strftime("%Y-%m-%dT%H:%M"))
        for k_ in ("planned_cmd", "planned_at"):
            set_line(planned, k_, "")
        if structure:
            set_line(planned, "structure", structure)
        if crs:
            set_line(planned, "course", f"[[{crs.strip('[]')}]]")
        if lects:
            set_line(planned, "lectures", [f"[[{x}]]" for x in lects])
        if cards:
            set_line(planned, "topics", [f"[[{c}]]" for c in cards])
            t = planned.read_text(encoding="utf-8")
            atomic_write(planned, section_set(t, "Cards", "\n".join(f"- [[{c}]]" for c in cards), before="Now"), encoding="utf-8")
        print(planned)
        return
    safe = re.sub(r'[\\/:#^|\[\]?*"<>]', "-", title).strip()
    d = ROOT / "Sessions"
    d.mkdir(exist_ok=True)
    p = d / f"{TODAY} {safe}.md"
    n = 2
    while p.exists():
        p = d / f"{TODAY} {safe} ({n}).md"
        n += 1
    fm = ["---", "type: session", f"date: {TODAY}", f"kind: {kind}"]
    if structure:
        fm.append(f"structure: {structure}")
    if crs:
        fm.append(f'course: "[[{crs.strip("[]")}]]"')
    if of:
        fm += [f"recap_date: {of}", f"recap_of: {json.dumps([f'[[{s.stem}]]' for s in day_sessions(of)], ensure_ascii=False)}"]
    if lects:
        fm.append(f"lectures: {json.dumps([f'[[{x}]]' for x in lects], ensure_ascii=False)}")
    fm += [f"topics: {json.dumps([f'[[{c}]]' for c in cards], ensure_ascii=False)}", f"started: {datetime.now().strftime('%Y-%m-%dT%H:%M')}", "status: running", "---"]
    body = [f"# {title}", "", f"_{kind} session · {TODAY}_" + (f" · {structure}" if structure else ""), ""]
    if lects:
        body += ["## Lectures", ""] + [f"- [[{x}]]" for x in lects] + [""]
    if cards:
        body += ["## Cards", ""] + [f"- [[{c}]]" for c in cards] + [""]
    # the live canvas: blocks the tutor rewrites in place while the session runs (see `canvas`)
    body += ["## Now", "", "## Board", "", "## Your answer", "", ANSWER_HINT, "", "## Parking lot", ""]
    body += ["## Log", "", "## Scores", "", "| Card | Score | Next review |", "|---|---|---|", "", "## Summary", ""]
    atomic_write(p, "\n".join(fm) + "\n" + "\n".join(body), encoding="utf-8")
    print(p)


ANSWER_HINT = "%% type or paste here, then say \"see canvas\" %%"
CANVAS_BLOCKS = ("Now", "Board", "Your answer")


def section_span(text: str, heading: str):
    m = re.search(rf"(?m)^## {re.escape(heading)}\n", text)
    if not m:
        return None
    nxt = re.search(r"(?m)^## ", text[m.end():])
    return m.start(), m.end(), m.end() + (nxt.start() if nxt else len(text) - m.end())


def section_set(text: str, heading: str, content: str, before: str = "Log") -> str:
    """Replace a ## section's content (create it before `before` if missing)."""
    sp = section_span(text, heading)
    block = f"## {heading}\n\n" + (content.rstrip() + "\n\n" if content.strip() else "")
    if sp:
        return text[:sp[0]] + block + text[sp[2]:]
    b = section_span(text, before)
    return text[:b[0]] + block + text[b[0]:] if b else text.rstrip() + "\n\n" + block


def beyond(a):
    """Edge reading list: add what was learned beyond the notes to the card's ## Beyond my notes (each fact with its
    source), date-stamped, and mark the card as a frontier card."""
    title, (p, m, b) = find_card(a[0])
    add = text_in(a)
    if not add:
        sys.exit("empty draft")
    lines = [l if l.lstrip().startswith(("-", "*")) else f"- {l}" for l in add.strip().splitlines() if l.strip()]
    t = p.read_text(encoding="utf-8")
    block = f"*{date.today().strftime('%-d %b %Y')} · edge session*\n" + "\n".join(lines)
    sp = section_span(t, "Beyond my notes")
    if sp:
        t = t[:sp[2]].rstrip() + "\n\n" + block + "\n\n" + t[sp[2]:]
    else:
        anchor = section_span(t, "Sessions") or section_span(t, "Connections")
        new = f"## Beyond my notes\n\n{block}\n\n"
        t = t[:anchor[0]] + new + t[anchor[0]:] if anchor else t.rstrip() + "\n\n" + new
    atomic_write(p, t, encoding="utf-8")
    set_line(p, "frontier", "true")
    print(f"{title}: {len(lines)} item(s) added to Beyond my notes; marked frontier")


def canvas(a):
    """The live session canvas: one file the tutor rewrites block by block while the student watches it in Obsidian.
    canvas "<session>" now --file …      the question being asked (a callout; core truths in a folded callout)
    canvas "<session>" board --file …    what is being explained, drawn: a table, a mermaid diagram, a formula
    canvas "<session>" status "<line>" [--card "<card>"]   the status line, and the card being worked on
    canvas "<session>" park "<tangent>"  add a tangent to the parking lot
    canvas "<session>" answer            print what the student typed into Your answer, then clear it
    canvas "<session>" clear now|board"""
    p, what = Path(a[0]), a[1]
    t = p.read_text(encoding="utf-8")
    if what in ("now", "board"):
        add = text_in(a)
        t = section_set(t, what.capitalize(), re.sub(r"(?m)^#{1,2} ", "### ", add), before="Your answer" if what == "board" else "Board")
        atomic_write(p, t, encoding="utf-8")
        if what == "now":
            set_line(p, "now_at", datetime.now().strftime("%Y-%m-%dT%H:%M:%S"))
        print(f"canvas {what} set ({len(add)} chars)")
    elif what == "status":
        set_line(p, "status_line", a[2] if len(a) > 2 and not a[2].startswith("--") else "")
        card_ = opt(a, "--card")
        if card_:
            set_line(p, "current", f"[[{card_.strip('[]')}]]")
        print("status set")
    elif what == "park":
        line = " ".join(x for x in a[2:] if x)
        atomic_write(p, section_append(t, "Parking lot", f"- {line}"), encoding="utf-8")
        print("parked")
    elif what == "answer":
        sp = section_span(t, "Your answer")
        ans = t[sp[1]:sp[2]].replace(ANSWER_HINT, "").strip() if sp else ""
        print(ans or "(Your answer is empty)")
        if sp and ans:
            # never just clear it: what he wrote is kept in the Log (with the time), then the block is emptied
            t = section_append(t, "Log", f"\n> [!quote] Your answer · {datetime.now().strftime('%H:%M')}\n" + "\n".join("> " + x for x in ans.splitlines()))
            atomic_write(p, section_set(t, "Your answer", ANSWER_HINT, before="Parking lot"), encoding="utf-8")
    elif what == "clear":
        atomic_write(p, section_set(t, a[2].capitalize(), ""), encoding="utf-8")
        print(f"cleared {a[2]}")
    else:
        sys.exit(canvas.__doc__)


def section_append(text: str, heading: str, add: str) -> str:
    m = re.search(rf"(?m)^## {re.escape(heading)}\n", text)
    if not m:
        return text.rstrip() + f"\n\n## {heading}\n\n{add}\n"
    nxt = re.search(r"(?m)^## ", text[m.end():])
    end = m.end() + (nxt.start() if nxt else len(text) - m.end())
    block = text[m.end():end].rstrip()
    return text[:m.end()] + (block + "\n" if block else "\n") + add.rstrip() + "\n\n" + text[end:]


def log(a):
    p = Path(a[0])
    add = text_in(a)
    if not add:
        return
    add = re.sub(r"(?m)^#{1,2} ", "### ", add)  # keep the log's own structure: everything stays inside ## Log, in order
    t = p.read_text(encoding="utf-8")
    atomic_write(p, section_append(t, "Log", add + "\n"), encoding="utf-8")
    print(f"logged {len(add)} chars")


# ------------------------------------------------------------------ scheduling
# Spaced for learning many new cards at once: a new card first comes back after 3–7 days (by score), then the
# interval grows by the ease (×1.3 when it was easy, ×0.8 when it was a struggle). Below 7 points it is relearned
# soon (1–2 days). Intervals from 4 days on get ±10 % jitter so cards learned together don't all fall due on one day.
FIRST = ((13, 7), (10, 5), (7, 3))  # (from points, days) for a card's first passed review
MAX_DAYS = 180


def next_interval(title: str, q: int, prev: int, ef: float, day: str = None) -> int:
    if q < 7:
        return 1 if q < 4 else 2
    if prev <= 2:  # new, or coming back from a lapse
        iv = next(d for lo, d in FIRST if q >= lo)
    else:
        f = 1.3 if q >= 13 else 1.0 if q >= 10 else 0.8
        iv = max(prev + 2, round(prev * ef * f))
    if iv >= 4:
        h = int(hashlib.md5(f"{title}|{day or TODAY}".encode()).hexdigest()[:6], 16) / 0xFFFFFF  # stable per card and day
        iv = round(iv * (0.9 + 0.2 * h))
    return min(iv, MAX_DAYS)


def reschedule(a):
    """One-off: cards still on the old 1-day step get the interval the new rules would have given them."""
    dry = "--dry" in a
    n = 0
    for t, (p, m, b) in nt.topic_cards().items():
        last, due = str(m.get("review_last") or "")[:10], str(m.get("review_due") or "")[:10]
        prev, q = int(m.get("review_interval_days") or 0), m.get("review_last_score")
        if prev != 1 or q in (None, "") or not last or not due or due < TODAY:
            continue
        q = int(q)
        iv = next_interval(t, q, 0, 2.5, last)
        if iv <= 1:
            continue
        new_due = (date.fromisoformat(last) + timedelta(days=iv)).isoformat()
        if new_due <= due:
            continue
        print(f"{t}: {q}/15 · {due} → {new_due} ({iv} d)")
        n += 1
        if not dry:
            set_line(p, "review_interval_days", iv)
            set_line(p, "review_due", new_due)
    print(f"{n} card{'s' if n != 1 else ''} {'would be ' if dry else ''}rescheduled")


def review(a):
    title, (p, m, b) = find_card(a[0])
    q = max(0, min(15, int(a[1])))  # German 15-point scale (Oberstufe); 15–13 = 1, … 3–1 = 5, 0 = 6
    qs = q / 3  # SM-2 quality 0–5
    cap = opt(a, "--cap")
    sess = opt(a, "--session")
    note = opt(a, "--note") or ""
    conf = (opt(a, "--conf") or "").lower().strip()
    conf = {"unsure": "unsure", "fairly": "fairly sure", "fairly sure": "fairly sure", "fairly-sure": "fairly sure", "sure": "sure"}.get(conf, "")
    if conf:
        note = (note + " · " if note else "") + f"felt {conf}"
    ef = float(m.get("review_ease") or 2.5)
    n = int(m.get("review_count") or 0)
    prev = int(m.get("review_interval_days") or 0)
    interval = next_interval(title, q, prev, ef)
    if n == 0 and q >= 7:  # first passed review: the digest check of its lecture caps the first interval
        cd = lecture_check_days(m)
        if cd:
            interval = min(interval, cd)
    ef = max(1.3, ef + 0.1 - (5 - qs) * (0.08 + (5 - qs) * 0.02))
    if cap:
        interval = max(1, min(interval, int(cap)))
    due = (date.today() + timedelta(days=interval)).isoformat()
    for k_, v in (("review_last_score", q), ("review_count", n + 1), ("review_interval_days", interval), ("review_due", due), ("review_ease", round(ef, 2)), ("review_last", TODAY)):
        set_line(p, k_, v)
    if conf:  # confidence before answering, kept to compare with the points later (sure but < 7, unsure but ≥ 10)
        set_line(p, "review_confidence", conf)
        log_p = ROOT / "_meta/kv-tools/confidence.json"
        try:
            rows = json.loads(log_p.read_text(encoding="utf-8")) if log_p.exists() else []
        except Exception:
            rows = []
        rows.append({"date": TODAY, "card": title, "confidence": conf, "points": q})
        log_p.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(log_p, json.dumps(rows[-2000:], ensure_ascii=False, indent=0), encoding="utf-8")
    if sess:
        sp = Path(sess)
        t = sp.read_text(encoding="utf-8")
        row = f"| [[{title}]] | {q} | {due} ({interval} d){' · ' + note if note else ''} |"
        if "| Card | Score | Next review |" in t:
            t = re.sub(r"(\| Card \| Score \| Next review \|\n\|---\|---\|---\|\n(?:\|.*\|\n)*)", lambda x: x.group(1) + row + "\n", t, count=1)
        else:
            t = section_append(t, "Scores", "| Card | Score | Next review |\n|---|---|---|\n" + row)
        sm, sb = t[4:].split("\n---\n", 1)
        if f"[[{title}]]" not in sm:
            topics = re.search(r"(?m)^topics: (.*)$", sm)
            lst = json.loads(topics.group(1)) if topics else []
            lst.append(f"[[{title}]]")
            sm = re.sub(r"(?m)^topics: .*$", "topics: " + json.dumps(lst, ensure_ascii=False), sm) if topics else sm + "\ntopics: " + json.dumps(lst, ensure_ascii=False)
            t = "---\n" + sm + "\n---\n" + sb
        atomic_write(sp, t, encoding="utf-8")
        # the card links back to the session
        body = p.read_text(encoding="utf-8")
        link = f"- [[{sp.stem}]] · {q}/15"
        if f"[[{sp.stem}]]" not in body:
            body = section_append(body, "Sessions", link)
            body = body.replace("_Linked session files appear in backlinks._\n", "")
            atomic_write(p, body, encoding="utf-8")
    print(f"{title}: {q}/15 → next review {due} (interval {interval} d, ease {ef:.2f}, reviews {n + 1})")


# ------------------------------------------------------------------ Pocket answers
# Pocket (Pocket.md, the phone mode) logs its multiple-choice answers to _meta/pocket/answers/answers-<date>.json and never touches cards.
# They count lightly: right first try pushes the next review out a bit, wrong brings it forward to tomorrow.
# Scores, counts and ease stay the tutor's. Merged answers are remembered in _meta/pocket/merged.json (desktop only).
def pocket(a):
    quiet = "--quiet" in a
    d = ROOT / "_meta/pocket"
    if not d.exists():
        return
    mp = d / "merged.json"
    try:
        done = set(json.loads(mp.read_text(encoding="utf-8")))
    except Exception:
        done = set()
    cards = nt.topic_cards()
    n = 0
    for f in sorted([*d.glob("answers-*.json"), *d.glob("answers/answers-*.json")]):  # answers/ is the folder that syncs both ways
        try:
            day = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for ans in day.get("answers", []):
            if not ans.get("first"):
                continue
            key = f"{day.get('date')}|{ans.get('card')}"
            if key in done or ans.get("card") not in cards:
                continue
            done.add(key)
            p, m, b = cards[ans["card"]]
            due = str(m.get("review_due") or "")[:10]
            iv = int(m.get("review_interval_days") or 0)
            ad = str(day.get("date") or TODAY)[:10]
            if ans.get("ok"):
                if not due:
                    continue  # a never-reviewed card still waits for its first real review
                bump = max(1, min(14, round(max(iv, 2) * 0.3)))
                new = (max(date.fromisoformat(due), date.fromisoformat(ad)) + timedelta(days=bump)).isoformat()
            else:
                tomorrow = (date.fromisoformat(ad) + timedelta(days=1)).isoformat()
                new = max(TODAY, min(due, tomorrow)) if due else max(TODAY, tomorrow)
            if new != due:
                set_line(p, "review_due", new)
                n += 1
                if not quiet:
                    print(f"{ans['card']}: {'right' if ans.get('ok') else 'wrong'} in Pocket · due {due or '–'} → {new}")
    atomic_write(mp, json.dumps(sorted(done), ensure_ascii=False, indent=0), encoding="utf-8")
    if not quiet or n:
        print(f"# pocket: {n} card{'s' if n != 1 else ''} rescheduled from Pocket answers")


GRADES = ["6", "5−", "5", "5+", "4−", "4", "4+", "3−", "3", "3+", "2−", "2", "2+", "1−", "1", "1+"]


def session_scores(t: str):
    """Last score per card from the session's Scores table."""
    scores = {}
    for m in re.finditer(r"(?m)^\| \[\[([^\]]+)\]\] \| (\d{1,2}) \|", t):
        scores[m.group(1)] = int(m.group(2))
    return scores


def transcript_span(p: Path, finishing: bool = False):
    """First and last message time of the Claude Code session that wrote this log (from its transcript).

    finishing: called from `finish`, i.e. the session ends right now. Its own finish call is often not
    in the transcript yet, so the end is the chat's latest message (a digest mentions the log only at
    start and finish, which otherwise gave a span of ~1 min)."""
    base = Path(os.environ.get("CLAUDE_CONFIG_DIR", Path.home() / ".claude")) / "projects"
    if not base.exists():
        return None
    needle = p.stem
    best = None
    for f in base.glob("*/*.jsonl"):
        try:
            if (datetime.now().timestamp() - f.stat().st_mtime) > 3 * 86400:
                continue
            text = f.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        if needle not in text:
            continue
        stamps = []
        done_lines = []
        latest = None  # latest message of the whole chat
        for line in text.splitlines():
            try:
                o = json.loads(line)
            except ValueError:
                continue
            if o.get("type") in ("user", "assistant") and o.get("timestamp"):
                latest = max(latest or o["timestamp"], o["timestamp"])
            # only messages that mention this log, so several sessions in one chat don't share a span
            if o.get("type") in ("user", "assistant") and o.get("timestamp") and needle in line:
                stamps.append(o["timestamp"])
                if "session complete" in line:
                    done_lines.append((o["timestamp"], line))
        if stamps:
            # a finished session ends at its own "session complete" message; later mentions (checks, reads) don't count
            done = [ts for ts, ln in done_lines if ts in stamps]
            end = min(done) if done else max(stamps)
            if finishing and not done and latest:
                end = max(end, latest)
            s = (min(stamps), end)
            if best is None or s[1] > best[1]:
                best = s
    if not best:
        return None
    parse = lambda x: datetime.fromisoformat(x.replace("Z", "+00:00")).astimezone()  # noqa: E731
    return parse(best[0]), parse(best[1])


def set_time(p: Path, finishing: bool = False):
    m, _ = nt.read(p)
    span = transcript_span(p, finishing)
    if span:
        st, en = span
        src = "transcript"
    elif m.get("minutes"):
        print(f"study time: {m.get('minutes')} min (already recorded; no transcript found)")
        return
    else:
        try:
            st = datetime.fromisoformat(str(m.get("started"))).astimezone()
        except ValueError:
            print("no start time and no transcript found; study time not recorded")
            return
        en = datetime.now().astimezone()
        src = "log start → now"
    paused = float(m.get("break_minutes") or 0)  # finished breaks (/break) don't count as study time
    if m.get("break_started"):  # a break still open: count until it began
        try:
            bs = datetime.fromisoformat(str(m.get("break_started"))).astimezone()
            paused += max(0, (en - bs).total_seconds() / 60)
        except ValueError:
            pass
    minutes = max(1, round((en - st).total_seconds() / 60 - paused))
    set_line(p, "started", st.strftime("%Y-%m-%dT%H:%M"))
    set_line(p, "ended", en.strftime("%Y-%m-%dT%H:%M"))
    set_line(p, "minutes", minutes)
    print(f"study time: {minutes} min ({src})")


def finish(a):
    p = Path(a[0])
    add = text_in(a)
    t = p.read_text(encoding="utf-8")
    if add:
        t = section_append(t, "Summary", re.sub(r"(?m)^#{1,2} ", "### ", add))
    sp = section_span(t, "Your answer")  # an answer nobody read yet is never thrown away: it moves into the Log
    left = t[sp[1]:sp[2]].replace(ANSWER_HINT, "").strip() if sp else ""
    if left:
        t = section_append(t, "Log", "\n> [!quote] Your answer (not read in the session)\n" + "\n".join("> " + x for x in left.splitlines()))
    for h in CANVAS_BLOCKS:  # the canvas becomes the log: live blocks go, the parking lot stays (if used)
        sp = section_span(t, h)
        if sp:
            t = t[:sp[0]] + t[sp[2]:]
    sp = section_span(t, "Parking lot")
    if sp and not t[sp[1]:sp[2]].strip():
        t = t[:sp[0]] + t[sp[2]:]
    atomic_write(p, t, encoding="utf-8")
    for k_ in ("status_line", "current", "now_at"):
        set_line(p, k_, "")
    sc = session_scores(t)
    if sc:
        set_line(p, "score_avg", round(sum(sc.values()) / len(sc), 1))
    set_line(p, "status", "complete")
    set_time(p, finishing=True)
    m, _ = nt.read(p)
    for ref in m.get("recap_of") or []:  # a recap links back from the sessions it recaps
        sp = ROOT / "Sessions" / (str(ref).strip("[]") + ".md")
        if sp.exists() and f"[[{p.stem}]]" not in sp.read_text(encoding="utf-8"):
            atomic_write(sp, section_append(sp.read_text(encoding="utf-8"), "Recap", f"- [[{p.stem}]]"), encoding="utf-8")
    print(f"session complete: {p}")


def time_cmd(a):
    set_time(Path(a[0]))


def break_cmd(a):
    """Toggle a break in a session: the first call starts it, the next ends it. Break time is left out of the study time."""
    p = Path(a[0])
    m, _ = nt.read(p)
    now = datetime.now().astimezone()
    if m.get("break_started"):
        try:
            bs = datetime.fromisoformat(str(m.get("break_started"))).astimezone()
        except ValueError:
            bs = now
        mins = max(0, round((now - bs).total_seconds() / 60))
        total = round(float(m.get("break_minutes") or 0)) + mins
        set_line(p, "break_minutes", total)
        set_line(p, "break_started", None)
        print(f"break ended {now.strftime('%H:%M')} · {mins} min (breaks this session: {total} min, not counted as study time)")
    else:
        set_line(p, "break_started", now.strftime("%Y-%m-%dT%H:%M"))
        print(f"break started {now.strftime('%H:%M')} · run break again to resume")


def interest(a):
    title, (p, m, b) = find_card(a[0])
    if a[1] not in ("starred", "normal", "less", "ignored"):
        sys.exit("interest must be starred, normal, less or ignored")
    set_line(p, "interest", a[1])
    print(f"{title}: {a[1]}")


def day_sessions(d: str):
    out = []
    for sp in sorted((ROOT / "Sessions").glob("*.md")) if (ROOT / "Sessions").exists() else []:
        m, _ = nt.read(sp)
        if m.get("type") == "session" and m.get("status") != "planned" and str(m.get("date") or sp.stem[:10])[:10] == d and m.get("kind") != "recap":
            out.append(sp)
    return sorted(out, key=lambda x: str(nt.read(x)[0].get("started") or ""))


def day(a):
    arg = (a[0] if a else "").strip().lower()
    if arg in ("", "today"):
        d = TODAY
    elif arg == "yesterday":
        d = (date.today() - timedelta(days=1)).isoformat()
    else:
        d = arg
    sess = day_sessions(d)
    if not sess and not a:  # nothing today: fall back to the latest day with sessions
        days = sorted({str(nt.read(sp)[0].get("date") or sp.stem[:10])[:10] for sp in (ROOT / "Sessions").glob("*.md")} - {""})
        days = [x for x in days if x <= TODAY]
        if days:
            d = days[-1]
            sess = day_sessions(d)
            print(f"# no session today; latest day with sessions: {d}\n")
    if not sess:
        sys.exit(f"no sessions on {d}")
    print(f"# Sessions on {d}\n")
    cards = []
    for sp in sess:
        m, body = nt.read(sp)
        t = sp.read_text(encoding="utf-8")
        sc = session_scores(t)
        print(f"## {sp}\nkind: {m.get('kind')} · status: {m.get('status')} · minutes: {m.get('minutes')} · score_avg: {m.get('score_avg')}")
        for c in [str(x).strip("[]") for x in (m.get("topics") or [])]:
            print(f"- {c}: {sc.get(c, 'not scored')}" + ("/15" if c in sc else ""))
            if c not in cards:
                cards.append(c)
        outline = re.findall(r"(?m)^#{3,4} (.+)$", t)
        if outline:
            print("log outline: " + " / ".join(outline))
        summ = re.search(r"(?ms)^## Summary\n(.*?)(?=^## |\Z)", t)
        if summ and summ.group(1).strip():
            print("summary:\n" + summ.group(1).strip())
        print()
    print("# Cards")
    allc = nt.topic_cards()
    for c in cards:
        if c not in allc:
            continue
        p, m, b = allc[c]
        one = re.search(r"\*\*In one line:\*\*\s*(.*)", b)
        print(f"- {c} ({p}): {one.group(1).strip() if one else ''}")
    print(f'\n--cards "{"|".join(c for c in cards if c in allc)}"')


# ------------------------------------------------------------------ lecture digest
MARK = re.compile(r"(?m)^%% digest (\d{4}-\d\d-\d\d) · part (\d+) %%$")


def lecture(name: str) -> Path:
    name = name.strip().strip("[]")
    hits = [p for p in ROOT.glob("Degrees/**/*.md") if nt.nfc(p.stem) == nt.nfc(name)]
    if not hits:  # a unique partial match is fine ("L02 - Measuring", "Measuring marine diversity")
        hits = [p for p in ROOT.glob("Degrees/**/*.md") if nt.k(name) in nt.k(p.stem) and nt.read(p)[0].get("type") == "lecture"]
    if len(hits) != 1:
        sys.exit(f"lecture not found or ambiguous: {name} ({len(hits)} hits: {', '.join(h.stem for h in hits[:6])})")
    return hits[0]


def notes_span(body: str):
    m = re.search(r"(?m)^## Notes\n", body)
    if not m:
        return None
    nxt = re.search(r"(?m)^## (?!#)", body[m.end():])
    return m.end(), m.end() + (nxt.start() if nxt else len(body) - m.end())


def undigested(body: str):
    sp = notes_span(body)
    if not sp:
        return "", 0
    notes = body[sp[0]:sp[1]]
    marks = list(MARK.finditer(notes))
    rest = notes[marks[-1].end():] if marks else notes
    rest = re.sub(r"(?m)^\*\*Slides:\*\*.*$", "", rest).strip()
    rest = "" if re.fullmatch(r"[-*\s]*", rest) else rest
    return rest, len(marks)


def fm_date(m, key="date"):
    return str(m.get(key) or "")[:10]


def digest_day(a):
    arg = (a[0] if a else "").strip().lower()
    d = TODAY if arg in ("", "today") else (date.today() - timedelta(days=1)).isoformat() if arg == "yesterday" else arg
    rows, by_day = [], {}
    for p in ROOT.glob("Degrees/**/*.md"):
        m, body = nt.read(p)
        if m.get("type") != "lecture" or str(m.get("processed")).lower() == "true" or str(m.get("ignored")).lower() == "true" or m.get("status") not in ("draft", "finished"):
            continue  # current-semester lectures only (they carry a status), not yet processed
        rest, parts = undigested(body)
        if not rest:
            continue
        mday = datetime.fromtimestamp(p.stat().st_mtime).date().isoformat()
        for day in {fm_date(m), mday}:
            by_day.setdefault(day, []).append(p)
        if d in (fm_date(m), mday):
            rows.append((str(m.get("course") or "").strip("[]"), p, m, rest, parts))
    if not rows:
        other = sorted((x for x in by_day if x and x <= TODAY), reverse=True)[:6]
        print(f"# nothing to digest on {d}")
        for x in other:
            print(f"- {x}: " + ", ".join(sorted({q.stem for q in by_day[x]})))
        if not other:
            print("no lecture has undigested notes")
        return
    print(f"# Lectures to digest on {d}\n")
    for crs, p, m, rest, parts in sorted(rows, key=lambda r: (r[0], str(r[2].get("lecture") or 0))):
        print(f"- {p.stem}\n  course: {crs} · status: {m.get('status')} · new notes: ~{len(rest.split())} words · parts so far: {parts}")
    print(f'\n--lectures "{"|".join(r[1].stem for r in rows)}"')


def digest_show(a):
    p = lecture(a[0])
    m, body = nt.read(p)
    rest, parts = undigested(body)
    print(f"# {p.stem}\npath: {p}\ncourse: {m.get('course')} · lecture {m.get('lecture')} · date {fm_date(m)} · language {m.get('language')}")
    print(f"status: {m.get('status')} · processed: {m.get('processed')} · slides: {m.get('slides')}")
    summ = re.search(r"(?ms)^## Summary\n(.*?)(?=^## |\Z)", body)
    if parts and summ and summ.group(1).strip():
        print(f"\n## Summary so far ({parts} part{'s' if parts != 1 else ''})\n{summ.group(1).strip()}")
    if not rest:
        print("\n# nothing new to digest: all notes are covered by the summary" + (" (finished: run the processing)" if m.get("status") == "finished" else ""))
        return
    print(f"\n## Notes to digest (~{len(rest.split())} words{', continuing after part ' + str(parts) if parts else ''})\n{rest}")
    themes = [hm.group(1).strip() for hm in re.finditer(r"(?m)^#{3,4} +(.+?)\s*$", rest)]
    if themes:
        print("\n## Themes still to go (save each with digest-theme --theme)\n" + "\n".join(f"- {x}" for x in themes))
    marks = capture_marks(rest)
    if any(marks.values()):
        print("\n## Capture marks in these notes")
        for key, label in (("?", "? didn't get this (open with these)"), ("!", "! sounds exam-relevant (ask about these)"), ("=", "= a definition he wrote down (check it, keep it exact)"), ("=>", "=> links to an existing card (add as related)")):
            for line in marks[key]:
                print(f"- {label.split(' ', 1)[0]} {line}")


CAPTURE = re.compile(r"^\s*(?:[-*+]\s+|\d+\.\s+)?(\?|!(?!\[)|=>|⇒)\s+(.+)$")


# a definition line: "term = meaning", an = outside equations ($…$), code, ==highlights== and arrows (=>, <=, >=, ==)
_DEF_STRIP = re.compile(r"\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`\n]*`|==[^=\n]+==|<!--[\s\S]*?-->|%%[\s\S]*?%%|\[\[[^\]]*\]\]|\]\([^)]*\)|https?://\S+")
_DEF_EQ = re.compile(r"(^|[^=<>!:≤≥])=(?![=>])")


def is_definition(line: str) -> bool:
    if re.match(r"^\s*(\||#|---|```)", line):
        return False
    return bool(_DEF_EQ.search(_DEF_STRIP.sub(" ", line)))


def capture_marks(text: str):
    """Lines the student marked while writing: ? = didn't get it, ! = exam-relevant, => = links to an existing card, and
    = definition lines (an = outside an equation, e.g. "Biomass = dry weight per area")."""
    out = {"?": [], "!": [], "=": [], "=>": []}
    text = re.sub(r"\$\$[\s\S]*?\$\$|```[\s\S]*?```", "", text)
    for line in text.splitlines():
        m = CAPTURE.match(line)
        if m:
            out["=>" if m.group(1) in ("=>", "⇒") else m.group(1)].append(m.group(2).strip())
        elif is_definition(line):
            out["="].append(re.sub(r"^\s*(?:[-*+]\s+|\d+\.\s+)", "", line).strip())
    return out


def digest_check(a):
    """Store the result of the three retrieval questions after a digest part: weak, good or strong."""
    p = lecture(a[0])
    right = max(0, min(3, int(a[1])))
    level = "strong" if right == 3 else "good" if right == 2 else "weak"
    set_line(p, "digest_check", level)
    set_line(p, "digest_checked", TODAY)
    print(f"{p.stem}: digest check {right}/3 → {level} (its cards' first interval: {CHECK_DAYS[level]} days at most)")


CHECK_DAYS = {"weak": 3, "good": 5, "strong": 7}


def lecture_check_days(m):
    """First-interval ceiling from the digest check of the lecture a card came from (None if there was none)."""
    intro = str(m.get("introduced_in") or "").strip().strip("[]").split("|")[0]
    if not intro:
        return None
    hits = [p for p in ROOT.glob("Degrees/**/*.md") if nt.nfc(p.stem) == nt.nfc(intro)]
    if len(hits) != 1:
        return None
    return CHECK_DAYS.get(str(nt.read(hits[0])[0].get("digest_check") or ""))


def digest_save(a):
    p = lecture(a[0])
    add = text_in(a)
    if not add:
        sys.exit("empty summary draft")
    t = p.read_text(encoding="utf-8")
    m, _ = nt.read(p)
    head_end = t.index("\n---\n", 4) + 5
    fmtext, body = t[:head_end], t[head_end:]
    rest, parts = undigested(body)
    n = parts + 1
    add = re.sub(r"(?m)^#{1,3} ", "#### ", add)
    part = f"### Part {n} · {date.today().strftime('%-d %b %Y')}\n\n{add}\n"
    sm = re.search(r"(?m)^## Summary\n", body)
    if sm:
        nxt = re.search(r"(?m)^## ", body[sm.end():])
        end = sm.end() + (nxt.start() if nxt else len(body) - sm.end())
        block = body[sm.end():end].strip()
        block = "" if block.startswith("> [!todo]") else block
        body = body[:sm.end()] + "\n" + (block + "\n\n" if block else "") + part + "\n" + body[end:]
    else:
        body = body.rstrip() + "\n\n## Summary\n\n" + part
    sp = notes_span(body)  # mark the notes digested up to here (or, with --upto "<heading>", only up to that heading)
    upto = opt(a, "--upto")
    if sp:
        notes = body[sp[0]:sp[1]].rstrip()
        cut = None
        if upto:
            last = max([mm.end() for mm in re.finditer(r"%% digest [^%]*%%", notes)] or [0])
            hm = [mm for mm in re.finditer(r"(?m)^#{2,4} +(.+)$", notes) if mm.start() >= last and upto.strip().lower() in mm.group(1).lower()]
            if not hm:
                sys.exit(f"--upto: no heading containing '{upto}' after the last digest marker")
            cut = hm[0].start()
        if cut is None:
            body = body[:sp[0]] + notes + f"\n\n%% digest {TODAY} · part {n} %%\n\n" + body[sp[1]:]
        else:
            body = body[:sp[0]] + notes[:cut].rstrip() + f"\n\n%% digest {TODAY} · part {n} %%\n\n" + notes[cut:] + "\n\n" + body[sp[1]:].lstrip("\n")
    atomic_write(p, fmtext + body, encoding="utf-8")
    set_line(p, "digest_parts", n)
    set_line(p, "digested", TODAY)
    set_line(p, "summary_source", "own")
    sess = opt(a, "--session")
    if sess:
        sp_ = Path(sess)
        atomic_write(sp_, section_append(sp_.read_text(encoding="utf-8"), "Log", f"### [[{p.stem}]] · part {n}\n\n{add}\n"), encoding="utf-8")
    print(f"{p.stem}: summary part {n} saved ({len(add.split())} words); notes marked digested up to " + (f"'{upto}'" if upto else "here"))


def digest_theme(a):
    """Save one corrected theme of a digest straight into the lecture note, and move the progress marker past it.
    The day's work is one Summary part (### Part N · date); each theme is a #### block in it. Saving the same theme
    again (a correction) replaces its block. The %% digest %% marker moves to the end of that theme's notes, so the
    dashboard bar and the next /digest start right after it."""
    p = lecture(a[0])
    theme = (opt(a, "--theme") or "").strip()
    if not theme:
        sys.exit("--theme \"<notes heading>\" is required")
    add = text_in(a)
    if not add:
        sys.exit("empty summary draft")
    t = p.read_text(encoding="utf-8")
    m, _ = nt.read(p)
    head_end = t.index("\n---\n", 4) + 5
    fmtext, body = t[:head_end], t[head_end:]
    sp = notes_span(body)
    if not sp:
        sys.exit("no ## Notes section in this lecture")
    notes = body[sp[0]:sp[1]]
    marks = list(MARK.finditer(notes))
    # today's part continues (its marker moves); otherwise a new part starts
    old_cut = None  # where today's marker stood (a correction of an earlier theme must not move progress back)
    if marks and marks[-1].group(1) == TODAY:
        n = int(marks[-1].group(2))
        before = notes[:marks[-1].start()].rstrip("\n") + "\n"
        old_cut = len(before.rstrip())
        notes = before + notes[marks[-1].end():].lstrip("\n")
        marks = list(MARK.finditer(notes))
    else:
        n = len(marks) + 1
    start = marks[-1].end() if marks else 0
    heads = [hm for hm in re.finditer(r"(?m)^#{3,4} +(.+?)\s*$", notes)]
    hit = [hm for hm in heads if hm.start() >= start and theme.lower() in hm.group(1).lower()]
    if not hit:
        sys.exit(f"no notes heading containing '{theme}' after the digested part")
    h = hit[0]
    nxt = [hm for hm in heads if hm.start() > h.start() and len(re.match(r"#+", hm.group(0)).group(0)) <= len(re.match(r"#+", h.group(0)).group(0))]
    cut = nxt[0].start() if nxt else len(notes.rstrip())
    if old_cut is not None and cut < old_cut:
        cut = old_cut
    mark = f"%% digest {TODAY} · part {n} %%"
    notes = notes[:cut].rstrip() + f"\n\n{mark}\n\n" + notes[cut:].lstrip("\n")
    if not notes.endswith("\n\n"):
        notes = notes.rstrip("\n") + "\n\n"
    body = body[:sp[0]] + notes + body[sp[1]:]
    # the summary: Part n, theme block #### <heading>
    title = h.group(1).strip()
    block = f"#### {title}\n\n" + re.sub(r"(?m)^#{1,4} ", "##### ", add).strip() + "\n"
    sm = re.search(r"(?m)^## Summary\n", body)
    if not sm:
        body = body.rstrip() + "\n\n## Summary\n\n"
        sm = re.search(r"(?m)^## Summary\n", body)
    nx = re.search(r"(?m)^## ", body[sm.end():])
    s_end = sm.end() + (nx.start() if nx else len(body) - sm.end())
    summ = body[sm.end():s_end].strip()
    summ = "" if summ.startswith("> [!todo]") else summ
    ph = re.search(rf"(?m)^### Part {n} · .*$", summ)
    if not ph:
        summ = (summ + "\n\n" if summ else "") + f"### Part {n} · {date.today().strftime('%-d %b %Y')}\n\n" + block
    else:
        pe = re.search(r"(?m)^### ", summ[ph.end():])
        p_end = ph.end() + (pe.start() if pe else len(summ) - ph.end())
        part = summ[ph.end():p_end]
        tb = re.search(rf"(?m)^#### {re.escape(title)}\s*$", part)
        if tb:
            te = re.search(r"(?m)^#### ", part[tb.end():])
            t_end = tb.end() + (te.start() if te else len(part) - tb.end())
            part = part[:tb.start()] + block + ("\n" if te else "") + part[t_end:]
        else:
            part = part.rstrip() + "\n\n" + block
        summ = summ[:ph.end()] + "\n\n" + part.strip() + "\n" + ("\n" + summ[p_end:] if summ[p_end:].strip() else "")
    body = body[:sm.end()] + "\n" + summ.strip() + "\n\n" + body[s_end:]
    atomic_write(p, fmtext + body, encoding="utf-8")
    set_line(p, "digest_parts", max(n, int(m.get("digest_parts") or 0)))
    set_line(p, "digested", TODAY)
    set_line(p, "summary_source", "own")
    rest, _ = undigested(nt.read(p)[1])
    left = [hm.group(1).strip() for hm in re.finditer(r"(?m)^#{3,4} +(.+?)\s*$", rest)]
    print(f"{p.stem}: '{title}' saved in part {n}; digested up to here. " + (f"Still to go: {', '.join(left)}" if left else "Notes fully digested."))


def lecture_recapped(a):
    """Mark a lecture as recapped today (the dashboard's "To recap" count and the ✓ in its row)."""
    p = lecture(a[0])
    set_line(p, "recapped", TODAY)
    print(f"{p.stem}: recapped {TODAY}")


def lecture_finish(a):
    p = lecture(a[0])
    m, body = nt.read(p)
    crs = str(m.get("course") or "").strip("[]")
    target = ROOT / "Slides" / crs
    t = p.read_text(encoding="utf-8")
    names = []
    for mt in re.finditer(r"!?\[\[([^\]|#]+\.pdf)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]", t, re.I):
        n = mt.group(1).split("/")[-1]
        hits = [f for f in ROOT.rglob(n) if ".obsidian" not in f.parts and "_meta" not in f.parts]
        if crs and hits and not any(f.parent == target for f in hits) and len(hits) == 1:
            target.mkdir(parents=True, exist_ok=True)
            if not (target / n).exists():
                hits[0].rename(target / n)
        if n not in names:
            names.append(n)
    t = re.sub(r"!(\[\[[^\]]+\.pdf(?:#[^\]]*)?\]\])", r"\1", t, flags=re.I)  # embeds become links
    atomic_write(p, t, encoding="utf-8")
    if names:
        set_line(p, "slides", [f"[[{n}]]" for n in names])
    set_line(p, "status", "finished")
    print(f"{p.stem}: finished · slides: {', '.join(names) or 'none'}")


def commands(_a):
    root = ROOT / ".claude/skills"
    for d in sorted(root.glob("*/SKILL.md")) if root.exists() else []:
        t = d.read_text(encoding="utf-8")
        desc = re.search(r"(?m)^description:\s*(.*)$", t)
        hint = re.search(r"(?m)^argument-hint:\s*(.*)$", t)
        print(f"/{d.parent.name} {hint.group(1).strip() if hint else ''}".rstrip() + f" — {desc.group(1).strip().strip(chr(34)) if desc else ''}")


if __name__ == "__main__":
    cmds = {"today": today, "card": card, "course": course, "start": start, "log": log, "review": review,
            "finish": finish, "time": time_cmd, "break": break_cmd,"interest": interest, "day": day, "digest-day": digest_day, "digest-show": digest_show,
            "digest-save": digest_save, "digest-theme": digest_theme, "lecture-finish": lecture_finish, "lecture-recapped": lecture_recapped, "digest-check": digest_check, "canvas": canvas, "beyond": beyond, "reschedule": reschedule, "commands": commands, "pocket": pocket}
    if len(sys.argv) < 2 or sys.argv[1] not in cmds:
        sys.exit(__doc__)
    if sys.argv[1] in ("today", "start", "day"):
        try:
            pocket(["--quiet"])
        except Exception as e:  # never block a session over the Pocket log
            print(f"# pocket merge skipped: {e}")
    cmds[sys.argv[1]](sys.argv[2:])
