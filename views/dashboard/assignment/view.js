// Knut · assignment view. Embedded in an assignment note (type: assignment) with
//   ```dataviewjs
//   await dv.view("_meta/dashboard/assignment")
//   ```
// The work itself lives in a folder outside the vault (`folder:`); this note is the drafting space. It shows the
// deadline countdown, the folder's files grouped by kind (click to open in their own app), the deliverable, and the
// assignment's own notes in the vault, with + Note to add one.
const app = dv.app, root = dv.container;
// (no clearing: Dataview puts this view's stylesheet into the container before running it)
root.classList.add("kv-asg");
const page = dv.current();
const file = app.vault.getAbstractFileByPath(dv.currentFilePath);
const fm = app.metadataCache.getFileCache(file)?.frontmatter || {};
const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
// a short message at the bottom (the dashboard's toast; Obsidian's Notice isn't reachable from here)
const toast = (t) => { document.querySelectorAll(".kv-toast").forEach((x) => x.remove()); const d = el("div", "kv-toast", document.body, t); setTimeout(() => d.remove(), 3200); };
const linkName = (v) => String(v || "").replace(/^\[\[|\]\]$/g, "").split("|")[0];
const TODAY = new Date().toISOString().slice(0, 10);
let fs = null, path = null, shell = null;
try { fs = require("fs"); path = require("path"); } catch (e) {}
try { shell = require("electron").shell; } catch (e) {}
// Dataview runs this view again every time the note changes, e.g. every few seconds while you type in it. Rebuilding
// made the page flash and jump. Now the built view is kept and put back as long as nothing it shows has changed:
// the properties, and the folder's top level (names and change times).
const SIGKEY = dv.currentFilePath, CACHE = (window.__kvAsgCache ||= {});
const folderSig = (() => {
  const f = String(fm.folder || "").trim(); if (!fs || !f) return "";
  try { return fs.readdirSync(f).map((n) => { try { return n + ":" + fs.statSync(path.join(f, n)).mtimeMs; } catch (e) { return n; } }).join("|"); } catch (e) { return "missing"; }
})();
const SIG = JSON.stringify(fm) + "#" + folderSig + "#" + TODAY;
// Dataview empties this container and then loads the view files before running it, so for a moment the block has no
// height and the note below it jumps up and back. The container itself survives the refresh, so it keeps the last
// height as its minimum until the view is back (then the minimum follows the real height again).
const holdHeight = () => requestAnimationFrame(() => { root.style.minHeight = ""; const h = root.offsetHeight; if (h) root.style.minHeight = h + "px"; });
if (CACHE[SIGKEY]?.sig === SIG && CACHE[SIGKEY].nodes?.length) {
  [...root.childNodes].forEach((n) => { if (!(n.tagName === "STYLE" || n.tagName === "LINK")) n.remove(); });
  CACHE[SIGKEY].nodes.forEach((n) => root.appendChild(n));
  holdHeight();
  return;
}
const openExternal = (p) => { if (shell?.openPath) shell.openPath(p); else window.open("file://" + encodeURI(p)); };
async function setProp(key, value) {
  await app.vault.process(file, (t) => {
    const m = /^---\n([\s\S]*?)\n---(\n|$)/.exec(t); if (!m) return t;
    const re = new RegExp(`^${key}:.*(?:\\n(?:[ \\t]+.*|- .*))*`, "m");
    const fmt = re.test(m[1]) ? m[1].replace(re, () => `${key}: ${value}`) : `${key}: ${value}\n` + m[1];
    return `---\n${fmt}\n---` + m[2] + t.slice(m[0].length);
  });
}

