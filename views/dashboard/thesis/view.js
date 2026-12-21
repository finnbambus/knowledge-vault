// thesis mode. The "Thesis" tab replaces "This semester" while thesis mode is on (current.json → thesis.on).
// view.js calls it: dv.view("_meta/dashboard/thesis", { app, root, head, CFG, helpers… }). Dataview puts view.css
// (next to this file) into the dashboard before running it.
//
// Files (all plain notes, readable by Claude):
//   <folder>/Thesis.md                     type: thesis · title, start, submission
//   <folder>/Sections/<Name>.md            type: thesis-section · id, order, start, deadline
//                                          ## To dos (- [ ] … 📅 2027-01-15) · ## Notes · ## Manuscript
//                                          manuscript: false = a planning-only section (not in the PDF)
//   <folder>/Manuscript/main.typ           yours: layout, title page, bibliography; it includes sections.typ
//   <folder>/Manuscript/sections.typ       rewritten on every Build (the sections in their order)
//   <folder>/Manuscript/sections/<slug>.typ  each section's text in Typst (created once, never overwritten)
//   _meta/thesis/time.json                 seconds per section per day (kv-tools counts while a section note is in use)
//   _meta/thesis/words.json                manuscript words per section, the last count of each day
const I = input, app = I.app, root = I.root, head = I.head, CFG = I.CFG;
const { el, toast, pickDate, TODAY } = I;
const AUTHOR = String((I.KV && (I.KV.author || I.KV.name)) || "").replace(/["\[\]#]/g, ""); // _meta/kv-config.json
let NODE = null; try { NODE = { fs: require("fs"), path: require("path"), cp: require("child_process"), os: require("os") }; } catch (e) {}
const BASE = app.vault.adapter.getBasePath ? app.vault.adapter.getBasePath() : "";
const abs = (p) => (NODE ? NODE.path.join(BASE, p) : p);
const DIR = CFG.thesis.folder, SEC_DIR = DIR + "/Sections", MS_DIR = DIR + "/Manuscript", NOTE = DIR + "/Thesis.md";
const TIME_JSON = "_meta/thesis/time.json", WORDS_JSON = "_meta/thesis/words.json";
const LANES_JSON = "_meta/thesis/lanes.json"; // { sectionId: { to do text: lane } }: where you dragged the bars
let LANES = {};
const alive = () => head.isConnected; // the dashboard was redrawn meanwhile: stop

// ---------- small helpers
const DAY = 864e5;
const dAbs = (d) => Date.parse(d + "T12:00");
const daysTo = (d) => Math.round((dAbs(d) - dAbs(TODAY)) / DAY);
const fmtD = (d, y) => (d ? new Date(d + "T12:00").toLocaleDateString("en-GB", y ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }) : "");
const fmtT = (s) => { const m = Math.round((s || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`; };
const fmtW = (n) => (n >= 10000 ? (n / 1000).toFixed(1) + "k" : (n || 0).toLocaleString("en-GB"));
const isoOf = (v) => (!v ? "" : v.toISODate ? v.toISODate() : String(v).slice(0, 10));
const localISO = (ms) => { const d = new Date(ms); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const safeName = (s) => s.trim().replace(/[\\/:#^|\[\]?*"<>]/g, "-");
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
const inDays = (n) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n > 0 ? `in ${n} d` : `${-n} d late`);
const readJSON = async (p, d) => { try { return JSON.parse(await app.vault.adapter.read(p)); } catch (e) { return d; } };
const writeJSON = async (p, v) => { await ensureFolder(p.split("/").slice(0, -1).join("/")); await app.vault.adapter.write(p, JSON.stringify(v, null, 1)); };
async function ensureFolder(p) { if (p && !(await app.vault.adapter.exists(p))) await app.vault.createFolder(p).catch(() => {}); }
const fileAt = (p) => app.vault.getAbstractFileByPath(p);
const fmOf = (f) => (f && app.metadataCache.getFileCache(f)?.frontmatter) || {};
function tip(e, t) { e.setAttribute("aria-label", t); return e; }
function openNote(path, evt) { app.workspace.openLinkText(path, "", !!(evt && (evt.metaKey || evt.ctrlKey))); }

// ---------- a section note: its parts
const partOf = (t, re) => { const m = t.match(new RegExp(`^## (?:${re})[ \\t]*\\n([\\s\\S]*?)(?=^## (?!#)|(?![\\s\\S]))`, "mi")); return m ? m[1] : ""; };
const DUE = /(?:📅|\bdue:?)\s*(\d{4}-\d\d-\d\d)/i;
const START = /(?:🛫|\bstart:?)\s*(\d{4}-\d\d-\d\d)/i; // a to do's start (the Tasks plugin's 🛫): its bar runs from here to its 📅
function todosOf(t) {
  const out = []; let inT = false;
  t.split("\n").forEach((l, i) => {
    if (/^## /.test(l)) { inT = /^## (?:To ?-?dos?|Tasks)\s*$/i.test(l); return; }
    if (!inT) return;
    const m = l.match(/^\s*[-*+] \[([ xX])\]\s*(.*)$/); if (!m) return;
    const d = m[2].match(DUE), st = m[2].match(START);
    const text = m[2].replace(DUE, "").replace(START, "").replace(/\s+/g, " ").trim();
    if (!text && !d) return; // the empty "- [ ]" of a new note
    const due = d ? d[1] : "";
    out.push({ done: m[1] !== " ", text: text || "(to do)", due, start: st && (!due || st[1] <= due) ? st[1] : due, line: i });
  });
  return out;
}
// words of Typst text: without code, comments, labels, references, strings and math
const typWords = (s) => (String(s || "").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, " ").replace(/\$[^$]*\$/g, " ").replace(/"(?:[^"\\]|\\.)*"/g, " ")
  .replace(/<[\w:.\-]+>|@[\w:.\-]+|#[A-Za-z][\w.\-]*/g, " ").replace(/\b\w+:\s/g, " ").match(/[\p{L}\p{N}]+/gu) || []).length;
const typPathOf = (name) => `${MS_DIR}/sections/${slug(name)}.typ`;
async function loadThesis() {
  const f = fileAt(NOTE); if (!f) return null;
  const fm = fmOf(f);
  return { f, title: String(fm.title || "Thesis"), start: isoOf(fm.start), submission: isoOf(fm.submission) };
}
async function loadSections() {
  const out = [];
  for (const f of app.vault.getMarkdownFiles()) {
    if (!f.path.startsWith(SEC_DIR + "/")) continue;
    const fm = fmOf(f); if (fm.type !== "thesis-section") continue;
    const t = await app.vault.cachedRead(f);
    const inMs = fm.manuscript !== false && String(fm.manuscript) !== "false";
    let typ = ""; if (inMs) { try { typ = await app.vault.adapter.read(typPathOf(f.basename)); } catch (e) {} }
    out.push({ f, name: f.basename, id: String(fm.id || f.basename), order: fm.order == null ? 999 : +fm.order,
      start: isoOf(fm.start) || localISO(f.stat.ctime), deadline: isoOf(fm.deadline), heading: String(fm.heading || f.basename),
      inManuscript: inMs, todos: todosOf(t), words: typWords(typ.replace(/^\/\/ Generated by[^\n]*\n/, "")) });
  }
  out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  for (const s of out) { s.n = s.todos.length; s.k = s.todos.filter((x) => x.done).length; s.pct = s.n ? Math.round((100 * s.k) / s.n) : 0; }
  return out;
}

// ================================================================ the manuscript: build, open
const MAIN_TYP = (th) => `// ${th.title} — the manuscript. This file is yours: page layout, title page, outline, bibliography.
// Each section's text is in sections/<name>.typ; Build rewrites only sections.typ (the order of the Thesis tab).
// Paths to images start at the vault: image("/Attachments/map.png") (the build runs with the vault as --root).

#set document(title: "${th.title.replace(/"/g, '\\"')}", author: "${AUTHOR}")
#set page(paper: "a4", margin: (x: 2.5cm, y: 2.5cm), numbering: "1")
#set text(size: 11pt, lang: "en")
#set par(justify: true, leading: 0.68em, first-line-indent: 1.2em)
#set heading(numbering: "1.1")
#show heading.where(level: 1): it => { pagebreak(weak: true); v(2em); it; v(1em) }

#align(center + horizon)[
  #text(22pt, weight: "bold")[${th.title.replace(/[\[\]#]/g, "")}]
  #v(1em)
  #text(13pt)[Master's thesis · ${CFG.degree || ""}]
  #v(0.5em)
  #text(12pt)[${AUTHOR}]
]
#pagebreak()
#outline(depth: 2)
#pagebreak()

#include "sections.typ"

// #bibliography("references.bib")
`;
function typstBin() {
  if (!NODE) return "typst";
  const home = NODE.os.homedir();
  return ["/opt/homebrew/bin/typst", "/usr/local/bin/typst", `${home}/.cargo/bin/typst`, `${home}/.local/bin/typst`].find((p) => NODE.fs.existsSync(p)) || "typst";
}
const GEN = /^\/\/ Generated by [\w ]+ from/; // the old Markdown → Typst files (removed on the next Build)
// each section in the manuscript has its own .typ file (created once with its heading, then it is yours), and
// sections.typ includes them in the order of the tab
async function writeSources(th) {
  try { await app.plugins?.plugins?.["kv-tools"]?.thesisSyncAll?.(); } catch (e) {}
  const secs = (await loadSections()).filter((s) => s.inManuscript);
  const ad = app.vault.adapter;
  await ensureFolder(MS_DIR); await ensureFolder(MS_DIR + "/sections");
  if (!(await ad.exists(MS_DIR + "/main.typ"))) await ad.write(MS_DIR + "/main.typ", MAIN_TYP(th));
  const inc = [];
  for (const s of secs) {
    const p = typPathOf(s.name); inc.push(`#include "sections/${slug(s.name)}.typ"`);
    if (!(await ad.exists(p))) await ad.write(p, `= ${s.heading.replace(/[#<>@$\\*_]/g, (c) => "\\" + c)} <sec:${slug(s.name)}>\n\n`);
  }
  try { for (const p of (await ad.list(MS_DIR + "/sections")).files) if (p.endsWith(".typ") && (await ad.read(p)).match(GEN)) await ad.remove(p); } catch (e) {}
  await ad.write(`${MS_DIR}/sections.typ`, `// Generated by Knowledge Vault: the sections in the order of the Thesis tab. Rewritten on every Build.\n\n${inc.join("\n")}\n`);
  return secs;
}
function compile() {
  return new Promise((res) => {
    if (!NODE) return res({ ok: false, msg: "Building needs the desktop app" });
    const env = Object.assign({}, process.env, { PATH: `${process.env.PATH || ""}:/opt/homebrew/bin:/usr/local/bin` });
    const t0 = Date.now();
    NODE.cp.execFile(typstBin(), ["compile", "--root", BASE, "main.typ", "main.pdf"], { cwd: abs(MS_DIR), env, timeout: 120000 }, (err, so, se) => {
      if (err && err.code === "ENOENT") return res({ ok: false, msg: "Typst isn't installed (brew install typst)" });
      const text = String(se || "").replace(/\x1b\[[0-9;]*m/g, "").trim();
      if (err) return res({ ok: false, msg: text || String(err.message || err) });
      res({ ok: true, ms: Date.now() - t0, warn: text });
    });
  });
}
async function build(th, status) {
  status?.("Building…", "is-busy");
  try { await writeSources(th); } catch (e) { status?.("Couldn't write the .typ files: " + e.message, "is-error"); return false; }
  const r = await compile();
  I.store.set("thesis-build", JSON.stringify({ at: Date.now(), ok: r.ok, msg: r.ok ? r.warn || "" : r.msg }));
  if (!r.ok) { status?.(r.msg.split("\n").slice(0, 3).join(" · "), "is-error", r.msg); return false; }
  status?.(`Built ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · ${(r.ms / 1000).toFixed(1)} s${r.warn ? " · with warnings" : ""}`, r.warn ? "is-warn" : "is-ok", r.warn);
  return true;
}
// pages of main.pdf (Typst writes no object streams, so the page objects can be counted)
function pdfPages() {
  if (!NODE) return 0;
  try {
    const b = NODE.fs.readFileSync(abs(MS_DIR + "/main.pdf")).toString("latin1");
    const n = (b.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    const c = b.match(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/);
    return Math.max(n, c ? +c[1] : 0);
  } catch (e) { return 0; }
}
function openInPositron(p) {
  if (!NODE) { toast("Opening Positron needs the desktop app"); return; }
  NODE.cp.execFile("open", ["-a", "Positron", abs(p)], (err) => { if (err) toast("Couldn't open Positron — is it in Applications?"); });
}
async function openPdf(th, status) {
  const p = MS_DIR + "/main.pdf";
  if (!(await app.vault.adapter.exists(p)) && !(await build(th, status))) return;
  let f = fileAt(p);
  for (let n = 0; !f && n < 20; n++) { await new Promise((r) => setTimeout(r, 150)); f = fileAt(p); } // the vault picks the new file up
  if (!f) { toast("main.pdf isn't in the vault yet — try again in a moment"); return; }
  const open = app.workspace.getLeavesOfType("pdf").find((l) => l.view?.file?.path === p);
  if (open) { app.workspace.revealLeaf(open); return; }
  await app.workspace.getLeaf("tab").openFile(f);
}

// ================================================================ setup (first time in thesis mode)
async function setup(stage) {
  const card = el("div", "kv-tile kv-th-setup", stage);
  el("div", "kv-th-setup-k", card, "Thesis mode");
  el("div", "kv-th-setup-t", card, "Plan, write and build your thesis");
  el("div", "kv-th-setup-s", card, "Sections with deadlines and to dos, a Gantt chart of all of them, and a Typst manuscript built from what you write. Your semester stays where it is: switch back any time in ⋯.");
  const form = el("div", "kv-th-form", card);
  const field = (label, type, val, ph) => { const r = el("label", "kv-th-field", form); el("span", "", r, label); const i = el("input", "", r); i.type = type; i.value = val || ""; if (ph) i.placeholder = ph; return i; };
  const ti = field("Working title", "text", "", "e.g. Recruitment of …");
  const fo = field("Folder", "text", DIR);
  const st = field("Start", "date", TODAY);
  const su = field("Submission", "date", "");
  const row = el("div", "kv-th-setup-row", card);
  const back = el("button", "kv-sem-btn", row, "Back to the semester");
  const go = el("button", "kv-sem-btn is-main", row, "Start thesis mode");
  back.addEventListener("click", async () => { CFG.thesis.on = false; await I.saveCfg(); I.render(); });
  go.addEventListener("click", async () => {
    const title = ti.value.trim() || "Thesis", folder = fo.value.trim().replace(/\/+$/, "") || DIR;
    CFG.thesis.folder = folder; await I.saveCfg();
    await ensureFolder(folder); await ensureFolder(folder + "/Sections"); await ensureFolder(folder + "/Manuscript");
    if (!fileAt(folder + "/Thesis.md")) await app.vault.create(folder + "/Thesis.md", ["---", "type: thesis", `title: "${title.replace(/"/g, "'")}"`, `degree: "[[${CFG.degree}]]"`, `start: ${st.value || TODAY}`, `submission: ${su.value || ""}`, "---", `# ${title}`, "", "Notes about the thesis as a whole: supervisors, meetings, decisions.", ""].join("\n"));
    if (!(await app.vault.adapter.exists(folder + "/Manuscript/main.typ"))) await app.vault.adapter.write(folder + "/Manuscript/main.typ", MAIN_TYP({ title }));
    toast("Thesis mode is on — add your first section");
    setTimeout(I.render, 300); // let the metadata cache read Thesis.md
  });
  ti.focus();
}

// ================================================================ the tab
// One grid. Top: Next (with the way back into your writing) · Pace · Done, and the manuscript, wider, as a stack of pages.
// Below, filling the rest: the plan as a Gantt chart. Every row has the same two columns (the section's name, then
// the time line), and the ruler, the week lines, today and the submission all sit on the time line's own axis.
// Numbers that aren't on screen run in the ticker.
(async () => {
  const stage = el("div", "kv-stage kv-th-stage", root);
  fitRoot(stage);
  const th = await loadThesis();
  if (!alive()) return;
  if (!th) { stage.classList.add("is-setup"); await setup(stage); return; }
  const kv = app.plugins?.plugins?.["kv-tools"];
  try { await kv?.flushThesis?.(); } catch (e) {}
  const [secs, time, words, lanes] = await Promise.all([loadSections(), readJSON(TIME_JSON, {}), readJSON(WORDS_JSON, {}), readJSON(LANES_JSON, {})]);
  LANES = lanes || {};
  if (!alive()) return;
  const N = numbers(th, secs, time, words);

  const sub = head.querySelector(".kv-sub");
  if (sub) sub.textContent = `${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${th.title.length > 60 ? th.title.slice(0, 58) + "…" : th.title}`;
  ticker(N);
  optionsButton(th);

  const screen = el("div", "kv-th-screen", stage);
  const top = el("div", "kv-th-top", screen);
  const col = (label) => { const c = el("div", "kv-th-col", top); el("div", "kv-th-l", c, label); return c; };
  // Next, and the way back in
  {
    const c = col("Next");
    if (N.next) { c.classList.toggle("is-late", N.next.d < TODAY); el("div", "kv-th-v", c, inDays(daysTo(N.next.d))); const n = el("div", "kv-th-n", c, N.next.what); tip(n, `${N.next.what} · ${N.next.sec} · ${fmtD(N.next.d, true)}`); }
    else { el("div", "kv-th-v", c, "–"); el("div", "kv-th-n", c, "nothing due"); }
    const lastDay = (s) => Object.keys(time[s.id] || {}).sort().pop() || "";
    const pick = [...secs].sort((a, b) => (lastDay(b) + b.f.stat.mtime).localeCompare(lastDay(a) + a.f.stat.mtime))[0];
    if (pick) {
      const b = el("button", "kv-sem-btn is-main kv-th-go", el("div", "kv-th-foot", c)); el("span", "", b, "Continue "); el("b", "", b, pick.name);
      tip(b, `Pick up where you left off: open ${pick.name}`);
      b.addEventListener("click", (e) => openNote(pick.f.path, e));
    }
  }
  // Pace
  { const c = col("Pace"); c.classList.add("is-" + N.pace.k); el("div", "kv-th-v", c, N.pace.v); el("div", "kv-th-n", c, N.pace.n); }
  // Done
  { const c = col("Done"); el("div", "kv-th-v", c, `${N.pct}%`);
    const key = el("div", "kv-th-n kv-th-key", c), bar = el("div", "kv-cbar kv-th-cbar", el("div", "kv-th-foot", c));
    const parts = [["done", N.kT, "done"], ["late", N.nLate, "late"], ["running", N.nRun, "running"], ["later", N.nT - N.kT - N.nLate - N.nRun, "later"]].filter((x) => x[1] > 0);
    for (const [k, v] of parts) el("span", "kv-cbar-seg kv-th-seg is-" + k, bar).style.flexGrow = v;
    if (!parts.length) key.textContent = "no to dos yet";
    for (const [k, v, l] of parts) { const kk = el("span", "kv-cbar-k", key); el("span", "kv-cbar-sw kv-th-seg is-" + k, kk); kk.appendChild(document.createTextNode(`${v} ${l}`)); }
    tip(bar, `${N.kT} of ${N.nT} to dos done`); }
  manuscriptCol(el("div", "kv-th-col kv-th-mscol", top), th, N);
  gantt(screen, th, secs);
})();

// ---------- the numbers (each shown once: on screen or in the ticker)
function numbers(th, secs, time, words) {
  const all = secs.flatMap((s) => s.todos.map((x) => ({ ...x, sec: s.name }))), nT = all.length, kT = all.filter((x) => x.done).length;
  const pct = nT ? Math.round((100 * kT) / nT) : 0;
  const due = all.filter((x) => x.due && x.due < TODAY), behind = due.filter((x) => !x.done).length, early = all.filter((x) => x.done && x.due && x.due >= TODAY).length;
  const pace = behind ? { k: "behind", v: `${behind} behind`, n: `${due.length - behind} of ${due.length} due so far done` }
    : early ? { k: "ahead", v: `${early} ahead`, n: due.length ? `all ${due.length} due so far done` : "done before they were due" }
    : { k: "ontime", v: "on time", n: due.length ? `all ${due.length} due so far done` : "nothing due yet" };
  const open = all.filter((x) => x.due && !x.done).sort((a, b) => a.due.localeCompare(b.due));
  const next = open[0] ? { d: open[0].due, what: open[0].text, sec: open[0].sec } : null;
  for (const s of secs) s.time = Object.values(time[s.id] || {}).reduce((a, b) => a + b, 0);
  const wordsAll = secs.reduce((a, s) => a + s.words, 0), timeAll = secs.reduce((a, s) => a + s.time, 0);
  const weekAgo = localISO(Date.now() - 6 * DAY);
  const nowW = Object.fromEntries(secs.map((s) => [s.id, s.words]));
  if (JSON.stringify(words[TODAY] || {}) !== JSON.stringify(nowW)) {
    words[TODAY] = nowW; for (const d of Object.keys(words).sort().slice(0, -90)) delete words[d];
    writeJSON(WORDS_JSON, words).catch(() => {});
  }
  const base = Object.keys(words).filter((d) => d < weekAgo).sort().pop() || Object.keys(words).filter((d) => d < TODAY).sort()[0];
  const wordsWeek = base ? wordsAll - Object.values(words[base]).reduce((a, b) => a + b, 0) : 0;
  const perDay = {};
  for (const s of secs) for (const [d, v] of Object.entries(time[s.id] || {})) perDay[d] = (perDay[d] || 0) + v;
  let streak = 0; { const d = new Date(TODAY + "T12:00"); if (!perDay[TODAY]) d.setDate(d.getDate() - 1); while (perDay[localISO(d.getTime())] >= 300) { streak++; d.setDate(d.getDate() - 1); } }
  const best = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0];
  const byWeek = {}; for (const x of open) { const w = weekOf(x.due); byWeek[w] = (byWeek[w] || 0) + 1; }
  const busy = Object.entries(byWeek).sort((a, b) => b[1] - a[1])[0];
  const most = secs.filter((s) => s.inManuscript).sort((a, b) => b.words - a.words)[0];
  const delivLeft = secs.filter((s) => s.deadline && s.deadline >= TODAY && !(s.n && s.k === s.n)).length;
  const running = all.filter((x) => !x.done && x.start && x.start <= TODAY && x.due >= TODAY).length;
  const nLate = all.filter((x) => !x.done && x.due && x.due < TODAY).length, nRun = all.filter((x) => !x.done && x.start && x.start <= TODAY && !(x.due && x.due < TODAY)).length;
  return { nT, kT, nLate, nRun, pct, pace, next, wordsAll, wordsWeek, timeAll, streak, best, busy, most, delivLeft, running, pages: pdfPages(), th };
}
function ticker(N) {
  const th = N.th, items = [];
  items.push([fmtW(N.wordsAll), "words"]);
  items.push([`${N.wordsWeek >= 0 ? "▲ +" : "▼ "}${fmtW(N.wordsWeek)}`, "words this week"]);
  if (th.submission) items.push([`${daysTo(th.submission)} d`, "to submission"]);
  items.push([String(N.delivLeft), N.delivLeft === 1 ? "deliverable to go" : "deliverables to go"]);
  if (N.running) items.push([String(N.running), N.running === 1 ? "task running now" : "tasks running now"]);
  items.push([fmtT(N.timeAll), "at the desk"]);
  if (N.timeAll >= 1800) items.push([`≈ ${Math.max(1, Math.round(N.timeAll / 2400))}`, "cups of coffee (one per 40 min)"]);
  if (N.streak) items.push([`${N.streak} d`, "writing streak"]);
  if (N.best && N.best[1] >= 1800) items.push([fmtT(N.best[1]), `longest writing day (${fmtD(N.best[0])})`]);
  if (N.most && N.most.words) items.push([N.most.name, "has the most words"]);
  if (N.wordsAll && N.pages) items.push([String(Math.round(N.wordsAll / N.pages)), "words per page"]);
  if (N.busy && N.busy[1] > 1) items.push([`${N.busy[1]} to dos`, `busiest week ahead (from ${fmtD(N.busy[0])})`]);
  const t = el("div", "kv-ticker kv-sem-ticker kv-th-ticker"); head.after(t);
  const track = el("div", "kv-ticker-track", t);
  for (const half of [0, 1]) { const run = el("div", "kv-ticker-run", track); if (half) run.setAttribute("aria-hidden", "true"); for (const [v, l] of items) { const it = el("span", "kv-ticker-item", run); el("span", "kv-ticker-v", it, v); el("span", "kv-ticker-l", it, l); } }
}

// ---------- the manuscript: the PDF as a 2.5D stack of pages (one sheet per page, up to six) as tall as the band, its
// real first page on top (drawn by Obsidian's own PDF.js); beside it the label, the page count, the build state and buttons
function manuscriptCol(c, th, N) {
  const stack = el("div", "kv-th-stack" + (N.pages ? "" : " is-blank"), c);
  const n = Math.max(1, Math.min(6, N.pages || 1));
  for (let i = n - 1; i >= 0; i--) {
    const sh = el("div", "kv-th-sheet", stack); sh.style.setProperty("--k", i);
    if (!i) {
      const cover = el("div", "kv-th-cover", sh);
      el("div", "kv-th-cover-t", cover, th.title.length > 90 ? th.title.slice(0, 88) + "…" : th.title);
      for (let q = 0; q < 3; q++) el("span", "kv-th-sheet-l", cover).style.width = `${40 + q * 12}%`;
      if (N.pages) drawCover(sh);
    }
  }
  stack.addEventListener("click", () => openPdf(th, status));
  tip(stack, N.pages ? "Open the PDF in a new tab" : "Not built yet");
  const side = el("div", "kv-th-msside", c);
  el("div", "kv-th-l", side, "Manuscript");
  el("div", "kv-th-v", side, N.pages ? `${N.pages} ${N.pages === 1 ? "page" : "pages"}` : "–");
  const stLine = el("div", "kv-th-n kv-th-ms-status", side);
  const status = (msg, cls, full) => { stLine.className = "kv-th-n kv-th-ms-status " + (cls || ""); stLine.textContent = msg; tip(stLine, full || msg); };
  let last = null; try { last = JSON.parse(I.store.get("thesis-build", "null")); } catch (e) {}
  const pst = NODE ? (() => { try { return NODE.fs.statSync(abs(MS_DIR + "/main.pdf")); } catch (e) { return null; } })() : null;
  if (last && !last.ok) status(String(last.msg || "Build failed").split("\n")[0], "is-error", last.msg);
  else status(pst ? `built ${new Date(pst.mtimeMs).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "not built yet");
  stLine.addEventListener("click", () => { if (stLine.classList.contains("is-error")) I.copy(stLine.getAttribute("aria-label"), "Error"); });
  const acts = el("div", "kv-th-foot kv-th-msacts", side);
  const bb = el("button", "kv-sem-btn is-main kv-th-build", acts, "Build"); tip(bb, "Collect the sections in their order and compile main.pdf with Typst");
  const typ = el("button", "kv-sem-btn kv-th-file", acts, ".typ"); tip(typ, "Open main.typ in Positron");
  const pdf = el("button", "kv-sem-btn kv-th-file", acts, "PDF"); tip(pdf, "Open main.pdf in a new tab");
  bb.addEventListener("click", async () => { bb.disabled = true; stack.classList.add("is-busy"); const ok = await build(th, status); stack.classList.remove("is-busy"); bb.disabled = false; if (ok) setTimeout(I.render, 400); });
  typ.addEventListener("click", async () => { if (!(await app.vault.adapter.exists(MS_DIR + "/main.typ"))) await writeSources(th); openInPositron(MS_DIR + "/main.typ"); });
  pdf.addEventListener("click", () => openPdf(th, status));
}
// page 1 of main.pdf onto the top sheet (kept per build: the image is cached until the PDF changes)
async function drawCover(sheet) {
  try {
    const p = MS_DIR + "/main.pdf", st = await app.vault.adapter.stat(p); if (!st) return;
    const C = (window.__kvThCover ||= {});
    if (C.mtime !== st.mtime) {
      let lib = window.pdfjsLib;
      if (!lib) { try { lib = await require("obsidian").loadPdfJs(); } catch (e) {} }
      if (!lib) return;
      const doc = await lib.getDocument({ data: new Uint8Array(await app.vault.adapter.readBinary(p)) }).promise;
      const page = await doc.getPage(1), vp0 = page.getViewport({ scale: 1 }), scale = 480 / vp0.height, vp = page.getViewport({ scale });
      const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
      C.mtime = st.mtime; C.url = cv.toDataURL("image/png"); doc.destroy?.();
    }
    if (!sheet.isConnected) return;
    sheet.classList.add("has-cover"); sheet.style.backgroundImage = `url(${C.url})`;
  } catch (e) { console.warn("thesis: cover", e); }
}

// ---------- the plan: a Gantt chart, zoomed onto the section you are in
// Each section is one row: its span (start → deadline) as a faint band ending in the deadline's orange pill (drag it
// sideways to move the deadline by weeks); inside the band its to dos as bars from their 🛫 start to their 📅 due date,
// packed into as few lanes as they need. A to do with no start is a single day: a ring. Bars are dotted while open,
// glow while running, filled when done, clay when late.
// The section in focus (the one you are in now, or the one you clicked) gets most of the room: its weeks take half the
// width (the time before and after it is squeezed in the rest), its lanes are tall and carry the to do's text, the
// other sections are thin rows. A click on a row's empty time line focuses it; a second click goes back to "now".
function weekOf(d) { const x = new Date(d + "T12:00"); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return localISO(x.getTime()); }
function focusOf(secs) {
  let pick = ""; try { const v = JSON.parse(I.store.get("th-focus", "null")); if (v && v.day === TODAY) pick = v.id; } catch (e) {}
  const f = pick && secs.find((s) => s.id === pick);
  if (f) return { s: f, auto: false };
  const open = secs.filter((s) => s.deadline && !(s.n && s.k === s.n));
  const now = open.filter((s) => s.start <= TODAY && s.deadline >= TODAY).sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
  const next = open.filter((s) => s.start > TODAY).sort((a, b) => a.start.localeCompare(b.start))[0];
  const late = open.filter((s) => s.deadline < TODAY).sort((a, b) => b.deadline.localeCompare(a.deadline))[0];
  return { s: now || late || next || secs[0], auto: true };
}
function gantt(host, th, secs) {
  const wrap = el("div", "kv-th-gantt", host);
  const dates = [th.start, th.submission, TODAY, ...secs.flatMap((s) => [s.start, s.deadline, ...s.todos.flatMap((x) => [x.start, x.due])])].filter(Boolean).sort();
  const T0 = dAbs(weekOf(dates[0])), T1 = Math.max(dAbs(dates[dates.length - 1]) + 4 * DAY, T0 + 56 * DAY);
  const F = secs.length ? focusOf(secs) : null, fs = F && F.s;
  // the time axis, in three linear pieces: before the focus, the focus (half the width), after it
  let A = T0, B = T1, SA = 0, SB = 100;
  if (fs && fs.deadline) {
    const own = [fs.start, fs.deadline, ...fs.todos.flatMap((x) => [x.start, x.due])].filter(Boolean).sort();
    A = Math.max(T0, dAbs(own[0]) - 4 * DAY); B = Math.min(T1, dAbs(own[own.length - 1]) + 5 * DAY);
    const share = 55, rest = 100 - share, before = A - T0, after = T1 - B;
    SA = before + after ? (rest * before) / (before + after) : 0; SB = SA + share;
  }
  const Xt = (t) => t <= A ? (A > T0 ? (SA * (t - T0)) / (A - T0) : 0) : t <= B ? SA + ((SB - SA) * (t - A)) / (B - A) : SB + ((100 - SB) * (t - B)) / Math.max(1, T1 - B);
  const X = (d) => Xt(dAbs(d) - 12 * 36e5), Xe = (d) => Xt(dAbs(d) + 12 * 36e5); // a day's start and end
  const inFocus = (d) => { const t = dAbs(d); return t >= A && t <= B; };
  const boot = I.store.get("th-boot", "") !== TODAY; if (boot) { I.store.set("th-boot", TODAY); wrap.classList.add("is-boot"); }
  // the ruler: the title and + Section in the name column; months everywhere, week dates only in the focus
  const ruler = el("div", "kv-th-row kv-th-ruler", wrap);
  const rn = el("div", "kv-th-name", ruler);
  const pl = el("div", "kv-th-l", rn, "Plan");
  if (F && !F.auto) { const back = el("button", "kv-th-add kv-th-now", pl, "↺ now"); tip(back, "Back to the section you are in now");
    back.addEventListener("click", () => { I.store.set("th-focus", ""); I.render(); }); }
  const add = el("button", "kv-th-add", rn, "+ Section"); tip(add, "Add a section");
  add.addEventListener("click", (e) => { e.stopPropagation(); addSection(wrap, secs); });
  const axis = el("div", "kv-th-tl kv-th-axis", ruler);
  const weeks = []; for (let t = T0; t < T1; t += 7 * DAY) weeks.push(localISO(t));
  const months = []; { const d = new Date(T0); d.setDate(1); if (d.getTime() < T0) d.setMonth(d.getMonth() + 1); while (d.getTime() < T1) { months.push(localISO(d.getTime())); d.setMonth(d.getMonth() + 1); } }
  let lastM = -9;
  for (const m of months) { const x = X(m); if (x - lastM < 4.5) continue; lastM = x; const b = el("b", "kv-th-month", axis, new Date(m + "T12:00").toLocaleDateString("en-GB", { month: "short" })); b.style.left = x + "%"; }
  for (const w of weeks) if (inFocus(w)) { const d = el("span", "kv-th-wd", axis, String(+w.slice(8, 10))); d.style.left = X(w) + "%"; }
  if (fs && fs.deadline) { const fb = el("div", "kv-th-fband", axis); fb.style.left = SA + "%"; fb.style.width = SB - SA + "%"; }
  const tt = el("span", "kv-th-mark is-today", axis, "today"); tt.style.left = X(TODAY) + "%";
  if (th.submission) { const sm = el("span", "kv-th-mark is-sub", axis, "submission"); sm.style.left = X(th.submission) + "%"; }
  // the faint lines through every row: months, today, submission
  const body = el("div", "kv-th-gbody", wrap);
  const lines = el("div", "kv-th-row kv-th-lines", body);
  el("div", "kv-th-name", lines);
  const ltl = el("div", "kv-th-tl", lines);
  for (const m of months) el("span", "kv-th-vl", ltl).style.left = X(m) + "%";
  el("span", "kv-th-vl is-today", ltl).style.left = X(TODAY) + "%";
  // deliverables: a tag on the ruler and a dashed line down the chart at each due date
  for (const s of secs) for (const t of s.todos) {
    const d = t.due && (t.text.match(DELIV) || [])[1]; if (!d) continue;
    el("span", "kv-th-vl is-deliv" + (t.done ? " is-done" : ""), ltl).style.left = Xe(t.due) + "%";
    const tag = el("span", "kv-th-mark is-deliv" + (t.done ? " is-done" : ""), axis, d); tag.style.left = Xe(t.due) + "%";
    tip(tag, `${d}: ${t.text.replace(DELIV, "").trim()} · ${fmtD(t.due, true)}${t.done ? " · handed in" : ` · ${inDays(daysTo(t.due))}`}`);
  }
  if (th.submission) el("span", "kv-th-vl is-sub", ltl).style.left = X(th.submission) + "%";
  const rows = el("div", "kv-th-rows", body);
  if (!secs.length) {
    const em = el("div", "kv-th-empty", rows);
    el("div", "kv-th-empty-t", em, "No sections yet");
    el("div", "kv-th-empty-s", em, "Add the parts of your thesis with the date each should be finished.");
  }
  const px = 100 / Math.max(300, ltl.clientWidth || body.clientWidth || 900); // one pixel, in % of the time line
  secs.forEach((s, r) => ganttRow(rows, s, r, X, Xe, s === fs, F, px));
  dragOrder(rows, secs);
  // the focus row takes the height that is left (its lanes up to 34 px each)
  const fitLanes = () => {
    if (!rows.isConnected || !fs) return;
    const others = [...rows.querySelectorAll(".kv-th-sec:not(.is-focus)")].reduce((a, r) => a + r.offsetHeight, 0);
    const h = body.clientHeight - others - 24;
    wrap.style.setProperty("--lane-f", Math.max(24, Math.min(30, Math.floor(h / fs.lanes))) + "px");
  };
  new ResizeObserver(() => requestAnimationFrame(fitLanes)).observe(body); requestAnimationFrame(fitLanes);
  // a section is bigger only while it is in focus: the chart can move it back
  wrap.__span = T1 - T0;
}
// writing to dos (drafting a section, or tagged #writing) are drawn in the manuscript's paper white
const WRITING = /#writing\b|^\s*(draft|write)\b/i; // drafting a section (or #writing); feedback rounds are not
const DELIV = /→\s*(D\d+)\b/; // "→ D1": the to do hands in a deliverable
function ganttRow(box, s, r, X, Xe, focus, F, px = 0.1) {
  const done = s.n && s.k === s.n;
  const items = s.todos.filter((x) => x.due).sort((a, b) => a.start.localeCompare(b.start) || a.due.localeCompare(b.due));
  // lanes: a bar takes its days (3 px short of its end, so back-to-back to dos share a lane), never less than its own height.
  // Bars you dragged keep their lane (lanes.json) as long as it is free; the rest fill the first free lane.
  const H = focus ? 18 : 12, lanes = [], pins = LANES[s.id] || {};
  const free = (k, a, b, not) => !(lanes[k] || []).some((o) => o !== not && a < o.x1 && o.x0 < b);
  const put = (t, k) => { (lanes[k] = lanes[k] || []).push(t); t.lane = k; };
  for (const t of items) {
    const one = t.start === t.due, mid = (X(t.due) + Xe(t.due)) / 2;
    t.x0 = one ? mid - (H / 2) * px : X(t.start); t.x1 = one ? mid + (H / 2) * px : Math.max(Xe(t.due) - 3 * px, t.x0 + H * px);
  }
  const rest = [];
  for (const t of items) { const k = pins[t.text]; if (Number.isInteger(k) && k >= 0 && k < 12 && free(k, t.x0, t.x1)) put(t, k); else rest.push(t); }
  for (const t of rest) { let k = 0; while (!free(k, t.x0, t.x1)) k++; put(t, k); }
  s.lanes = Math.max(1, lanes.length);
  const row = el("div", "kv-th-row kv-th-sec" + (done ? " is-done" : "") + (s.inManuscript ? "" : " is-plan-only") + (focus ? " is-focus" : ""), box);
  row.dataset.i = r; row.style.setProperty("--lanes", s.lanes); row.style.setProperty("--r", r);
  const nm = el("div", "kv-th-name", row);
  const grip = el("span", "kv-th-grip", nm, "⠿"); tip(grip, "Drag to move this section");
  const a = el("a", "kv-th-link", nm, s.name); tip(a, `Open ${s.name}`);
  a.addEventListener("click", (e) => { e.preventDefault(); openNote(s.f.path, e); });
  const meta = el("div", "kv-th-meta", nm);
  const cnt = el("button", "kv-th-cnt", meta, s.n ? `${s.k}/${s.n}` : "+"); tip(cnt, s.n ? "Show the to dos" : "No to dos yet: open the note to add some");
  if (s.deadline) el("span", "kv-th-due", meta, focus ? `due ${fmtD(s.deadline)} · ${inDays(daysTo(s.deadline))}` : fmtD(s.deadline));
  const more = el("button", "kv-th-more", meta, "⋯"); tip(more, "Rename, start date, remove");
  more.addEventListener("click", (e) => { e.stopPropagation(); rowMenu(more, s); });
  cnt.addEventListener("click", (e) => { e.stopPropagation(); if (s.n) toggleTodos(row, s); else openNote(s.f.path, e); });
  const tl = el("div", "kv-th-tl", row);
  tip(tl, focus ? (F.auto ? "In focus: the section you are in now" : "In focus · click to go back to the section you are in now") : `Click to focus ${s.name}`);
  tl.addEventListener("click", () => { I.store.set("th-focus", focus && !F.auto ? "" : JSON.stringify({ id: s.id, day: TODAY })); I.render(); });
  if (s.deadline) {
    const x0 = X(s.start <= s.deadline ? s.start : s.deadline), x1 = Xe(s.deadline);
    const band = el("div", "kv-th-band", tl); band.style.left = x0 + "%"; band.style.width = Math.max(0.5, x1 - x0) + "%";
    const pill = el("span", "kv-th-pill", tl, "▲"); pill.style.left = x1 + "%";
    tip(pill, `${s.name}: due ${fmtD(s.deadline, true)} · ${inDays(daysTo(s.deadline))} — drag to move`);
    dragDeadline(pill, s, tl, X);
  }
  items.forEach((t, i) => {
    const late = !t.done && t.due < TODAY, one = t.start === t.due;
    const dv = (t.text.match(DELIV) || [])[1];
    const b = el("div", "kv-th-bar" + (WRITING.test(t.text) ? " is-writing" : "") + (dv ? " is-deliv" : "") + (t.done ? " is-done" : late ? " is-late" : t.start <= TODAY ? " is-now" : "") + (one ? " is-one" : ""), tl);
    b.style.left = X(t.start) + "%"; b.style.setProperty("--li", t.lane); b.style.setProperty("--i", i);
    if (one) b.style.left = (X(t.due) + Xe(t.due)) / 2 + "%";
    else { const w = Xe(t.due) - X(t.start); b.style.width = `max(calc(${w}% - 3px), var(--h))`; if (focus) el("span", "kv-th-bar-t", b, t.text); }
    tip(b, `${t.done ? "✓ " : ""}${t.text}\n${one ? fmtD(t.due) : `${fmtD(t.start)} → ${fmtD(t.due)}`}${t.done ? "" : ` · ${inDays(daysTo(t.due))}`}`);
    b.addEventListener("click", (e) => { e.stopPropagation(); if (b.__dragged) { b.__dragged = false; return; } toggleTodos(row, s, t); });
    if (focus) dragLane(b, t, row, s, items, free);
  });
}
// in the focus row a bar can be dragged up or down into another lane, or a new one above or below, only where it overlaps nothing
function dragLane(b, t, row, s, items, free) {
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const y0 = e.clientY, lh = parseFloat(getComputedStyle(row).getPropertyValue("--lane")) || 28;
    let on = false, k = t.lane, ok = true;
    const move = (ev) => {
      const dy = ev.clientY - y0;
      if (!on && Math.abs(dy) < 4) return;
      if (!on) { on = true; b.classList.add("is-lifting"); try { b.setPointerCapture(e.pointerId); } catch (x) {} }
      k = Math.max(-1, Math.min(s.lanes, Math.round(t.lane + dy / lh)));
      ok = k === t.lane || k < 0 || free(k, t.x0, t.x1, t);
      b.style.transform = `translateY(${(k - t.lane) * lh}px)` + (t.start === t.due ? " translateX(-50%)" : "");
      b.classList.toggle("is-blocked", !ok);
    };
    const up = async () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if (!on) return;
      b.__dragged = true; b.classList.remove("is-lifting", "is-blocked"); b.style.transform = "";
      if (!ok || k === t.lane) { if (!ok) toast("That lane is taken there"); return; }
      const sh = k < 0 ? 1 : 0; // a new lane on top moves the others one down
      const pins = LANES[s.id] = {}; for (const o of items) pins[o.text] = o.lane + sh; // keep the others where they are
      pins[t.text] = k + sh;
      const used = [...new Set(Object.values(pins))].sort((x, y) => x - y); // no empty lanes left behind
      for (const key in pins) pins[key] = used.indexOf(pins[key]);
      try { await writeJSON(LANES_JSON, LANES); } catch (x) {}
      I.render();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
}
// the to dos of one section, unfolded under its row (one at a time), ticked off right here
function toggleTodos(row, s, focus) {
  const open = row.nextElementSibling?.classList.contains("kv-th-todos");
  row.parentElement.querySelectorAll(".kv-th-todos").forEach((x) => x.remove());
  row.parentElement.querySelectorAll(".kv-th-sec.is-open").forEach((x) => x.classList.remove("is-open"));
  if ((open && !focus) || !s.n) return;
  row.classList.add("is-open");
  const box = el("div", "kv-th-todos"); row.after(box);
  for (const t of [...s.todos].sort((a, b) => (a.done - b.done) || (a.due || "9").localeCompare(b.due || "9"))) {
    const li = el("label", "kv-th-todo" + (t.done ? " is-done" : t.due && t.due < TODAY ? " is-late" : "") + (t === focus ? " is-focus" : ""), box);
    const cb = el("input", "", li); cb.type = "checkbox"; cb.checked = t.done;
    el("span", "kv-th-todo-t", li, t.text);
    el("span", "kv-th-todo-d", li, t.due ? (t.start && t.start !== t.due ? `${fmtD(t.start)} → ${fmtD(t.due)}` : fmtD(t.due)) : "");
    cb.addEventListener("change", async () => {
      li.classList.toggle("is-done", cb.checked);
      await app.vault.process(s.f, (txt) => { const lines = txt.split("\n"); if (lines[t.line] != null) lines[t.line] = lines[t.line].replace(/\[[ xX]\]/, cb.checked ? "[x]" : "[ ]"); return lines.join("\n"); });
      clearTimeout(window.__kvThTick); window.__kvThTick = setTimeout(I.render, 1500);
    });
  }
  const w = el("button", "kv-th-todo-open", box, "Open the section →"); w.addEventListener("click", (e) => openNote(s.f.path, e));
  if (focus) box.querySelector(".is-focus")?.scrollIntoView({ block: "nearest" });
}
// drag the deadline pill sideways: whole weeks, the weekday stays (a week's width is measured where the pill is)
function dragDeadline(pill, s, tl, X) {
  pill.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation(); pill.setPointerCapture(e.pointerId);
    const W = tl.getBoundingClientRect().width, x0 = e.clientX, base = (X(s.deadline) * W) / 100; let k = 0;
    const at = (n) => localISO(dAbs(s.deadline) + n * 7 * DAY);
    pill.classList.add("is-drag");
    const move = (ev) => {
      const want = base + ev.clientX - x0; k = 0;
      while (k < 60 && (X(at(k + 1)) * W) / 100 <= want) k++;
      while (k > -60 && (X(at(k)) * W) / 100 > want) k--;
      if (Math.abs((X(at(k + 1)) * W) / 100 - want) < Math.abs((X(at(k)) * W) / 100 - want)) k++;
      pill.style.transform = `translate(calc(-50% + ${(X(at(k)) * W) / 100 - base}px), -50%)`; pill.dataset.k = k ? `${k > 0 ? "+" : ""}${k} wk · ${fmtD(at(k))}` : "";
    };
    const up = async () => {
      pill.removeEventListener("pointermove", move); pill.removeEventListener("pointerup", up); pill.classList.remove("is-drag");
      if (!k) { pill.style.transform = ""; pill.dataset.k = ""; return; }
      toast(`${s.name}: due ${fmtD(at(k), true)}`);
      await setFm(s.f, "deadline", at(k));
    };
    pill.addEventListener("pointermove", move); pill.addEventListener("pointerup", up);
  });
  pill.addEventListener("click", (e) => e.stopPropagation());
}

// drag and drop of whole rows by ⠿: the order lives in each section's `order`
function dragOrder(box, secs) {
  let from = -1, mark = null;
  const rows = () => [...box.querySelectorAll(".kv-th-sec")];
  box.addEventListener("mousedown", (e) => { const g = e.target.closest(".kv-th-grip"); if (g) g.closest(".kv-th-sec").draggable = true; });
  box.addEventListener("dragstart", (e) => {
    const r = e.target.closest(".kv-th-sec"); if (!r) return;
    box.querySelectorAll(".kv-th-todos").forEach((x) => x.remove());
    from = +r.dataset.i; r.classList.add("is-dragging");
    e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", secs[from].name);
  });
  const clear = () => rows().forEach((x) => x.classList.remove("is-drop-before", "is-drop-after", "is-dragging"));
  box.addEventListener("dragover", (e) => {
    if (from < 0) return; e.preventDefault();
    const list = rows(); let to = list.length, after = true;
    for (const [k, x] of list.entries()) { const b = x.getBoundingClientRect(); if (e.clientY < b.top + b.height / 2) { to = k; after = false; break; } }
    clear(); list[from].classList.add("is-dragging");
    mark = after ? list.length : to;
    if (after) list[list.length - 1]?.classList.add("is-drop-after"); else list[to].classList.add("is-drop-before");
  });
  box.addEventListener("dragend", () => { clear(); rows().forEach((x) => (x.draggable = false)); from = -1; });
  box.addEventListener("drop", async (e) => {
    e.preventDefault(); if (from < 0 || mark == null) return;
    const list = [...secs], [moved] = list.splice(from, 1);
    list.splice(mark > from ? mark - 1 : mark, 0, moved);
    from = -1; clear();
    if (list.every((s, k) => s === secs[k])) return;
    for (const [k, s] of list.entries()) if (s.order !== k + 1) await app.fileManager.processFrontMatter(s.f, (fm) => { fm.order = k + 1; });
    setTimeout(I.render, 250);
  });
}

// ---------- add, rename, remove
function popover(anchorHost, cls) {
  document.querySelectorAll(".kv-th-pop").forEach((x) => x.remove());
  const pop = el("div", "kv-tile kv-sem-pop kv-th-pop " + (cls || ""), anchorHost);
  const close = () => { pop.remove(); document.removeEventListener("mousedown", out, true); };
  const out = (e) => { if (!pop.contains(e.target) && !e.target.closest(".kv-dp")) close(); };
  setTimeout(() => document.addEventListener("mousedown", out, true), 0);
  pop.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  return { pop, close };
}
function addSection(host, secs) {
  const { pop, close } = popover(host, "kv-th-addpop");
  el("div", "kv-th-pop-t", pop, "New section");
  const ni = el("input", "kv-search", pop); ni.placeholder = "Section name, e.g. Methods";
  let deadline = "";
  const row = el("div", "kv-th-pop-row", pop);
  const db = el("button", "kv-sem-btn", row, "Deadline…");
  db.addEventListener("click", (e) => { e.stopPropagation(); pickDate(db, { date: deadline, title: "Finished by" }, (d) => { deadline = d; db.textContent = d ? `Due ${fmtD(d, true)}` : "Deadline…"; ni.focus(); }); });
  const ok = el("button", "kv-sem-btn is-main", row, "Add");
  const go = async () => {
    const name = safeName(ni.value); if (!name) { ni.focus(); return; }
    const p = `${SEC_DIR}/${name}.md`;
    if (fileAt(p)) { toast("A section with that name exists"); return; }
    await ensureFolder(SEC_DIR);
    const order = secs.reduce((m, s) => Math.max(m, s.order === 999 ? 0 : s.order), 0) + 1;
    await app.vault.create(p, ["---", "type: thesis-section", 'thesis: "[[Thesis]]"', `id: s${Date.now().toString(36)}`, `order: ${order}`, `start: ${TODAY}`, `deadline: ${deadline}`, "---",
      `# ${name}`, "", "## To dos", "", "- [ ] ", "", "## Notes", "", "- ", "", "## Manuscript", "", ""].join("\n"));
    close(); toast(`Section "${name}" added`);
    setTimeout(I.render, 300);
  };
  ok.addEventListener("click", go);
  ni.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  ni.focus();
}
async function setFm(f, key, value) {
  await app.fileManager.processFrontMatter(f, (fm) => { fm[key] = value; });
  setTimeout(I.render, 250);
}
function rowMenu(anchor, s) {
  // the menu hangs off the plan panel (the section list scrolls and would clip it), under the ⋯ it belongs to
  const host = anchor.closest(".kv-th-gantt");
  const { pop, close } = popover(host, "kv-th-rowpop");
  const hr = host.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, ar.left - hr.left - 8) + "px"; pop.style.top = (ar.bottom - hr.top + 4) + "px";
  requestAnimationFrame(() => { const pr = pop.getBoundingClientRect(); if (pr.bottom > window.innerHeight - 8) pop.style.top = (ar.top - hr.top - pr.height - 4) + "px"; });
  const act = (label, sub, fn, cls) => { const r = el("div", "kv-sem-pop-row is-action" + (cls ? " " + cls : ""), pop); el("div", "kv-sem-pop-l", r, label); if (sub) el("div", "kv-sem-pop-s", r, sub); r.addEventListener("click", (e) => fn(e, r)); return r; };
  act("Rename", "the note and its links move along", () => {
    pop.innerHTML = "";
    const ni = el("input", "kv-search", pop); ni.value = s.name;
    const go = async () => {
      const name = safeName(ni.value); if (!name || name === s.name) { close(); return; }
      if (fileAt(`${SEC_DIR}/${name}.md`)) { toast("A section with that name exists"); return; }
      const oldTyp = typPathOf(s.name), newTyp = typPathOf(name);
      await app.fileManager.renameFile(s.f, `${SEC_DIR}/${name}.md`);
      try { if (oldTyp !== newTyp && (await app.vault.adapter.exists(oldTyp)) && !(await app.vault.adapter.exists(newTyp))) await app.vault.adapter.rename(oldTyp, newTyp); } catch (e) {}
      await app.vault.process(s.f, (t) => t.replace(/^# .*$/m, `# ${name}`));
      close(); setTimeout(I.render, 250);
    };
    ni.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    ni.focus(); ni.select();
  });
  act("Start date", `${fmtD(s.start, true)} — where its bar begins`, (e, r) => { pickDate(r, { date: s.start, title: `${s.name}: start` }, (d) => { close(); if (d) setFm(s.f, "start", d); }); });
  act("Remove…", "moves the note to the trash", (e, r) => {
    if (!r.classList.contains("is-armed")) { r.classList.add("is-armed"); r.querySelector(".kv-sem-pop-l").textContent = "Click again to remove"; return; }
    close(); app.vault.trash(s.f, true).then(() => { toast(`${s.name} moved to the trash`); setTimeout(I.render, 250); });
  }, "is-danger");
}

// ---------- ⋯ beside the tab switcher: details, the note, the folder, back to the semester
function optionsButton(th) {
  head.querySelector(".kv-head-opt")?.remove();
  const optB = el("button", "kv-sem-btn kv-sem-more kv-head-opt", head, "⋯");
  tip(optB, "Thesis options");
  optB.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".kv-opt-pop").forEach((x) => x.remove());
    const pop = el("div", "kv-sem-pop kv-opt-pop", head);
    const close = () => { pop.remove(); document.removeEventListener("click", outside, true); };
    const outside = (ev) => { if (!pop.contains(ev.target) && ev.target !== optB && !ev.target.closest(".kv-dp")) close(); };
    setTimeout(() => document.addEventListener("click", outside, true), 0);
    const row = (label, sub) => { const r = el("div", "kv-sem-pop-row", pop); el("div", "kv-sem-pop-l", r, label); if (sub) el("div", "kv-sem-pop-s", r, sub); return r; };
    const act = (label, sub, fn, cls) => { const r = row(label, sub); r.classList.add("is-action"); if (cls) r.classList.add(cls); r.addEventListener("click", fn); return r; };
    const r1 = row("Working title", "");
    const ti = el("input", "kv-th-pop-input", r1); ti.value = th.title;
    ti.addEventListener("change", async () => { await app.fileManager.processFrontMatter(th.f, (fm) => { fm.title = ti.value.trim() || "Thesis"; }); toast("Title saved"); });
    const r2 = row("Dates", "start – submission");
    const dd = el("div", "kv-sem-pop-dates", r2);
    const a = el("input", "", dd); a.type = "date"; a.value = th.start || "";
    el("span", "", dd, "–");
    const b = el("input", "", dd); b.type = "date"; b.value = th.submission || "";
    const save = async () => { await app.fileManager.processFrontMatter(th.f, (fm) => { fm.start = a.value || null; fm.submission = b.value || null; }); toast("Dates saved"); };
    a.addEventListener("change", save); b.addEventListener("change", save);
    act("Open the thesis note", "supervisors, meetings, decisions", (ev) => { close(); openNote(NOTE, ev); });
    if (NODE) act("Show the manuscript folder", "in Finder", () => { close(); try { require("electron").shell.openPath(abs(MS_DIR)); } catch (e) { toast("Couldn't open the folder"); } });
    act("Back to the semester view", "thesis mode off — nothing is deleted", async () => { close(); CFG.thesis.on = false; await I.saveCfg(); I.render(); });
    pop.addEventListener("click", (ev) => ev.stopPropagation());
    requestAnimationFrame(() => { const r = pop.getBoundingClientRect(); if (r.right > window.innerWidth - 8) pop.style.right = "0"; });
  });
  // it floats just left of the tab switcher (as on the semester tab), so the switcher stays where it is
  const place = () => {
    const tb = head.querySelector(".kv-tabs"); if (!tb || !optB.isConnected) return;
    const hr = head.getBoundingClientRect(), tr = tb.getBoundingClientRect();
    if (tr.left - hr.left > optB.offsetWidth + 20) { optB.style.left = ""; optB.style.right = Math.round(hr.right - tr.left + 10) + "px"; }
    else { optB.style.right = ""; optB.style.left = Math.round(tr.right - hr.left + 10) + "px"; }
    optB.style.top = Math.round(tr.top - hr.top + (tr.height - optB.offsetHeight) / 2) + "px";
  };
  place(); requestAnimationFrame(place);
  if (window.ResizeObserver) new ResizeObserver(place).observe(head);
}

// ---------- the tab fills the pane (like the semester tab); only the section list scrolls
function fitRoot(stage) {
  const sc = I.noteScroller(); if (!sc) return;
  root.classList.add("kv-fixed"); sc.scrollTop = 0;
  const fit = () => {
    if (!stage.isConnected) return;
    const rb = root.getBoundingClientRect(), sb = sc.getBoundingClientRect();
    root.style.height = Math.max(460, sb.bottom - rb.top - 10) + "px";
    const w = stage.clientWidth;
    stage.classList.toggle("is-narrow", w < 980); stage.classList.toggle("is-tight", w < 700);
  };
  window.__kvFitRO?.disconnect();
  window.__kvFitRO = new ResizeObserver(() => requestAnimationFrame(fit));
  window.__kvFitRO.observe(sc); window.__kvFitRO.observe(stage);
  fit(); setTimeout(fit, 120);
}