// ---- head, one row: left the course and the deadline (click to change) and the folder; right the countdown (or ✓)
// and the two actions
const head = el("div", "kv-asg-head", root);
const left = el("div", "kv-asg-left", head);
const course = linkName(fm.course);
const ey = el("a", "kv-asg-eyebrow", left, course || "no course");
if (course) { ey.href = "#"; ey.addEventListener("click", (e) => { e.preventDefault(); app.workspace.openLinkText(course, file.path, e.metaKey || e.ctrlKey); }); }
const dl = String(fm.deadline || "").slice(0, 10), dt = /^\d{1,2}:\d{2}$/.test(String(fm.deadline_time || "")) ? String(fm.deadline_time).padStart(5, "0") : "23:59";
const meta = el("div", "kv-asg-meta", left);
if (dl) meta.textContent = `due ${new Date(dl + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}, ${dt}`;
else meta.textContent = "set a deadline";
meta.classList.add("is-edit"); meta.title = "Change the deadline";
meta.addEventListener("click", () => {
  const save = async (d, t) => { await setProp("deadline", d || ""); await setProp("deadline_time", `"${t || "23:59"}"`); };
  if (window.knutPickDate) { window.knutPickDate(meta, { date: dl, time: dt, withTime: true, title: "Deadline" }, save); return; }
  // without the dashboard's picker: a small field in place of the line
  const box = document.createElement("div"); box.className = "kv-asg-dledit"; meta.replaceWith(box);
  const inp = el("input", "kv-asg-input", box); inp.value = `${dl} ${dt}`.trim(); inp.placeholder = "YYYY-MM-DD HH:MM";
  const ok = el("button", "kv-asg-pill is-main", box, "Save");
  const go = () => { const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/.exec(inp.value.trim()); if (m) save(m[1], m[2]); else inp.focus(); };
  ok.addEventListener("click", go); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }); inp.focus();
});
// the folder outside the vault: its name (click opens it in Finder), Change beside it; unlinked, a drop zone
const folder = String(fm.folder || "").trim();
let home = ""; try { home = require("os").homedir(); } catch (e) {}
const fbar = el("div", "kv-asg-folder" + (folder ? " is-linked" : ""), left);
const segs = folder.split("/").filter(Boolean);
const shortPath = segs.length > 2 ? `…/${segs.slice(-2).join("/")}` : folder;
const fpath = el(folder ? "a" : "span", "kv-asg-path", fbar, folder ? shortPath : "Drop the assignment's folder here, or copy its path in Finder (⌥⌘C) and paste it");
fpath.title = folder ? (home && folder.startsWith(home + "/") ? "~" + folder.slice(home.length) : folder) + " — open in Finder" : "";
if (folder) { fpath.href = "#"; fpath.addEventListener("click", (e) => { e.preventDefault(); openExternal(folder); }); }
const right = el("div", "kv-asg-right", head);
const cd = el("div", "kv-asg-count", right);
const cdV = el("div", "kv-asg-count-v", cd), cdL = el("div", "kv-asg-count-l", cd);
const done = String(fm.status || "") === "submitted";
if (done) cd.classList.add("is-done");
const tick = () => {
  if (done) { cdV.textContent = "✓"; cdL.textContent = "submitted"; return; }
  if (!dl) { cdV.textContent = "–"; cdL.textContent = "no deadline"; return; }
  const ms = new Date(`${dl}T${dt}`) - Date.now();
  if (ms < 0) { cdV.textContent = "0"; cdL.textContent = "past the deadline"; cd.classList.add("is-late"); return; }
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), mi = Math.floor((ms % 36e5) / 6e4);
  if (d >= 2) { cdV.textContent = String(d); cdL.textContent = "days left"; }
  else { cdV.textContent = `${d * 24 + h}:${String(mi).padStart(2, "0")}`; cdL.textContent = "hours left"; cd.classList.add("is-close"); }
};
tick(); let gone = 0; const iv = setInterval(() => { if (cd.isConnected) { gone = 0; tick(); } else if (++gone > 4) clearInterval(iv); }, 30000);
const acts = el("div", "kv-asg-acts", right);
const st = el("button", "kv-asg-pill kv-asg-status-btn" + (done ? "" : " is-main"), acts, done ? "Reopen" : "Mark submitted");
st.setAttribute("aria-label", done ? "Mark it as not handed in yet" : "Mark it as handed in");
st.addEventListener("click", async () => { await setProp("status", done ? "open" : "submitted"); });
const setFolder = async (p) => { if (!p) return; await setProp("folder", JSON.stringify(p)); toast("Folder linked"); };
fbar.addEventListener("dragover", (e) => { e.preventDefault(); fbar.classList.add("is-over"); });
fbar.addEventListener("dragleave", () => fbar.classList.remove("is-over"));
fbar.addEventListener("drop", (e) => {
  e.preventDefault(); fbar.classList.remove("is-over");
  const f = e.dataTransfer?.files?.[0]; if (!f) return;
  let p = null; try { p = require("electron").webUtils?.getPathForFile?.(f); } catch (err) {} p = p || f.path;
  if (p && fs) { try { if (!fs.statSync(p).isDirectory()) p = path.dirname(p); } catch (err) {} }
  setFolder(p);
});
const pb = el("button", "kv-asg-pill kv-asg-change", fbar, folder ? "Change" : "Paste path");
pb.addEventListener("click", async () => {
  let p = ""; try { p = (await navigator.clipboard.readText()).trim(); } catch (e) {}
  if (!p || !p.startsWith("/")) { toast("Copy the folder's path first (Finder: ⌥⌘C on the folder), then click again — or drop the folder here"); return; }
  setFolder(p.replace(/^~(?=\/)/, require("os").homedir()));
});

// ---- the files, grouped by the folder they sit in (the top-level folder; files at the top under the folder's own name)
const SKIP = /^(\.|node_modules$|__pycache__$|renv$|\.Rproj\.user$)/;
const files = [];
if (folder && fs) {
  const walk = (dir, depth) => {
    let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const d of list) {
      if (SKIP.test(d.name)) continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 4) walk(p, depth + 1); continue; }
      let s = null; try { s = fs.statSync(p); } catch (e) { continue; }
      files.push({ p, name: d.name, rel: path.relative(folder, dir), mtime: s.mtimeMs, size: s.size });
      if (files.length > 600) return;
    }
  };
  walk(folder, 0);
}
if (folder && !fs) el("div", "kv-asg-hint", root, "The folder overview needs Obsidian on a computer.");
else if (folder && !files.length) el("div", "kv-asg-hint", root, "The folder is empty or can't be read.");
// the deliverable: set on the note, else the newest PDF next to a manuscript (else the newest PDF)
const delivSet = String(fm.deliverable || "").trim();
const pdfs = files.filter((f) => /\.pdf$/i.test(f.name)).sort((a, b) => b.mtime - a.mtime);
const manus = new Set(files.filter((f) => /\.(typ|docx?|tex|qmd|rmd)$/i.test(f.name)).map((f) => f.name.replace(/\.[^.]+$/, "").toLowerCase()));
const deliv = (delivSet && files.find((f) => f.p === delivSet)) || pdfs.find((f) => manus.has(f.name.replace(/\.pdf$/i, "").toLowerCase())) || pdfs[0] || null;
const fmtSize = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} kB` : `${n} B`);
const fmtDay = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
// ---- the cards made from this assignment (after /process): the games' simplified card faces, in rows
const topics = (Array.isArray(fm.topics) ? fm.topics : fm.topics ? [fm.topics] : []).map(linkName).filter(Boolean);
if (topics.length) {
  const cbox = el("div", "kv-asg-cards", root);
  el("div", "kv-asg-cards-h", cbox, `Cards from this assignment · ${topics.length}`);
  const row = el("div", "kv-asg-cardrow kv-lfan-row", cbox);
  const semL = (s_) => { const m = String(s_ || "").match(/(\d{4})-(SS|WS)/); return m ? (m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`) : ""; };
  for (const t of topics) {
    const cf = app.metadataCache.getFirstLinkpathDest(t, file.path);
    const cm = (cf && app.metadataCache.getFileCache(cf)?.frontmatter) || {};
    const c = el("a", "kv-fan-card kv-gc", row);
    c.title = t;
    const top = el("div", "kv-gc-top", c), meta_ = el("div", "kv-gc-meta", top);
    el("span", "", meta_, semL(fm.semester));
    el("span", "", meta_, cm.review_count ? `${cm.review_last_score ?? "–"}/15` : "new");
    const corner = el("div", "kv-gc-corner", top);
    el("div", "kv-gc-title", c, t);
    el("div", "kv-gc-courses", c, (Array.isArray(cm.courses) ? cm.courses : []).map(linkName).join(" · ") || course);
    c.addEventListener("click", (e) => { e.preventDefault(); if (cf) app.workspace.openLinkText(cf.path, file.path, e.metaKey || e.ctrlKey); });
    const state = cm.interest === "starred" ? "starred" : cm.interest === "less" ? "less" : cm.frontier ? "frontier" : cm.review_count ? "reviewed" : "normal";
    window.knut?.decorate?.(c, t, state, corner);
  }
  // one row: the cards overlap more as the row gets narrower (as under a lecture), the leftmost on top
  [...row.children].forEach((c, i) => c.style.setProperty("--i", i));
  const lay = () => {
    const cards_ = [...row.children]; if (!cards_.length) return;
    const W = cards_[0].offsetWidth, N = cards_.length, GAP = 12, avail = row.clientWidth;
    const step = N > 1 ? Math.min(W + GAP, (avail - W) / (N - 1)) : 0;
    row.classList.toggle("is-tight", step < W + GAP);
    cards_.forEach((c, i) => { c.style.marginLeft = i ? (step - W).toFixed(1) + "px" : "0"; });
  };
  new ResizeObserver(() => requestAnimationFrame(lay)).observe(row); requestAnimationFrame(lay);
}

// ---- the deliverable: it becomes part of the course like a lecture (/process turns it into cards)
if (deliv) {
  const dbox = el("div", "kv-asg-deliv", root);
  el("span", "kv-asg-deliv-l", dbox, "Deliverable");
  const dn = el("span", "kv-asg-deliv-n", dbox, deliv.name); dn.title = deliv.p;
  dn.addEventListener("click", () => openExternal(deliv.p));
  // processed already: "Process again" is a quiet pill; the first Process is the accent one
const pr = el("button", "kv-asg-pill" + ((fm.processed === true || String(fm.processed) === "true") ? "" : " is-main"), dbox, (fm.processed === true || String(fm.processed) === "true") ? "Process again" : "Process");
  pr.setAttribute("aria-label", "Copy the deliverable into the vault and turn it into cards, like a lecture (copies /process)");
  pr.addEventListener("click", async () => {
    pr.textContent = "Copying…";
    // a copy in the vault, so Claude reads it like any slide deck: Slides/<course>/<assignment> - deliverable.pdf
    const course = linkName(fm.course) || "Unsorted", dir = `Slides/${course}`;
    if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir).catch(() => {});
    const dest = `${dir}/${file.basename} - deliverable.pdf`;
    try {
      const buf = fs.readFileSync(deliv.p);
      const ex = app.vault.getAbstractFileByPath(dest);
      if (ex) await app.vault.modifyBinary(ex, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      else await app.vault.createBinary(dest, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      await setProp("slides", JSON.stringify([`[[${file.basename} - deliverable.pdf]]`]));
    } catch (e) { toast("Couldn't copy the deliverable into the vault"); pr.textContent = "Process"; return; }
    const cmd = `/process ${file.basename}`;
    // the same feedback as everywhere else: Knut's pill with the command, else a toast
    if (window.knut?.copy) await window.knut.copy(cmd, "paste into Claude Code");
    else { try { await navigator.clipboard.writeText(cmd); toast(`Copied ${cmd} — paste it into Claude Code`); } catch (e) { toast("Couldn't copy to the clipboard"); } }
    (() => { if (window.knut?.openAgent) return; try { const p = app.plugins?.plugins?.["claude-sidebar"]; p?.activateView?.(); } catch (e) {} })(); // and the Claude Code sidebar opens, ready to paste
    pr.textContent = "Copied ✓"; pr.classList.add("is-done"); setTimeout(() => { pr.textContent = (fm.processed === true || String(fm.processed) === "true") ? "Process again" : "Process"; pr.classList.remove("is-done"); }, 2500);
  });
}

if (files.length) {
  const grid = el("div", "kv-asg-groups", root);
  const top = path.basename(folder);
  const by = new Map();
  for (const f of files) { const g = f.rel ? f.rel.split(/[\\/]/)[0] : top; if (!by.has(g)) by.set(g, []); by.get(g).push(f); }
  // the top level first, then the folders with the most files; each tile as tall as its files (at most 8 rows, then it
  // scrolls), a big folder two columns wide
  const groups = [...by.entries()].sort((a, b) => (b[0] === top) - (a[0] === top) || b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const ROWS = 8;
  for (const [g, list] of groups) {
    const n = list.length, shown = Math.min(n, ROWS);
    const box = el("div", "kv-asg-group" + (n > ROWS ? " is-scroll" : "") + (n >= 12 ? " is-wide" : ""), grid);
    box.style.setProperty("--rows", String(shown));
    const h = el("div", "kv-asg-group-h", box); el("span", "", h, g); el("span", "kv-asg-group-n", h, String(n));
    const body = el("div", "kv-asg-group-b", box);
    for (const f of list.sort((a, b) => b.mtime - a.mtime)) {
      const row = el("div", "kv-asg-file" + (f === deliv ? " is-deliv" : ""), body);
      const nm = el("span", "kv-asg-file-n", row, f.name); nm.title = f.p;
      const sub = f.rel && f.rel.includes("/") ? f.rel.split("/").slice(1).join("/") + "/" : "";
      el("span", "kv-asg-file-d", row, sub);
      el("span", "kv-asg-file-m", row, `${fmtDay(f.mtime)} · ${fmtSize(f.size)}`);
      row.addEventListener("click", () => openExternal(f.p));
      if (/\.pdf$/i.test(f.name) && f !== deliv) {
        const u = el("button", "kv-asg-mini", row, "deliverable");
        u.setAttribute("aria-label", "Use this PDF as the assignment's deliverable");
        u.addEventListener("click", async (e) => { e.stopPropagation(); await setProp("deliverable", JSON.stringify(f.p)); });
      }
    }
  }
}

// ---- + Note: a new "## " heading at the end of this note, the cursor on it, ready to name and fill
const addNote = async () => {
  const leaf = app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file === file);
  if (!leaf) return;
  const v = leaf.view;
  if (v.getMode?.() !== "source") await leaf.setViewState({ ...leaf.getViewState(), state: { ...leaf.getViewState().state, mode: "source", source: false } });
  const ed = leaf.view.editor; if (!ed) return;
  const last = ed.lastLine(), endText = ed.getLine(last);
  const pre = endText.trim() ? "\n\n" : ed.getValue().endsWith("\n\n") ? "" : "\n";
  ed.replaceRange(`${pre}## \n`, { line: last, ch: endText.length });
  const line = ed.lastLine() - 1;
  ed.setCursor({ line, ch: 3 }); ed.focus();
  ed.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 3 } }, true);
};
const nb = el("button", "kv-asg-pill kv-asg-note-btn", acts, "+ Note"); acts.insertBefore(nb, st);
nb.setAttribute("aria-label", "Add a section to this note: a new heading at the end, ready to name");
nb.addEventListener("click", addNote);

// keep what was built, for the next run (see the top)
CACHE[SIGKEY] = { sig: SIG, nodes: [...root.childNodes].filter((n) => !(n.tagName === "STYLE" || n.tagName === "LINK")) };
holdHeight();
