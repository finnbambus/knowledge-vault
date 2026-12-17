// Knowledge vault dashboard — rendered by Dataview: dv.view("_meta/dashboard/view")
// Reads Topics/*.md (topic cards), course/project notes and Sessions/*.md (session notes).
// Session note contract (written by the tutor): frontmatter type: session, date: YYYY-MM-DD,
// kind: queue | deep-dive | edge, structure: hub | chain, topics: ["[[Card]]", ...].

const app = dv.app || window.app;
const root = dv.container;
root.classList.add("kv-dash");
const S = (window.__kvDash = window.__kvDash || { degree: "all", course: "", q: "", interest: "all", shuffle: 0, shown: 12, edgeSeed: 0, courseOverride: {} });
S.courseOverride = S.courseOverride || {};
const store = {
  get: (k, d) => { try { return localStorage.getItem("kv-dash-" + k) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem("kv-dash-" + k, v); } catch (e) {} },
};

// ---------- helpers
const el = (tag, cls, parent, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
};
const svgEl = (tag, attrs, parent) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const TODAY = todayISO();
const linkName = (l) => (l && l.path ? l.path.split("/").pop().replace(/\.md$/, "") : String(l || "").replace(/^\[\[|\]\]$/g, "").split("|")[0]);
const iso = (v) => (!v ? null : v.toISODate ? v.toISODate() : String(v).slice(0, 10));
const dedent = (s) => s.replace(/\n[ \t]+/g, "\n");
function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SLIDES_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></svg>';
const COMMANDS = [
  ["Start a session", "review", "", "Today's connected queue (hub or chain)"],
  ["Start a session", "deep-dive", "<card>", "One card across all its courses, projects and links"],
  ["Start a session", "edge", "[card]", "Beyond your notes: verified current research"],
  ["Start a session", "exam", "<course> [daily|weak|mock|recap]", "Exam prep for a current course"],
  ["Start a session", "learn", "<topic>", "Learn something new from scratch"],
  ["Start a session", "digest", "[lecture|date]", "Summarise your lecture notes yourself (guided); finished lectures are then processed"],
  ["Start a session", "process", "<lecture>", "AI-only processing of a finished lecture (backup, no digest)"],
  ["Start a session", "recap", "[date]", "Recap what you learned on a day and build its summary"],
  ["Steer the session", "feynman", "[card]", "You explain it simply; the tutor questions back"],
  ["Steer the session", "quiz", "[n] [card]", "A burst of graded questions"],
  ["Steer the session", "why", "[fact]", "How could this have been discovered?"],
  ["Steer the session", "connect", "[card|course|project]", "Link to another card, course or project"],
  ["Steer the session", "harder", "", "Application, edge cases, synthesis"],
  ["Steer the session", "easier", "", "Back to more basic truths, smaller steps"],
  ["Steer the session", "hint", "", "A hint without the answer"],
  ["Steer the session", "map", "[topic]", "Dependency map (mermaid) in the log"],
  ["Steer the session", "source", "[point]", "Where it is in your notes and slides"],
  ["Steer the session", "outside", "[angle]", "One verified outside addition (🌐)"],
  ["Steer the session", "next", "", "Score this card and move on"],
  ["Steer the session", "skip", "[reason]", "Skip this card, it stays due"],
  ["Steer the session", "status", "", "Where the session stands"],
  ["Steer the session", "wrap", "", "Interleaved round, scores, summary, end"],
  ["Cards", "star", "[card]", "Star a card (first in queues)"],
  ["Cards", "less", "[card]", "Less interesting (comes up later, still reviewed)"],
  ["Cards", "ignore", "[card]", "Ignore a card (leaves the queue)"],
].map(([group, name, hint, desc]) => ({ group, name, hint, desc }));
// review areas: [name, [course names], optional title regex]; the vault's own list comes from _meta/kv-config.json ("categories")
let CATEGORIES = [];
// personal settings (name, degree labels, areas) live in the vault, not in this code: _meta/kv-config.json
let KV = {};
// German 15-point scale (Oberstufe): 15–13 → 1, 12–10 → 2, 9–7 → 3, 6–4 → 4, 3–1 → 5, 0 → 6
const GRADES = ["6", "5−", "5", "5+", "4−", "4", "4+", "3−", "3", "3+", "2−", "2", "2+", "1−", "1", "1+"];
const grade = (p) => (p == null || isNaN(p) ? "" : GRADES[Math.max(0, Math.min(15, Math.round(p)))]);
const avgOf = (list) => { const r = list.filter((c) => c.count > 0 && c.score != null && c.score !== ""); return r.length ? r.reduce((s, c) => s + +c.score, 0) / r.length : null; };
let toastEl;
function toast(msg) {
  toastEl?.remove();
  toastEl = el("div", "kv-toast", document.body, msg);
  setTimeout(() => toastEl?.remove(), 2600);
}
// a copied prompt also opens the Claude Code sidebar (claude-sidebar plugin), terminal focused, ready to paste
function openAgent() { try { const p = app.plugins?.plugins?.["claude-sidebar"]; if (p?.activateView) p.activateView(); } catch (e) {} }
async function copy(text, what) {
  if (!window.knut?.openAgent) setTimeout(openAgent, 0); // the plugin opens it itself when it is up to date
  if (window.knut?.copy) {
    const full = dedent(text), first = full.trim().split("\n")[0], short = first.length > 72 ? first.slice(0, 70) + "…" : first;
    await window.knut.copy(full, text.startsWith("/") ? "paste into Claude Code" : `${what} prompt · paste into Claude Code`, short); return;
  }
  try { await navigator.clipboard.writeText(dedent(text)); toast(text.startsWith("/") ? `Copied ${text.split(" ")[0]} — paste it into Claude Code` : `${what} prompt copied — paste it into the Claude Code terminal`); }
  catch (e) { toast("Couldn't copy to the clipboard"); }
}
// the study panel (Study.md) beside the dashboard, showing the cards of the session being started
const STUDY_MD = '---\ncssclasses:\n  - kv-dashboard\n---\n```dataviewjs\nawait dv.view("_meta/dashboard/study")\n```\n';
async function openStudy(label, cmd, cards) {
  const data = { date: todayISO(), created: new Date().toISOString(), label, cmd,
    cards: cards.map((c) => (typeof c === "string" ? { title: c } : c)) };
  try { await app.vault.adapter.write("_meta/dashboard/study.json", JSON.stringify(data, null, 1)); } catch (e) {}
  let f = app.vault.getAbstractFileByPath("Study.md");
  if (!f) f = await app.vault.create("Study.md", STUDY_MD).catch(() => null);
  if (!f) return;
  const open = app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file?.path === "Study.md");
  if (open) { app.workspace.revealLeaf(open); return; }
  const leaf = app.workspace.getLeaf("split", "vertical");
  await leaf.openFile(f, { state: { mode: "preview" }, active: false });
}
async function launch(cmd, what, label, cards) { await copy(cmd, what); if (cards && cards.length) openCanvas(label, cmd, cards); }
// Start opens the session's live canvas right away (status: planned); `tutor.py start` in Claude Code picks up this
// same file, so the canvas beside the dashboard is the session from the first second
const KIND_OF = { "/review": "queue", "/deep-dive": "deep-dive", "/edge": "edge", "/exam": "exam", "/recap": "recap", "/learn": "learn" };
async function openCanvas(label, cmd, cards) {
  const list = cards.map((c) => (typeof c === "string" ? { title: c } : c));
  const kind = KIND_OF[cmd.split(" ")[0]] || "queue";
  const roles = list.map((c) => c.role || "");
  const structure = roles.includes("hub") ? "hub" : roles.some((r) => /^\d+$/.test(r)) ? "chain" : "";
  const today = todayISO();
  // reuse today's planned canvas for the same command
  let f = app.vault.getMarkdownFiles().find((x) => x.path.startsWith(`Sessions/${today} `) && app.metadataCache.getFileCache(x)?.frontmatter?.status === "planned" && app.metadataCache.getFileCache(x)?.frontmatter?.planned_cmd === cmd);
  if (!f) {
    if (!app.vault.getAbstractFileByPath("Sessions")) await app.vault.createFolder("Sessions").catch(() => {});
    const safe = label.replace(/[\\/:#^|\[\]?*"<>]/g, "-").trim();
    let path = `Sessions/${today} ${safe}.md`, n = 2;
    while (app.vault.getAbstractFileByPath(path)) path = `Sessions/${today} ${safe} (${n++}).md`;
    const fm = ["---", "type: session", `date: ${today}`, `kind: ${kind}`, structure ? `structure: ${structure}` : "",
      `topics: ${JSON.stringify(list.map((c) => `[[${c.title}]]`))}`, "status: planned", `planned_cmd: ${JSON.stringify(cmd)}`, `planned_at: ${JSON.stringify(new Date().toISOString().slice(0, 16))}`, "---"].filter(Boolean);
    const body = [`# ${label}`, "", `_${kind} session · ${today}_` + (structure ? ` · ${structure}` : ""), "", "## Cards", "", ...list.map((c) => `- [[${c.title}]]`), "",
      "## Now", "", "## Board", "", "## Your answer", "", '%% type or paste here, then say "see canvas" %%', "", "## Parking lot", "",
      "## Log", "", "## Scores", "", "| Card | Score | Next review |", "|---|---|---|", "", "## Summary", ""];
    f = await app.vault.create(path, fm.join("\n") + "\n" + body.join("\n")).catch(() => null);
    if (!f) return;
  }
  // the canvas opens full size in its own tab (the dashboard stays in its tab); one canvas tab, reused
  let leaf = null;
  app.workspace.iterateAllLeaves((l) => { if (l === window.__kvCanvasLeaf) leaf = l; });
  if (!leaf) leaf = app.workspace.getLeaf("tab");
  window.__kvCanvasLeaf = leaf;
  await leaf.openFile(f, { state: { mode: "preview" }, active: true });
  app.workspace.revealLeaf(leaf);
}
function openNote(path, evt) { app.workspace.openLinkText(path, dv.currentFilePath, evt && (evt.metaKey || evt.ctrlKey)); }
function noteLink(parent, title, path, cls = "kv-link") {
  const a = el("a", cls + " internal-link", parent, title);
  a.setAttribute("href", path); a.dataset.href = path;
  a.addEventListener("click", (e) => { e.preventDefault(); openNote(path, e); });
  a.addEventListener("mouseover", (e) => app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent: root, targetEl: a, linktext: path, sourcePath: dv.currentFilePath }));
  return a;
}
async function setFrontmatterLine(path, key, value) {
  const file = app.vault.getAbstractFileByPath(path);
  if (!file) return false;
  // only inside the properties block, and the whole value: Obsidian's property editor writes lists as
  // "key:" plus indented "- item" lines, which all have to go with it (leaving them broke the note's properties)
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${esc}:.*(?:\\n(?:[ \\t]+.*|- .*))*`, "m");
  await app.vault.process(file, (t) => {
    const m = /^---\n([\s\S]*?)\n---(\n|$)/.exec(t);
    if (!m) return `---\n${key}: ${value}\n---\n` + t;
    let fm = m[1];
    fm = re.test(fm) ? fm.replace(re, () => `${key}: ${value}`) : `${key}: ${value}\n` + fm;
    return `---\n${fm}\n---` + m[2] + t.slice(m[0].length);
  });
  return true;
}

// ---- swell cards: blank cards with a slow halftone swell fill the empty slots of a card grid's last row
const SWELLS = (window.__kvSwells = window.__kvSwells || new Set());
function swellFrame(cv, t) {
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height;
  if (!W || !H) return;
  ctx.clearRect(0, 0, W, H);
  const seed = +cv.dataset.seed || 0, cell = Math.max(4, Math.round(W / 58)), a = 0.55 + (seed % 7) * 0.08;
  ctx.fillStyle = cv.dataset.color || "#7d84ff";
  const holo = cv.dataset.holo === "1"; // the frontier foil: the dots run through the holo palette
  for (let y = cell / 2; y < H; y += cell) for (let x = cell / 2; x < W; x += cell) {
    const u = (x * Math.cos(a) + y * Math.sin(a)) / (W * 0.42), v = (x * Math.sin(a) - y * Math.cos(a)) / (W * 0.9);
    const wave = 0.5 + 0.35 * Math.sin((u - t / 10) * Math.PI * 2 + seed) + 0.15 * Math.sin((v + t / 14) * Math.PI * 2);
    const r = Math.max(0, wave) * cell * 0.42;
    if (r > 0.6 && holo) ctx.fillStyle = `hsl(${((y / H) * 320 + (x / W) * 80 - t * 24 + 3600) % 360}, 75%, 76%)`;
    if (r > 0.6) { ctx.globalAlpha = holo ? 0.3 + 0.55 * wave : 0.18 + 0.4 * wave; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}
function swellLoop() {
  if (window.__kvSwellRaf) return;
  let last = 0;
  const step = (now) => {
    for (const cv of [...SWELLS]) if (!cv.isConnected) SWELLS.delete(cv);
    if (!SWELLS.size) { window.__kvSwellRaf = 0; return; }
    const motion = document.body.classList.contains("knut-motion-full") || !document.body.className.includes("knut-motion-");
    if (motion && now - last > 1000 / 12) { last = now; for (const cv of SWELLS) swellFrame(cv, now / 1000); } // 12 fps, a 10 s swell
    window.__kvSwellRaf = motion ? requestAnimationFrame(step) : 0;
  };
  window.__kvSwellRaf = requestAnimationFrame(step);
}
// ---- the header ticker: a strip of [value, label] pairs running under the header, part of the header on every tab
function headTicker(items) {
  const head = root.querySelector(".kv-main-head"); if (!head) return { fill() {} };
  const ticker = el("div", "kv-ticker"); head.after(ticker);
  const track = el("div", "kv-ticker-track", ticker);
  const fill = (list) => { track.innerHTML = ""; for (const half of [0, 1]) { const run = el("div", "kv-ticker-run", track); if (half) run.setAttribute("aria-hidden", "true"); for (const [v, l] of list) { const it = el("span", "kv-ticker-item", run); el("span", "kv-ticker-v", it, v); el("span", "kv-ticker-l", it, l); } } };
  fill(items);
  return { el: ticker, fill };
}
// the ticker's switch effect: a canvas of LED pixels laid over the strip (it outlives the re-render underneath)
function tickerPixels(rect, mid) {
  const cv = document.createElement("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
  Object.assign(cv.style, { position: "fixed", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px", pointerEvents: "none", zIndex: 50 });
  cv.width = Math.round(rect.width * dpr); cv.height = Math.round(rect.height * dpr);
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d"), cell = 5 * dpr, dot = 3.4 * dpr;
  const accent = getComputedStyle(root).getPropertyValue("--kv-accent").trim() || "#7d84ff";
  const bg = getComputedStyle(document.body).getPropertyValue("--background-primary").trim() || "#1e1e1e";
  const cols = Math.ceil(cv.width / cell), rows = Math.max(1, Math.floor(cv.height / cell)), oy = (cv.height - rows * cell) / 2;
  const px = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const d = Math.abs((i + 0.5) / cols - 0.5) * 2; // 0 in the middle, 1 at the edges
    px.push({ x: i * cell + (cell - dot) / 2, y: oy + j * cell + (cell - dot) / 2, d, r: Math.random() });
  }
  const SPREAD = 340, HOLD = 80, BACK = 420;
  const FULL = SPREAD * (1.25 + 1 / 3) / 1.25; // by then every pixel, the slowest at the edges included, is fully lit
  let t0 = null, swapped = false;
  const fadeEdge = (d) => 1 - Math.max(0, d - 0.8) / 0.2 * 0.6; // the strip's edges stay a little softer, like the ticker's mask
  const step = (now) => {
    if (t0 == null) t0 = now;
    const t = now - t0;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = accent;
    for (const p of px) {
      // on: the front moves from the middle (0) to the edges (1); off: from the edges back to the middle
      const on = t / SPREAD * 1.25 - (p.d * 0.9 + p.r * 0.35);
      const off = (t - FULL - HOLD) / BACK * 1.25 - ((1 - p.d) * 0.9 + p.r * 0.35);
      const a = Math.max(0, Math.min(1, on * 3)) * (1 - Math.max(0, Math.min(1, off * 3)));
      if (a <= 0.02) continue;
      // a lit pixel blanks the screen behind it (so the old numbers are cleared, the new ones hidden until it goes out)
      ctx.globalAlpha = a; ctx.fillStyle = bg; ctx.fillRect(p.x - (cell - dot) / 2, p.y - (cell - dot) / 2, cell + 1, cell + 1);
      ctx.globalAlpha = a * 0.85 * fadeEdge(p.d); ctx.fillStyle = accent;
      ctx.fillRect(p.x, p.y, dot, dot);
    }
    ctx.globalAlpha = 1;
    if (!swapped && t >= FULL) { swapped = true; mid(); }
    if (t < FULL + HOLD + BACK * 1.3 + 60) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}
function fillSwell(grid, pick, slots) {
  const place = () => {
    if (!grid.isConnected) return;
    grid.querySelectorAll(":scope > .kv-swell").forEach((e) => e.remove());
    const cards = grid.querySelectorAll(":scope > .kv-tile").length;
    const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
    const gap = slots ? Math.max(0, slots - cards) : cols > 1 && cards ? (cols - (cards % cols)) % cols : 0;
    const color = getComputedStyle(grid).getPropertyValue("--kv-accent").trim() || "#7d84ff";
    for (let i = 0; i < gap; i++) {
      const c = el(pick ? "button" : "div", "kv-swell knut-card" + (pick ? " is-draw" : ""), grid);
      if (pick) { el("span", "kv-swell-label", c, pick.label); c.setAttribute("aria-label", pick.label); c.addEventListener("click", pick.onPick); } else c.setAttribute("aria-hidden", "true");
      const cv = el("canvas", "", c); cv.dataset.seed = String(i * 13 + cards); cv.dataset.color = color;
      requestAnimationFrame(() => { const r = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); swellFrame(cv, 3 + i); SWELLS.add(cv); swellLoop(); });
    }
  };
  if (!grid.__kvSwellRO && window.ResizeObserver) {
    let lastCols = 0;
    grid.__kvSwellRO = new ResizeObserver(() => { const n = getComputedStyle(grid).gridTemplateColumns.split(" ").length; if (n !== lastCols) { lastCols = n; place(); } });
    grid.__kvSwellRO.observe(grid);
  }
  requestAnimationFrame(place);
}

// ---- a date (and time) picker in the house style, instead of the browser's own: a rounded popover with a month grid
// and a time field. pickDate(anchor, { date: "YYYY-MM-DD", time: "HH:MM", title, clear }, (date, time) => …)
function pickDate(anchor, opts, done) {
  document.querySelectorAll(".kv-dp").forEach((x) => x.remove());
  const dp = document.body.appendChild(document.createElement("div")); dp.className = "kv-dp";
  { const cs = getComputedStyle(root); for (const v of ["--kv-accent", "--kv-accent-soft", "--kv-pill-h", "--kv-border"]) { const x = cs.getPropertyValue(v); if (x) dp.style.setProperty(v, x.trim()); } }
  const today = new Date().toISOString().slice(0, 10);
  let sel = opts.date || "", view = new Date((sel || today) + "T12:00"); view.setDate(1);
  let time = /^\d{1,2}:\d{2}$/.test(opts.time || "") ? opts.time.padStart(5, "0") : "";
  const close = () => { dp.remove(); document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", esc, true); };
  const outside = (e) => { if (!dp.contains(e.target) && !anchor.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => { document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", esc, true); }, 0);
  if (opts.title) el("div", "kv-dp-title", dp, opts.title);
  const headR = el("div", "kv-dp-head", dp);
  const prev = el("button", "kv-dp-nav", headR, "‹"), lab = el("div", "kv-dp-month", headR), next = el("button", "kv-dp-nav", headR, "›");
  const grid = el("div", "kv-dp-grid", dp);
  const iso_ = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const draw = () => {
    lab.textContent = view.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    grid.innerHTML = "";
    for (const w of ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]) el("span", "kv-dp-wd", grid, w);
    const first = new Date(view); const lead = (first.getDay() + 6) % 7;
    const start = new Date(first); start.setDate(1 - lead);
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      if (i >= 35 && d.getMonth() !== view.getMonth()) break;
      const k = iso_(d);
      const b = el("button", "kv-dp-day" + (d.getMonth() !== view.getMonth() ? " is-out" : "") + (k === today ? " is-today" : "") + (k === sel ? " is-on" : ""), grid, String(d.getDate()));
      b.addEventListener("click", () => { sel = k; if (!opts.withTime) { done(sel, ""); close(); } else draw(); });
    }
  };
  prev.addEventListener("click", () => { view.setMonth(view.getMonth() - 1); draw(); });
  next.addEventListener("click", () => { view.setMonth(view.getMonth() + 1); draw(); });
  draw();
  const foot = el("div", "kv-dp-foot", dp);
  let tIn = null;
  if (opts.withTime) {
    tIn = el("input", "kv-dp-time", foot); tIn.type = "text"; tIn.inputMode = "numeric"; tIn.placeholder = "hh:mm"; tIn.value = time; tIn.maxLength = 5;
    tIn.addEventListener("input", () => { const v = tIn.value.replace(/[^\d]/g, "").slice(0, 4); tIn.value = v.length > 2 ? v.slice(0, 2) + ":" + v.slice(2) : v; });
  }
  el("span", "kv-dp-sp", foot);
  if (opts.clear) { const c = el("button", "kv-sem-btn", foot, "Clear"); c.addEventListener("click", () => { done("", ""); close(); }); }
  if (opts.withTime) {
    const ok = el("button", "kv-sem-btn is-main", foot, "Set");
    const set = () => {
      if (!sel) { lab.classList.add("is-shake"); setTimeout(() => lab.classList.remove("is-shake"), 400); return; }
      const m = /^(\d{1,2}):?(\d{2})$/.exec(tIn.value.trim()); const t = m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
      done(sel, t); close();
    };
    ok.addEventListener("click", set); tIn.addEventListener("keydown", (e) => { if (e.key === "Enter") set(); });
  }
  // under the anchor, kept on screen
  const r = anchor.getBoundingClientRect(), W = dp.offsetWidth, H = dp.offsetHeight;
  dp.style.left = Math.max(8, Math.min(innerWidth - W - 8, r.left + r.width / 2 - W / 2)) + "px";
  dp.style.top = (r.bottom + 8 + H < innerHeight ? r.bottom + 8 : Math.max(8, r.top - H - 8)) + "px";
  return dp;
}

// ---- every segmented switch slides like the main tab switch: a soft pill glides under the chosen option. Its last
// position is remembered per switch (by its labels), so a switch rebuilt by a re-render still glides from where it was.
const SEG_POS = (window.__kvSegPos = window.__kvSegPos || new Map());
function slideSegs(scope) {
  for (const seg of scope.querySelectorAll(".kv-seg:not(.kv-tabs)")) {
    if (seg.__kvInd) continue;
    const ind = document.createElement("span"); ind.className = "kv-tab-ind kv-seg-ind is-still";
    seg.prepend(ind); seg.classList.add("has-ind"); seg.__kvInd = ind;
    const key = [...seg.querySelectorAll(":scope > button")].map((b) => b.textContent.trim()).join("|");
    const place = (b, animate) => {
      if (!b || !b.offsetWidth) { if (!b) ind.style.opacity = "0"; return; }
      ind.classList.toggle("is-still", !animate);
      Object.assign(ind.style, { opacity: "1", width: b.offsetWidth + "px", height: b.offsetHeight + "px", top: b.offsetTop + "px", transform: `translateX(${b.offsetLeft}px)` });
      SEG_POS.set(key, { left: b.offsetLeft, width: b.offsetWidth });
    };
    const on = () => seg.querySelector(":scope > button.is-on");
    const first = () => {
      const b = on(); if (!b || !b.offsetWidth) return false;
      const prev = SEG_POS.get(key);
      if (prev && (prev.left !== b.offsetLeft || prev.width !== b.offsetWidth)) {
        Object.assign(ind.style, { opacity: "1", width: prev.width + "px", height: b.offsetHeight + "px", top: b.offsetTop + "px", transform: `translateX(${prev.left}px)` });
        requestAnimationFrame(() => requestAnimationFrame(() => place(b, true)));
      } else place(b, false);
      return true;
    };
    let shown = first();
    // a click moves it; a switch that was hidden (a closed menu) is placed once it shows
    new MutationObserver((ms) => { if (ms.some((m) => m.target !== ind)) place(on(), true); }).observe(seg, { subtree: true, attributes: true, attributeFilter: ["class"] });
    new ResizeObserver(() => { if (!shown) shown = first(); else place(on(), true); }).observe(seg);
  }
}
window.knutPickDate = pickDate; // the assignment notes use the same picker
if (!root.__kvSegMO) { root.__kvSegMO = new MutationObserver(() => slideSegs(root)); root.__kvSegMO.observe(root, { childList: true, subtree: true }); }

// small line icons, centred exactly in round buttons (font glyphs like ⚄ or ‹ sit off-centre)
const ICON = {
  dice: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  prev: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
};
// per day, the cards actually reviewed over the last 35 days: the Scores rows of that day's session notes, plus
// Pocket's first answers. The exam countdown shows these for the days before today once fewer days are left than
// its full length. Read once in the background and kept until the sessions change; the dashboard redraws when it arrives.
function reviewedLog(sessions) {
  const since = new Date(Date.parse(TODAY) - 35 * 864e5).toISOString().slice(0, 10);
  const recent = sessions.filter((x) => x.date >= since && x.date <= TODAY);
  const key = TODAY + "|" + recent.map((x) => x.path).sort().join(",");
  const C = (window.__kvReviewed = window.__kvReviewed || {});
  if (C.key === key) return C.data || {};
  if (C.loading === key) return C.data || {};
  C.loading = key;
  (async () => {
    const out = {}, add = (d, c) => (out[d] = out[d] || new Set()).add(c);
    await Promise.all(recent.map(async (x) => {
      try {
        const f = app.vault.getAbstractFileByPath(x.path); if (!f) return;
        const t = await app.vault.cachedRead(f);
        for (const m of t.matchAll(/^\|\s*\[\[([^\]|#]+)[^\]]*\]\]\s*\|\s*\d/gm)) add(x.date, m[1].trim());
      } catch (e) {}
    }));
    for (const dir of ["_meta/pocket/answers", "_meta/pocket"]) {
      let files = [];
      try { files = (await app.vault.adapter.list(dir)).files.filter((f) => /answers-\d{4}-\d\d-\d\d\.json$/.test(f) && f.slice(-15, -5) >= since); } catch (e) {}
      for (const f of files) {
        try { const day = JSON.parse(await app.vault.adapter.read(f)); for (const a of day.answers || []) if (a.first && a.card) add(String(day.date || f.slice(-15, -5)).slice(0, 10), a.card); } catch (e) {}
      }
    }
    const had = JSON.stringify(Object.entries(C.data || {}).map(([d, v]) => [d, v.size]));
    C.key = key; C.loading = null; C.data = out;
    if (JSON.stringify(Object.entries(out).map(([d, v]) => [d, v.size])) !== had && root.isConnected) render();
  })();
  return C.data || {};
}
// a button that opens a menu or popup (⋯, Filter, + Add, the date picker, …) stays in the accent while what it opened
// is open: the last button pressed is paired with the popup that appears right after it
// tilting objects keep tilting while the cursor is over a button that sits on top of them (Start session over the
// deck, Start exam over the sheet, + grade over the coin): the move is passed on to the tilting object underneath
(function tiltThrough() {
  if (window.__kvTiltThrough) return; window.__kvTiltThrough = true;
  let held = null;
  const leave = () => { if (held) { held.dispatchEvent(new PointerEvent("pointerleave", { bubbles: false })); held = null; } };
  document.addEventListener("pointermove", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const over = t && !t.closest(".knut-tilt") && t.closest("button, .kv-cc-ctl, .kv-coin-add");
    if (!over || !t.closest(".kv-dash")) { if (held && !(t && held.contains(t))) leave(); return; }
    const under = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest(".knut-tilt")).find(Boolean) || null;
    if (under !== held) leave();
    if (!under) return;
    held = under;
    under.dispatchEvent(new PointerEvent("pointermove", { bubbles: false, clientX: e.clientX, clientY: e.clientY }));
  }, { passive: true });
})();

(function popOpeners() {
  const W = window; if (W.__kvPopOpeners) return; W.__kvPopOpeners = true;
  let last = null, lastAt = 0; const pairs = new Map();
  document.addEventListener("pointerdown", (e) => { const b = e.target.closest?.("button"); if (b) { last = b; lastAt = Date.now(); } }, true);
  const POPS = ".kv-sem-pop, .kv-dp";
  const shown = (p) => p.isConnected && getComputedStyle(p).display !== "none";
  const sync = () => {
    if (last && Date.now() - lastAt < 600) for (const p of document.querySelectorAll(POPS)) if (!pairs.has(p) && shown(p) && !p.contains(last)) { pairs.set(p, last); last.classList.add("kv-pop-btn"); }
    for (const [p, b] of pairs) { const on = shown(p) && b.isConnected; b.classList.toggle("is-open", on); if (!on) { pairs.delete(p); if (![...pairs.values()].includes(b)) b.classList.remove("is-open"); } }
  };
  new MutationObserver(() => requestAnimationFrame(sync)).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
})();
function render() {
  root.innerHTML = "";
  unfixScreen();

  // ---------- semesters, courses, degrees
  const semKey = (s) => { const m = String(s || "").match(/(\d{4})-(SS|WS)/); return m ? +m[1] * 2 + (m[2] === "WS" ? 1 : 0) : 0; };
  const semLabel = (s) => { const m = String(s || "").match(/(\d{4})-(SS|WS)/); if (!m) return s; return m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`; };
  const courseInfo = {};
  for (const p of dv.pages('"Degrees" or "Projects"')) {
    if (!["course", "project"].includes(p.type)) continue;
    const deg = String(p.degree?.path || p.degree || "");
    courseInfo[p.file.name] = {
      sem: String(p.semester || ""), degree: deg.includes("M.Sc") ? "M.Sc." : "B.Sc.", type: p.type, path: p.file.path,
      interest: S.courseOverride[p.file.name] || String(p.interest || "normal"),
    };
  }
  const sems = [...new Set(Object.values(courseInfo).map((c) => c.sem).filter(Boolean))].sort((a, b) => semKey(a) - semKey(b));
  const semRank = Object.fromEntries(sems.map((s, i) => [s, i]));
  const lectureSem = {};
  const lectureDate = {};
  for (const p of dv.pages('"Degrees"')) if (p.type === "lecture") { lectureSem[p.file.name] = String(p.semester || ""); lectureDate[p.file.name] = iso(p.date) || ""; }

  // ---------- cards
  const cards = [];
  for (const p of dv.pages('"Topics"')) {
    if (p.type !== "topic") continue;
    const courses = (p.courses || []).map(linkName).concat((p.projects || []).map(linkName)).filter((c) => courseInfo[c]);
    const cSems = courses.map((c) => courseInfo[c].sem).filter(Boolean);
    const introSem = lectureSem[linkName(p.introduced_in)] || [...cSems].sort((a, b) => semKey(a) - semKey(b))[0] || "";
    const latest = cSems.reduce((m, s) => Math.max(m, semRank[s] ?? 0), 0);
    cards.push({
      title: p.file.name, path: p.file.path,
      interest: String(p.interest || "normal"), frontier: p.frontier === true || p.frontier === "true",
      due: iso(p.review_due), count: +p.review_count || 0, score: p.review_last_score, lastReview: iso(p.review_last), interval: +p.review_interval_days || 0,
      courses, degrees: [...new Set(courses.map((c) => courseInfo[c].degree))],
      introSem, introDate: lectureDate[linkName(p.introduced_in)] || "", latest, aliases: p.aliases || [], related: (p.related || []).map(linkName),
      lects: [p.introduced_in, ...(Array.isArray(p.also_in) ? p.also_in : p.also_in ? [p.also_in] : [])].filter(Boolean).map(linkName),
    });
  }
  const byTitle = Object.fromEntries(cards.map((c) => [c.title, c]));
  for (const c of cards) {
    c.courseIgnored = c.courses.length > 0 && c.courses.every((k) => courseInfo[k].interest === "ignored") && c.interest !== "starred";
    c.off = c.interest === "ignored" || c.courseIgnored;
  }
  const active = cards.filter((c) => !c.off);
  const rel = (c) => [...new Set(c.related)].map((t) => byTitle[t]).filter(Boolean);

  // ---------- sessions
  // a canvas that was opened but never started (status planned) is not a session; stale ones are cleared away
  for (const p of dv.pages('"Sessions"').where((p) => p.type === "session" && p.status === "planned" && iso(p.date) < TODAY).array()) {
    const f = app.vault.getAbstractFileByPath(p.file.path);
    if (f) app.vault.cachedRead(f).then((t) => {
      const log = (t.match(/^## Log\n([\s\S]*?)^## Scores/m) || [, ""])[1];
      if (!/\| \[\[/.test(t) && !/\S/.test(log)) app.vault.trash(f, true); // never used: nothing logged, nothing scored
    });
  }
  const sessions = dv.pages('"Sessions"').where((p) => p.type === "session" && p.status !== "planned").array().map((p) => ({
    date: iso(p.date) || iso(p.file.cday), kind: p.kind, path: p.file.path, name: p.file.name, structure: p.structure, course: p.course ? linkName(p.course) : "",
    topics: (p.topics || []).map(linkName), minutes: +p.minutes || 0, score: p.score_avg != null && p.score_avg !== "" ? +p.score_avg : null,
    started: p.started ? String(p.started) : "",
  }));
  // per day, the cards actually reviewed (last 35 days) — read in the background, the card redraws once it's in
  const REVIEWED = reviewedLog(sessions);
  const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`);
  const sessDays = new Set(sessions.map((s) => s.date));
  function streak() {
    let n = 0; const d = new Date(TODAY);
    if (!sessDays.has(TODAY)) d.setDate(d.getDate() - 1);
    while (sessDays.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  // ---------- today's queue: a connected set (hub or chain), deterministic per day
  // today's queue: a connected set of five; three are dealt (45 min), each card drawn from the deck adds 15 min (max 1 h 15)
  const mode = "5", SIZE = 5, BASE = 3;
  let DRAWN = []; try { DRAWN = JSON.parse(store.get("drawn-" + TODAY, "[]")).filter((i) => i >= BASE && i < SIZE); } catch (e) { DRAWN = []; }
  const isDue = (c) => c.due && c.due <= TODAY;
  const isNew = (c) => c.count === 0 && !c.due;
  // minutes per card: median over timed review-type sessions (falls back to 4)
  const REROLL = +store.get("reroll-" + TODAY, 0) || 0;
  const r = rng("queue-" + TODAY + (REROLL ? "-" + REROLL : ""));
  const prio = new Map();
  for (const c of active) {
    let p = -1;
    if (isDue(c)) p = 10 + Math.min(5, (Date.parse(TODAY) - Date.parse(c.due)) / 864e5 / 10);
    else if (isNew(c)) p = Math.pow(r(), 1 / Math.pow(c.latest + 1, 1.3)); // weighted towards M.Sc. / recent material
    if (p >= 0 && c.interest === "starred") p += 3;
    if (p >= 0 && c.interest === "less") p = isDue(c) ? p - 3 : p * 0.3; // less interesting: later, never dropped
    if (p >= 0) prio.set(c, p);
  }
  const eligible = (c) => prio.has(c);
  const P = (c) => prio.get(c) ?? -1;
  const ranked = [...prio.keys()].sort((a, b) => P(b) - P(a));
  const dueCards = active.filter(isDue);

  function buildHub(seed) {
    let best = null;
    for (const h of [seed, ...rel(seed).filter((c) => !c.off)]) {
      const spokes = rel(h).filter((c) => eligible(c) && c !== h).sort((a, b) => (b === seed) - (a === seed) || P(b) - P(a));
      if (spokes.length < SIZE - 1) continue;
      const pick = spokes.slice(0, SIZE - 1);
      const score = pick.reduce((s, c) => s + P(c), 0) + (eligible(h) ? P(h) : 0);
      if (!best || score > best.score) best = { hub: h, spokes: pick, score };
    }
    return best;
  }
  function buildChain(seed) {
    let best = [seed], steps = 0;
    const path = [seed], seen = new Set([seed]);
    (function dfs() {
      if (path.length > best.length) best = [...path];
      if (path.length >= SIZE || ++steps > 4000) return;
      const last = path[path.length - 1];
      for (const n of rel(last).filter((c) => eligible(c) && !seen.has(c)).sort((a, b) => P(b) - P(a)).slice(0, 4)) {
        path.push(n); seen.add(n); dfs();
        if (best.length >= SIZE) return;
        path.pop(); seen.delete(n);
      }
    })();
    return best.length >= SIZE ? best : null;
  }
  let structure = null, queue = [];
  // a new theme starts from a different seed and avoids the previous themes' central cards
  const usedSeeds = new Set(JSON.parse(store.get("used-" + TODAY + mode, "[]")));
  const seeds = REROLL ? [...ranked.filter((c) => !usedSeeds.has(c.title)).slice(0, 60)] : ranked.slice(0, 40);
  for (const seed of seeds) {
    const hub = buildHub(seed), chain = buildChain(seed);
    if (!hub && !chain) continue;
    const pickHub = hub && (!chain || rng("structure-" + TODAY + mode + REROLL)() < 0.5);
    if (pickHub) {
      structure = { kind: "hub", hub: hub.hub };
      queue = [{ c: hub.hub, role: "hub" }, ...hub.spokes.map((c) => ({ c, role: "spoke", from: hub.hub }))];
    } else {
      structure = { kind: "chain" };
      queue = chain.map((c, i) => ({ c, role: String(i + 1), from: i ? chain[i - 1] : null }));
    }
    break;
  }
  if (!structure) { structure = { kind: "loose" }; queue = ranked.slice(0, SIZE).map((c) => ({ c, role: "" })); }
  for (const q of queue) q.why = isDue(q.c) ? "due" : isNew(q.c) ? "new" : "refresh";
  // today's queue stays fixed once built: reviewing cards changes their state, not the day's set
  const QKEY = `${mode}-${REROLL}`;
  const prevQ = window.__kvPrevState && window.__kvPrevState.date === TODAY && (window.__kvPrevState.queues || {})[QKEY];
  if (prevQ && prevQ.cards.length && prevQ.cards.every((x) => byTitle[x.title])) {
    structure = { kind: prevQ.structure, hub: prevQ.hub ? byTitle[prevQ.hub] : null };
    queue = (prevQ.all && prevQ.all.every((x) => byTitle[x.title]) ? prevQ.all : prevQ.cards).map((x) => ({ c: byTitle[x.title], role: x.role || "", from: x.links_from ? byTitle[x.links_from] : null, why: x.why }));
  }
  // the dealt cards: the first three, plus the ones drawn from the deck (kept in their place in the set)
  const ALLQ = queue;
  queue = ALLQ.filter((q, i) => i < BASE || DRAWN.includes(i));
  const MINUTES = 45 + 15 * Math.max(0, queue.length - BASE);
  const studiedToday = (c) => c.lastReview === TODAY;
  const shared = (a, b) => {
    const s = a.courses.filter((k) => b.courses.includes(k));
    return s.length ? `shared course: ${s.slice(0, 2).join(", ")}` : `cross-course: ${a.courses[0] || "—"} ↔ ${b.courses[0] || "—"}`;
  };

  // ---------- interest toggles
  async function setInterest(c, value, t) {
    if (!(await setFrontmatterLine(c.path, "interest", value))) return;
    c.interest = value;
    t?.classList.toggle("is-starred", value === "starred");
    t?.classList.toggle("is-less", value === "less");
    t?.classList.toggle("is-ignored", value === "ignored" || (c.courseIgnored && value !== "starred"));
    c.off = value === "ignored" || (c.courseIgnored && value !== "starred");
    if (t && window.knut) window.knut.setState(t, knutState(c));
    toast(value === "normal" ? `${c.title}: back to normal` : value === "less" ? `${c.title}: less interesting — comes up later, still reviewed` : `${c.title}: ${value}`);
  }
  async function setCourseInterest(course, value) {
    if (!(await setFrontmatterLine(courseInfo[course].path, "interest", value))) return;
    S.courseOverride[course] = value;
    toast(value === "ignored" ? `${course} ignored — its cards leave the queue (unless starred or shared with another course)` : `${course} restored`);
    render();
  }

  // ---------- tile
  const oneLine = (window.__kvOneLine = window.__kvOneLine || {});
  async function loadOneLine(c, target) {
    if (oneLine[c.path] == null) {
      const f = app.vault.getAbstractFileByPath(c.path);
      const t = f ? await app.vault.cachedRead(f) : "";
      oneLine[c.path] = (t.match(/\*\*In one line:\*\*\s*(.*)/) || [, ""])[1].trim();
    }
    target.textContent = oneLine[c.path];
  }
  // the two-step delete: the button grows (animated) to fit "Delete" when armed and shrinks back to ✕
  function delMorph(b, armed) {
    const w0 = b.getBoundingClientRect().width;
    b.classList.toggle("is-armed", armed); b.textContent = armed ? "Delete" : "✕";
    b.style.transition = "none"; b.style.width = "auto"; b.style.minWidth = "0";
    const w1 = b.getBoundingClientRect().width;
    b.style.width = w0 + "px"; void b.offsetWidth; b.style.transition = ""; b.style.width = w1 + "px";
    clearTimeout(b.__wt); b.__wt = setTimeout(() => { if (!armed) { b.style.width = ""; b.style.minWidth = ""; } }, 260);
  }
  function iconBtn(parent, label, glyph, onClick, cls = "") {
    const b = el("button", "kv-icon " + cls, parent, glyph);
    b.setAttribute("aria-label", label);
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(e); });
    return b;
  }
  const knutState = (c) => (c.off ? "ignored" : c.frontier ? "frontier" : c.interest === "starred" ? "starred" : c.interest === "less" ? "less" : c.count > 0 ? "reviewed" : "normal");
  // the one-liner field has a fixed height: show as many whole lines as fit, ending in "…"
  const fitLines = (n) => { if (!n.isConnected) return; const lh = parseFloat(getComputedStyle(n).lineHeight) || 16; n.style.webkitLineClamp = String(Math.max(1, Math.floor((n.clientHeight + 1) / lh))); };
  const oneLineRO = window.__kvOneLineRO || (window.__kvOneLineRO = new ResizeObserver((es) => es.forEach((e) => fitLines(e.target))));
  function tile(parent, c, opts = {}) {
    const t = el("div", "kv-tile kv-card" + (c.interest === "starred" ? " is-starred" : "") + (c.interest === "less" ? " is-less" : "") + (c.off ? " is-ignored" : "") + (opts.role === "hub" ? " is-hub" : ""), parent);
    // top: degree over semester on the left, the seal on the right
    const top = el("div", "kv-card-top", t);
    const metaBox = el("div", "kv-tile-meta", top);
    el("span", "", metaBox, c.degrees.join(" · "));
    el("span", "", metaBox, semLabel(c.introSem) || "");
    const corner = el("div", "kv-card-corner", top);
    noteLink(t, c.title, c.path, "kv-card-title");
    // tags sit just above the one-liner: card number / role, then the status
    const tags = el("div", "kv-card-tags", t);
    if (opts.role) el("span", "kv-badge kv-badge-role" + (opts.role === "hub" ? " kv-badge-hub" : ""), tags, opts.role === "hub" ? "hub" : opts.role === "spoke" ? "spoke" : opts.role);
    if (opts.role != null && c.lastReview === TODAY) { el("span", "kv-badge kv-badge-done", tags, `✓ ${c.score ?? ""}`.trim()); t.classList.add("is-done"); }
    else if (opts.why) el("span", "kv-badge kv-badge-" + opts.why, tags, opts.why);
    if (!tags.childElementCount) tags.remove();
    const ol = el("div", "kv-oneline", t);
    loadOneLine(c, ol).then(() => fitLines(ol));
    oneLineRO.observe(ol);
    el("div", "kv-courses kv-card-courses", t, (c.courseIgnored ? "course ignored · " : "") + c.courses.slice(0, 2).join(", ") + (c.courses.length > 2 ? ` +${c.courses.length - 2}` : ""));
    const foot = el("div", "kv-card-foot", t);
    const acts = el("div", "kv-actions", foot);
    iconBtn(acts, "Star / unstar", "★", () => setInterest(c, c.interest === "starred" ? "normal" : "starred", t), "kv-star");
    iconBtn(acts, "Less interesting / normal", "↓", () => setInterest(c, c.interest === "less" ? "normal" : "less", t), "kv-less");
    iconBtn(acts, "Ignore / restore", "⊘", () => setInterest(c, c.interest === "ignored" ? "normal" : "ignored", t), "kv-ignore");
    iconBtn(acts, "Copy /deep-dive for this card", "↗", () => launch(`/deep-dive ${c.title}`, "Deep-dive", `Deep-dive · ${c.title}`,
      [{ title: c.title, role: "hub" }, ...rel(c).filter((x) => !x.off).slice(0, 8).map((x) => ({ title: x.title, role: "linked", links_from: c.title }))]), "kv-launch");
    window.knut?.decorate(t, c.title, knutState(c), corner);
    return t;
  }
  // an arc of LED dots, two rings on the same angles (like the activity matrix), lit up to frac
  function ledArc(svg, W, frac) {
    const N = 26, rings = [49, 61], lit = Math.round(frac * N);
    for (let i = 0; i < N; i++) {
      const a = (135 + (270 * i) / (N - 1)) * Math.PI / 180, on = i < lit, edge = on && i === lit - 1;
      rings.forEach((r, k) => svgEl("circle", { cx: W / 2 + r * Math.cos(a), cy: W / 2 + r * Math.sin(a), r: on ? (k ? 3.3 : 2.9) : 1.5,
        class: "kv-gdot" + (on ? " is-on" : "") + (edge ? " is-edge" : ""), style: `--i:${i}` }, svg));
    }
    if (frac > 0 && lit === 0) svgEl("circle", { cx: W / 2 + 49 * Math.cos(135 * Math.PI / 180), cy: W / 2 + 49 * Math.sin(135 * Math.PI / 180), r: 2.4, class: "kv-gdot is-on is-edge", style: "--i:0" }, svg);
  }
  function gauge(parent, done, total, caption) {
    const W = 150, R = 56, SW = 13, C = 2 * Math.PI * R, L = 0.75 * C, frac = total ? done / total : 0;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${W - 14}`, class: "kv-gauge-svg", role: "img", "aria-label": `${done} of ${total} reviewed` }, parent);
    const common = { cx: W / 2, cy: W / 2, r: R, fill: "none", "stroke-width": SW, "stroke-linecap": "round", transform: `rotate(135 ${W / 2} ${W / 2})` };
    svgEl("circle", { ...common, class: "kv-gauge-track", "stroke-dasharray": `${L} ${C}` }, svg);
    if (done > 0) svgEl("circle", { ...common, class: "kv-gauge-fill", "stroke-dasharray": `${Math.max(L * frac, 0.5)} ${C}` }, svg);
    const tx = svgEl("text", { x: W / 2, y: W / 2 + 6, "text-anchor": "middle", class: "kv-gauge-text" }, svg);
    tx.textContent = `${done} / ${total}`;
    if (caption) { const c2 = svgEl("text", { x: W / 2, y: W / 2 + R * 0.97, "text-anchor": "middle", class: "kv-gauge-subtext kv-gauge-caption" }, svg); c2.textContent = caption; }
  }

  // current grade: arc filled to avg/15, average points in the middle, German grade below
  function scoreGauge(parent, avg) {
    const W = 150, R = 56, SW = 13, C = 2 * Math.PI * R, L = 0.75 * C, frac = avg == null ? 0 : avg / 15;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${W - 14}`, class: "kv-gauge-svg", role: "img", "aria-label": avg == null ? "no scored cards yet" : `average ${avg.toFixed(1)} of 15 points` }, parent);
    const common = { cx: W / 2, cy: W / 2, r: R, fill: "none", "stroke-width": SW, "stroke-linecap": "round", transform: `rotate(135 ${W / 2} ${W / 2})` };
    svgEl("circle", { ...common, class: "kv-gauge-track", "stroke-dasharray": `${L} ${C}` }, svg);
    if (avg) svgEl("circle", { ...common, class: "kv-gauge-fill kv-grade-fill", "stroke-dasharray": `${Math.max(L * frac, 0.5)} ${C}` }, svg);
    const tx = svgEl("text", { x: W / 2, y: W / 2 + 4, "text-anchor": "middle", class: "kv-gauge-text" }, svg);
    tx.textContent = avg == null ? "–" : avg.toFixed(1);
    const sub = svgEl("text", { x: W / 2, y: W / 2 + 24, "text-anchor": "middle", class: "kv-gauge-subtext" }, svg);
    sub.textContent = avg == null ? "no scores yet" : "/ 15";
  }

  // ================================================================ semester tab
  // ---- the current semester: courses, lectures and their states (This semester tab and the Review date line)
  const semDirOf = () => (CFG ? `Degrees/${CFG.degree}/${CFG.semesterFolder}` : null);
  function currentCourses() {
    const semDir = semDirOf(); if (!semDir || CFG.archived) return [];
    return dv.pages(`"${semDir}"`).where((p) => p.type === "course").array()
      .concat(dv.pages('"Degrees"').where((p) => p.type === "course" && p.current === true && !p.file.path.startsWith(semDir + "/")).array())
      .sort((a, b) => a.file.name.localeCompare(b.file.name));
  }
  // every semester folder in the vault: Degrees/<degree>/Semester … (newest first per degree)
  function semesterFolders() {
    const out = [], root_ = app.vault.getAbstractFileByPath("Degrees");
    for (const d of root_?.children || []) if (d.children) for (const sf of d.children) if (sf.children && /^Semester/i.test(sf.name))
      out.push({ path: sf.path, degree: d.name, sem: sf.name, no: +(sf.name.match(/\d+/) || [0])[0] });
    return out.sort((a, b) => a.degree.localeCompare(b.degree) || b.no - a.no);
  }
  const lecturesOf = (course) => dv.pages(`"${course.file.folder}"`).where((p) => p.type === "lecture").array()
    .sort((a, b) => (+b.lecture || 0) - (+a.lecture || 0));
  // processed: the lecture (or assignment) has been turned into cards by /process
  const isProcessed = (n) => n.processed === true || String(n.processed) === "true";
  // a lecture set aside (`ignored: true`): no digest nudge, no Process, and its cards stay out of exam prep
  const isSkipped = (n) => n.ignored === true || String(n.ignored) === "true";
  const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(TODAY)) / 864e5);
  // lecture state: draft → (partly) digested → digested → processed; read from the note itself
  // (summary parts in the frontmatter, and whether notes follow the last %% digest %% marker)
  const lectState = async (l) => {
    if (isProcessed(l)) return { st: "processed" };
    const parts = +l.digest_parts || 0;
    if (!parts) return { st: "draft", parts };
    const f = app.vault.getAbstractFileByPath(l.file.path);
    const t = f ? await app.vault.cachedRead(f) : "";
    const notes = (t.match(/^## Notes\n([\s\S]*?)(?=^## (?!#)|$(?![\s\S]))/m) || [, ""])[1];
    const after = notes.split(/^%% digest [^\n]*%%$/m).pop().replace(/\*\*Slides:\*\*.*$/m, "").trim();
    return { st: /[\p{L}\p{N}]/u.test(after.replace(/^[-*\s]+$/gm, "")) ? "partly" : "digested", parts };
  };
  // digest nudge: notes older than 48 h and still undigested (age counts from the last digest, else the lecture date)
  const NUDGE_DAYS = 2;
  const lectAge = (l) => { const d = iso(l.digested) || iso(l.date); return d ? -daysTo(d) : 0; };
  async function digestNudges() {
    const out = [];
    for (const c of currentCourses()) for (const l of lecturesOf(c)) {
      if (isProcessed(l) || isSkipped(l) || lectAge(l) < NUDGE_DAYS) continue;
      const s0 = await lectState(l);
      if (s0.st === "draft" || s0.st === "partly") out.push({ l, age: lectAge(l) });
    }
    return out.sort((a, b) => b.age - a.age);
  }

  function renderSemester() {
    if (!CFG) { semesterSetup(el("div", "kv-sem", root)); return; }
    // which semester is shown: the current one, or an old one picked in Options (same folder structure)
    const allSems = semesterFolders();
    let VIEW = store.get("sem-view", "");
    if (VIEW && !allSems.some((x) => x.path === VIEW)) { VIEW = ""; store.set("sem-view", ""); }
    const viewSem = VIEW ? allSems.find((x) => x.path === VIEW) : null;
    const archived = !viewSem && !!CFG.archived;
    const coursesIn = (dir) => dv.pages(`"${dir}"`).where((p) => p.type === "course").array();
    let current = viewSem ? coursesIn(viewSem.path) : currentCourses();
    const cardsOf = (course) => cards.filter((c) => c.courses.includes(course.file.name));

    const STATES = { draft: ["○", "draft"], partly: ["◔", "partly"], digested: ["◑", "digested"], processed: ["●", "processed"] };
    const fmtD = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
    const gradeOf = (list) => { const sc = list.filter((c) => c.interest !== "ignored" && c.count > 0 && c.score != null && c.score !== ""); return { avg: sc.length ? sc.reduce((a, c) => a + +c.score, 0) / sc.length : null, n: sc.length, of: list.length }; };
    // carousel order: by urgency (nearest exam first, then name) or by name
    const ORDER = store.get("sem-order", "urgency");
    const examOf = (c) => { const d = iso(c.exam_date); return d && d >= TODAY ? daysTo(d) : null; };
    // by exam date: the nearest exam on the left, the most distant on the right, then courses without a date, then
    // the finished ones (exam in the past, the most recent first)
    const pastOf = (c) => { const d = iso(c.exam_date); return d && d < TODAY ? -daysTo(d) : null; };
    const rankOf = (c) => examOf(c) != null ? examOf(c) : pastOf(c) == null ? 1e6 : 2e6 + pastOf(c);
    current = [...current].sort((x, y) => ORDER === "name" ? x.file.name.localeCompare(y.file.name)
      : (rankOf(x) - rankOf(y)) || x.file.name.localeCompare(y.file.name));

    // ---- the screen: the semester on top, the course carousel below, the course dots under it
    const stage = el("div", "kv-stage kv-sem-stage", root);
    const screen = el("div", "kv-screen kv-sem-screen", stage);
    const wrap = screen;
    // ---- the semester's numbers run past in a ticker under the header (to read only), like on the Review tab
    const nameOf = (x) => { const m = String(x || "").match(/^Semester\s+(\d+)\s*\(([^)]*)\)/i); return m ? { no: m[1], term: m[2] } : { no: "", term: String(x || "") }; };
    const nm = nameOf(viewSem ? viewSem.sem : (CFG.label || CFG.semesterFolder));
    const waiting = (x) => !x.off && (isDue(x) || x.count === 0);
    const semCards = [...new Map(current.flatMap(cardsOf).map((c) => [c.title, c])).values()];
    const wait_ = semCards.filter(waiting), nDue = wait_.filter(isDue).length, nNew = wait_.filter((d) => d.count === 0 && !isDue(d)).length;
    const exams = current.map((c) => ({ c, d: iso(c.exam_date) })).filter((x) => x.d && x.d >= TODAY).sort((a, b) => a.d.localeCompare(b.d));
    const span = !viewSem && !archived && CFG.start && CFG.end ? Math.min(100, Math.max(0, Math.round((100 * (Date.parse(TODAY) - Date.parse(CFG.start))) / (Date.parse(CFG.end) - Date.parse(CFG.start))))) : null;
    const g_ = gradeOf(semCards);
    const tickItems = (extra) => [
      [nm.term || "–", archived ? `semester ${nm.no} · archived` : viewSem ? `semester ${nm.no} · archive` : `semester ${nm.no}`],
      [String(current.length), current.length === 1 ? "course" : "courses"],
      ...extra,
      [String(nDue), "due"], [String(nNew), "new cards"],
      [g_.avg == null ? "–" : `${g_.avg.toFixed(1)}/15`, "average"],
      ...(exams.length ? [[`${daysTo(exams[0].d)} d`, `to the ${exams[0].c.file.name} exam`]] : []),
      ...(span != null ? [[`${span}%`, "of the semester"]] : []),
    ];
    const ticker = el("div", "kv-ticker kv-sem-ticker");
    head.after(ticker);
    const ttrack = el("div", "kv-ticker-track", ticker);
    const fillTicker = (list) => { ttrack.innerHTML = ""; for (const half of [0, 1]) { const run = el("div", "kv-ticker-run", ttrack); if (half) run.setAttribute("aria-hidden", "true"); for (const [v, l] of list) { const it = el("span", "kv-ticker-item", run); el("span", "kv-ticker-v", it, v); el("span", "kv-ticker-l", it, l); } } };
    fillTicker(tickItems([]));
    // ⋯ options: a button beside the tab switcher, on this tab only
    head.querySelector(".kv-head-opt")?.remove();
    const optB = el("button", "kv-sem-btn kv-sem-more kv-head-opt", head, "⋯");
    optB.setAttribute("aria-label", "Semester options");
    optB.addEventListener("click", (e) => { e.stopPropagation(); semOptions(head, optB, { allSems, viewSem, archived, current }); });
    // it floats just left of the tab switcher, so the switcher stays exactly where it is on the other tabs
    const placeOpt = () => {
      const tb = head.querySelector(".kv-tabs"); if (!tb || !optB.isConnected) return;
      const hr = head.getBoundingClientRect(), tr = tb.getBoundingClientRect();
      // wide: just left of the switcher; when the switcher sits on its own row at the left edge: just right of it
      if (tr.left - hr.left > optB.offsetWidth + 20) { optB.style.left = ""; optB.style.right = Math.round(hr.right - tr.left + 10) + "px"; }
      else { optB.style.right = ""; optB.style.left = Math.round(tr.right - hr.left + 10) + "px"; }
      optB.style.top = Math.round(tr.top - hr.top + (tr.height - optB.offsetHeight) / 2) + "px";
    };
    placeOpt(); requestAnimationFrame(placeOpt);
    if (window.ResizeObserver) new ResizeObserver(() => placeOpt()).observe(head);

    // ---- the carousel
    const car = el("div", "kv-sem-car", screen);
    const track = el("div", "kv-sem-track", car);
    const prev = el("button", "kv-sem-arrow is-prev", car), next = el("button", "kv-sem-arrow is-next", car); prev.innerHTML = ICON.prev; next.innerHTML = ICON.next;
    prev.setAttribute("aria-label", "Previous course"); next.setAttribute("aria-label", "Next course");
    const dots = el("div", "kv-sem-dots", car); // just under the card (positioned in the carousel)
    const dotsTail = () => {
      if (viewSem) { const bk = el("button", "kv-sem-dot-add kv-sem-dot-back", dots, "← current"); bk.addEventListener("click", () => { store.set("sem-view", ""); render(); }); }
      else if (!archived) { const ad = el("button", "kv-sem-dot-add is-plus", dots); ad.innerHTML = ICON.plus; ad.setAttribute("aria-label", "New course"); ad.addEventListener("click", (e) => { e.stopPropagation(); newCourse(dots); }); }
    };
    const slots = [];
    if (!current.length) {
      const sl = el("div", "kv-sem-slot is-active is-empty", track);
      emptySemester(sl, archived, viewSem);
    }
    const pending = [];
    current.forEach((course, i) => {
      const sl = el("div", "kv-sem-slot", track); slots.push(sl);
      const d = el("button", "kv-sem-dot", dots); d.setAttribute("aria-label", course.file.name);
      el("span", "kv-sem-dot-name", d, course.file.name);
      const ex = examOf(course);
      if (pastOf(course) != null) d.classList.add("is-past"); // finished: a plain dot; active: an empty ring; shown: lit
      d.addEventListener("click", () => go(i));
      pending.push(courseCard(sl, course));
    });
    dotsTail();
    let idx = 0;
    const centre = (i, smooth = true) => { const sl = slots[i]; if (!sl) return; track.scrollTo({ left: sl.offsetLeft - (track.clientWidth - sl.clientWidth) / 2, behavior: smooth ? "smooth" : "auto" }); };
    const mark = (i) => {
      idx = i;
      slots.forEach((sl, k) => sl.classList.toggle("is-active", k === i));
      [...dots.querySelectorAll(".kv-sem-dot")].forEach((d, k) => d.classList.toggle("is-on", k === i));
      prev.disabled = i <= 0; next.disabled = i >= slots.length - 1;
      if (current[i]) store.set("sem-pos", JSON.stringify({ day: TODAY, view: VIEW, name: current[i].file.name }));
    };
    const go = (i) => { i = Math.max(0, Math.min(slots.length - 1, i)); mark(i); centre(i); };
    prev.addEventListener("click", () => go(idx - 1)); next.addEventListener("click", () => go(idx + 1));
    // the snap point nearest the middle is the current course
    let st = 0;
    track.addEventListener("scroll", () => { clearTimeout(st); st = setTimeout(() => {
      const mid = track.scrollLeft + track.clientWidth / 2;
      let best = 0, bd = 1e9; slots.forEach((sl, k) => { const dd = Math.abs(sl.offsetLeft + sl.clientWidth / 2 - mid); if (dd < bd) { bd = dd; best = k; } });
      if (best !== idx) mark(best);
    }, 90); }, { passive: true });
    // a peeking card: a click brings it to the middle (its own buttons only work once it is there)
    slots.forEach((sl, k) => sl.addEventListener("click", (e) => { if (k !== idx) { e.preventDefault(); e.stopPropagation(); go(k); } }, true));
    // one swipe = one card: a trackpad swipe (or a vertical wheel outside the lecture list) moves exactly one course;
    // the rest of that gesture (momentum) is swallowed until the wheel has been quiet for a moment
    let acc = 0, busy = false, quiet = 0;
    track.addEventListener("wheel", (e) => {
      const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!horiz && e.target.closest(".kv-lrows")) return; // the lecture list scrolls itself
      e.preventDefault();
      clearTimeout(quiet); quiet = setTimeout(() => { busy = false; acc = 0; }, 180);
      if (busy) return;
      acc += horiz ? e.deltaX : e.deltaY;
      if (Math.abs(acc) < 30) return;
      busy = true; go(idx + (acc > 0 ? 1 : -1)); acc = 0;
    }, { passive: false });
    car.tabIndex = 0;
    car.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") go(idx + 1); if (e.key === "ArrowLeft") go(idx - 1); });

    Promise.all(pending).then((ns) => {
      const n = ns.reduce((a, b) => a + b.n, 0), oldest = ns.reduce((a, b) => Math.max(a, b.oldest), 0);
      const tot = ns.reduce((a, b) => a + b.total, 0), done = ns.reduce((a, b) => a + b.processed, 0);
      fillTicker(tickItems([[`${done}/${tot}`, "lectures processed"], [String(n), n === 1 ? "lecture to digest" : "lectures to digest"]]));
      const dl = dots.querySelectorAll(".kv-sem-dot"); ns.forEach((x, k) => { if (x.n) dl[k]?.classList.add("is-undigested"); });
      // where to start: the course you were on today, else the one that needs you most (nearest exam, then most to digest)
      let start = 0;
      try { const pos = JSON.parse(store.get("sem-pos", "null")); if (pos && pos.day === TODAY && pos.view === VIEW) { const k = current.findIndex((c) => c.file.name === pos.name); if (k >= 0) start = k; else throw 0; } else throw 0; }
      catch (e) {
        const score = (k) => (examOf(current[k]) != null ? 1e6 - examOf(current[k]) * 1000 : 0) + ns[k].n * 10 + ns[k].oldest;
        start = current.reduce((b, _, k) => (score(k) > score(b) ? k : b), 0);
      }
      mark(start); requestAnimationFrame(() => centre(start, false));
    });
    fitSemester(stage, screen, () => centre(idx, false));
    if (!viewSem && !archived) cardPacks(current, false);

    // ---- the semester's helpers
    async function digestNext() {
      let best = null;
      for (const c of currentCourses()) for (const l of lecturesOf(c)) {
        if (isProcessed(l) || isSkipped(l)) continue;
        const s0 = await lectState(l);
        if ((s0.st === "draft" || s0.st === "partly") && (!best || lectAge(l) > best.age)) best = { l, age: lectAge(l) };
      }
      if (!best) { toast("Nothing to digest — every lecture is summarised"); return; }
      copy(`/digest ${best.l.file.name}`, "Digest");
    }
    function emptySemester(sl, archived, viewSem) {
      const card = el("div", "kv-sem-empty", sl);
      const cv = el("canvas", "", card); cv.dataset.seed = "41"; cv.dataset.color = getComputedStyle(root).getPropertyValue("--kv-accent").trim() || "#7d84ff";
      requestAnimationFrame(() => { const r = card.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(r.width * dpr) || 1; cv.height = Math.round(r.height * dpr) || 1; swellFrame(cv, 5); SWELLS.add(cv); swellLoop(); });
      const box = el("div", "kv-sem-empty-box", card);
      if (archived) {
        el("div", "kv-sem-empty-big", box, "ZZZ");
        el("div", "kv-sem-empty-t", box, "Between semesters");
        el("div", "kv-sem-empty-s", box, "Everything is archived and still in your reviews. Enjoy the break.");
        const b = el("button", "kv-sem-btn is-main", box, "Start the next semester");
        b.addEventListener("click", () => { box.innerHTML = ""; semesterSetup(box); });
      } else {
        el("div", "kv-sem-empty-big", box, "0");
        el("div", "kv-sem-empty-t", box, viewSem ? "No courses in this semester" : "No courses yet");
        if (!viewSem) { const b = el("button", "kv-sem-btn is-main", box, "New course"); b.addEventListener("click", () => newCourse(box)); }
      }
    }
    // the ⋯ menu: old semesters, dates, order, export, re-file, end the semester
    function semOptions(host, anchor, ctx) {
      // only an earlier ⋯ menu goes: the add menu and the Explore filter are kv-sem-pops too and must stay
      document.querySelectorAll(".kv-opt-pop").forEach((x) => x.remove());
      const pop = el("div", "kv-sem-pop kv-opt-pop", host);
      const close = () => { pop.remove(); document.removeEventListener("click", outside, true); };
      const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
      setTimeout(() => document.addEventListener("click", outside, true), 0);
      const row = (label, sub) => { const r = el("div", "kv-sem-pop-row", pop); el("div", "kv-sem-pop-l", r, label); if (sub) el("div", "kv-sem-pop-s", r, sub); return r; };
      if (ctx.viewSem) { const bk = row("← Back to the current semester", ""); bk.classList.add("is-action"); bk.addEventListener("click", () => { close(); store.set("sem-view", ""); render(); }); }
      // old semesters: every Degrees/<degree>/Semester … folder (Knut's and the migrated ones share the structure)
      const r1 = row("Old semester", "open a past semester here");
      const sel = el("select", "dropdown kv-sem-pop-sel", r1);
      el("option", "", sel, ctx.viewSem ? ctx.viewSem.sem : "Pick a semester…").value = "";
      const byDeg = {};
      for (const x of ctx.allSems) { if (!ctx.viewSem && !CFG.archived && x.path === semDirOf()) continue; (byDeg[x.degree] = byDeg[x.degree] || []).push(x); }
      for (const [deg, list] of Object.entries(byDeg)) { const g = el("optgroup", "", sel); g.label = deg; for (const x of list) { const o = el("option", "", g, x.sem); o.value = x.path; } }
      sel.addEventListener("change", () => { if (!sel.value) return; store.set("sem-view", sel.value); close(); render(); });
      if (!ctx.viewSem && !ctx.archived) {
        const r2 = row("Semester dates", "for the progress stat");
        const dd = el("div", "kv-sem-pop-dates", r2);
        const a = el("input", "", dd); a.type = "date"; a.value = CFG.start || "";
        el("span", "", dd, "–");
        const b = el("input", "", dd); b.type = "date"; b.value = CFG.end || "";
        const save = async () => { CFG.start = a.value || null; CFG.end = b.value || null; await app.vault.adapter.write("_meta/dashboard/current.json", JSON.stringify(CFG, null, 2)); toast("Semester dates saved"); };
        a.addEventListener("change", save); b.addEventListener("change", save);
      }
      const r3 = row("Order", "how the courses line up");
      const seg = el("div", "kv-seg kv-seg-sm", r3);
      for (const [k, lab] of [["urgency", "By exam"], ["name", "By name"]]) { const bb = el("button", ORDER === k ? "is-on" : "", seg, lab); bb.addEventListener("click", () => { store.set("sem-order", k); close(); render(); }); }
      const act = (label, sub, fn, cls = "") => { const r = row(label, sub); r.classList.add("is-action"); if (cls) r.classList.add(cls); r.addEventListener("click", fn); return r; };
      if (!ctx.viewSem && !ctx.archived) act("Card packs", "open the packs of newly processed lectures", () => { close(); cardPacks(ctx.current, true); });
      act("Export summaries", "every lecture summary in one note", async () => { close(); await exportSummaries(ctx.current, ctx.viewSem); });
      if (!ctx.viewSem) act("Thesis mode", "plan, write and build your thesis on this tab instead", async () => {
        close(); CFG.thesis = Object.assign({ folder: `Degrees/${CFG.degree}/Thesis` }, CFG.thesis || {}, { on: true });
        await app.vault.adapter.write("_meta/dashboard/current.json", JSON.stringify(CFG, null, 2)); render();
      });
      if (!ctx.viewSem) act("Re-file slides", "move slide PDFs into Slides/<course>/", async () => {
        close(); let n = 0;
        for (const c of ctx.current) for (const l of lecturesOf(c)) n += (await tidySlides(c, l)).length;
        toast(n ? `${n} slide deck${n === 1 ? "" : "s"} checked and filed` : "No slide decks to file");
      });
      if (!ctx.viewSem && !ctx.archived) {
        const end = act("End this semester…", "archive it: courses leave the dashboard, nothing is deleted", () => {
          if (!end.classList.contains("is-armed")) { end.classList.add("is-armed"); end.querySelector(".kv-sem-pop-l").textContent = "Click again to archive the semester"; return; }
          close(); archiveSemester(ctx.current);
        }, "is-danger");
      }
      // keep the menu inside the pane
      requestAnimationFrame(() => { const r = pop.getBoundingClientRect(); if (r.right > window.innerWidth - 8) pop.style.right = "0"; });
    }
    async function archiveSemester(list) {
      for (const c of list) if (c.current === true) await setFrontmatterLine(c.file.path, "current", "false");
      CFG.archived = true; CFG.archived_at = TODAY;
      await app.vault.adapter.write("_meta/dashboard/current.json", JSON.stringify(CFG, null, 2));
      store.set("sem-view", "");
      toast(`${CFG.label || CFG.semesterFolder} archived — its courses, lectures and cards stay in the vault`);
      setTimeout(render, 400);
    }
    async function exportSummaries(list, viewSem) {
      const dir = viewSem ? viewSem.path : semDirOf(), label = viewSem ? viewSem.sem : (CFG.label || CFG.semesterFolder);
      const out = [`# ${label} · summaries`, "", `_All lecture summaries of the semester, collected ${TODAY}._`, ""];
      let n = 0;
      for (const c of [...list].sort((x, y) => x.file.name.localeCompare(y.file.name))) {
        out.push(`## ${c.file.name}`, "");
        for (const l of [...lecturesOf(c)].reverse()) {
          const f = app.vault.getAbstractFileByPath(l.file.path); if (!f) continue;
          const t = await app.vault.cachedRead(f);
          const m = t.match(/^## Summary\n([\s\S]*?)(?=^## (?!#)|(?![\s\S]))/m);
          const body = m ? m[1].replace(/%%[\s\S]*?%%/g, "").trim() : "";
          if (!body || body.startsWith("> [!todo]")) continue;
          out.push(`### [[${l.file.name}|L${String(l.lecture || "?").padStart(2, "0")} ${l.file.name.replace(/^.* L\d+ - /, "")}]]`, "", body.replace(/^(#{3,5}) /gm, (h) => "#".repeat(Math.min(6, h.trim().length + 1)) + " "), "");
          n++;
        }
      }
      const path = `${dir}/${label} summaries.md`;
      await app.vault.adapter.write(path, out.join("\n"));
      toast(n ? `${n} summaries collected in "${label} summaries"` : "No lecture of this semester has a summary yet");
      setTimeout(() => app.workspace.openLinkText(path, "", true), 300);
    }
    // ---- card packs: every processed lecture brings its new cards as a sealed pack; on the first visit of this tab
    // the packs pop up (Balatro-style): the pack wobbles, tears open, the cards fly out face down and turn over.
    // Which packs were opened lives in _meta/dashboard/packs.json (seeded on the first run, so old lectures don't flood in).
    // a card pack in the house print: a Bayer-dithered foil with a halftone swell on it, ASCII crimps, the lecture's seal framed in ASCII
    function packTone() {
      const probe = document.body.appendChild(document.createElement("span")); probe.style.color = getComputedStyle(root).getPropertyValue("--kv-accent") || "var(--interactive-accent)";
      const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [140, 110, 230]; probe.remove();
      const A = m.slice(0, 3).map(Number), mix = (t, f) => `rgb(${A.map((v, i) => Math.round(v + (t[i] - v) * f)).join(",")})`;
      return { A, deep: mix([0, 0, 0], 0.72), dark: mix([0, 0, 0], 0.45), base: mix(A, 0), light: mix([255, 255, 255], 0.4) };
    }
    function packDither(tone) {
      // an ordered 4×4 dither: bright at the top left, falling to the ink at the bottom right
      const BY = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], W = 60, H = 80;
      const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const v = 1 - (x / W * 0.45 + y / H * 0.75) + 0.08 * Math.sin(x * 0.21 + y * 0.13);
        const t = (BY[y % 4][x % 4] + 0.5) / 16;
        g.fillStyle = v > t + 0.35 ? tone.light : v > t ? tone.base : v > t - 0.35 ? tone.dark : tone.deep;
        g.fillRect(x, y, 1, 1);
      }
      return c;
    }
    async function cardPacks(courses, force) {
      const PF = "_meta/dashboard/packs.json";
      let st = null; try { st = JSON.parse(await app.vault.adapter.read(PF)); } catch (e) {}
      const lects = courses.flatMap((c) => lecturesOf(c).map((l) => ({ l, c })))
        .filter(({ l }) => isProcessed(l) && (l.topics || []).map(linkName).some((n) => byTitle[n]));
      if (!st) { // first run: everything already processed counts as opened, except the newest lecture, so there is one pack to try
        const newest = lects.slice().sort((a, b) => String(iso(b.l.date)).localeCompare(String(iso(a.l.date))))[0];
        st = { opened: lects.filter((x) => x !== newest).map(({ l }) => l.file.path), seeded: TODAY }; try { await app.vault.adapter.write(PF, JSON.stringify(st, null, 1)); } catch (e) {} }
      const pending = lects.filter(({ l }) => !st.opened.includes(l.file.path)).sort((a, b) => String(iso(a.l.date)).localeCompare(String(iso(b.l.date))));
      if (!pending.length) { if (force) toast("No new card packs — process a lecture to get one"); return; }
      if (!force && window.__kvPacksShown) return;
      window.__kvPacksShown = true;
      document.querySelectorAll(".kv-pack-overlay").forEach((x) => x.remove());
      const ov = document.body.appendChild(document.createElement("div")); ov.className = "kv-pack-overlay";
      { const cs = getComputedStyle(root); for (const v of ["--kv-accent", "--kv-accent-soft", "--kv-pill-h", "--kv-gap"]) { const x = cs.getPropertyValue(v); if (x) ov.style.setProperty(v, x.trim()); } } // the overlay lives outside the dashboard: carry its theme over
      const still = document.body.classList.contains("knut-motion-still");
      const save = async (path) => { if (!st.opened.includes(path)) st.opened.push(path); try { await app.vault.adapter.write(PF, JSON.stringify(st, null, 1)); } catch (e) {} };
      const close = () => { ov.classList.add("is-out"); setTimeout(() => ov.remove(), 260); document.removeEventListener("keydown", onKey); };
      const onKey = (e) => { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", onKey);
      let k = 0;
      const show = () => {
        ov.innerHTML = "";
        const { l, c } = pending[k];
        const titles = [...new Set((l.topics || []).map(linkName).filter((n) => byTitle[n]))];
        const top = el("div", "kv-pack-top", ov);
        el("span", "kv-pack-count", top, pending.length > 1 ? `pack ${k + 1} of ${pending.length}` : "new card pack");
        const later = el("button", "kv-sem-btn", top, "Later"); later.addEventListener("click", close);
        const stage = el("div", "kv-pack-stage", ov);
        // the pack: a Bayer-dithered foil with a slow halftone swell, dotted crimped ends, KNUT over the lecture's seal as a stamp
        const tone = packTone();
        const pack = el("div", "kv-pack", stage);
        pack.style.setProperty("--pk-deep", tone.deep); pack.style.setProperty("--pk-dark", tone.dark); pack.style.setProperty("--pk-light", tone.light);
        const strip = el("div", "kv-pack-crimp is-top kv-pack-strip", pack);
        const body = el("div", "kv-pack-body", pack);
        const dith = body.appendChild(packDither(tone)); dith.className = "kv-pack-dither";
        const sw = el("canvas", "kv-pack-swell", body); sw.width = 240; sw.height = 310; sw.dataset.seed = String(k * 7 + 3); sw.dataset.color = tone.light; SWELLS.add(sw); swellFrame(sw, 0); swellLoop();
        el("div", "kv-pack-shine", body);
        el("div", "kv-pack-frame", body);
        el("div", "kv-pack-title", body, "KNUT");
        el("div", "kv-pack-sub", body, "lecture pack");
        const stamp = el("div", "kv-pack-stamp", body);
        const sealEl = el("i", "kv-pack-seal", stamp); sealEl.style.setProperty("--seal", `url(${window.knut?.seal?.(l.file.name) || ""})`);
        const cnt = el("div", "kv-pack-cnt", body);
        el("div", "kv-pack-n", cnt, String(titles.length).padStart(2, "0"));
        el("div", "kv-pack-nl", cnt, titles.length === 1 ? "new card" : "new cards");
        el("div", "kv-pack-crimp is-bot", pack);
        // the description box under it
        const info = el("div", "kv-pack-info", stage);
        el("div", "kv-pack-info-h", info, c.file.name);
        el("div", "kv-pack-info-t", info, `L${String(l.lecture || "?").padStart(2, "0")} · ${l.file.name.replace(/^.* L\d+ - /, "")}`);
        const hint = el("div", "kv-pack-hint", stage, "click to open");
        window.knut?.tilt?.(pack);
        // the cards, a page at a time: only as many as fit the window
        const fitCount = () => {
          const W = Math.min(1100, window.innerWidth * 0.92) - 36, H = window.innerHeight * 0.72 - 36;
          const cw = Math.max(130, Math.min(178, (W - 16) / 2)), ch = cw * 88 / 63, g = 16;
          const cols = Math.max(1, Math.floor((W + g) / (cw + g))), rows = Math.max(1, Math.floor((H + g) / (ch + g)));
          return { n: cols * rows, cw };
        };
        let from = 0;
        const page = () => {
          stage.querySelector(".kv-pack-fan")?.remove(); ov.querySelector(".kv-pack-foot")?.remove();
          const { n, cw } = fitCount(), part = titles.slice(from, from + n);
          const fan = el("div", "kv-pack-fan", stage); fan.style.setProperty("--pcw", cw + "px");
          part.forEach((t, i) => {
            const cardEl = el("div", "kv-pack-card", fan);
            const inner = el("div", "kv-pack-inner", cardEl);
            el("div", "kv-pack-back knut-card-back", inner);
            const front = el("div", "kv-grid kv-pack-front", inner);
            tile(front, byTitle[t]);
            setTimeout(() => cardEl.classList.add("is-in"), still ? 0 : 40 + i * 70);
            setTimeout(() => cardEl.classList.add("is-flipped"), still ? 0 : 520 + part.length * 70 + i * 140);
          });
          const foot = el("div", "kv-pack-foot", ov);
          const left = titles.length - (from + part.length);
          if (left > 0) {
            const more = el("button", "kv-sem-btn", foot, `More cards (${left})`);
            more.addEventListener("click", () => { from += part.length; page(); });
          }
          const nextB = el("button", "kv-sem-btn is-main", foot, k < pending.length - 1 ? `Next pack (${pending.length - k - 1} left)` : "Done");
          nextB.addEventListener("click", () => { if (k < pending.length - 1) { k++; show(); } else close(); });
        };
        const open = () => {
          if (pack.classList.contains("is-open")) return;
          pack.classList.add("is-open"); hint.remove(); info.classList.add("is-out");
          save(l.file.path);
          // a burst of square pixels when the strip comes off
          if (!still) setTimeout(() => {
            const r = pack.getBoundingClientRect(), sr = stage.getBoundingClientRect();
            for (let i = 0; i < 26; i++) {
              const px = el("i", "kv-pack-px", stage, "*+.#:░▒"[i % 7]);
              const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 160;
              px.style.left = (r.left - sr.left + r.width / 2) + "px"; px.style.top = (r.top - sr.top + r.height * 0.42) + "px";
              px.style.setProperty("--dx", Math.cos(a) * d + "px"); px.style.setProperty("--dy", Math.sin(a) * d - 40 + "px");
              px.style.setProperty("--s", (14 + Math.floor(Math.random() * 3) * 6) + "px");
              if (i % 3 === 0) px.classList.add("is-w");
              setTimeout(() => px.remove(), 900);
            }
          }, 330);
          setTimeout(() => { pack.remove(); info.remove(); page(); }, still ? 0 : 720);
        };
        pack.addEventListener("click", open);
        stage.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
      };
      show();
      requestAnimationFrame(() => ov.classList.add("is-in"));
    }
    // the fixed screen: the pane's height, the carousel's card width from the pane's width (peeks when there is room)
    function fitSemester(stage, screen, after) {
      const sc = noteScroller();
      root.classList.add("kv-fixed"); if (sc) sc.scrollTop = 0;
      const fit = () => {
        if (!screen.isConnected) return;
        const rb = root.getBoundingClientRect(), sb = sc.getBoundingClientRect();
        root.style.height = Math.max(320, sb.bottom - rb.top - 10) + "px";
        const W = stage.clientWidth, H = stage.clientHeight;
        // two keyframes, blended by the pane width: half screen (W <= 700) the card is 100 % wide and 20 % lower;
        // full screen (W >= 1500) 70 % wide (at most 1180 px) and full height. Neighbours always peek in at the sides.
        const t = Math.min(1, Math.max(0, (W - 700) / 800));
        const peek = W >= 1100;
        const px = Math.round(W * 0.03 * t);
        const cw = Math.round(W * (1 - t) + Math.min(W * 0.7, 1180) * t); // half screen: the full pane width
        screen.style.setProperty("--ch", (80 + 20 * t).toFixed(1) + "%");
        // the deck + mock exam band scales with the same blend: smaller at half screen, a third of the card at full screen
        screen.style.setProperty("--band", (34 + 10 * t).toFixed(1) + "%"); screen.style.setProperty("--band-min", Math.round(160 + 60 * t) + "px");
        // the deck and the mock exam: half the card at half screen, 40 % at full screen
        screen.style.setProperty("--deck-share", (50 - 10 * t).toFixed(2));
        Object.assign(screen.style, { position: "absolute", left: "0", top: "0", width: W + "px", height: H + "px", transform: "none" });
        screen.style.setProperty("--cw", cw + "px"); screen.style.setProperty("--px", px + "px");
        screen.classList.toggle("is-peek", peek);
        // the neighbours fade out at the sides whenever they peek in, also below 1100 px (two-thirds width), where
        // the arrows still show
        screen.classList.toggle("is-fade", (W - cw) / 2 > 12);
        after && after();
      };
      window.__kvFitRO?.disconnect();
      window.__kvFitRO = new ResizeObserver(() => requestAnimationFrame(fit));
      window.__kvFitRO.observe(sc); window.__kvFitRO.observe(stage);
      fit(); setTimeout(fit, 120);
    }

    // ---- one card per course
    async function courseCard(parent, course) {
      const name = course.file.name, lects = lecturesOf(course), ownAll = cardsOf(course);
      // set-aside lectures: their own cards (not also taught in a kept lecture) leave exam prep, plan and forecast
      const keptL = lects.filter((l) => !isSkipped(l)), skippedL = lects.filter(isSkipped);
      // a card belongs to the lectures that list it (topics) or that it names (introduced_in / also_in); it leaves exam
      // prep, readiness and the plan when all of its lectures in this course are set aside
      const lectNames = new Set(lects.map((l) => l.file.name)), skipNames = new Set(skippedL.map((l) => l.file.name));
      const ties = new Map();
      for (const l of lects) for (const n of (l.topics || []).map(linkName)) { if (!ties.has(n)) ties.set(n, new Set()); ties.get(n).add(l.file.name); }
      const tiesOf = (c) => { const s = new Set(ties.get(c.title) || []); for (const n of c.lects || []) if (lectNames.has(n)) s.add(n); return [...s]; };
      // the exam set: cards tied to a kept lecture. Cards tied to no lecture (from an assignment, or another course's
      // card that also lists this course) stay out of readiness and the plan, unless no lecture lists any card yet.
      const anyTies = ownAll.some((c) => tiesOf(c).length);
      const own = anyTies ? ownAll.filter((c) => tiesOf(c).some((n) => !skipNames.has(n))) : ownAll;
      // a course is a deck: stacked edges behind it, thicker with more cards, the count printed on the edge
      const nLive = own.filter((c) => !c.off).length, depth = nLive ? (nLive < 20 ? 1 : nLive < 60 ? 2 : nLive < 150 ? 3 : 4) : 0;
      const t = el("section", "kv-tile kv-ccard kv-deck kv-deck-" + depth, parent);
      if (depth) { const de = el("div", "kv-deck-edge", t, `${nLive} card${nLive === 1 ? "" : "s"}`); de.setAttribute("aria-hidden", "true"); }
      const top = el("div", "kv-ccard-top", t);
      noteLink(top, name, course.file.path, "kv-ccard-name");
      // exam chip: click to set or change the date
      // exam chip: click to set or change the date and time; counts down to the minute
      const date = iso(course.exam_date), days = date ? daysTo(date) : null;
      const etime = /^\d{1,2}:\d{2}$/.test(String(course.exam_time || "").trim()) ? String(course.exam_time).trim().padStart(5, "0") : "";
      // top right: the days until the exam, big; a click sets or changes the date and time
      const ex = el("label", "kv-cc-days" + (date && days >= 0 ? " is-set" : ""), top);
      const exL = el("span", "kv-cc-days-l", ex), exV = el("span", "kv-cc-days-v", ex); // label on top, the number under it
      ex.setAttribute("aria-label", date ? `Exam ${fmtD(date)}${etime ? " " + etime : ""} · click to change` : "Set the exam date");
      const at = date ? new Date(`${date}T${etime || "00:00"}`) : null;
      // an assignment due before the exam (or with no exam ahead) takes over the countdown
      const asgs = assignmentsOf(course);
      const asgNext = asgs.filter((a) => a.status !== "submitted" && a.deadline && a.deadline >= TODAY).sort((a, b) => a.deadline.localeCompare(b.deadline))[0] || null;
      const asgLead = asgNext && (!date || days < 0 || asgNext.deadline < date) ? asgNext : null;
      if (asgLead) { ex.classList.add("is-set", "is-asg"); ex.setAttribute("aria-label", `${asgLead.title} due ${fmtD(asgLead.deadline)} ${asgLead.time} · click to open the assignment`); }
      // one number with its unit, the largest class it has reached: min under an hour, h under a day, d up to 31 days,
      // then m (months) and y (years); the label just says till / since
      const span = (ms, calDays) => {
        const a = Math.abs(ms), cd = Math.abs(calDays);
        if (a < 36e5 && cd === 0) return Math.max(1, Math.floor(a / 6e4)) + "min";
        if (a < 864e5 && cd <= 1) return Math.floor(a / 36e5) + "h";
        if (cd <= 31) return cd + "d";
        if (cd < 365) return Math.floor(cd / 30.44) + "m";
        return Math.max(1, Math.floor(cd / 365.25)) + "y";
      };
      const tick = () => {
        if (asgLead) {
          const ms = new Date(`${asgLead.deadline}T${asgLead.time}`) - Date.now();
          if (ms <= 0) { exV.textContent = "0h"; exL.textContent = `${asgLead.title} due`; return; }
          exV.textContent = span(ms, daysTo(asgLead.deadline)); exL.textContent = `till ${asgLead.title}`; return;
        }
        if (!date) { exV.textContent = "–"; exL.textContent = "set exam date"; return; }
        const ms = at - Date.now();
        if (days < 0) { exV.textContent = "−" + span(ms, days); exL.textContent = "since exam"; ex.classList.add("is-past"); ex.title = `Exam ${fmtD(date)}${etime ? " " + etime : ""} · click to change the date`; return; }
        if (ms <= 0) { exV.textContent = "0h"; exL.textContent = "exam today"; return; }
        exV.textContent = span(etime || days > 0 ? ms : 0, days); exL.textContent = "till exam";
      };
      tick();
      if (date && etime && at > Date.now()) { const iv = setInterval(() => { if (!ex.isConnected) clearInterval(iv); else tick(); }, 20000); }
      const di = el("input", "kv-chip-date", ex); di.type = "datetime-local"; di.value = date ? `${date}T${etime || "09:00"}` : "";
      di.addEventListener("change", async () => {
        const [d, t] = (di.value || "").split("T");
        await setFrontmatterLine(course.file.path, "exam_date", d || "");
        await setFrontmatterLine(course.file.path, "exam_time", t ? `"${t}"` : "");
        toast(d ? `Exam set: ${d} ${t || ""}` : "Exam date removed"); setTimeout(render, 600);
      });
      ex.addEventListener("click", (e) => {
        e.preventDefault(); if (asgLead) { openNote(asgLead.path, e); return; }
        pickDate(ex, { date, time: etime, withTime: true, clear: !!date, title: "Exam date and time" }, async (d, tm) => {
          await setFrontmatterLine(course.file.path, "exam_date", d || "");
          await setFrontmatterLine(course.file.path, "exam_time", tm ? `"${tm}"` : "");
          toast(d ? `Exam set: ${d} ${tm || ""}` : "Exam date removed"); setTimeout(render, 600);
        });
      });
      if (asgLead) { const iv2 = setInterval(() => { if (!ex.isConnected) clearInterval(iv2); else tick(); }, 30000); }
      const g = gradeOf(own);
      const nb = el("button", "kv-chip kv-chip-btn", top, "+ Add");

      // one "+ Add" button: a menu centred on the card (as wide as the old add row at half screen) with a switch
      // between lecture, file and assignment. The button turns accent while it is open; a click outside or Esc closes it.
      top.classList.add("kv-add-host");
      const pop = el("div", "kv-sem-pop kv-add-pop", top); pop.style.display = "none";
      const closePop = () => { nb.classList.remove("is-on"); pop.style.display = "none"; document.removeEventListener("click", outsidePop, true); document.removeEventListener("keydown", escPop, true); };
      const outsidePop = (e) => { if (!pop.contains(e.target) && !nb.contains(e.target) && !e.target.closest?.(".kv-dp")) closePop(); };
      const escPop = (e) => { if (e.key === "Escape") closePop(); };
      const phead = el("div", "kv-add-pop-head", pop);
      const pseg = el("div", "kv-seg kv-seg-sm", phead);
      const pcancel = el("button", "kv-sem-btn", phead, "Cancel"); pcancel.addEventListener("click", closePop);
      const panes = {};
      let addKind = store.get("add-kind", "lecture");
      const showKind = (k) => {
        addKind = k; store.set("add-kind", k);
        pseg.querySelectorAll("button").forEach((b) => b.classList.toggle("is-on", b.dataset.k === k));
        for (const [kk, pane] of Object.entries(panes)) pane.style.display = kk === k ? "" : "none";
        panes[k]?.querySelector("input:not([type=datetime-local])")?.focus();
      };
      for (const [k, lab] of [["lecture", "Lecture"], ["file", "File"], ["assignment", "Assignment"]]) {
        const b = el("button", "", pseg, lab); b.dataset.k = k; b.addEventListener("click", () => showKind(k));
        panes[k] = el("div", "kv-add-pane", pop);
      }
      nb.addEventListener("click", (e) => {
        e.stopPropagation();
        if (pop.style.display !== "none") { closePop(); return; }
        nb.classList.add("is-on"); pop.style.display = ""; showKind(addKind);
        setTimeout(() => { document.addEventListener("click", outsidePop, true); document.addEventListener("keydown", escPop, true); }, 0);
      });
      // lecture: its title
      const ti = el("input", "kv-search", panes.lecture); ti.placeholder = `Title of lecture ${String(nextNo(lects)).padStart(2, "0")}`;
      el("button", "kv-sem-btn is-main", panes.lecture, "Create").addEventListener("click", () => newLecture(course, lects, ti.value.trim()));
      ti.addEventListener("keydown", (e) => { if (e.key === "Enter") newLecture(course, lects, ti.value.trim()); });
      // file: an old exam or a resource (any file), filed under Slides/<course>/ and listed on the course note
      // (exam_files / resources); old exams set the style of the mock exam
      const fseg = el("div", "kv-seg kv-seg-sm", panes.file);
      let ftag = "exam";
      for (const [k, lab] of [["exam", "Old exam"], ["resource", "Resource"]]) {
        const bb = el("button", k === ftag ? "is-on" : "", fseg, lab);
        bb.addEventListener("click", () => { ftag = k; fseg.querySelectorAll("button").forEach((x) => x.classList.toggle("is-on", x === bb)); });
      }
      const drop = el("div", "kv-file-drop", panes.file, "Drop files here");
      drop.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((x) => x.kind === "file")) { e.preventDefault(); drop.classList.add("is-over"); } });
      drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
      drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) { closePop(); addCourseFiles(course, ftag, fs); } });
      el("button", "kv-sem-btn is-main", panes.file, "Choose file…").addEventListener("click", () => { closePop(); addCourseFiles(course, ftag); });
      // assignment: a note in the vault (the drafting space) pointing at the real folder outside the vault; the folder
      // is linked in the note itself, the first time you open it
      const ati = el("input", "kv-search", panes.assignment); ati.placeholder = "Assignment title";
      let adate = "", atime = "23:59";
      const adl = el("button", "kv-sem-btn kv-asg-dl", panes.assignment, "Deadline");
      const showDl = () => { adl.textContent = adate ? `${new Date(adate + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${atime}` : "Deadline"; adl.classList.toggle("is-set", !!adate); };
      // a finished one (handed in already, e.g. added afterwards): "Done" — switched on by itself for a past deadline
      let adone = false;
      const adoneB = el("button", "kv-sem-btn kv-asg-done", panes.assignment, "Done");
      adoneB.setAttribute("aria-label", "Already handed in: added as submitted, no countdown");
      const showDone = () => adoneB.classList.toggle("is-on", adone);
      adoneB.addEventListener("click", () => { adone = !adone; showDone(); });
      adl.addEventListener("click", (e) => { e.stopPropagation(); pickDate(adl, { date: adate, time: atime, withTime: true, title: "Deadline" }, (d, tm) => { adate = d; atime = tm || "23:59"; showDl(); if (adate && adate < TODAY) { adone = true; showDone(); } }); });
      const amake = () => newAssignment(course, ati.value.trim(), adate ? `${adate}T${atime}` : "", "", adone);
      el("button", "kv-sem-btn is-main", panes.assignment, "Create").addEventListener("click", amake);
      ati.addEventListener("keydown", (e) => { if (e.key === "Enter") amake(); });

      // the top band: on the left the deck (three face-down cards) and the mock exam (a sheet of paper), each with its
      // start button; on the right the progress bar, its key and the exam plan
      // the card row: deck · mock exam · the next days · days to the exam (grade under it); the progress bars sit
      // under the plan and the days, to the right of the cards
      // the card row: the deck and the mock exam on the left; on the right one column from the cards' top to their
      // bottom: the days to the exam (and the grade), the countdown to the exam as a row of day dots, the progress bars
      const band = el("div", "kv-cc-band", t);
      const deck = el("div", "kv-cc-deck", band);
      const right = el("div", "kv-cc-right", band);
      const rhead = el("div", "kv-cc-rhead", right);
      rhead.appendChild(ex);
      const gr = el("div", "kv-cc-grade", rhead);
      el("span", "kv-cc-grade-v", gr, g.avg == null ? "–" : g.avg.toFixed(1)); el("span", "kv-cc-grade-l", gr, g.avg == null ? "no score yet" : "/ 15 average");
      // the real exam grade, once the exam is behind you: on its own scale (out of 15, 20 or 30)
      const SCALES = [15, 20, 30], PASS = { 15: 5, 20: 10, 30: 18 };
      const eScale = SCALES.includes(+course.exam_scale) ? +course.exam_scale : 20;
      const eGrade = course.exam_grade === "" || course.exam_grade == null || isNaN(+course.exam_grade) ? null : +course.exam_grade;
      // the grade itself lives on the coin (tails) — no pill under the average
      gr.setAttribute("aria-label", g.avg == null ? "No cards of this course scored yet" : `${g.avg.toFixed(1)} / 15 average over ${g.n} of ${g.of} cards`);
      // the exam-day forecast: how much of the course would still be there on exam day if nothing more were reviewed.
      // Set-aside lectures' cards are not counted; per card see forecastOf.
      const fc = forecastOf(own, keptL, date); let fcEl = null;
      if (fc) {
        const fx = el("div", "kv-cc-grade kv-cc-fc"); // placed beside the countdown, under the score (below)
        fcEl = fx;
        el("span", "kv-cc-grade-v", fx, `${fc.pct}%`);
        el("span", "kv-cc-grade-l", fx, fc.never.length ? `${fc.never.length} never reviewed` : fc.weak.length ? `weakest ${fc.weak.map((w) => w.no).join(", ")}` : "all reviewed");
        fx.setAttribute("aria-label", `About ${fc.pct} % of this course's ${fc.total} exam cards would still be remembered on exam day if you stopped reviewing now` + (fc.weak.length ? `. Weakest: ${fc.weak.map((w) => `${w.no} ${w.pct} %`).join(", ")}` : "") + (fc.never.length ? `.\nNever reviewed (count as 0): ${fc.never.join(", ")}` : ""));
        fx.title = fx.getAttribute("aria-label");
      }
      const trackRow = el("div", "kv-cc-trackrow", right);
      const planBox = el("div", "kv-cc-track", trackRow);
      // the readiness stat sits in the head row, centred between the countdown and the average
      if (!(date && days < 0)) {
        if (!fcEl) { // no score yet: a dash, like the average
          fcEl = el("div", "kv-cc-grade kv-cc-fc"); el("span", "kv-cc-grade-v", fcEl, "–"); el("span", "kv-cc-grade-l", fcEl, "");
          fcEl.title = !date ? "Set the exam date to see how ready you are" : "No cards to forecast yet"; }
        fcEl.lastChild.textContent = "exam ready"; rhead.insertBefore(fcEl, gr);
      }
      const bandR = el("div", "kv-cc-bandr", right);
      // progress bar (monochrome accent) + key
      const bar = el("div", "kv-cbar", bandR), key = el("div", "kv-cbar-key", bandR);
      // lecture rows: fixed columns — number · state · title · date · info · action · tools
      const list = el("div", "kv-lrows", t);
      if (!lects.length) el("div", "kv-hint", list, "No lectures yet.");
      const states = await Promise.all(lects.map((l) => lectState(l)));
      const counts = { processed: 0, digested: 0, partly: 0, draft: 0 };
      // quiet course (no exam date): processed rows fold into one line
      const quiet = false; // the list scrolls inside the card now; nothing is folded away
      const folded = quiet ? lects.filter((l, i) => states[i].st === "processed") : [];
      let foldBox = null;
      lects.forEach((l, i) => {
        if (!isSkipped(l)) counts[states[i].st]++;
        if (quiet && states[i].st === "processed") return;
        lectureRow(list, course, l, states[i]);
      });
      if (folded.length) {
        const fr = el("div", "kv-lrow kv-lrow-fold", list);
        el("span", "kv-lrow-no", fr, ""); const sym = el("span", "kv-lrow-st", fr); el("span", "kv-cbar-sw is-processed", sym);
        const lab = el("span", "kv-lrow-title kv-lrow-fold-l", fr, `${folded.length} processed · show`);
        foldBox = el("div", "kv-lrows-folded", list); foldBox.style.display = "none";
        lects.forEach((l, i) => { if (states[i].st === "processed") lectureRow(foldBox, course, l, states[i]); });
        fr.addEventListener("click", () => { const open = foldBox.style.display === "none"; foldBox.style.display = open ? "" : "none"; lab.textContent = `${folded.length} processed · ${open ? "hide" : "show"}`; });
      }
      // the course's assignments, under the lectures
      if (asgs.length) {
        el("div", "kv-lrows-sep", list, "Assignments");
        asgs.forEach((a, i) => assignmentRow(list, a, i));
      }
      // the course's files: old exams and resources, under the lectures
      const cfiles = courseFiles(course);
      if (cfiles.length) {
        el("div", "kv-lrows-sep", list, "Old exams & resources");
        for (const x of cfiles) fileRow(list, course, x);
      }
      const nudgeAges = lects.filter((l, i) => !isSkipped(l) && (states[i].st === "draft" || states[i].st === "partly")).map(lectAge);
      for (const k of ["processed", "digested", "partly", "draft"]) {
        if (!counts[k]) continue;
        el("span", "kv-cbar-seg is-" + k, bar).style.flexGrow = counts[k];
        const kk = el("span", "kv-cbar-k", key); el("span", "kv-cbar-sw is-" + k, kk); kk.appendChild(document.createTextNode(`${counts[k]} ${STATES[k][1]}`));
      }
      if (skippedL.length) { const kk = el("span", "kv-cbar-k is-ignored", key); el("span", "kv-cbar-sw is-ignored", kk); kk.appendChild(document.createTextNode(`${skippedL.length} set aside`)); }
      // coverage: the share of the course's cards that hold (last score 8 / 15 or better) — the honest readiness number
      const live = own.filter((c) => !c.off), solid = live.filter((c) => c.count > 0 && +c.score >= 8);
      const covPct = live.length ? Math.round((100 * solid.length) / live.length) : 0;
      const cov = el("div", "kv-cov", t); bar.after(cov);
      el("div", "kv-cov-fill", cov).style.width = covPct + "%";
      const ck = el("span", "kv-cbar-k kv-cov-k", key, `coverage ${covPct} %`);
      ck.setAttribute("aria-label", `${solid.length} of ${live.length} cards at 8 / 15 or better`);

      // exam prep
      const weak = own.filter((c) => !c.off && (c.count === 0 || +c.score < 7));
      const plan = examPlan(own, date, days, planOpts(course));
      const target = Math.min(25, Math.max(5, plan.perDay));
      // the countdown: one dot per day until the exam — lit study days (brighter with more cards), the mock day as a
      // ring, the two free days dim, then the exam; under it one quiet line for today
      if (plan.on) {
        // the countdown as an LED runway, drawn like the activity matrix: one column per day, one LED per card
        // (planned: an empty ring; done: lit; the whole day done: a stronger glow; extra cards: white), the mock as an
        // orange pill, under each day one LED for its lectures (new lecture: ring; processed or digested: lit; both: white),
        // then the exam as an orange post. Days before today show what was planned (logged per device) against what was done.
        tlRunway(planBox, { course, own, keptL, plan, date });
      } else if (date && days < 0) examStamp(planBox, course, own, keptL, -days, eGrade, eScale, PASS[eScale]);
      else el("div", "kv-cc-track-l", planBox, !date ? "no exam date yet" : `the plan starts ${days - plan.opts.window} day${days - plan.opts.window === 1 ? "" : "s"} from now`);
      if (!(date && days < 0)) { // after the exam there is no plan left to set (the coin has its own right-click)
        planBox.title = "Right-click: plan settings and goals";
        planBox.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); planSettings(planBox, course, plan, render); });
      }
      const todays = own.filter((c) => !c.off).map((c) => ({ c, p: (isDue(c) ? 3 : 0) + (c.count === 0 ? 2 : 0) + (+c.score < 7 ? 1 : 0) }))
        .filter((x) => x.p > 0).sort((a, b) => b.p - a.p).slice(0, target).map((x) => x.c);
      const cmd = (mode) => `/exam ${name} ${mode}`;
      // the deck: today's cards for this course, face down; Start session runs them as an exam-prep session
      const pile = el("div", "kv-cc-item", deck);
      const cardsBox = el("div", "kv-cc-pile", pile);
      // one face-down card per 15 minutes; more cards overlap more, the pile keeps its width
      const drawPile = (n) => {
        cardsBox.querySelectorAll(".kv-cc-back").forEach((c) => c.remove());
        for (let i = 0; i < n; i++) {
          const c = el("div", "kv-cc-back knut-card-back", cardsBox);
          c.style.left = n === 1 ? "20%" : `${(i * 40) / (n - 1)}%`; c.style.zIndex = String(i + 1);
          cardsBox.insertBefore(c, cardsBox.querySelector(".kv-cc-ctl"));
          window.knut?.tilt?.(c);
        }
      };
      // on the deck: the session length in minutes (− / +, a card is about 15 min), then Start session
      const ctl = el("div", "kv-cc-ctl", cardsBox);
      const MKEY = "cc-min-" + name, maxMin = Math.max(15, todays.length * 15);
      let mins = Math.min(maxMin, Math.max(15, +store.get(MKEY, String(Math.max(1, Math.min(3, todays.length)) * 15)) || 45));
      const mrow = el("div", "kv-cc-mrow", ctl);
      const minus = el("button", "kv-cc-step", mrow, "−"), pill = el("span", "kv-cc-pill", mrow), plus = el("button", "kv-cc-step", mrow, "+"); // one pill: − 45 min +
      minus.setAttribute("aria-label", "15 minutes less"); plus.setAttribute("aria-label", "15 minutes more");
      const showMin = () => { pill.textContent = `${mins} min`; minus.disabled = mins <= 15; plus.disabled = mins >= maxMin; drawPile(Math.max(1, Math.round(mins / 15))); };
      showMin();
      minus.addEventListener("click", (e) => { e.stopPropagation(); mins = Math.max(15, mins - 15); store.set(MKEY, String(mins)); showMin(); });
      plus.addEventListener("click", (e) => { e.stopPropagation(); mins = Math.min(maxMin, mins + 15); store.set(MKEY, String(mins)); showMin(); });
      const sb = el("button", "kv-sem-btn is-main", ctl, "Start session");
      sb.disabled = !todays.length;
      sb.addEventListener("click", () => { const pick = todays.slice(0, Math.max(1, Math.round(mins / 15)));
        launch(cmd("daily"), "Exam session", `Exam prep · ${name} · ${mins} min`, pick.map((c) => ({ title: c.title, why: isDue(c) ? "due" : c.count === 0 ? "new" : "weak" }))); });
      // the mock exam: an abstract A4 sheet; Start exam (on the sheet) copies /exam <course> mock
      const sheetW = el("div", "kv-cc-item", deck);
      const sheet = el("div", "kv-cc-sheet" + (plan.on && plan.days[0] && plan.days[0].kind === "mock" ? " is-due" : ""), sheetW);
      el("div", "kv-cc-sheet-h", sheet, "MOCK EXAM");
      el("div", "kv-cc-sheet-sub", sheet);
      for (let q = 0; q < 4; q++) { const qq = el("div", "kv-cc-sheet-q", sheet); el("span", "kv-cc-sheet-no", qq, String(q + 1)); el("span", "kv-cc-sheet-l", qq).style.width = `${62 + ((q * 17) % 30)}%`; el("span", "kv-cc-sheet-l is-short", qq).style.width = `${30 + ((q * 23) % 35)}%`; }
      // the button sits over the sheet but not on it: the sheet tilts under the pointer, the button stays put
      const eb = el("button", "kv-sem-btn kv-cc-sheet-btn", sheetW, "Start exam");
      eb.addEventListener("click", (e) => { e.stopPropagation(); copy(cmd("mock"), "Mock exam"); });
      // each card tilts toward the pointer on its own, like every other card (the plugin's tilt)
      window.knut?.tilt?.(sheet);
      if (date && days >= 0) {
        const tagged = courseFiles(course).filter((x) => x.tag === "exam").map((x) => x.file);
        const files = [...new Set([...tagged, ...app.vault.getFiles().filter((f) => f.path.startsWith(`Slides/${name}/`) && /exam|klausur|mock|probe|past|altklausur/i.test(f.name) && !courseFiles(course).some((x) => x.file === f))])];
        EXAMSTATE[name] = { exam_date: date, exam_time: etime || null, days_left: days, phase: days > 21 ? "learn" : days > 7 ? "practise" : "final stretch", interval_cap: Math.max(1, Math.floor(days / 3)),
          daily: todays.map((c) => c.title), weak: weak.map((c) => c.title), old_exams: files.map((f) => f.name), lectures: [...keptL].reverse().map((l) => l.file.name), set_aside: skippedL.map((l) => l.file.name), processed: counts.processed,
          coverage: covPct, forecast: fc ? { recall_pct: fc.pct, by_lecture: fc.lectures } : null, plan: plan.on ? { unsolid: plan.unsolid, study_days: plan.studyDays, per_day: plan.perDay, today: plan.days[0] || null, days: plan.days, settings: plan.opts } : null };
        saveState();
      }
      return { n: counts.draft + counts.partly, oldest: nudgeAges.length ? Math.max(...nudgeAges) : 0, total: lects.length, processed: counts.processed };
    }

    // exam mode: from 14 days out, a plan of one dot per day. Unsolid cards (never reviewed, or last score < 8)
    // are spread over the study days; the last two days before the exam stay free, a mock exam sits three days out.
    // The same numbers go to state.json, so /exam <course> daily follows what the card shows.
    // the plan's settings, from the course note (right-click the calendar to change them)
    const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    function planOpts(course) {
      const num = (v, d) => (v === "" || v == null || isNaN(+v) ? d : +v);
      const rest = (Array.isArray(course.plan_rest) ? course.plan_rest : String(course.plan_rest || "").split(/[,\s]+/)).map((x) => String(x).slice(0, 3)).filter((x) => WD.includes(x));
      return { goal: Math.min(100, Math.max(10, num(course.plan_goal, 100))), daily: num(course.plan_daily, 0) || 0, mock: Math.max(0, num(course.plan_mock, 3)),
        free: Math.max(0, num(course.plan_free, 2)), window: Math.max(3, num(course.plan_window, 14)), rest };
    }
    // exam mode: from `window` days out (14 by default), a plan of one day per column. The cards still to make solid
    // (never reviewed, or last score < 8) — as many as the coverage goal needs — are spread over the study days; the
    // free days before the exam stay free, the mock exam sits `mock` days out, rest weekdays are skipped.
    // The same numbers go to state.json, so /exam <course> daily follows what the card shows.
    function examPlan(own, date, days, o = planOpts({})) {
      const live = own.filter((c) => !c.off), solidN = live.filter((c) => c.count > 0 && +c.score >= 8).length;
      const unsolid = Math.max(0, Math.ceil((o.goal / 100) * live.length) - solidN);
      const on = !!date && days >= 0 && days <= o.window;
      const n = date && days >= 0 ? days : 30;
      const dayAt = (i) => new Date(Date.parse(TODAY) + i * 864e5);
      const kindOf = (out, d) => (out <= o.free ? "buffer" : o.mock && out === o.mock ? "mock" : o.rest.includes(WD[d.getUTCDay()]) ? "rest" : "study");
      const kinds = Array.from({ length: n }, (_, i) => kindOf(n - i, dayAt(i)));
      const studyDays = Math.max(1, kinds.filter((k) => k === "study").length);
      const perDay = o.daily || Math.ceil(unsolid / studyDays);
      const days_ = on ? kinds.map((k, i) => ({ date: dayAt(i).toISOString().slice(0, 10), kind: k, load: k === "study" ? perDay : 0 })) : [];
      return { on, unsolid, studyDays, perDay, days: days_, examDate: date, opts: o };
    }
    // the exam grade: a number and its scale (out of 15, 20 or 30), saved on the course note as exam_grade / exam_scale
    function gradePop(anchor, course, grade, scale) {
      document.querySelectorAll(".kv-grade-pop").forEach((x) => x.remove());
      const pop = el("div", "kv-sem-pop kv-plan-pop kv-grade-pop", anchor.closest(".kv-dash") || document.body);
      const close = () => { pop.remove(); document.removeEventListener("mousedown", outside, true); };
      const outside = (e) => { if (!pop.contains(e.target)) close(); };
      setTimeout(() => document.addEventListener("mousedown", outside, true), 0);
      el("div", "kv-plan-pop-h", pop, "Exam grade"); pop.title = course.file.name;
      let sc = scale;
      const r1 = el("div", "kv-sem-pop-row", pop); el("div", "kv-sem-pop-l", r1, "Scale"); el("div", "kv-sem-pop-s", r1, "the best possible grade");
      const sg = el("div", "kv-seg kv-seg-sm", r1);
      for (const s of [15, 20, 30]) { const b = el("button", s === sc ? "is-on" : "", sg, `/ ${s}`); b.addEventListener("click", () => { sc = s; [...sg.children].forEach((x) => x.classList.toggle("is-on", x === b)); inp.max = String(s); out.textContent = `/ ${s}`; }); }
      const r2 = el("div", "kv-sem-pop-row", pop); el("div", "kv-sem-pop-l", r2, "Grade");
      const g2 = el("div", "kv-grade-in", r2);
      const inp = el("input", "kv-pill-in", g2); inp.type = "number"; inp.min = "0"; inp.max = String(sc); inp.step = "0.5"; inp.value = grade == null ? "" : String(grade); inp.placeholder = "–";
      const out = el("span", "kv-grade-of", g2, `/ ${sc}`);
      const acts = el("div", "kv-grade-acts", pop);
      if (grade != null) { const clr = el("button", "kv-sem-btn", acts, "Remove"); clr.addEventListener("click", async () => { close(); await setFrontmatterLine(course.file.path, "exam_grade", ""); toast("Grade removed"); setTimeout(render, 400); }); }
      const ok = el("button", "kv-sem-btn is-main", acts, "Save");
      const save = async () => {
        const v = parseFloat(String(inp.value).replace(",", "."));
        if (isNaN(v) || v < 0 || v > sc) { inp.classList.add("is-bad"); inp.focus(); return; }
        close();
        await setFrontmatterLine(course.file.path, "exam_scale", String(sc));
        await setFrontmatterLine(course.file.path, "exam_grade", String(v));
        toast(`${course.file.name}: ${String(v).replace(".", ",")} / ${sc}`); setTimeout(render, 400);
      };
      ok.addEventListener("click", save); inp.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); if (e.key === "Escape") close(); });
      const a = anchor.getBoundingClientRect(), m = 10, pw = pop.offsetWidth, ph = pop.offsetHeight;
      // it grows out of what opened it: centred under it (above it when there is no room below)
      const below = a.bottom + m + ph <= window.innerHeight - m;
      pop.style.top = Math.max(m, below ? a.bottom + m : a.top - m - ph) + "px";
      const left = Math.min(window.innerWidth - pw - m, Math.max(m, a.left + a.width / 2 - pw / 2));
      pop.style.left = left + "px";
      pop.style.transformOrigin = `${Math.round(a.left + a.width / 2 - left)}px ${below ? "0" : "100%"}`;
      pop.classList.add("is-grow");
      setTimeout(() => inp.focus(), 30);
    }

    // after the exam: a commemorative coin instead of the plan. Before the grade: plain titanium with a "?" and a
    // "+ grade" button. With the grade the metal says how it went (jack copper · queen silver · king gold · ace
    // obsidian), heads carries the court-card bust (the ace a spade), tails the score in the dot font. A click flips
    // it, a right-click changes or removes the grade; it tilts under the cursor like the cards.
    const COIN_BUST = {
      jack: ["...rrrrrrrrrrrrr...", "....rrrrrrrrrrr....", ".....kkkkkkkkk....k", ".....rrrrrrrrr.kykk", ".....kssssskkk.kkyy", "....kkkkskkkkk...kk", "....kkkwskwkkkk...k", "....kksssssskkk...y", "....kksssssskkkk..y", "....kksssssskkkkssy", "....kkksssskkkkkssy", "...yykkkkkkkkkbwsky", "..bbbykykkkykbwkkky", ".brrrbywyyywbyykkky", "brrrrbywrrrwwyykkky", "brrrrbywrrrwkkkyykk", "brrrbbywrrwkkkkyywk", "ybbbbybwrwkkkkkkwyy", ".yyyybbwwkkkkkkwbyy", ".kwkwbbwkkkkkkwbrrk", ".rwrwbwkkkkkkwbrrrr"],
      queen: [".......y.y.y.y.....", ".......ykykyky.....", ".......yyyyyyy.....", ".......yyyyyyy.....", "......rkkkkkrrr....", "......rkkkkkkrrr...", ".....rkkssskkkrr...", ".....rkssssskkkr...", "....rkkkkskkskkrr..", ".y..rkkkwskwskkrr..", "yry.rkkssssssskkrr.", ".y..rkkssssssskkrr.", ".b..kkkkssssskkkkrr", "bbbbkkkkkkkkkkkkkrr", "bbbkkyyyyyyyyyyyykr", ".bwkyyyyyyyyyyyyyyk", "ssskkkkkkkkkkkkkkkk", "ssrwrrkkkkkkkrrwrrr", "srrrrrrwrrrwrrrrrrr", "yyyyrrrrrrrrrrryyyy", "yyyyyrkkkkkkkryyyyy", "bbbyyykkyyykkyyybbb", "rrbbyykkyyykkyybbrr"],
      king: ["...yyy.yyyy.yyy....", "...yyy.yyyy.yyy....", "...yyyyyyyyyyyy....", "....ykykykykyy..g..", ".....kkkkkkkk..gy.g", ".....yyyyyyyy..gyyy", ".....sssskkkk..gy.y", ".....skkkskkk...g.y", ".....skwssskkk....y", ".....sssssskkk....y", ".....kksksskkkk...y", "....kskksssskkk...y", "...kkssssssskkk...y", "..kkkkkkkkkkkkkkk.y", ".kkrwrrrrrwwwyykkky", "kkrrrwrwwwyyykkkrkk", "krrrrrwyyykkkrkkrrk", "rrrrkrwkkkrkrrykrrr", "rrrkkwrwkrrrrrykrrr", "rrkkwkrwrrrrrykkrrr", "rkkwkkrwrrrkkykkkrr", "yyywkkwkyyykkkkkkkr", "kyyywkwykkkywkkkkkk"],
    };
    const COIN_SPADE = [".......k.......", "......kkk......", ".....kkkkk.....", "....kkkkkkk....", "...kkkkkkkkk...", "..kkkkkkkkkkk..", ".kkkkkkkkkkkkk.", "kkkkkkkkkkkkkkk", "kkkkkkkkkkkkkkk", "kkkkkkkkkkkkkkk", ".kkkkk.k.kkkkk.", "..kkk..k..kkk..", "......kkk......", ".....kkkkk....."];
    const COIN_Q = ["01110", "10001", "00001", "00010", "00100", "00000", "00100"];
    const COIN_METAL = { // highlight · face · shadow · deepest relief — pulled toward the dashboard's greys
      titan: ["#d4d8dc", "#9ea4aa", "#6b7177", "#3d4248"], copper: ["#dcb8a0", "#a9836b", "#6f5545", "#3a2b22"],
      silver: ["#e6e9ec", "#b4b9be", "#7c8288", "#42464b"], gold: ["#eadaa8", "#b9a36b", "#7d6b40", "#433820"], obsidian: ["#6f7686", "#2a2e36", "#16181d", "#0b0c0f"],
    };
    const RANK_METAL = { jack: "copper", queen: "silver", king: "gold", ace: "obsidian" };
    const coinRank = (grade, scale) => { const f = grade / scale; return f >= 0.85 ? "ace" : f >= 0.7 ? "king" : f >= 0.55 ? "queen" : "jack"; };
    const hexMix = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.substr(i, 2), 16) + (parseInt(b.substr(i, 2), 16) - parseInt(a.substr(i, 2), 16)) * t).toString(16).padStart(2, "0")).join("");
    let coinUid = 0;
    // the card colours become shades of the coin's own metal, struck in relief
    function coinPx(rows, x0, y0, shade) {
      const out = [];
      rows.forEach((r, y) => { for (let x = 0; x < r.length;) { const c = r[x]; if (!shade[c]) { x++; continue; } let x2 = x; while (r[x2 + 1] === c) x2++; out.push(`<rect x="${x0 + x}" y="${y0 + y}" width="${x2 - x + 1}" height="1" fill="${shade[c]}"/>`); x = x2 + 1; } });
      return out.join("");
    }
    function coinHeadArt(rank, metal) {
      const [hi, , , deep] = COIN_METAL[metal], G = 29;
      if (rank === "ace") { // the spade is cut out of the starred cards' holo foil, which follows the cursor
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${G} ${G}" shape-rendering="crispEdges">${coinPx(COIN_SPADE, 7, 7, { k: "#000" })}</svg>`;
        return `<span class="kv-coin-holo kv-coin-spade" style="--spade:url('data:image/svg+xml,${encodeURIComponent(svg)}')"></span>`;
      }
      const mix = (t) => hexMix(deep, hi, t);
      const shade = { k: deep, r: mix(0.42), b: mix(0.52), g: mix(0.62), s: mix(0.72), y: mix(0.86), w: mix(0.97) };
      const rows = COIN_BUST[rank];
      return `<svg viewBox="0 0 ${G} ${G}" shape-rendering="crispEdges" aria-hidden="true"><g class="kv-coin-relief">${coinPx(rows, 5, G - rows.length + 1, shade)}</g></svg>`;
    }
    // one side of the coin, printed like the cards: flat metal with the house halftone over it (light from the top
    // left, shade from the bottom right), the rim and a face a step lower, the art struck on the face and cut off by
    // its edge, worn like the seals, a shine of halftone dots like the packs'
    function coinSide(parent, cls, metal, art) {
      const side = el("span", "kv-coin-face " + cls, parent);
      const field = el("span", "kv-coin-field", side);
      if (typeof art === "string") field.innerHTML = art; else if (art) field.appendChild(art);
      if (metal !== "obsidian") el("span", "kv-coin-wear", side);
      el("span", "kv-coin-shine", side);
      return side;
    }
    // ---- the LED runway (exam countdown) ----
    // what was planned per day is kept per device, so days before today can show plan against done
    const TL_MAX = 5, TL_MINW = 26;
    function tlPlanLog(courseName, plan) {
      let log = {}; try { log = JSON.parse(store.get("plan-log", "{}")) || {}; } catch (e) { log = {}; }
      const mine = (log[courseName] = log[courseName] || {});
      const d0 = plan.days[0]; if (d0 && d0.date === TODAY) mine[TODAY] = [d0.kind, d0.load || 0];
      const cut = new Date(Date.parse(TODAY) - 40 * 864e5).toISOString().slice(0, 10);
      for (const k of Object.keys(mine)) if (k < cut) delete mine[k];
      store.set("plan-log", JSON.stringify(log));
      return mine;
    }
    // numbers roll up like an odometer: each digit spins from 0 to its value, one after the other
    function odoRoll(v, delay = 0) {
      const t = v.textContent; if (!/\d/.test(t) || document.body.classList.contains("knut-motion-still")) return;
      v.textContent = ""; v.classList.add("kv-odo"); v.setAttribute("aria-label", t);
      [...t].forEach((ch, i) => {
        if (!/\d/.test(ch)) { el("span", "kv-odo-ch", v, ch); return; }
        const colE = el("span", "kv-odo-col", v), reel = el("span", "kv-odo-reel", colE);
        for (let d = 0; d <= 9; d++) el("span", "", reel, String(d));
        reel.style.transitionDelay = `${delay + i * 70}ms`;
        requestAnimationFrame(() => requestAnimationFrame(() => { reel.style.transform = `translateY(${-+ch}em)`; }));
      });
      setTimeout(() => { if (v.classList.contains("kv-odo")) { v.classList.remove("kv-odo"); v.textContent = t; v.removeAttribute("aria-label"); } }, delay + 1600 + t.length * 70);
    }
    function tlRunway(box, { course, own, keptL, plan, date }) {
      const name = course.file.name, ownT = new Set(own.map((c) => c.title));
      const doneOn = (d) => [...(REVIEWED[d] || [])].filter((t) => ownT.has(t)).length;
      const logged = tlPlanLog(name, plan);
      // lectures per day: held that day (and whether it is processed yet), and digest / process activity that day
      const held = {}, act = {};
      for (const l of keptL) {
        const d = iso(l.date); if (d) held[d] = (held[d] || 0) + 1, held[d + "p"] = (held[d + "p"] ?? true) && isProcessed(l);
        for (const a of [iso(l.digested), iso(l.processed_on)]) if (a) act[a] = (act[a] || 0) + 1;
      }
      // the days: at least two before today (the plan window fills further back when the exam is near), then the plan
      const pastN = Math.max(2, plan.opts.window - plan.days.length);
      const dayCols = [];
      for (let k = pastN; k >= 1; k--) {
        const d = new Date(Date.parse(TODAY) - k * 864e5).toISOString().slice(0, 10), lg = logged[d];
        dayCols.push({ date: d, past: true, kind: lg ? lg[0] : null, p: lg ? +lg[1] || 0 : null, dn: doneOn(d) });
      }
      plan.days.forEach((d, i) => dayCols.push({ date: d.date, today: i === 0, kind: d.kind, p: d.kind === "study" ? d.load : 0, dn: i === 0 ? doneOn(d.date) : null }));
      const ti = pastN;
      // open assignments due on a day of the strip: a quieter post than the exam's, at the end of that day
      const dueOn = {};
      for (const a of assignmentsOf(course)) if (a.status !== "submitted" && a.deadline && a.deadline >= TODAY) (dueOn[a.deadline] = dueOn[a.deadline] || []).push(a);
      const WDL = (d) => "SMTWTFS"[new Date(d + "T12:00").getDay()];
      const longD = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
      // animation: boot once a day per course; after a plan change, a ripple out from today (changed days pop again)
      const MEM = (window.__kvTl = window.__kvTl || {});
      const sig = (c) => `${c.kind}|${c.p}|${c.dn}`;
      const prev = MEM[name]; MEM[name] = Object.fromEntries(dayCols.map((c) => [c.date, sig(c)]));
      let mode = "";
      if (store.get("tl-boot-" + name, "") !== TODAY) mode = "boot"; // played (and marked) once the strip is in view
      else if (prev && dayCols.some((c) => prev[c.date] != null && prev[c.date] !== sig(c))) mode = "refresh";
      const row = el("div", "kv-tl", box);
      let built = 0;
      const build = () => {
        const W = row.clientWidth; if (!W) return;
        // height: as many LEDs per column as the band has room for (up to TL_MAX); the rest is binned (×N)
        const R = box.closest(".kv-cc-right"); let maxL = TL_MAX, pad = 16, stackH = 62, tight = false;
        if (R) {
          const head = R.querySelector(".kv-cc-rhead"), br = R.querySelector(".kv-cc-bandr"), gap = parseFloat(getComputedStyle(R).rowGap) || 0;
          const OVER = 12 + 19; // the lecture lane and the weekday row
          const fitL = (brH) => {
            const avail = R.clientHeight - (head ? head.offsetHeight : 0) - brH - 2 * gap - 2;
            pad = avail - OVER - 62 >= 16 ? 16 : 2;
            stackH = Math.max(10, Math.min(62, avail - OVER - pad));
            return Math.max(1, Math.min(TL_MAX, Math.floor((stackH + 3) / 13)));
          };
          // short band (half screen): as soon as the LEDs would lose a row, the progress bar's legend gives them its room
          if (br) br.classList.remove("is-nokey");
          maxL = fitL(br ? br.scrollHeight : 24);
          if (br && maxL < TL_MAX) { br.classList.add("is-nokey"); maxL = fitL(br.scrollHeight); } // from half screen on: the LEDs get the room
          // under three rows the rows sit closer together: as many as fit at 6 px a dot (at most three), so the
          // stack never grows past the room it has
          tight = maxL < 3; if (tight) maxL = Math.max(1, Math.min(3, Math.floor((stackH + 1) / 7)));
        }
        const key = `${W}|${maxL}|${pad}|${tight ? stackH : 0}`;
        if (row.dataset.k === key && built) return; row.dataset.k = key;
        row.style.setProperty("--tl-h", `${tight ? stackH : maxL * 13 - 3}px`); row.style.setProperty("--tl-pad", `${pad}px`);
        row.style.setProperty("--tl-dh", `${tight ? Math.max(5, Math.floor((stackH - (maxL - 1)) / maxL)) : 10}px`); row.style.setProperty("--tl-gap", tight ? "1px" : "3px");
        const cap = Math.max(4, Math.min(Math.floor((W - 30) / TL_MINW), dayCols.length) - 1); // one day fewer than would fit: room to breathe
        let a = 0, b = dayCols.length; // shown: [a, b)
        if (b - a > cap) a = Math.min(Math.max(0, ti - 2), b - cap);
        let more = 0;
        if (b - a > cap) { more = b - a - (cap - 1); b -= more; }
        const vis = dayCols.slice(a, b);
        // binning: a day that needs more than TL_MAX LEDs shows ×N (one LED = N cards); when more than a third of the
        // visible days would, every day shares one factor, shown once at the start of the strip
        const need = (c) => Math.max(c.p || 0, c.dn || 0);
        // a binned day gives its top row to its ×N, so the factor fits the stack and never rides up into the week
        // marker above it; with a single row there is no room for that and the factor is shown once for the strip
        const own_ = vis.map((c) => (need(c) <= maxL ? 1 : maxL < 2 ? Math.ceil(need(c) / maxL) : Math.ceil(need(c) / (maxL - 1))));
        const binned = own_.filter((u) => u > 1).length;
        const global = binned && (binned > vis.length / 3 || maxL < 2) ? Math.max(...vis.map((c) => Math.max(1, Math.ceil(need(c) / maxL)))) : 0;
        row.innerHTML = ""; row.className = "kv-tl" + (pad < 14 ? " is-lowpad" : "") + (!built && mode === "refresh" ? " is-refresh" : !built && mode === "boot" ? " is-waiting" : "");
        if (global) { const g = el("span", "kv-tl-xn is-global", row, "×" + global); g.title = `Each LED stands for ${global} cards`; }
        vis.forEach((c, ci) => {
          const i = a + ci, U = global || own_[ci];
          const col = el("div", "kv-tl-col" + (c.today ? " is-today" : "") + (c.past ? " is-past" : ""), row);
          col.style.setProperty("--col", ci); col.style.setProperty("--dist", Math.abs(i - ti));
          const changed = !built && mode === "refresh" && prev && prev[c.date] != null && prev[c.date] !== sig(c);
          if (new Date(c.date + "T12:00").getDay() === 1) { const wk = el("span", "kv-tl-wk", col); el("b", "", wk, String(+c.date.slice(8))); }
          const st = el("div", "kv-tl-stack", col);
          const lit = c.past || c.today;
          let tip = longD(c.date) + (c.today ? " · today" : "");
          if (c.kind === "mock") {
            el("span", "kv-tl-mock" + (changed ? " is-chg" : ""), st, "M").style.setProperty("--row", 0);
            tip += " · mock exam";
          } else {
            const p = c.p == null ? (c.dn || 0) : c.p, dn = lit ? c.dn || 0 : 0; // no log for a past day: what was done is the plan
            const cls = [];
            const PL = Math.ceil(p / U), cut = Math.min(dn, p), LIT = Math.floor(cut / U), PART = cut % U && cut < p ? 1 : 0;
            for (let k = 0; k < PL; k++) cls.push(dn >= p ? "lit" : k < LIT ? "lit" : k < LIT + PART ? "part" : c.past ? "miss" : "plan");
            for (let k = 0; k < (dn > p ? Math.ceil((dn - p) / U) : 0); k++) cls.push("extra");
            if (!cls.length) cls.push("rest"); // no cards that day: one small dot, nothing else
            cls.splice(U > 1 && !global ? maxL - 1 : maxL);
            const topLit = cls.lastIndexOf("lit"); if (topLit >= 0 && !cls.includes("extra")) cls[topLit] = "lit is-cap";
            if (p && dn >= p && lit) col.classList.add("is-full");
            cls.forEach((k, r) => { const e = el("span", "kv-tl-d is-" + k + (changed ? " is-chg" : ""), st); e.style.setProperty("--row", r); });
            if (U > 1 && !global && cls[0] !== "rest") el("span", "kv-tl-xn", st, "×" + U);
            tip += c.kind === "rest" || c.kind === "buffer" ? (dn ? ` · ${dn} card${dn === 1 ? "" : "s"} reviewed` : " · free day")
              : lit ? (c.p == null ? ` · ${dn} card${dn === 1 ? "" : "s"} reviewed` : ` · ${dn} of ${p} card${p === 1 ? "" : "s"}`) : ` · ${p} card${p === 1 ? "" : "s"} planned`;
          }
          const ln = el("div", "kv-tl-lane", col), H = held[c.date] || 0, A = act[c.date] || 0;
          const lk = H && A ? "both" : A ? "lit" : H ? (held[c.date + "p"] ? "lit" : "todo") : "";
          el("span", "kv-tl-ll" + (lk ? " is-" + lk : ""), ln).style.setProperty("--row", TL_MAX);
          if (H) tip += ` · ${H} lecture${H === 1 ? "" : "s"}`; if (A) tip += ` · ${A} digested / processed`;
          const dues = dueOn[c.date];
          if (dues) { el("span", "kv-tl-asg", col); col.classList.add("has-asg"); tip += dues.map((a) => ` · ${a.title} due ${a.time}`).join(""); }
          el("div", "kv-tl-wd", col, WDL(c.date));
          col.title = tip; col.setAttribute("aria-label", tip);
        });
        if (more) {
          const g = el("div", "kv-tl-col is-gap", row); g.style.setProperty("--col", vis.length);
          el("div", "kv-tl-stack", g).appendChild(el("span", "kv-tl-gn", null, "+" + more));
          el("div", "kv-tl-lane", g); el("div", "kv-tl-wd", g, "");
          g.title = `${more} more day${more === 1 ? "" : "s"} before the exam`;
        }
        const ex = el("div", "kv-tl-exam", row); ex.style.setProperty("--col", vis.length + (more ? 1 : 0));
        el("span", "kv-tl-post", ex); el("b", "kv-tl-exn", ex, String(+date.slice(8))); el("span", "kv-tl-exd", ex, WDL(date));
        ex.title = `Exam · ${longD(date)}` + (dueOn[date] || []).map((a) => ` · ${a.title} due ${a.time}`).join(""); ex.setAttribute("aria-label", ex.title);
        built++;
      };
      requestAnimationFrame(build);
      if (mode === "boot") {
        const go = () => {
          if (!row.classList.contains("is-waiting")) return;
          store.set("tl-boot-" + name, TODAY);
          row.classList.remove("is-waiting"); void row.offsetWidth; row.classList.add("is-boot");
          const R = box.closest(".kv-cc-right"); if (R) R.querySelectorAll(".kv-cc-rhead .kv-cc-days-v, .kv-cc-rhead .kv-cc-grade-v").forEach((v, i) => odoRoll(v, i * 90));
          setTimeout(() => row.classList.remove("is-boot"), 2600);
        };
        if (window.IntersectionObserver) {
          const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6)) { io.disconnect(); go(); } }, { threshold: [0.6] });
          requestAnimationFrame(() => io.observe(row));
        } else requestAnimationFrame(go);
      }
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!row.isConnected) ro.disconnect(); else build(); }); ro.observe(row); const R = box.closest(".kv-cc-right"); if (R) ro.observe(R); }
    }
    function examStamp(box, course, own, lects, daysAgo, grade, scale, pass) {
      const wrap = el("div", "kv-stamp-wrap", box);
      // the same rule as the calendar: when the band gets short (from half screen on) the progress bar's legend makes
      // room, and the coin's area reaches down to the bar
      const keyFit = () => {
        const R = box.closest(".kv-cc-right"); if (!R || !wrap.isConnected) return;
        const head = R.querySelector(".kv-cc-rhead"), br = R.querySelector(".kv-cc-bandr"); if (!br) return;
        const gap = parseFloat(getComputedStyle(R).rowGap) || 0;
        br.classList.remove("is-nokey");
        if (R.clientHeight - (head ? head.offsetHeight : 0) - br.scrollHeight - 2 * gap - 2 < 95) br.classList.add("is-nokey");
        wrap.style.setProperty("--kv-bar-h", `${br.offsetHeight + 3}px`);
      };
      requestAnimationFrame(keyFit);
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!wrap.isConnected) ro.disconnect(); else keyFit(); }); requestAnimationFrame(() => { const R = box.closest(".kv-cc-right"); if (R) ro.observe(R); }); }
      const rank = grade == null ? null : coinRank(grade, scale), metal = rank ? RANK_METAL[rank] : "titan";
      const coin = el("button", `kv-coin is-${metal}` + (grade == null ? " is-blank" : ""), wrap);
      const [mHi, mFace, mLo, mDeep] = COIN_METAL[metal];
      coin.style.cssText += `--m-hi:${mHi};--m-face:${mFace};--m-lo:${mLo};--m-deep:${mDeep}`;
      const inner = el("span", "kv-coin-inner", coin);
      if (grade == null) {
        coinSide(inner, "is-head", metal, `<svg viewBox="0 0 29 29" shape-rendering="crispEdges" aria-hidden="true"><g class="kv-coin-relief">${COIN_Q.map((r, y) => [...r].map((c, x) => c === "1" ? `<rect x="${9.5 + x * 2}" y="${7.5 + y * 2}" width="2" height="2" fill="${mDeep}"/>` : "").join("")).join("")}</g></svg>`);
        // "+ grade" sits over the middle of the coin but outside it, so it stays put while the coin tilts
        const add = el("button", "kv-coin-add", wrap, "+ grade");
        add.addEventListener("click", (e) => {
          e.stopPropagation(); gradePop(add, course, grade, scale); add.classList.add("is-open"); // stays in the accent while its popup is open
          const watch = setInterval(() => { if (!document.querySelector(".kv-grade-pop") || !add.isConnected) { add.classList.remove("is-open"); clearInterval(watch); } }, 200);
        });
        coin.setAttribute("aria-label", "Exam survived"); coin.tabIndex = -1; // only the button takes a click before the grade
      } else {
        coin.classList.add("is-" + rank);
        coinSide(inner, "is-head", metal, coinHeadArt(rank, metal));
        const score = el("span", "kv-coin-score", null, String(grade).replace(".", ","));
        const tail = coinSide(inner, "is-tail", metal, score);
        coin.setAttribute("aria-label", `Exam ${grade} / ${scale} (${rank}) · click to flip, right-click to change`);
        coin.title = "Click to flip · right-click to change the grade";
        let turns = 0;
        coin.addEventListener("click", (e) => {
          e.stopPropagation(); if (coin.classList.contains("is-flipping")) return;
          turns += 1; coin.classList.add("is-flipping");
          inner.style.setProperty("--flip", `${turns * 180 + 1440}deg`); // four full spins, landing on the other side
          setTimeout(() => { inner.style.transition = "none"; inner.style.setProperty("--flip", `${(turns % 2) * 180}deg`); void inner.offsetWidth; inner.style.transition = ""; coin.classList.remove("is-flipping"); turns %= 2; }, 1250);
        });
      }
      if (grade != null) coin.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); gradePop(coin, course, grade, scale); });
      window.knut?.tilt?.(coin);
      // two stats either side of the coin: cards and reviews on the left, recaps and the time studied on the right
      const live = own.filter((c) => !c.off), reviews = live.reduce((a, c) => a + (c.count || 0), 0);
      const recaps = lects.filter((l) => l.recapped).length;
      const mins = sessions.filter((x) => x.course === course.file.name).reduce((a, x) => a + (x.minutes || 0), 0);
      const side = (where) => { const f = el("div", "kv-stamp-facts is-" + where); return f; };
      const L = side("left"), Rt = side("right");
      wrap.insertBefore(L, coin); wrap.appendChild(Rt);
      const fact = (box, v, l) => { const f = el("div", "kv-stamp-fact", box); el("span", "kv-stamp-v", f, v); el("span", "kv-stamp-l", f, l); };
      fact(L, String(live.length), live.length === 1 ? "card" : "cards");
      fact(L, String(reviews), reviews === 1 ? "review" : "reviews");
      fact(Rt, `${recaps}/${lects.length}`, "recaps");
      fact(Rt, mins >= 60 ? `${Math.round(mins / 60)}h` : `${mins}m`, "studied");
    }

    // right-click on the calendar: the plan's settings and goals, saved on the course note
    function planSettings(host, course, plan, render_) {
      document.querySelectorAll(".kv-plan-pop").forEach((x) => x.remove());
      const o = plan.opts, pop = el("div", "kv-sem-pop kv-plan-pop", host.closest(".kv-dash") || document.body);
      const close = () => { pop.remove(); document.removeEventListener("mousedown", outside, true); };
      const outside = (e) => { if (!pop.contains(e.target)) close(); };
      setTimeout(() => document.addEventListener("mousedown", outside, true), 0);
      const save = async (key, value) => { await setFrontmatterLine(course.file.path, key, value); toast("Plan updated"); setTimeout(render_, 400); };
      const row = (label, sub) => { const r = el("div", "kv-sem-pop-row", pop); el("div", "kv-sem-pop-l", r, label); if (sub) el("div", "kv-sem-pop-s", r, sub); return r; };
      const seg = (r, opts, cur, key) => { const s = el("div", "kv-seg kv-seg-sm", r); for (const [v, lab] of opts) { const b = el("button", String(cur) === String(v) ? "is-on" : "", s, lab); b.addEventListener("click", () => { close(); save(key, v); }); } return s; };
      el("div", "kv-plan-pop-h", pop, "Exam plan · " + course.file.name);
      const rd = row("Exam date", plan.examDate ? fmtD(plan.examDate) : "not set"); rd.classList.add("is-action");
      rd.addEventListener("click", () => { close(); host.closest(".kv-ccard")?.querySelector(".kv-cc-days")?.click(); });
      seg(row("Goal", "share of the course's cards solid (8 / 15+) by the exam"), [[70, "70 %"], [80, "80 %"], [90, "90 %"], [100, "all"]], o.goal, "plan_goal");
      const rc = row("Cards a day", o.daily ? "fixed" : `auto · ${plan.perDay} now`);
      const wrap = el("div", "kv-plan-daily", rc), st = el("div", "kv-cc-mrow kv-plan-step", wrap);
      const mi = el("button", "kv-cc-step", st, "−"), pv = el("span", "kv-cc-pill", st, o.daily ? String(o.daily) : "auto"), pl = el("button", "kv-cc-step", st, "+");
      let dv_ = o.daily; const show = () => (pv.textContent = dv_ ? String(dv_) : "auto");
      mi.addEventListener("click", () => { dv_ = Math.max(0, (dv_ || plan.perDay) - 1); show(); }); pl.addEventListener("click", () => { dv_ = (dv_ || plan.perDay) + 1; show(); });
      const keep = el("button", "kv-sem-btn", wrap, "Set"); keep.addEventListener("click", () => { close(); save("plan_daily", dv_ || ""); });
      seg(row("Mock exam", "days before the exam"), [[0, "off"], [2, "2"], [3, "3"], [5, "5"], [7, "7"]], o.mock, "plan_mock");
      seg(row("Free days", "nothing new right before the exam"), [[0, "0"], [1, "1"], [2, "2"], [3, "3"]], o.free, "plan_free");
      const rr = row("Rest days", "weekdays without study");
      const rs = el("div", "kv-seg kv-seg-sm kv-plan-wds", rr); let rest = [...o.rest];
      for (const w of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
        const b = el("button", rest.includes(w) ? "is-on" : "", rs, w[0]); b.setAttribute("aria-label", w);
        b.addEventListener("click", () => { rest = rest.includes(w) ? rest.filter((x) => x !== w) : [...rest, w]; b.classList.toggle("is-on"); clearTimeout(rs.__t); rs.__t = setTimeout(() => save("plan_rest", JSON.stringify(rest)), 700); });
      }
      seg(row("Plan starts", "days before the exam"), [[7, "7"], [14, "14"], [21, "21"], [30, "30"]], o.window, "plan_window");
      const reset = row("Reset to defaults", "all cards, auto, mock 3 days out, 2 free days, no rest days, 14 days"); reset.classList.add("is-action");
      reset.addEventListener("click", async () => { close(); for (const k of ["plan_goal", "plan_daily", "plan_mock", "plan_free", "plan_rest", "plan_window"]) await setFrontmatterLine(course.file.path, k, ""); toast("Plan reset"); setTimeout(render_, 400); });
      // fixed on screen beside the calendar: below it when there is room, otherwise above, always inside the window
      const a = host.getBoundingClientRect(), ph = pop.offsetHeight, pw = pop.offsetWidth, m = 10;
      const below = a.bottom + m + ph <= window.innerHeight - m;
      pop.style.top = Math.max(m, below ? a.bottom + m : a.top - m - ph) + "px";
      pop.style.left = Math.min(window.innerWidth - pw - m, Math.max(m, a.left)) + "px";
    }
    function drawPlan(t, plan, key) {
      const box = el("div", "kv-plan", t); key.after(box);
      const head = el("div", "kv-plan-head", box);
      el("span", "kv-plan-title", head, "Exam plan");
      el("span", "kv-plan-sub", head, `${plan.perDay} a day · ${plan.unsolid} to make solid`);
      const strip = el("div", "kv-plan-strip", box);
      const wd = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "narrow" });
      // the next five days only (then the exam); the whole plan is in state.json for /exam
      plan.days.slice(0, 5).forEach((d, i) => {
        const c = el("div", "kv-plan-day is-" + d.kind + (i === 0 ? " is-today" : ""), strip);
        el("span", "kv-plan-dot", c);
        el("span", "kv-plan-n", c, d.kind === "study" ? String(d.load) : d.kind === "mock" ? "mock" : "–");
        el("span", "kv-plan-wd", c, i === 0 ? "today" : wd(d.date));
        c.setAttribute("aria-label", `${d.date}: ${d.kind === "study" ? d.load + " cards" : d.kind === "mock" ? "mock exam" : "free day"}`);
      });
      if (plan.days.length > 5) { const gap = el("div", "kv-plan-day is-gap", strip); el("span", "kv-plan-n", gap, "…"); el("span", "kv-plan-wd", gap, `${plan.days.length} d`); }
      const ex = el("div", "kv-plan-day is-exam", strip); el("span", "kv-plan-dot", ex); el("span", "kv-plan-n", ex, "★"); el("span", "kv-plan-wd", ex, "exam");
    }

    function lectureRow(parent, course, l, s) {
      const skip = isSkipped(l);
      const row = el("div", "kv-lrow is-" + s.st + (skip ? " is-ignored" : ""), parent);
      el("span", "kv-lrow-no", row, "L" + String(l.lecture || "?").padStart(2, "0"));
      const sym = el("span", "kv-lrow-st", row); el("span", "kv-cbar-sw is-" + (skip ? "ignored" : s.st), sym); sym.setAttribute("aria-label", skip ? "set aside" : STATES[s.st][1]);
      noteLink(row, l.file.name.replace(/^.* L\d+ - /, ""), l.file.path, "kv-lrow-title");
      el("span", "kv-lrow-date", row, fmtD(iso(l.date)));
      const topics = (l.topics || []).map(linkName).filter((n) => byTitle[n]);
      const age = lectAge(l), nudge = (s.st === "draft" || s.st === "partly") && age >= NUDGE_DAYS;
      const check = l.digest_check ? ` · check ${l.digest_check}` : "";
      const info = el("span", "kv-lrow-info" + (nudge && !skip ? " is-nudge" : ""), row,
        skip ? (s.st === "processed" ? `set aside · ${topics.length} card${topics.length === 1 ? "" : "s"}` : "set aside") : nudge ? `${age} d · digest` :
        s.st === "processed" ? `${topics.length} card${topics.length === 1 ? "" : "s"}` : s.st === "draft" ? "not digested" : `${s.parts} part${s.parts === 1 ? "" : "s"}${s.st === "partly" ? " · new notes" : check}`);
      // one action, moving with the lecture: Digest → Process → Recap
      const act = el("button", "kv-lrow-act is-" + s.st, row);
      const setSkip = async (on) => { await setFrontmatterLine(l.file.path, "ignored", on ? "true" : ""); toast(on ? `${l.file.basename} set aside: no digest, processing or exam prep` : `${l.file.basename} is back in`); setTimeout(() => render(), 300); };
      if (skip) {
        act.textContent = "Include"; act.setAttribute("aria-label", "Bring this lecture back into digest, processing and exam prep");
        act.addEventListener("click", () => setSkip(false));
      } else if (s.st === "draft" || s.st === "partly") {
        act.textContent = "Digest"; act.setAttribute("aria-label", "Summarise the notes so far yourself, guided by questions (copies /digest)");
        act.addEventListener("click", () => copy(`/digest ${l.file.name}`, "Digest"));
      } else if (s.st === "digested") {
        act.textContent = "Process"; act.setAttribute("aria-label", "Turn the digested lecture into topic cards (files the slides, copies /process)");
        act.addEventListener("click", async () => { const sl = await tidySlides(course, l); await copy(`/process ${l.file.name}`, "Processing"); if (sl.length) toast(`${sl.length} slide deck${sl.length > 1 ? "s" : ""} filed — /process copied`); });
      } else {
        // once recapped the button itself shows it (filled check), and still starts another recap
        act.textContent = l.recapped ? "✓ Recapped" : "Recap"; act.classList.toggle("is-recapped", !!l.recapped);
        act.setAttribute("aria-label", l.recapped ? `Recapped${/^\d{4}-\d\d-\d\d$/.test(iso(l.recapped) || "") ? " " + fmtD(iso(l.recapped)) : ""} · click to recap it again (copies /exam … recap)` : "Recap this lecture: you summarise it, then questions on its cards (copies /exam … recap)");
        act.addEventListener("click", () => launch(`/exam ${l.file.name} recap`, "Recap", `Recap · L${String(l.lecture).padStart(2, "0")}`, topics.map((t) => ({ title: t }))));
      }
      // quiet tools on hover: AI-only processing, then slides (always the rightmost spot)
      const tools = el("span", "kv-lrow-tools", row);
      const slides = (l.slides || []).map(linkName).map((n) => app.metadataCache.getFirstLinkpathDest(n, l.file.path)).filter(Boolean);
      if (!skip) iconBtn(tools, "Set aside: leave this lecture out of digest, processing and exam prep", "⊘", () => setSkip(true), "kv-skip-btn");
      if (!skip && (s.st === "draft" || s.st === "partly")) iconBtn(tools, "AI only (backup): process without your own summary (copies /process)", "AI", async () => { await tidySlides(course, l); copy(`/process ${l.file.name}`, "Processing"); }, "kv-ai-btn");
      // delete: a first click arms it ("delete?"), a second within 3 s moves the note to the trash (Obsidian's "Deleted files" setting)
      const del = iconBtn(tools, "Delete this lecture (click twice)", "✕", async () => {
        if (!del.classList.contains("is-armed")) {
          delMorph(del, true);
          clearTimeout(del.__t); del.__t = setTimeout(() => delMorph(del, false), 3000);
          return;
        }
        clearTimeout(del.__t);
        try { await (app.fileManager.trashFile ? app.fileManager.trashFile(l.file) : app.vault.trash(l.file, true)); toast(`${l.file.basename} moved to the trash`); }
        catch (e) { toast("Couldn't delete the lecture"); }
        setTimeout(() => render(), 250);
      }, "kv-del-btn");
      if (slides.length) { const b = iconBtn(tools, `Open slides beside this pane (${slides.map((x) => x.name).join(", ")})`, "", () => (window.knut?.openDecks ? window.knut.openDecks(slides) : slides.forEach(openSide)), "kv-slides-btn"); b.innerHTML = SLIDES_SVG; }
      // the processed lecture's cards, folded under the row
      if (s.st === "processed" && topics.length) cardFan(parent, row, info, topics);
    }

    // a processed lecture's or assignment's cards in one clean row under its row, opened by clicking the card count:
    // the games' simplified card face, overlapping more as the row gets narrower
    function cardFan(parent, row, info, topics) {
      // the lecture's cards in one clean row under the row when you open it: the games' simplified card face,
      // overlapping more as the row gets narrower
      const fan = el("div", "kv-lfan", parent); fan.style.display = "none";
      const lay = () => {
        const cards = [...fan.children]; if (!cards.length || fan.style.display === "none") return;
        const cs = getComputedStyle(fan), avail = fan.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const W = cards[0].offsetWidth, N = cards.length, GAP = 10;
        const step = N > 1 ? Math.min(W + GAP, (avail - W) / (N - 1)) : 0; // distance from one card's left edge to the next
        fan.classList.toggle("is-tight", step < W + GAP);
        cards.forEach((c, i) => { c.style.marginLeft = i ? (step - W).toFixed(1) + "px" : "0"; });
      };
      const fill = () => {
        if (fan.childElementCount) return;
        topics.forEach((n, i) => {
          const c = byTitle[n], fc = el("a", "kv-fan-card kv-gc", fan);
          fc.style.setProperty("--i", i);
          fc.title = n; fc.setAttribute("aria-label", n);
          const top = el("div", "kv-gc-top", fc), meta = el("div", "kv-gc-meta", top);
          el("span", "", meta, (c.degrees || []).join(" · ")); el("span", "", meta, semLabel(c.introSem) || "");
          const corner = el("div", "kv-gc-corner", top);
          el("div", "kv-gc-title", fc, n);
          el("div", "kv-gc-courses", fc, (c.courses || []).join(" · ") || "no course");
          fc.addEventListener("click", (e) => openNote(c.path, e));
          window.knut?.decorate(fc, n, knutState(c), corner);
        });
        if (!fan.__ro) { fan.__ro = new ResizeObserver(() => requestAnimationFrame(lay)); fan.__ro.observe(fan); }
      };
      info.classList.add("is-toggle");
      info.addEventListener("click", () => { const open = fan.style.display === "none"; if (open) fill(); fan.style.display = open ? "" : "none"; fan.classList.toggle("is-open", open); row.classList.toggle("is-fanned", open); if (open) lay(); });
    }

    function nextNo(lects) { return lects.reduce((m, l) => Math.max(m, +l.lecture || 0), 0) + 1; }
    // ---- assignments: notes of type assignment in the course's folder (Assignments/<title>/<title>.md)
    function assignmentsOf(course) {
      return dv.pages(`"${course.file.folder}"`).where((p) => p.type === "assignment" && linkName(p.course) === course.file.name).array()
        .map((p) => ({ title: p.file.name, path: p.file.path, deadline: iso(p.deadline) || "", time: /^\d{1,2}:\d{2}$/.test(String(p.deadline_time || "")) ? String(p.deadline_time).padStart(5, "0") : "23:59",
          status: String(p.status || "open"), folder: String(p.folder || ""), processed: isProcessed(p), topics: (p.topics || []).map(linkName) }))
        .sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"));
    }
    async function newAssignment(course, title, when, folder, done) {
      if (!title) { toast("Give the assignment a title first"); return; }
      const safe = title.replace(/[\\/:#^|\[\]?*"<>]/g, "-").trim();
      const dir = `${course.file.folder}/Assignments/${safe}`, path = `${dir}/${safe}.md`;
      if (app.vault.getAbstractFileByPath(path)) { toast("That assignment exists already"); return; }
      for (const d of [`${course.file.folder}/Assignments`, dir]) if (!app.vault.getAbstractFileByPath(d)) await app.vault.createFolder(d).catch(() => {});
      const [d, tm] = (when || "").split("T");
      const fm = ["---", "type: assignment", 'cssclasses: ["kv-assignment"]', `course: "[[${course.file.name}]]"`, `semester: ${course.semester}`, `deadline: ${d || ""}`, `deadline_time: "${tm || "23:59"}"`,
        `folder: ${JSON.stringify(folder || "")}`, `status: ${done ? "submitted" : "open"}`, "slides: []", "topics: []", "processed: false", "---"].join("\n");
      const body = `\n\`\`\`dataviewjs\nawait dv.view("_meta/dashboard/assignment")\n\`\`\`\n`;
      const f = await app.vault.create(path, fm + body);
      await app.workspace.getLeaf(true).openFile(f);
      toast("Assignment created — link its folder at the top of the note");
    }
    function assignmentRow(parent, a, i) {
      const row = el("div", "kv-lrow kv-arow is-" + (a.status === "submitted" ? "submitted" : "open") + (a.processed ? " is-processed" : ""), parent);
      el("span", "kv-lrow-no", row, "A" + String(i + 1).padStart(2, "0"));
      // a triangle: outlined until the deliverable is processed into cards, then filled in the accent colour
      const sym = el("span", "kv-lrow-st", row, a.processed ? "▲" : "△"); sym.setAttribute("aria-label", a.processed ? "processed" : a.status);
      noteLink(row, a.title, a.path, "kv-lrow-title");
      // the deadline: click to change it, or to add one when the assignment has none yet
      const dl = el("button", "kv-lrow-date kv-arow-dl" + (a.deadline ? "" : " is-empty"), row, a.deadline ? fmtD(a.deadline) : "+ deadline");
      dl.setAttribute("aria-label", a.deadline ? `Due ${fmtD(a.deadline)} ${a.time} · click to change the deadline` : "No deadline yet · click to add one"); dl.title = dl.getAttribute("aria-label");
      dl.addEventListener("click", (e) => {
        e.stopPropagation();
        pickDate(dl, { date: a.deadline, time: a.time, withTime: true, title: "Deadline", clear: !!a.deadline }, async (d, t) => {
          await setFrontmatterLine(a.path, "deadline", d || "");
          await setFrontmatterLine(a.path, "deadline_time", `"${t || "23:59"}"`);
          toast(d ? `${a.title}: due ${fmtD(d)}` : `${a.title}: deadline removed`);
          setTimeout(render, 250);
        });
      });
      const left = a.deadline ? daysTo(a.deadline) : null;
      const aTopics = a.topics.filter((n) => byTitle[n]);
      const ainfo = el("span", "kv-lrow-info" + (left != null && left <= 3 && a.status !== "submitted" ? " is-nudge" : ""), row,
        a.processed ? `${aTopics.length} card${aTopics.length === 1 ? "" : "s"}` : a.status === "submitted" ? "submitted" : left == null ? "no deadline" : left < 0 ? "past deadline" : left === 0 ? "due today" : `${left} d left`);
      const act = el("button", "kv-lrow-act is-" + (a.processed ? "processed" : "draft"), row, "Folder");
      act.setAttribute("aria-label", a.folder ? `Open ${a.folder}` : "No folder linked yet: open the assignment and drop its folder on it");
      act.addEventListener("click", () => { if (!a.folder) { openNote(a.path); return; } try { require("electron").shell.openPath(a.folder); } catch (e) { window.open("file://" + encodeURI(a.folder)); } });
      const tools = el("span", "kv-lrow-tools", row);
      const del = iconBtn(tools, "Delete this assignment's notes in the vault (click twice; the folder outside the vault stays)", "✕", async () => {
        if (!del.classList.contains("is-armed")) {
          delMorph(del, true);
          clearTimeout(del.__t); del.__t = setTimeout(() => delMorph(del, false), 3000);
          return;
        }
        clearTimeout(del.__t);
        const f = app.vault.getAbstractFileByPath(a.path), dir = f?.parent;
        try { const target = dir && dir.name === a.title ? dir : f; await (app.fileManager.trashFile ? app.fileManager.trashFile(target) : app.vault.trash(target, true)); toast(`${a.title} moved to the trash`); } catch (e) { toast("Couldn't delete the assignment"); }
        setTimeout(render, 300);
      }, "kv-del-btn");
      // its cards, like a lecture's: click the card count
      if (a.processed && aTopics.length) cardFan(parent, row, ainfo, aTopics);
    }

    // ---- the exam-day forecast for a course's cards (null without a coming exam or cards)
    function forecastOf(own, lects, date) {
      if (!date || date < TODAY) return null;
      const live = own.filter((c) => !c.off); if (!live.length) return null;
      const exam = new Date(date + "T12:00").getTime();
      // per card: never reviewed → 0. Else how likely it was right last time (from the 15-point score: 13+ ≈ 95 %,
      // 10 ≈ 85 %, 7 ≈ 65 %, 4 ≈ 40 %), faded by the days until the exam. The fade uses the card's stability, at least
      // 2 days per review so far: in the last days before an exam the tutor caps intervals at 1 day, which says nothing
      // about how well the card is held.
      const recall = (c) => {
        if (!c.count || !c.lastReview) return 0;
        const s = +c.score || 0, p0 = s >= 13 ? 0.95 : s >= 10 ? 0.85 : s >= 7 ? 0.65 : s >= 4 ? 0.4 : 0.2;
        const el_ = Math.max(0, (exam - new Date(c.lastReview + "T12:00").getTime()) / 864e5);
        const S = Math.max(c.interval || 1, 2 * c.count);
        return p0 * Math.pow(0.9, el_ / S);
      };
      const r = new Map(live.map((c) => [c.title, recall(c)]));
      const pct = Math.round((100 * [...r.values()].reduce((a, x) => a + x, 0)) / live.length);
      const per = lects.map((l) => { const ts = (l.topics || []).map(linkName).filter((t) => r.has(t)); return ts.length ? { no: "L" + String(l.lecture || "?").padStart(2, "0"), pct: Math.round((100 * ts.reduce((a, t) => a + r.get(t), 0)) / ts.length) } : null; }).filter(Boolean);
      const weak = per.filter((x) => x.pct < pct).sort((a, b) => a.pct - b.pct).slice(0, 2);
      const never = live.filter((c) => !c.count).map((c) => c.title);
      return { pct, weak, lectures: per, never, total: live.length };
    }

    // ---- course files: exam_files and resources on the course note, as one-line lists of links
    function courseFiles(course) {
      const out = [], seen = new Set();
      for (const [key, tag] of [["exam_files", "exam"], ["resources", "resource"]]) {
        const v = course[key]; const list = Array.isArray(v) ? v : v ? [v] : [];
        for (const it of list) {
          const f = app.metadataCache.getFirstLinkpathDest(linkName(it), course.file.path);
          if (f && !seen.has(f.path)) { seen.add(f.path); out.push({ file: f, tag }); }
        }
      }
      return out;
    }
    async function setCourseFiles(course, list) {
      const line = (tag) => JSON.stringify(list.filter((x) => x.tag === tag).map((x) => `[[${x.file.name}]]`));
      await setFrontmatterLine(course.file.path, "exam_files", line("exam"));
      await setFrontmatterLine(course.file.path, "resources", line("resource"));
    }
    async function addCourseFiles(course, tag, given) {
      const picked = given || await new Promise((res) => {
        const inp = document.createElement("input"); inp.type = "file"; inp.multiple = true;
        inp.addEventListener("change", () => res([...(inp.files || [])])); inp.click();
      });
      if (!picked.length) return;
      const dir = `Slides/${course.file.name}`;
      if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir).catch(() => {});
      const list = courseFiles(course);
      for (const f of picked) {
        let path = `${dir}/${f.name.replace(/[\\/:#^|\[\]?*"<>]/g, "-")}`, n = 2;
        while (app.vault.getAbstractFileByPath(path)) { const dot = path.lastIndexOf("."); path = (dot > 0 ? path.slice(0, dot) : path).replace(/ \d+$/, "") + ` ${n++}` + (dot > 0 ? path.slice(dot) : ""); }
        const nf = await app.vault.createBinary(path, await f.arrayBuffer());
        list.push({ file: nf, tag });
      }
      await setCourseFiles(course, list);
      toast(`${picked.length} file${picked.length > 1 ? "s" : ""} added as ${tag === "exam" ? "old exam" : "resource"}${tag === "exam" ? " — the mock exam follows its style" : ""}`);
      setTimeout(render, 500);
    }
    function fileRow(parent, course, x) {
      const f = x.file, row = el("div", "kv-lrow kv-frow is-" + x.tag, parent);
      el("span", "kv-lrow-no", row, (f.extension || "").toUpperCase().slice(0, 4));
      // the symbol is the tag: ◆ old exam, ◇ resource — click it to switch
      const sym = el("span", "kv-lrow-st kv-frow-tagsym", row, x.tag === "exam" ? "◆" : "◇");
      sym.setAttribute("aria-label", `${x.tag === "exam" ? "Old exam" : "Resource"} · click to make it ${x.tag === "exam" ? "a resource" : "an old exam"}`); sym.title = sym.getAttribute("aria-label");
      sym.addEventListener("click", async (e) => {
        e.stopPropagation();
        const list = courseFiles(course).map((y) => (y.file === f ? { ...y, tag: y.tag === "exam" ? "resource" : "exam" } : y));
        await setCourseFiles(course, list); setTimeout(render, 400);
      });
      const tl = el("a", "kv-lrow-title", row, f.basename); tl.href = "#";
      tl.addEventListener("click", (e) => { e.preventDefault(); f.extension === "md" ? openNote(f.path, e) : openSide(f); });
      el("span", "kv-lrow-date", row, fmtD(new Date(f.stat.ctime).toISOString().slice(0, 10)));
      el("span", "kv-lrow-info", row, x.tag === "exam" ? "sets the mock style" : "");
      // the action: open it (PDFs beside the dashboard, anything else in its own app)
      const act = el("button", "kv-lrow-act is-open", row, "Open");
      act.setAttribute("aria-label", `Open ${f.name}`);
      act.addEventListener("click", () => { if (f.extension === "md") openNote(f.path); else if (f.extension === "pdf") openSide(f); else app.openWithDefaultApp?.(f.path); });
      const tools = el("span", "kv-lrow-tools", row);
      const del = iconBtn(tools, "Remove this file (click twice; it goes to the trash)", "✕", async () => {
        if (!del.classList.contains("is-armed")) {
          delMorph(del, true);
          clearTimeout(del.__t); del.__t = setTimeout(() => delMorph(del, false), 3000);
          return;
        }
        clearTimeout(del.__t);
        await setCourseFiles(course, courseFiles(course).filter((y) => y.file !== f));
        try { await (app.fileManager.trashFile ? app.fileManager.trashFile(f) : app.vault.trash(f, true)); toast(`${f.name} moved to the trash`); } catch (e) { toast("Couldn't delete the file"); }
        setTimeout(render, 300);
      }, "kv-del-btn");
    }

    async function newLecture(course, lects, title) {
      if (!title) { toast("Give the lecture a title first"); return; }
      const name = course.file.name, no = nextNo(lects), nn = String(no).padStart(2, "0");
      const safe = title.replace(/[\\/:#^|\[\]?*"<>]/g, "-").trim();
      const path = `${course.file.folder}/${name} L${nn} - ${safe}.md`;
      if (app.vault.getAbstractFileByPath(path)) { toast("That lecture note already exists"); return; }
      const deg = String(course.degree?.path || course.degree || "").replace(/^.*\//, "").replace(/\.md$/, "").replace(/^\[\[|\]\]$/g, "");
      const fm = [
        "---", "type: lecture", `degree: "[[${deg}]]"`, `semester: ${course.semester}`, `semester_no: ${course.semester_no}`,
        `course: "[[${name}]]"`, `lecture: ${no}`, `date: ${TODAY}`, "slides: []", "topics: []", `language: ${course.language || CFG.language || "en"}`,
        "source: obsidian", "status: draft", "processed: false", "---",
      ].join("\n");
      const body = `\n# ${title}\n\n## Notes\n\n- \n\n## Summary\n\n\n## Key terms\n\n\n## Seed cards\n\n\n## Slides digest\n\n_Filled in when the lecture is processed._\n`;
      const file = await app.vault.create(path, fm + body);
      const cf = app.vault.getAbstractFileByPath(course.file.path);
      if (cf) await app.vault.process(cf, (t) => /^## Lectures\n/m.test(t) ? t.replace(/(^## Lectures\n\n?(?:- .*\n)*)/m, (m) => m.replace(/\n*$/, "\n") + `- [[${name} L${nn} - ${safe}]]\n`) : t + `\n## Lectures\n\n- [[${name} L${nn} - ${safe}]]\n`);
      await app.workspace.getLeaf(true).openFile(file);
      toast(`Created L${nn} — add the slides with the slides button in the lecture header, or drop the file onto it`);
    }

    async function tidySlides(course, l) {
      const file = app.vault.getAbstractFileByPath(l.file.path);
      if (!file) return [];
      const text = await app.vault.read(file);
      const target = `Slides/${course.file.name}`;
      if (!app.vault.getAbstractFileByPath(target)) await app.vault.createFolder(target).catch(() => {});
      const names = new Set();
      for (const m of text.matchAll(/!?\[\[([^\]|#]+\.pdf)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/gi)) {
        const f = app.metadataCache.getFirstLinkpathDest(m[1], l.file.path);
        if (!f) continue;
        if (f.parent?.path !== target) {
          let dest = `${target}/${f.name}`;
          if (app.vault.getAbstractFileByPath(dest)) dest = `${target}/${f.basename} (L${l.lecture}).pdf`;
          await app.fileManager.renameFile(f, dest);
        }
        names.add(f.name); // after renameFile, f.name is the filed name
      }
      await app.vault.process(file, (t) => {
        t = t.replace(/!(\[\[[^\]]+\.pdf(?:#[^\]]*)?\]\])/gi, "$1"); // embeds become plain links that open in Obsidian
        if (!names.size) return t; // slides added from the header live only in the frontmatter: keep them
        const list = JSON.stringify([...names].map((n) => `[[${n}]]`));
        return /^slides:.*$/m.test(t) ? t.replace(/^slides:.*$/m, `slides: ${list}`) : t;
      });
      return [...names];
    }
    async function finishLecture(course, l, how = "digest") {
      const slides = await tidySlides(course, l);
      if (l.status !== "finished") await setFrontmatterLine(l.file.path, "status", "finished");
      await copy(`/${how} ${l.file.name}`, how === "digest" ? "Digest" : "Processing");
      toast(`L${l.lecture} finished${slides.length ? ` · ${slides.length} slide deck${slides.length > 1 ? "s" : ""} filed` : ""} — ${how === "digest" ? "/digest copied: summarise it, then it is processed" : "/process copied (AI only)"}`);
      setTimeout(render, 700);
    }
    async function openSide(f) {
      const leaf = app.workspace.getLeaf("split", "vertical");
      await leaf.openFile(f);
    }
  }

  function semesterSetup(wrap) {
    const t = el("div", "kv-tile kv-panel kv-setup", wrap);
    el("h3", "", t, "Set up the current semester");
    el("div", "kv-panel-sub", t, "Where new courses and lecture notes of this semester should live. Saved to _meta/dashboard/current.json.");
    const degrees = [...new Set(dv.pages('"Degrees"').where((p) => p.type === "course").array().map((p) => p.file.path.split("/")[1]))];
    const form = el("div", "kv-setup-form", t);
    const field = (label, elx) => { const l = el("label", "kv-field", form); el("span", "", l, label); l.appendChild(elx); return elx; };
    const dsel = field("Degree", el("select", "dropdown"));
    for (const d of degrees) el("option", "", dsel, d).value = d;
    dsel.value = degrees.find((d) => d.includes("M.Sc.")) || degrees[0];
    const nextNo_ = CFG && CFG.archived ? (+CFG.semester_no || 0) + 1 : (CFG ? CFG.semester_no : 3);
    if (CFG && CFG.degree) dsel.value = CFG.degree;
    const sf = field("Semester folder", el("input", "")); sf.value = CFG && CFG.archived ? `Semester ${nextNo_} ()` : (CFG ? CFG.semesterFolder : "Semester 1");
    const sc = field("Semester code", el("input", "")); sc.value = CFG && CFG.archived ? "" : (CFG ? CFG.semester : "");
    const sn = field("Semester no.", el("input", "")); sn.value = String(nextNo_ || "");
    const lang = field("Note language", el("select", "dropdown"));
    for (const x of ["en", "de"]) el("option", "", lang, x).value = x;
    const save = el("button", "kv-primary", t, "Save");
    save.addEventListener("click", async () => {
      CFG = { degree: dsel.value, semesterFolder: sf.value.trim(), semester: sc.value.trim(), semester_no: +sn.value || null, language: lang.value, label: sf.value.trim() };
      await app.vault.adapter.write("_meta/dashboard/current.json", JSON.stringify(CFG, null, 2));
      const dir = `Degrees/${CFG.degree}/${CFG.semesterFolder}`;
      if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir).catch(() => {});
      toast("Current semester saved");
      render();
    });
  }

  async function newCourse(host) {
    if (!CFG) { toast("Set up the current semester first"); return; }
    document.querySelectorAll(".kv-newcourse").forEach((x) => x.remove());
    const box = el("div", "kv-tile kv-panel kv-newcourse" + (host ? " kv-sem-pop" : ""), host || root);
    if (!host) root.insertBefore(box, root.children[1]);
    el("h3", "", box, "New course");
    const row = el("div", "kv-new-lecture", box);
    const ni = el("input", "kv-search", row); ni.placeholder = "Course name…";
    const ok = el("button", "kv-primary", row, "Create");
    ni.focus();
    const go = async () => {
      const name = ni.value.trim().replace(/[\\/:#^|\[\]?*"<>]/g, "-");
      if (!name) return;
      const dir = `Degrees/${CFG.degree}/${CFG.semesterFolder}/${name}`;
      if (app.vault.getAbstractFileByPath(`${dir}/${name}.md`)) { toast("That course already exists"); return; }
      await app.vault.createFolder(dir).catch(() => {});
      const fm = ["---", "type: course", `degree: "[[${CFG.degree}]]"`, `semester: ${CFG.semester}`, `semester_no: ${CFG.semester_no}`,
        "interest: normal", "current: true", "exam_date:", `language: ${CFG.language || "en"}`, "source: obsidian", "processed: false", "---"].join("\n");
      await app.vault.create(`${dir}/${name}.md`, fm + `\n# ${name}\n\n## Info\n\n- Lecturer: \n- Schedule: \n- Exam: \n\n## Lectures\n\n## Topics\n`);
      toast(`Course "${name}" created`);
      store.set("sem-pos", JSON.stringify({ day: TODAY, view: "", name }));
      render();
    };
    ok.addEventListener("click", go);
    ni.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  }

  // edge pick: weighted towards what you care about: starred cards and cards linked to many starred ones
  const nbrs = new Map(cards.map((c) => [c.title, new Set()]));
  for (const c of cards) for (const t of c.related) if (nbrs.has(t) && t !== c.title) { nbrs.get(c.title).add(t); nbrs.get(t).add(c.title); }
  const starredLinks = (c) => [...nbrs.get(c.title)].filter((t) => byTitle[t]?.interest === "starred").length;
  const EDGE = (() => {
    const w = active.map((c) => (c.interest === "less" ? 0.3 : 1) * (1 + (c.interest === "starred" ? 4 : 0) + 1.5 * Math.min(starredLinks(c), 6)));
    let x = rng("edge-" + TODAY + "-" + S.edgeSeed)() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < active.length; i++) { x -= w[i]; if (x <= 0) return active[i]; }
    return active[active.length - 1];
  })();
  const EXAMSTATE = {};

  // ---------- shared state for the tutor (read by `tutor.py today`)
  function saveState() {
    const prev = window.__kvPrevState && window.__kvPrevState.date === TODAY ? window.__kvPrevState : {};
    const qstate = {
        mode, structure: structure.kind, hub: structure.hub ? structure.hub.title : null,
        cards: ALLQ.map((q, i) => ({ title: q.c.title, why: q.why, role: q.role || null, links_from: q.from ? q.from.title : null,
          shared_courses: q.from ? q.c.courses.filter((k) => q.from.courses.includes(k)) : [] })).filter((x, i) => i < BASE || DRAWN.includes(i)),
        all: ALLQ.map((q) => ({ title: q.c.title, why: q.why, role: q.role || null, links_from: q.from ? q.from.title : null })), minutes: MINUTES,
    };
    const state = {
      date: TODAY,
      queue: qstate,
      queues: { ...(prev.queues || {}), [QKEY]: qstate },
      edge: EDGE ? EDGE.title : null,
      exam: Object.keys(EXAMSTATE).length ? EXAMSTATE : prev.exam || {},
    };
    const json = JSON.stringify(state, null, 1);
    if (json === window.__kvLastState) return;
    window.__kvLastState = json; window.__kvPrevState = state;
    app.vault.adapter.write("_meta/dashboard/state.json", json).catch(() => {});
  }

  // ================================================================ layout
  // header
  const head = el("div", "kv-head kv-main-head", root); // the same on every tab: greeting | tabs, then the date line
  const hl = el("div", "", head);
  const hour = new Date().getHours();
  const greetText = `${hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}${KV.name ? ", " + KV.name : ""}`;
  const greet = el("div", "kv-greet", hl, greetText);
  // boot line: on the first open of the day the greeting types itself like a terminal prompt, once
  if (store.get("boot-day", "") !== TODAY && !document.body.classList.contains("knut-motion-still")) {
    store.set("boot-day", TODAY);
    greet.textContent = "";
    const pre = el("span", "kv-boot-pre", greet, "knut › "), txt = el("span", "", greet), caret = el("span", "kv-boot-caret", greet);
    let i = 0;
    const type = () => {
      if (!greet.isConnected) return;
      txt.textContent = greetText.slice(0, ++i);
      if (i < greetText.length) setTimeout(type, 34 + Math.random() * 30);
      else setTimeout(() => { caret.remove(); pre.classList.add("is-out"); setTimeout(() => pre.remove(), 600); }, 700);
    };
    setTimeout(type, 260);
  }
  const nNew = queue.filter((q) => q.why === "new").length;
  const subLine = el("div", "kv-sub", hl, `${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${dueCards.length} due · ${nNew} new today`);
  // digest nudge on the Review date line: quiet, until clicked (which copies /digest and hides it for the day)
  if (store.get("tab", "review") === "review" && CFG && store.get("nudge-hidden", "") !== TODAY) digestNudges().then((list) => {
    if (!list.length || !subLine.isConnected) return;
    const n = el("span", "kv-sub-nudge", subLine, ` · ${list.length} lecture${list.length === 1 ? "" : "s"} to digest, oldest ${list[0].age} d`);
    n.setAttribute("aria-label", "Copy /digest for the oldest one");
    n.addEventListener("click", () => { store.set("nudge-hidden", TODAY); copy(`/digest ${list[0].l.file.name}`, "Digest"); n.remove(); });
  });
  const TAB = store.get("tab", "review");
  ["review", "semester", "dailies", "explore"].forEach((k) => root.classList.toggle("kv-tab-" + k, TAB === k));
  // the ticker can be switched off per tab in the plugin settings: the strip stays as a blank placeholder, so the
  // header keeps its spacing and the switch animation still plays over it
  root.classList.toggle("kv-ticker-off", window.knut?.settings?.tickers?.[TAB] === false);
  window.__kvDashRerender = async (reloadConfig) => { if (reloadConfig) await loadKV(); if (root.isConnected) render(); }; // the plugin settings redraw the dashboard
  // the tab switcher: one pill slides to the chosen tab, then only the page below changes (the header row stays put)
  const tabs = el("div", "kv-seg kv-tabs", head);
  const ind = el("span", "kv-tab-ind is-still", tabs);
  const moveInd = (b) => { if (!b || !b.offsetWidth) return; ind.style.width = b.offsetWidth + "px"; ind.style.transform = `translateX(${b.offsetLeft - 3}px)`; };
  let switching = false;
  for (const [k, label] of [["review", "Review"], ["semester", CFG?.thesis?.on ? "Thesis" : "This semester"], ["dailies", "Dailies"], ["explore", "Explore"]]) {
    const b = el("button", TAB === k ? "is-on" : "", tabs, label);
    b.dataset.k = k;
    b.addEventListener("click", () => {
      if (k === TAB || switching) return; switching = true;
      [...tabs.querySelectorAll("button")].forEach((x) => x.classList.toggle("is-on", x === b));
      ind.classList.remove("is-still"); moveInd(b);
      head.querySelector(".kv-head-opt")?.classList.add("is-out");
      // only the page under the header fades: out while the pill slides, then the new tab fades in (the header is
      // rebuilt identically in the same frame, so it never flickers)
      const still = document.body.classList.contains("knut-motion-still");
      const swap = () => {
        store.set("tab", k); render();
        root.classList.remove("kv-switch-out");
        if (!still) { root.classList.add("kv-switch-in"); setTimeout(() => root.classList.remove("kv-switch-in"), 360); }
      };
      if (still) { swap(); return; }
      root.classList.add("kv-switch-out");
      // the ticker is a little LED screen: pixels light up from the middle out to the edges, the numbers change
      // underneath, then the pixels go out from the edges back to the middle
      const tk = root.querySelector(".kv-ticker");
      if (tk) tickerPixels(tk.getBoundingClientRect(), swap); else setTimeout(swap, 300);
    });
  }
  // place the pill on the current tab without animating (fonts may still be loading: place it again when they are)
  const placeInd = () => moveInd(tabs.querySelector("button.is-on"));
  placeInd(); requestAnimationFrame(placeInd); document.fonts?.ready?.then(placeInd);
  if (window.ResizeObserver) new ResizeObserver(placeInd).observe(tabs);
  if (TAB === "dailies") {
    const sub = hl.querySelector(".kv-sub");
    renderDailies(sub);
    return;
  }
  if (TAB === "semester" && CFG?.thesis?.on) { // thesis mode: the Thesis tab (_meta/dashboard/thesis/) takes the semester's place
    head.querySelector(".kv-head-opt")?.remove();
    dv.view("_meta/dashboard/thesis", { app, root, head, CFG, KV, el, toast, pickDate, copy, store, TODAY, noteScroller, render,
      saveCfg: () => app.vault.adapter.write("_meta/dashboard/current.json", JSON.stringify(CFG, null, 2)) });
    saveState();
    return;
  }
  if (TAB === "semester") {
    const sub = hl.querySelector(".kv-sub");
    if (sub && CFG) {
      const dir = `Degrees/${CFG.degree}/${CFG.semesterFolder}`;
      const cs = dv.pages(`"${dir}"`).where((p) => p.type === "course").array();
      sub.textContent = `${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${CFG.label || CFG.semesterFolder} · ${cs.length} course${cs.length === 1 ? "" : "s"}`;
    }
    renderSemester();
    saveState();
    return;
  }
  // stat tiles
  const reviewed = cards.filter((c) => c.count > 0).length;
  const scored = cards.filter((c) => c.score != null && c.score !== "");
  const stats = [
    ["Due today", dueCards.length, dueCards.length ? "cards waiting" : "nothing overdue"],
    ["Reviewed", reviewed, `of ${cards.length} · ${Math.round((100 * reviewed) / cards.length)}%`],
    ["Streak", streak(), streak() === 1 ? "day" : "days"],
    ["Sessions", sessions.length, sessions.length ? `last ${sessions.map((s) => s.date).sort().pop()}` : "none yet"],
    (() => {
      const total = sessions.reduce((s, x) => s + x.minutes, 0);
      const weekAgo = new Date(TODAY); weekAgo.setDate(weekAgo.getDate() - 6);
      const week = sessions.filter((x) => x.date >= weekAgo.toISOString().slice(0, 10)).reduce((s, x) => s + x.minutes, 0);
      const today = sessions.filter((x) => x.date === TODAY).reduce((s, x) => s + x.minutes, 0);
      const short = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m}m`);
      return ["Time studied", total ? fmtMin(total).replace(" h ", "h ").replace(" m", "m") : "–", total ? `today ${short(today)} · week ${short(week)}` : "recorded when a session ends"];
    })(),
  ];
  const sg = el("div", "kv-stats", root);
  for (const [label, value, note] of stats) {
    const t = el("div", "kv-tile kv-stat", sg);
    el("div", "kv-stat-label", t, label);
    el("div", "kv-stat-value", t, String(value));
    el("div", "kv-stat-note", t, note);
  }
  // average score (15-point scale) with its trend over sessions
  {
    const avg = avgOf(active);
    const nScored = active.filter((c) => c.count > 0 && c.score != null && c.score !== "").length;
    const t = el("div", "kv-tile kv-stat kv-stat-wide", sg);
    const left = el("div", "kv-stat-main", t);
    el("div", "kv-stat-label", left, "Average score");
    const v = el("div", "kv-stat-value", left, avg == null ? "–" : avg.toFixed(1));
    if (avg != null) el("span", "kv-stat-unit", v, " / 15");
    el("div", "kv-stat-note", left, avg == null ? "after your first scored card" : `${nScored} card${nScored === 1 ? "" : "s"} scored`);
    const plot = el("div", "kv-spark", t);
    drawTrend(plot);
    const timeTile = [...sg.children].find((x) => x.firstChild && x.firstChild.textContent === "Time studied");
    if (timeTile) sg.appendChild(timeTile);
  }

  async function drawTrend(box) {
    const sorted = sessions.slice().sort((a, b) => (a.date + a.started).localeCompare(b.date + b.started));
    const last = {}; const pts = [];
    for (const s of sorted) {
      const f = app.vault.getAbstractFileByPath(s.path); if (!f) continue;
      let t = ""; try { t = await app.vault.cachedRead(f); } catch (e) { continue; }
      const own = [];
      for (const m of t.matchAll(/^\| \[\[([^\]]+)\]\] \| (\d{1,2}) \|/gm)) { last[m[1]] = +m[2]; own.push(+m[2]); }
      if (!own.length) continue;
      const vals = Object.values(last);
      pts.push({ date: s.date, run: vals.reduce((a, b) => a + b, 0) / vals.length, sess: own.reduce((a, b) => a + b, 0) / own.length });
    }
    box.innerHTML = "";
    if (!pts.length) { el("div", "kv-spark-empty", box, "trend appears after your first session"); return; }
    const W = 240, H = 64, P = 4;
    const x = (i) => (pts.length === 1 ? W / 2 : P + (i * (W - 2 * P)) / (pts.length - 1));
    const y = (v) => H - P - (v / 15) * (H - 2 * P);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("class", "kv-spark-svg");
    svg.appendChild(Object.assign(document.createElementNS(ns, "title"), { textContent: "Line: overall average after each session · dots: each session's own average" }));
    svg.setAttribute("aria-label", `Average score over ${pts.length} session${pts.length === 1 ? "" : "s"}`);
    const add = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); svg.appendChild(e); return e; };
    for (const g of [7, 10, 13]) add("line", { x1: 0, x2: W, y1: y(g), y2: y(g), class: "kv-spark-grid" });
    if (pts.length > 1) {
      const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.run).toFixed(1)}`).join(" ");
      add("path", { d: d + ` L${x(pts.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z`, class: "kv-spark-area" });
      add("path", { d, class: "kv-spark-line" });
    }
    pts.forEach((p, i) => add("circle", { cx: x(i), cy: y(p.sess), r: 1.8, class: "kv-spark-sess" }).appendChild(Object.assign(document.createElementNS(ns, "title"), { textContent: `${p.date}: session ⌀ ${p.sess.toFixed(1)}` })));
    add("circle", { cx: x(pts.length - 1), cy: y(pts[pts.length - 1].run), r: 3, class: "kv-spark-dot" });
    box.appendChild(svg);
    const lab = el("div", "kv-spark-labels", box);
    el("span", "", lab, pts[0].date.slice(5).split("-").reverse().join("."));
    el("span", "", lab, pts[pts.length - 1].date.slice(5).split("-").reverse().join("."));
  }

  // today's queue
  const qsec = el("section", "kv-section", root);
  const qh = el("div", "kv-section-head", qsec);
  el("h3", "", qh, "Today's queue");
  const nDone = queue.filter((q) => studiedToday(q.c)).length;
  el("span", "kv-hint", qh, `${structure.kind === "hub" ? "hub" : structure.kind === "chain" ? "chain" : "unconnected"} · ${MINUTES >= 60 ? `1 h ${String(MINUTES - 60).padStart(2, "0")}` : MINUTES + " min"}${nDone ? ` · ${nDone}/${queue.length} studied today` : ""}`);
  const qtools = el("div", "kv-queue-tools", qh); // new theme · short/long · start
  // a new theme: the dice throws today's set away (there is no way back to it)
  {
    // three new themes a day: each throw counts up (a fixed count kept the same cached set after the first throw)
    const MAX_REROLL = 3, left = Math.max(0, MAX_REROLL - REROLL);
    const dice = el("button", "kv-dice kv-reroll", qtools); dice.innerHTML = ICON.dice;
    const tip = left ? `New theme: deal a different connected set for today (${left} of ${MAX_REROLL} left today)` : `No new themes left today (${MAX_REROLL} of ${MAX_REROLL} used) · tomorrow brings three more`;
    dice.setAttribute("aria-label", tip); dice.title = tip;
    dice.disabled = !left;
    dice.addEventListener("click", () => {
      if (+store.get("reroll-" + TODAY, 0) >= MAX_REROLL) return;
      const used = new Set(JSON.parse(store.get("used-" + TODAY + mode, "[]") || "[]"));
      for (const q of queue) if (q.role === "hub" || q.role === "1") used.add(q.c.title);
      used.add(queue[0]?.c.title);
      store.set("used-" + TODAY + mode, JSON.stringify([...used].filter(Boolean)));
      store.set("reroll-" + TODAY, String(Math.min(MAX_REROLL, (+store.get("reroll-" + TODAY, 0) || 0) + 1)));
      render();
    });
  }
  const thread = el("div", "kv-thread", qsec);
  if (structure.kind === "hub") {
    el("span", "kv-thread-label", thread, "Around");
    noteLink(thread, structure.hub.title, structure.hub.path, "kv-thread-hub");
    el("span", "kv-thread-sep", thread, ":");
    queue.slice(1).forEach((q, i) => { if (i) el("span", "kv-thread-sep", thread, "·"); noteLink(thread, q.c.title, q.c.path); });
  } else if (structure.kind === "chain") {
    queue.forEach((q, i) => { if (i) el("span", "kv-thread-sep", thread, "→"); noteLink(thread, q.c.title, q.c.path); });
  }
  const qg = el("div", "kv-grid kv-grid-queue", qsec);
  if (!queue.length) el("div", "kv-empty", qg, "Nothing to review today.");
  for (const q of queue) {
    const i = ALLQ.indexOf(q), t = tile(qg, q.c, { role: q.role, why: q.why });
    if (i >= BASE) { // a drawn card: a small button under it puts it back into the deck (−15 min)
      t.classList.add("is-drawn");
      const back = el("button", "kv-putback", t, "↩ put back · −15 min");
      back.addEventListener("click", (e) => { e.stopPropagation(); store.set("drawn-" + TODAY, JSON.stringify(DRAWN.filter((x) => x !== i))); render(); });
    }
  }
  const undrawn = [...Array(SIZE).keys()].filter((i) => i >= BASE && i < ALLQ.length && !DRAWN.includes(i));
  fillSwell(qg, undrawn.length ? { label: "Draw a card · +15 min", onPick: () => { store.set("drawn-" + TODAY, JSON.stringify([...DRAWN, undrawn[0]])); render(); } } : null, SIZE);
  const leftDue = dueCards.filter((c) => !queue.some((q) => q.c === c)).length;
  if (leftDue) el("div", "kv-hint kv-more-note", qsec, `${leftDue} more due card${leftDue > 1 ? "s" : ""} wait for a later session.`);
  const todaysSessions = sessions.filter((s) => s.date === TODAY);
  if (false && todaysSessions.length) { // the Recap today button is retired from the queue bar
    const rc = el("button", "kv-reroll", qtools, "Recap today");
    rc.setAttribute("aria-label", "Recall what you learned today and build the day's summary");
    rc.addEventListener("click", () => launch("/recap", "Recap", "Recap · today", [...new Set(todaysSessions.flatMap((s) => s.topics))].filter((t) => byTitle[t]).map((t) => ({ title: t, why: "today" }))));
  }
  const start = el("button", "kv-primary kv-qstart", qtools, "Start session");
  start.addEventListener("click", () => launch("/review", "Session",
    `Today's queue · ${structure.kind === "hub" && structure.hub ? `hub: ${structure.hub.title}` : structure.kind}`,
    queue.map((q) => ({ title: q.c.title, role: q.role || null, why: q.why, links_from: q.from ? q.from.title : null }))));


  // activity + degree gauges in one row
  const prow = el("div", "kv-progress-row", root);
  const act = el("section", "kv-tile kv-panel kv-activity", prow);
  el("h3", "", act, "Activity");
  const actSub = el("div", "kv-panel-sub", act, "Study time per day");
  const heatWrap = el("div", "kv-heat-wrap", act);
  const heat = el("div", "kv-heat", heatWrap);
  const perDay = {};
  for (const s of sessions) perDay[s.date] = (perDay[s.date] || 0) + (s.minutes || 0);
  const studyDays = Object.keys(perDay).filter((k) => k);
  const lvl = (m) => (m == null ? 0 : m === 0 ? 1 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4); // a session without recorded time still shows
  {
    const ast = el("div", "kv-act-stats", act);
    const timed = studyDays.filter((k) => perDay[k] > 0);
    const avgDay = timed.length ? Math.round(timed.reduce((a, k) => a + perDay[k], 0) / timed.length) : 0;
    const best = timed.sort((a, b) => perDay[b] - perDay[a])[0];
    const box = (label, value, note) => { const b = el("div", "kv-act-stat", ast); el("div", "kv-act-val", b, value); el("div", "kv-act-lab", b, label); if (note) el("div", "kv-act-lab kv-act-note", b, note); };
    box("per study day", avgDay ? "⌀ " + fmtMin(avgDay) : "–", timed.length ? `${timed.length} day${timed.length === 1 ? "" : "s"}` : "");
    box("longest day", best ? fmtMin(perDay[best]) : "–", best ? new Date(best).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
  }
  // week in dots: on Sunday and Monday the panel adds the week just done (Mon–Sun)
  {
    const now = new Date(TODAY), dow = now.getDay(); // 0 = Sunday
    if (dow === 0 || dow === 1) {
      const end = new Date(now); if (dow === 1) end.setDate(end.getDate() - 1); // Monday shows the week that ended yesterday
      const startD = new Date(end); startD.setDate(startD.getDate() - 6);
      const a0 = startD.toISOString().slice(0, 10), a1 = end.toISOString().slice(0, 10);
      const wk = sessions.filter((x) => x.date >= a0 && x.date <= a1);
      const titles = [...new Set(wk.flatMap((x) => x.topics))].filter((t) => byTitle[t]);
      const learned = titles.filter((t) => byTitle[t].count === 1 && byTitle[t].lastReview >= a0).length;
      const solid = titles.filter((t) => byTitle[t].count > 0 && +byTitle[t].score >= 8).length;
      const mins = wk.reduce((m, x) => m + (x.minutes || 0), 0);
      const w = el("div", "kv-week", act);
      const wh = el("div", "kv-week-head", w);
      el("span", "kv-week-title", wh, "This week");
      el("span", "kv-week-range", wh, `${startD.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${end.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`);
      const nums = el("div", "kv-week-nums", w);
      const num = (v, l) => { const b = el("div", "kv-week-num", nums); el("div", "kv-week-v", b, String(v)); el("div", "kv-week-l", b, l); };
      num(learned, "cards learned"); num(`${solid}/${titles.length}`, "now solid"); num(mins ? fmtMin(mins) : "–", "studied");
      if (titles.length && window.knut?.seal) {
        const grid = el("div", "kv-week-seals", w);
        for (const t of titles.slice(0, 40)) {
          const sl = el("span", "kv-week-seal" + (+byTitle[t].score >= 8 ? " is-solid" : ""), grid);
          sl.style.setProperty("--seal", `url(${window.knut.seal(t)})`); sl.setAttribute("aria-label", t); sl.title = t;
        }
      }
    }
  }
  const drawHeat = () => {
    heat.innerHTML = "";
    // the calendar fills its box: cell size from the box's height (7 rows), as many weeks as fit the width
    const w = heatWrap.clientWidth || 260, h = heatWrap.clientHeight || 120;
    const GAP = w > 420 ? 4 : 3;
    const cell = Math.max(9, Math.min(22, Math.floor((h - 6 * GAP) / 7)));
    const weeks = Math.max(6, Math.min(53, Math.floor((w + GAP) / (cell + GAP))));
    heat.style.gridTemplateColumns = `repeat(${weeks}, ${cell}px)`;
    heat.style.gridTemplateRows = `repeat(7, ${cell}px)`;
    heat.style.gap = GAP + "px";
    heat.dataset.w = `${w}x${h}`;
    actSub.textContent = `Study time per day, last ${weeks} weeks`;
    const end = new Date(TODAY);
    const startDay = new Date(end); startDay.setDate(end.getDate() - ((end.getDay() + 6) % 7) - 7 * (weeks - 1));
    // LED matrix: each day a round dot, bigger and brighter with more study; the first open of the day boots it column by column
    heat.classList.add("kv-led");
    if (store.get("led-boot", "") !== TODAY) { heat.classList.add("is-boot"); store.set("led-boot", TODAY); setTimeout(() => heat.classList.remove("is-boot"), 1400); }
    let i = 0;
    for (let d = new Date(startDay); d <= end; d.setDate(d.getDate() + 1), i++) {
      const k = d.toISOString().slice(0, 10); const m = perDay[k];
      const cell = el("span", "kv-heat-cell kv-l" + lvl(m) + (k === TODAY ? " is-today" : ""), heat);
      cell.style.setProperty("--col", String(Math.floor(i / 7)));
      cell.style.setProperty("--cols", String(weeks));
      cell.title = `${k}: ${m == null ? "no study" : m ? fmtMin(m) : "session, time not recorded"}`;
      cell.setAttribute("aria-label", cell.title);
    }
  };
  drawHeat(); requestAnimationFrame(drawHeat);
  if (window.ResizeObserver) new ResizeObserver(() => { if (heat.isConnected && `${heatWrap.clientWidth}x${heatWrap.clientHeight}` !== heat.dataset.w) drawHeat(); }).observe(heatWrap);
  const legend = el("div", "kv-heat-legend", act);
  el("span", "", legend, "0");
  for (let i = 0; i <= 4; i++) { const c = el("span", "kv-heat-cell kv-l" + i, legend); c.title = ["no study", "< 30 min", "30–60 min", "1–2 h", "2 h +"][i]; }
  el("span", "", legend, "2 h+");

  // scores by subject area (3x3): average last score of reviewed cards, ignored courses and cards excluded
  const catTile = el("section", "kv-tile kv-panel kv-cats", prow);
  el("h3", "", catTile, "Scores by area");
  const cgrid = el("div", "kv-cat-grid", catTile);
  const catStats = (list) => {
    const rev = list.filter((c) => c.count > 0 && c.score != null && c.score !== "");
    return { n: list.length, r: rev.length, avg: rev.length ? rev.reduce((s, c) => s + +c.score, 0) / rev.length : null };
  };
  // mastery level of a card, shared by the area dots and the mastery map
  function mLevel(c) { return c.count === 0 || c.score == null || c.score === "" ? 0 : +c.score < 7 ? 1 : +c.score < 10 ? 2 : +c.score < 13 ? 3 : 4; }
  const catCell = (name, list) => {
    const st = catStats(list);
    const cell = el("div", "kv-cat", cgrid);
    cell.setAttribute("aria-label", `${name}: ${st.avg == null ? "not reviewed yet" : "average " + st.avg.toFixed(1) + " / 15"} · ${st.r} of ${st.n} cards reviewed`);
    el("div", "kv-cat-name", cell, name).setAttribute("lang", "en"); // lets long names hyphenate when tight
    const v = el("div", "kv-cat-val", cell, st.avg == null ? "–" : st.avg.toFixed(1));
    // a plain bar filled to the area's average (glowing); a click opens the mastery map there
    const bar = el("div", "kv-cat-bar", cell);
    const f = el("span", "kv-cat-fill", bar); f.style.width = st.avg == null ? "0" : `${(100 * st.avg) / 15}%`;
    cell.classList.add("is-link"); cell.setAttribute("role", "button"); cell.tabIndex = 0;
    const openMap = () => { S.view = "map"; S.focusArea = name; render(); };
    cell.addEventListener("click", openMap); cell.addEventListener("keydown", (e) => { if (e.key === "Enter") openMap(); });
    el("div", "kv-cat-n", cell, `${st.r}/${st.n}`);
  };
  for (const [name, courses, re] of CATEGORIES) catCell(name, active.filter((c) => c.courses.some((k) => courses.includes(k)) || (re && re.test(c.title))));
  catCell("All areas", active); // the tenth tile: everything together (fills the 2 × 5 grid on the Review screen)

  const gcol = el("div", "kv-gauge-col", prow);
  for (const [deg, label] of [["B.Sc.", (KV.degreeLabels || {})["B.Sc."] || "Bachelor"], ["M.Sc.", (KV.degreeLabels || {})["M.Sc."] || "Master"]]) {
    const own = cards.filter((c) => c.degrees.includes(deg));
    const done = own.filter((c) => c.count > 0).length;
    const g = el("section", "kv-tile kv-panel kv-gauge kv-gauge-row", gcol);
    const gl = el("div", "kv-gauge-arc", g);
    gauge(gl, done, own.length, `${own.length ? Math.round((100 * done) / own.length) : 0}% reviewed`);
    const gr = el("div", "kv-gauge-info", g);
    el("h3", "", gr, deg);
    el("div", "kv-panel-sub kv-gauge-sub", gr, label);
    const da = avgOf(own.filter((c) => !c.off));
    const sc = el("div", "kv-gauge-score", gr);
    el("span", "kv-gauge-score-val", sc, da == null ? "–" : da.toFixed(1));
    el("span", "kv-gauge-score-lab", sc, da == null ? "no scores yet" : "/ 15 average");
  }

  // edge knowledge + recent sessions
  const cols = el("div", "kv-cols", root);
  const edge = el("section", "kv-tile kv-panel kv-edge", cols);
  el("h3", "", edge, "Edge knowledge");
  const nFrontier = cards.filter((c) => c.frontier).length;
  el("div", "kv-panel-sub", edge, "A random card to take beyond your notes" + (nFrontier ? ` · ${nFrontier} frontier card${nFrontier === 1 ? "" : "s"} so far` : ""));
  const pick = EDGE;
  if (pick) {
    // the pick is a real card, dealt onto the panel; its facts sit beside it
    const eb = el("div", "kv-edge-body kv-edge-deal", edge);
    const slot = el("div", "kv-grid kv-edge-slot", eb);
    const ecard = tile(slot, pick);
    const facts = el("div", "kv-edge-facts", eb);
    const fact = (txt, on, label) => { const f = el("span", "kv-edge-fact" + (on ? " is-on" : ""), facts, txt); f.setAttribute("aria-label", label); };
    fact(pick.count ? `Reviewed ${pick.count}×` : "Never reviewed", pick.count > 0, pick.count ? `reviewed ${pick.count} times${pick.score != null && pick.score !== "" ? `, last ${pick.score}/15` : ""}` : "not reviewed yet");
    fact(pick.interest === "starred" ? "★ Starred" : "☆ Not starred", pick.interest === "starred", pick.interest === "starred" ? "you starred this card" : "not starred");
    const sl = starredLinks(pick);
    fact(`${sl} starred link${sl === 1 ? "" : "s"}`, sl > 0, `linked to ${sl} starred card${sl === 1 ? "" : "s"}`);
    if (pick.frontier) fact("Frontier", true, "already has a Beyond my notes section from an earlier edge session");
    const backface = () => el("div", "kv-edge-backface knut-card-back", ecard);
    if (S.edgeDealt) { S.edgeDealt = false; backface(); ecard.classList.add("is-dealt"); }
    const ea = el("div", "kv-edge-actions", edge);
    const go = el("button", "kv-primary", ea, "Start session");
    go.addEventListener("click", () => launch(`/edge ${pick.title}`, "Edge", `Edge · ${pick.title}`, [{ title: pick.title, role: "hub" }]));
    const again = el("button", "kv-dice", ea); again.innerHTML = ICON.dice;
    again.setAttribute("aria-label", "Deal another edge card (this one is gone) · as often as you like"); again.title = again.getAttribute("aria-label");
    // "Another": the card turns face down, then the next one is dealt
    again.addEventListener("click", () => {
      const still = window.knut?.motion?.() === "still";
      if (still || ecard.classList.contains("is-flipping")) { S.edgeSeed++; render(); return; }
      backface(); ecard.classList.add("is-flipping"); again.disabled = true;
      setTimeout(() => { S.edgeSeed++; S.edgeDealt = true; render(); }, 380);
    });
  }
  const rs = el("section", "kv-tile kv-panel kv-recent", cols);
  el("h3", "", rs, "Recent sessions");
  const recent = [...sessions].sort((a, b) => (b.date + b.started).localeCompare(a.date + a.started)).slice(0, 4);
  if (!recent.length) el("div", "kv-panel-sub", rs, "Session notes appear here once you've had your first session.");
  for (const s of recent) {
    const row = el("div", "kv-recent-item", rs);
    // two lines only — 1: the title (clipped with …) and the time, right; 2: the date, the seals, the score, right
    const line = el("div", "kv-recent-row kv-recent-l1", row);
    const lead = s.topics.find((t) => byTitle[t]); // the session's hub or start card, else the note's own name
    noteLink(line, lead || s.name.replace(/^\d{4}-\d\d-\d\d /, ""), s.path, "kv-link kv-recent-title"); // named after its lead card, but opens the session note
    el("span", "kv-meta kv-recent-time", line, s.minutes ? fmtMin(s.minutes) : "");
    const line2 = el("div", "kv-recent-row kv-recent-l2", row);
    el("span", "kv-meta kv-recent-date", line2, new Date(s.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
    const stripBox = el("div", "kv-recent-seals", line2);
    const scoreEl = el("span", "kv-recent-score", line2, s.score != null ? `⌀ ${s.score.toFixed(1)}` : "");
    if (s.score == null) {
      // older logs without score_avg: read the Scores table
      const f = app.vault.getAbstractFileByPath(s.path);
      if (f) app.vault.cachedRead(f).then((t) => {
        const sc = {}; for (const m of t.matchAll(/^\| \[\[([^\]]+)\]\] \| (\d{1,2}) \|/gm)) sc[m[1]] = +m[2];
        const vals = Object.values(sc); if (vals.length) scoreEl.textContent = `⌀ ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)}`;
      });
    }
    // the session's cards as a strip of seals, then their names
    const known = s.topics.filter((t) => byTitle[t]);
    if (known.length && window.knut?.seal) {
      const strip = stripBox;
      for (const t of known.slice(0, 14)) {
        // each seal wears its card's own finish (reviewed sheen, starred/frontier foil, less, ignored)
        const sd = el("span", "kv-recent-seal knut-" + knutState(byTitle[t]), strip);
        const sl = el("span", "knut-seal", sd); sl.style.setProperty("--seal", `url(${window.knut.seal(t)})`); sd.setAttribute("aria-label", t);
        sd.addEventListener("click", () => app.workspace.openLinkText(byTitle[t].path, "", false));
      }
      if (known.length > 14) el("span", "kv-meta", strip, `+${known.length - 14}`);
    }
  }
  // commands (searchable; click copies the command for the Claude Code session)
  const cmdTile = el("section", "kv-tile kv-panel kv-commands", cols);
  const ch = el("div", "kv-commands-head", cmdTile);
  el("h3", "", ch, "Commands");
  const cq = el("input", "kv-search kv-cmd-search", ch); cq.type = "search"; cq.placeholder = "Search…";
  const clist = el("div", "kv-cmd-list", cmdTile);
  const drawCmds = (list) => {
    clist.innerHTML = "";
    const q = cq.value.trim().toLowerCase().replace(/^\//, "");
    let lastGroup = "";
    for (const c of list.filter((c) => !q || c.name.includes(q) || c.desc.toLowerCase().includes(q))) {
      if (c.group !== lastGroup && !q) { el("div", "kv-cmd-group", clist, c.group); lastGroup = c.group; }
      const row = el("div", "kv-cmd", clist);
      const n = el("span", "kv-cmd-name", row, "/" + c.name);
      if (c.hint) el("span", "kv-cmd-hint", n, " " + c.hint);
      el("span", "kv-cmd-desc", row, c.desc);
      row.setAttribute("aria-label", "Click to copy");
      row.addEventListener("click", () => copy("/" + c.name + (c.hint ? " " : ""), c.name));
    }
    if (!clist.children.length) el("div", "kv-hint", clist, "No command matches.");
  };
  cq.addEventListener("input", () => drawCmds(COMMANDS));
  drawCmds(COMMANDS);

  // explore
  const ex = el("section", "kv-section", root);
  const exh = el("div", "kv-section-head", ex);
  el("h3", "", exh, "Explore");
  // two views of the same filtered collection: the cards, or a mastery map (one dot per card, grouped by area)
  const viewSeg = el("div", "kv-seg kv-seg-sm kv-explore-view", exh);
  for (const [k, label] of [["grid", "Cards"], ["map", "Mastery map"]]) {
    const b = el("button", (S.view || "grid") === k ? "is-on" : "", viewSeg, label);
    b.addEventListener("click", () => { S.view = k; [...viewSeg.children].forEach((x) => x.classList.toggle("is-on", x === b)); renderExplore(); });
  }
  const filters = el("div", "kv-filters", ex);
  const degSeg = el("div", "kv-seg", filters);
  for (const [k, label] of [["all", "All"], ["B.Sc.", "B.Sc."], ["M.Sc.", "M.Sc."]]) {
    const b = el("button", S.degree === k ? "is-on" : "", degSeg, label);
    b.addEventListener("click", () => { S.degree = k; S.shown = 12; renderExplore(); [...degSeg.children].forEach((x) => x.classList.toggle("is-on", x === b)); });
  }
  const sel = el("select", "dropdown kv-select", filters);
  el("option", "", sel, "All courses").value = "";
  const courseList = Object.entries(courseInfo).filter(([, v]) => v.type === "course").sort((a, b) => semKey(a[1].sem) - semKey(b[1].sem) || a[0].localeCompare(b[0]));
  for (const [name, v] of courseList) { const o = el("option", "", sel, `${name} (${v.degree} ${semLabel(v.sem)})${v.interest === "ignored" ? " · ignored" : ""}`); o.value = name; }
  sel.value = S.course;
  const courseBtn = el("button", "kv-course-btn", filters);
  const syncCourseBtn = () => {
    const ci = courseInfo[S.course];
    courseBtn.style.display = ci ? "" : "none";
    if (ci) courseBtn.textContent = ci.interest === "ignored" ? "Restore course" : "⊘ Ignore course";
  };
  courseBtn.addEventListener("click", () => { const ci = courseInfo[S.course]; if (ci) setCourseInterest(S.course, ci.interest === "ignored" ? "normal" : "ignored"); });
  sel.addEventListener("change", () => { S.course = sel.value; S.shown = 12; syncCourseBtn(); renderExplore(); });
  syncCourseBtn();
  const intSeg = el("div", "kv-seg", filters);
  for (const [k, label] of [["all", "All"], ["starred", "★ Starred"], ["less", "↓ Less"], ["ignored", "⊘ Ignored"]]) {
    const b = el("button", S.interest === k ? "is-on" : "", intSeg, label);
    b.addEventListener("click", () => { S.interest = k; S.shown = 12; renderExplore(); [...intSeg.children].forEach((x) => x.classList.toggle("is-on", x === b)); });
  }
  const search = el("input", "kv-search", filters);
  search.type = "search"; search.placeholder = "Search topics…"; search.value = S.q;
  search.addEventListener("input", () => { S.q = search.value; S.shown = 12; renderExplore(); });
  // the order of the cards: A–Z, newest introduced first (the lecture that introduced it, else its semester),
  // most recently recaptured (reviewed) first, or shuffled (click Shuffle again for a new shuffle)
  S.order = S.order || "az";
  const shuf = el("div", "kv-seg kv-seg-sm", filters);
  for (const [k, label] of [["az", "A–Z"], ["intro", "Introduced"], ["recap", "Recaptured"], ["shuffle", "Shuffle"]]) {
    const b = el("button", S.order === k ? "is-on" : "", shuf, label);
    b.addEventListener("click", () => { S.order = k; if (k === "shuffle") S.shuffle++; S.shown = 12; [...shuf.children].forEach((x) => x.classList.toggle("is-on", x === b)); renderExplore(); });
  }
  // one row of controls: degree · search · Filter (course, preference, shuffle) · Cards / Mastery map
  exh.remove();
  const bar = el("div", "kv-ex-bar"); ex.insertBefore(bar, filters);
  bar.append(degSeg, search);
  const fWrap = el("div", "kv-ex-filter", bar);
  const fBtn = el("button", "kv-sem-btn kv-ex-fbtn", fWrap, "Filter");
  const fPop = el("div", "kv-sem-pop kv-ex-pop", fWrap); fPop.style.display = "none";
  const fRow = (label, ...kids) => { const r = el("div", "kv-sem-pop-row", fPop); el("div", "kv-sem-pop-l", r, label); const w = el("div", "kv-ex-pop-ctl", r); kids.forEach((k) => w.appendChild(k)); return r; };
  fRow("Course", sel, courseBtn); fRow("Preference", intSeg); fRow("Order", shuf);
  const syncF = () => { const n = (S.course ? 1 : 0) + (S.interest !== "all" ? 1 : 0) + (S.order !== "az" ? 1 : 0); fBtn.textContent = n ? `Filter · ${n}` : "Filter"; fBtn.classList.toggle("is-on", n > 0); };
  const closeF = (e) => { if (!fWrap.contains(e.target)) { fPop.style.display = "none"; document.removeEventListener("click", closeF, true); } };
  fBtn.addEventListener("click", () => { const open = fPop.style.display === "none"; fPop.style.display = open ? "" : "none"; if (open) setTimeout(() => document.addEventListener("click", closeF, true), 0); });
  [sel, intSeg, shuf].forEach((x) => x.addEventListener(x === sel ? "change" : "click", () => setTimeout(syncF, 0)));
  syncF();
  bar.append(viewSeg);
  filters.remove();
  const count = el("div", "kv-hint", ex);
  // the cards (or the map) scroll inside their own area; the header, ticker and filters above stay put
  const exScroll = el("div", "kv-ex-scroll", ex);
  const eg = el("div", "kv-grid", exScroll);
  const mapBox = el("div", "kv-mmap", exScroll);
  const moreBtn = el("button", "kv-more", exScroll, "Show more");
  moreBtn.addEventListener("click", () => { S.shown += 12; renderExplore(); });
  // more cards load by themselves when the end of the list scrolls into view
  new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && moreBtn.style.display !== "none") moreBtn.click(); }, { root: exScroll, rootMargin: "300px" }).observe(moreBtn);

  function renderExplore() {
    const q = S.q.trim().toLowerCase();
    let list = cards.filter((c) =>
      (S.degree === "all" || c.degrees.includes(S.degree)) &&
      (!S.course || c.courses.includes(S.course)) &&
      (S.interest === "all" ? c.interest !== "ignored" && (!c.courseIgnored || S.course) : S.interest === "ignored" ? c.off : c.interest === S.interest) &&
      (!q || c.title.toLowerCase().includes(q) || c.aliases.some((a) => String(a).toLowerCase().includes(q))));
    if (S.order === "shuffle") { const rr = rng("shuffle-" + S.shuffle); list = list.map((c) => [rr(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); }
    else if (S.order === "intro") list.sort((a, b) => (b.introDate || "").localeCompare(a.introDate || "") || semKey(b.introSem) - semKey(a.introSem) || a.title.localeCompare(b.title));
    else if (S.order === "recap") list.sort((a, b) => (b.lastReview || "").localeCompare(a.lastReview || "") || a.title.localeCompare(b.title));
    else list.sort((a, b) => a.title.localeCompare(b.title));
    count.textContent = `${list.length} topic${list.length === 1 ? "" : "s"}`;
    eg.innerHTML = ""; mapBox.innerHTML = "";
    const asMap = S.view === "map";
    eg.style.display = asMap ? "none" : ""; mapBox.style.display = asMap ? "" : "none";
    if (asMap) { drawMasteryMap(mapBox, list); moreBtn.style.display = "none"; return; }
    for (const c of list.slice(0, S.shown)) tile(eg, c);
    fillSwell(eg);
    moreBtn.style.display = list.length > S.shown ? "" : "none";
  }
  function drawMasteryMap(box, list) {
    const level = mLevel;
    const legend = el("div", "kv-mmap-legend", box);
    for (const [l, t] of [[0, "not reviewed"], [1, "under 7"], [2, "7–9"], [3, "10–12"], [4, "13–15"]]) { const it = el("span", "", legend); el("i", "kv-mdot kv-m" + l, it); it.appendChild(document.createTextNode(t)); }
    const groups = new Map(), seen = new Set();
    for (const [name, courses, re] of CATEGORIES) groups.set(name, list.filter((c) => !seen.has(c) && (c.courses.some((k) => courses.includes(k)) || (re && re.test(c.title))) && seen.add(c)));
    const rest = list.filter((c) => !seen.has(c)); if (rest.length) groups.set("Other", rest);
    const wrap = el("div", "kv-mmap-groups", box);
    for (const [name, cs] of groups) {
      if (!cs.length) continue;
      const g = el("div", "kv-mmap-group" + (S.focusArea === name ? " is-focus" : ""), wrap);
      if (S.focusArea === name) { S.focusArea = null; setTimeout(() => g.scrollIntoView({ behavior: "smooth", block: "center" }), 60); }
      const solid = cs.filter((c) => level(c) >= 2).length;
      const h = el("div", "kv-mmap-head", g); el("span", "kv-mmap-name", h, name); el("span", "kv-mmap-n", h, `${solid} / ${cs.length} solid`);
      const dots = el("div", "kv-mmap-dots", g);
      for (const c of [...cs].sort((a, b) => level(b) - level(a) || a.title.localeCompare(b.title))) {
        const d = el("a", "kv-mdot kv-m" + level(c) + (isDue(c) ? " is-due" : "") + (c.interest === "starred" ? " is-star" : ""), dots);
        d.setAttribute("aria-label", `${c.title}: ${c.count ? `last ${c.score}/15` : "not reviewed yet"}${isDue(c) ? " · due" : ""}`); d.title = d.getAttribute("aria-label");
        d.addEventListener("click", (e) => openNote(c.path, e));
      }
    }
  }
  renderExplore();
  if (TAB === "explore") {
    [sg, qsec, prow, cols].forEach((x) => x.remove());
    const rev_ = cards.filter((c) => c.count > 0), av_ = avgOf(active);
    const byDeg = (d) => cards.filter((c) => c.degrees.includes(d)).length;
    headTicker([
      [String(cards.length), "cards"], [String(rev_.length), "reviewed"], [av_ == null ? "–" : `${av_.toFixed(1)}/15`, "average"],
      [String(cards.filter((c) => c.frontier).length), "frontier"], [String(cards.filter((c) => c.interest === "starred").length), "starred"],
      [String(cards.filter((c) => c.interest === "less").length), "less interesting"], [String(cards.filter((c) => c.off).length), "ignored"],
      [String(byDeg("B.Sc.")), "B.Sc. cards"], [String(byDeg("M.Sc.")), "M.Sc. cards"],
      [String(Object.values(courseInfo).filter((v) => v.type === "course").length), "courses"],
    ]);
    fixList();
    saveState(); return;
  }
  ex.remove();
  reviewScreen();
  saveState();

  // ---- the Review tab as one screen: a ticker under the header, today's queue on centre stage, then the edge card on
  // the left and a two-tab panel (activity · scores) on the right; the command list is gone, Explore has its own tab
  function reviewScreen() {
    // the ticker: today's numbers running past, to read only
    const total = sessions.reduce((a, x) => a + x.minutes, 0);
    const weekAgo = new Date(TODAY); weekAgo.setDate(weekAgo.getDate() - 6);
    const wkMin = sessions.filter((x) => x.date >= weekAgo.toISOString().slice(0, 10)).reduce((a, x) => a + x.minutes, 0);
    const tdMin = sessions.filter((x) => x.date === TODAY).reduce((a, x) => a + x.minutes, 0);
    const avg = avgOf(active);
    const items = [
      ["due today", String(dueCards.length)], ["new today", String(queue.filter((q) => q.why === "new").length)],
      ["reviewed", `${reviewed}/${cards.length}`], ["streak", `${streak()} d`], ["average", avg == null ? "–" : `${avg.toFixed(1)}/15`],
      ["today", tdMin ? fmtMin(tdMin) : "0m"], ["this week", wkMin ? fmtMin(wkMin) : "0m"], ["studied", total ? fmtMin(total) : "–"], ["sessions", String(sessions.length)],
      ["frontier cards", String(cards.filter((c) => c.frontier).length)],
    ];
    const ticker = el("div", "kv-ticker");
    head.after(ticker);
    const track = el("div", "kv-ticker-track", ticker);
    const fill = (list) => { for (const half of [0, 1]) { const run = el("div", "kv-ticker-run", track); if (half) run.setAttribute("aria-hidden", "true"); for (const [l, v] of list) { const it = el("span", "kv-ticker-item", run); el("span", "kv-ticker-v", it, v); el("span", "kv-ticker-l", it, l); } } };
    fill(items);
    if (CFG) digestNudges().then((list) => { if (!list.length || !track.isConnected) return; track.innerHTML = ""; fill([...items, ["to digest", `${list.length} lecture${list.length === 1 ? "" : "s"}`]]); });
    sg.remove();
    // the stage
    const stage = el("div", "kv-stage kv-rev-stage", root);
    const screen = el("div", "kv-screen kv-rev-screen", stage);
    // today's queue: title, then type · time under it; the cards; then one line — the note left, the buttons right
    screen.appendChild(qsec); qsec.classList.add("kv-rev-queue");
    thread.remove();
    const hint = qh.querySelector(".kv-hint"), h3 = qh.querySelector("h3");
    const titleBox = el("div", "kv-rev-qtitle"); qh.prepend(titleBox); titleBox.appendChild(h3); if (hint) titleBox.appendChild(hint);
    const bar = el("div", "kv-rev-qbar", qsec);
    const note = qsec.querySelector(".kv-more-note");
    const noteBox = el("div", "kv-rev-qnote", bar); if (note) noteBox.appendChild(note);
    bar.appendChild(qtools);
    // the lower row
    const low = el("div", "kv-rev-low", screen);
    const ecol = el("div", "kv-rev-edge", low);
    ecol.appendChild(edge);
    edge.querySelector(".kv-panel-sub")?.remove(); edge.querySelector(".kv-edge-facts")?.remove();
    { const ea = edge.querySelector(".kv-edge-actions"), eh = edge.querySelector("h3"); if (ea && eh) eh.after(ea); eh?.remove(); }
    // no title: an empty space card lies behind the edge card, shifted right, its strip carrying an "Edge knowledge" pill
    { const deal = edge.querySelector(".kv-edge-deal");
      if (deal) {
        const sp = el("div", "kv-swell knut-card kv-edge-space", deal); sp.setAttribute("aria-hidden", "true"); sp.title = ""; deal.prepend(sp);
        el("span", "kv-swell-label", sp, "Edge knowledge");
        const cv = el("canvas", "", sp); cv.dataset.seed = "29"; cv.dataset.holo = "1"; cv.dataset.color = getComputedStyle(root).getPropertyValue("--kv-accent").trim() || "#7d84ff";
        requestAnimationFrame(() => { const r = sp.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(r.width * dpr) || 1; cv.height = Math.round(r.height * dpr) || 1; swellFrame(cv, 7); SWELLS.add(cv); swellLoop(); });
      } } // buttons above the card, on the tab switcher's line
    const tabsBox = el("section", "kv-rev-tabs", low);
    const seg = el("div", "kv-seg kv-seg-sm kv-rev-seg", tabsBox);
    const body = el("div", "kv-rev-tabbody", tabsBox);
    const paneA = el("div", "kv-rev-pane is-activity", body), paneS = el("div", "kv-rev-pane is-scores", body);
    act.querySelector(".kv-week")?.remove();
    paneA.appendChild(act); paneA.appendChild(rs);
    paneS.appendChild(catTile); paneS.appendChild(gcol);
    const showTab = (k) => { store.set("rev-tab", k); paneA.style.display = k === "activity" ? "" : "none"; paneS.style.display = k === "scores" ? "" : "none"; [...seg.children].forEach((b) => b.classList.toggle("is-on", b.dataset.k === k)); if (k === "activity") requestAnimationFrame(() => window.dispatchEvent(new Event("resize"))); };
    for (const [k, label] of [["activity", "Activity"], ["scores", "Scores"]]) { const b = el("button", "", seg, label); b.dataset.k = k; b.addEventListener("click", () => showTab(k)); }
    showTab(store.get("rev-tab", "activity"));
    cols.remove(); prow.remove();
    fitReview(stage, screen);
  }
  // the Review screen is laid out live, not scaled: the card size comes from the space (five across, and the
  // queue plus the edge column must fit the height); the text stays its normal size, the cards scale their own
  function fitReview(stage, screen) {
    const sc = noteScroller();
    root.classList.add("kv-fixed"); if (sc) sc.scrollTop = 0;
    const fit = () => {
      if (!screen.isConnected) return;
      const rb = root.getBoundingClientRect(), sb = sc.getBoundingClientRect();
      root.style.height = Math.max(300, sb.bottom - rb.top - 10) + "px";
      const W = stage.clientWidth, H = stage.clientHeight;
      const bottomAir = H * 0.05; // a little more air at the bottom
      const qTop = 58, qBar = 48, eTop = 28 + 10, eBot = 0, PEEK = 32; // buttons row, card (+ the space card's strip on its right)
      const C0 = 172; // below this card size the layout stops reflowing and the whole screen scales down instead
      // two keyframes, blended by the pane width: wide (W >= W1) - padding round the screen, gaps between the queue
      // cards; half screen (W <= W0) - no side padding, the queue cards overlapping by OV of a card (leftmost on top)
      const W0 = 700, W1 = 1150, OV = 0.12;
      const t = Math.min(1, Math.max(0, (W1 - W) / (W1 - W0)));
      const px = Math.max(16, Math.min(160, W * 0.05)) * (1 - t), py = Math.max(8, H * 0.025) * (1 - t) + 4 * t;
      const aw = W - 2 * px, ah = H - 2 * py - bottomAir;
      const g = Math.round(Math.max(10, Math.min(26, aw * 0.016))), minGap = Math.round(g * 1.3);
      // the space between neighbouring queue cards: +g at the wide keyframe, -OV*c (an overlap) at the half one
      const qgap = (cc) => g * (1 - t) - OV * t * cc;
      const cw = (aw - 4 * g * (1 - t)) / (5 - 4 * OV * t);                       // five across the width
      // the ticker sits a little above the screen's top edge: the same distance goes under the queue too, so the queue is
      // centred between the ticker and the bottom row (the spare height is split by two auto margins)
      const tk = root.querySelector(".kv-ticker");
      const above = (tk ? Math.max(0, stage.getBoundingClientRect().top - tk.getBoundingClientRect().bottom) : 0) + py;
      const qMin = Math.max(minGap, above);                                         // least room between queue and bottom row
      const chh = (((ah - qTop - qBar - qMin - eTop - eBot) / 2) * 63) / 88;        // queue + edge card down the height
      const c0 = Math.max(40, Math.min(cw, chh, 340));
      const k = c0 < C0 ? c0 / C0 : 1, c = c0 / k;                                  // c in the screen's own units
      const step = (c0 + qgap(c0)) / k;                                             // left edge to left edge
      const ch = (c * 88) / 63, sw = 4 * step + c;
      const lowH = eTop + ch + eBot;
      const totalH = Math.max(qTop + ch + qBar + qMin / k + lowH, ah / k); // fills the pane: spare height opens between the rows
      Object.assign(screen.style, { position: "absolute", transformOrigin: "0 0", transform: k < 1 ? `scale(${k.toFixed(4)})` : "none", width: sw + "px", height: totalH + "px",
        left: Math.round((W - sw * k) / 2) + "px", top: Math.round(py) + "px" });
      screen.style.setProperty("--c", c + "px"); screen.style.setProperty("--g", g + "px"); screen.style.setProperty("--gap", minGap + "px");
      screen.classList.toggle("is-overlap", step < c); screen.style.setProperty("--step", step + "px");
      screen.style.setProperty("--qoff", qMin / k + "px");
      screen.style.setProperty("--ec", c + PEEK + "px"); screen.style.setProperty("--peek", PEEK + "px"); screen.style.setProperty("--lowh", lowH + "px");
    };
    window.__kvFitRO?.disconnect();
    window.__kvFitRO = new ResizeObserver(() => requestAnimationFrame(fit));
    window.__kvFitRO.observe(sc); window.__kvFitRO.observe(stage);
    fit(); setTimeout(fit, 120);
  }
}
// ================================================================ fixed screens
// A tab can be one screen instead of a page: its content is laid out at a design size and scaled to fit the pane,
// centred, and the note doesn't scroll. Layouts: [{ W, H, cls, when(w, h) }], the first whose `when` matches wins.
function noteScroller() { return root.closest(".markdown-preview-view") || root.closest(".cm-scroller") || root.parentElement; }
// Explore: the page itself doesn't scroll; the dashboard fills the pane and only the card area scrolls
function fixList() {
  const sc = noteScroller();
  root.classList.add("kv-fixed", "kv-fixed-list"); sc.scrollTop = 0;
  const fit = () => { if (!root.isConnected) return; const rb = root.getBoundingClientRect(), sb = sc.getBoundingClientRect(); root.style.height = Math.max(240, sb.bottom - rb.top - 10) + "px"; };
  window.__kvFitRO?.disconnect();
  window.__kvFitRO = new ResizeObserver(() => requestAnimationFrame(fit));
  window.__kvFitRO.observe(sc);
  fit(); setTimeout(fit, 120);
}
function unfixScreen() {
  window.__kvFitRO?.disconnect(); window.__kvFitRO = null;
  root.classList.remove("kv-fixed", "kv-fixed-list"); root.style.height = ""; root.style.paddingLeft = root.style.paddingRight = "";
  document.querySelectorAll(".kv-noscroll").forEach((x) => x.classList.remove("kv-noscroll"));
}
// The header stays at the top and a footer (if any) at the bottom, at their normal size; the stage between them
// holds the screen, scaled to fill it with generous padding, and the space it can't fill stays empty around it.
function fixScreen(stage, screen, layouts, onLayout, foot) {
  const sc = noteScroller();
  root.classList.add("kv-fixed"); sc.scrollTop = 0;
  let last = null;
  const fit = () => {
    if (!screen.isConnected) return;
    const rb = root.getBoundingClientRect(), sb = sc.getBoundingClientRect();
    root.style.height = Math.max(240, sb.bottom - rb.top - 10) + "px";
    // in a big pane the whole screen (header and footer too) moves in from the edges
    const side = Math.round(Math.max(0, Math.min(140, (rb.width - 1100) * 0.18)));
    root.style.paddingLeft = root.style.paddingRight = side + "px";
    const w = stage.clientWidth, h = stage.clientHeight;
    // padding grows with the pane: a little on half a screen, a lot in full screen
    const padX = Math.max(40, w * (w > 1100 ? 0.12 : 0.08)), padY = Math.max(6, h * (h > 800 ? 0.07 : 0.025));
    const aw = Math.max(80, w - 2 * padX), ah = Math.max(80, h - 2 * padY);
    const L = layouts.find((x) => !x.when || x.when(aw, ah)) || layouts[layouts.length - 1];
    if (L !== last) { layouts.forEach((x) => screen.classList.toggle(x.cls, x === L)); screen.style.width = L.W + "px"; screen.style.height = L.H + "px"; last = L; onLayout?.(L); }
    // the screen is centred on the middle of the note pane (not just the space under the header); a foot (the badge
    // shelf) scales with it, is as wide, and sits halfway between the screen's bottom and the pane's bottom
    const fh = foot ? (foot.style.width = L.W + "px", foot.offsetHeight) : 0;
    const st = stage.getBoundingClientRect().top;
    const mid = foot ? (sb.top + sb.bottom) / 2 - st : h / 2; // with a foot: the pane's middle; without: the stage's
    const k = Math.max(0.05, Math.min(aw / L.W, (mid - padY) / (L.H / 2), (h - mid) / (L.H / 2 + 2 * fh)));
    const x = (w - L.W * k) / 2, y = Math.max(padY, mid - (L.H * k) / 2 - (foot ? 0.15 * L.H * k : 0)); // with a foot: nudged up by 15 % of its height
    screen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(4)})`;
    if (foot) { const fy = (y + L.H * k + h) / 2 - (fh * k) / 2; foot.style.transform = `translate(${x.toFixed(1)}px, ${fy.toFixed(1)}px) scale(${k.toFixed(4)})`; }
  };
  window.__kvFitRO?.disconnect();
  window.__kvFitRO = new ResizeObserver(() => requestAnimationFrame(fit));
  window.__kvFitRO.observe(sc); window.__kvFitRO.observe(stage);
  fit(); setTimeout(fit, 120);
}

// ================================================================ dailies tab: a bar table of coasters (the games live in Dailies/*.md)
const KEY_LABEL = { "avg score": "avg", "avg day": "avg", "avg / 5": "/5", "found": "found", "avg over par": "par" };
// today's result, short, as written on the coaster
const TODAY_SHORT = {
  linkle: (r) => (r.state === "won" ? `${r.score}/10` : "✗"),
  magnitidal: (r) => String(r.score ?? ""),
  catfishing: (r) => `${r.score ?? 0}/5`,
  driftle: (r) => (r.state === "won" ? `in ${(r.guesses || []).length}` : "✗"),
  speedrun: (r) => (r.state === "won" ? (r.score === 0 ? "par" : `+${r.score}`) : "✗"),
};
async function renderDailies(sub) {
  let core, co;
  try { core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app }); }
  catch (e) { el("div", "kv-empty kv-tile kv-panel", root, "The daily games aren't installed (_meta/dailies/core.js is missing)."); return; }
  try { co = new Function("ctx", await app.vault.adapter.read("_meta/dailies/coasters.js"))({ app }); await co.ready(); } catch (e) { co = null; }
  await core.reload();
  const T = core.today();
  const ready = core.GAMES.filter((g) => g.ready);
  const played = ready.filter((g) => core.done(core.record(g.id, T))).length;
  if (sub) sub.textContent = `${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · ${ready.length} daily games`;
  // header on top (already there), the stage with the coasters in the middle, the badge shelf at the bottom
  const stage = el("div", "kv-stage kv-dly-stage", root);
  const screen = el("div", "kv-screen kv-dly-screen", stage);
  const box = el("div", "kv-dly-hub", screen);
  const grid = el("div", "kv-co-table", box);
  const tilesById = {};
  let holoTotal = 0;
  for (const g of ready) {
    const r = core.record(g.id, T);
    const fin = core.finished(g.id).map(([, x]) => x);
    const won = fin.filter((x) => x.state === "won");
    const sk = core.streaks(g.id);
    const all = g.tileStats ? g.tileStats(fin, sk) : [[String(fin.length), "played"], [won.length ? (won.reduce((a, x) => a + (x.score || 0), 0) / won.length).toFixed(1) : "–", "avg score"]];
    const holoGame = core.holoFlags && core.holoFlags(g.id, { puzzle: {} }) !== null;
    const holo = holoGame ? core.holoCount(g.id) : null;
    if (holo) holoTotal += holo;
    const data = { id: g.id, name: g.name, played: fin.length, key: all[1][0], keyL: KEY_LABEL[all[1][1]] || all[1][1].split(" ")[0], holo, streak: sk.current,
      today: core.done(r) && TODAY_SHORT[g.id] ? TODAY_SHORT[g.id](r) : null };
    const aced = !!(r && !r.archive && ACE[g.id] && ACE[g.id](r, core));
    const scene = el("div", "kv-co-scene", grid);
    const sizer = el("div", "kv-co-sizer", scene);
    const c = el("div", "kv-co" + (data.today ? " is-done" : "") + (aced ? " is-aced" : ""), sizer);
    el("div", "kv-co-edge", c);
    const board = el("div", "kv-co-board", c);
    if (co) co.draw(board, data); else el("div", "kv-co-fallback", board, g.name);
    scene.setAttribute("role", "button"); scene.tabIndex = 0;
    el("span", "kv-sr-only", scene, `${g.name}: ${core.done(r) ? g.summary(r) : r && r.state === "playing" ? "in progress" : "not played today"}`); // for screen readers, without an Obsidian tooltip
    scene.addEventListener("click", (e) => core.openGame(g, e));
    scene.addEventListener("keydown", (e) => { if (e.key === "Enter") core.openGame(g, e); });
    // the coaster tilts toward the pointer, like the cards
    scene.addEventListener("pointermove", (e) => { if (document.body.classList.contains("knut-motion-still")) return; const b = scene.getBoundingClientRect(); c.classList.add("is-tilting");
      c.style.setProperty("--rx", `${((e.clientY - b.top) / b.height - 0.5) * -26}deg`); c.style.setProperty("--ry", `${((e.clientX - b.left) / b.width - 0.5) * 26}deg`); });
    scene.addEventListener("pointerleave", () => { c.classList.remove("is-tilting"); c.style.setProperty("--rx", "0deg"); c.style.setProperty("--ry", "0deg"); });
    tilesById[g.id] = scene;
  }
  // the free cell: the overall numbers, printed straight on the background
  const ov = el("div", "kv-co-overview", grid);
  const days = new Set(); let week = 0;
  const weekAgo = core.addDays(T, -6);
  for (const g of ready) for (const [d] of core.finished(g.id)) { days.add(d); if (d >= weekAgo && d <= T) week++; }
  const ostat = (v, l) => { const b = el("div", "kv-co-ov-stat", ov); el("div", "kv-co-ov-v", b, v); el("div", "kv-co-ov-l", b, l); };
  ostat(`${played}/${ready.length}`, "today");
  ostat(String(core.allGamesStreak(ready.map((g) => g.id))), "all-games streak");
  ostat(String(week), "this week");
  ostat(String(holoTotal), "holo cards");
  // the header ticker: today's games and the long-run numbers
  {
    const items = [[`${played}/${ready.length}`, "played today"], [String(core.allGamesStreak(ready.map((g) => g.id))), "all-games streak"], [String(week), "this week"], [String(days.size), "days played"], [String(holoTotal), "holo cards"]];
    for (const g of ready) { const r = core.record(g.id, T); items.push([core.done(r) ? "✓" : r && r.state === "playing" ? "…" : "○", g.name]); }
    try { const bb = earnedBadges(core, ready); items.push([`${bb.filter((x) => x.on).length}/${bb.length}`, "badges"]); } catch (e) {}
    headTicker(items);
  }

  // ---- badge shelf: earned once and kept (derived from the results), locked ones as faint dot outlines
  const badges = earnedBadges(core, ready);
  const shelf = el("section", "kv-badges kv-dly-shelf", stage); // under the coasters, as wide as their grid
  const sh = el("div", "kv-badges-head", shelf);
  el("span", "kv-badges-title", sh, "Badges");
  el("span", "kv-badges-count", sh, `${badges.filter((b) => b.on).length} / ${badges.length}`);
  const row = el("div", "kv-badges-row", shelf);
  row.style.setProperty("--per-row", String(Math.ceil(badges.length / 2))); // two even rows
  for (const b of badges) {
    const it = el("div", "kv-badge-dm" + (b.on ? " is-on" : ""), row);
    it.appendChild(dotGlyph(b.id, b.on));
    const tip = el("div", "kv-badge-tip", it); // name and description show on hover
    el("div", "kv-badge-name", tip, b.name);
    const when = b.on ? new Date(b.on).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
    el("div", "kv-badge-when", tip, b.on ? [b.short, when, b.times > 1 ? `×${b.times}` : ""].filter(Boolean).join(" · ") : b.hint);
    // the hue walks round the colour wheel with each time it's earned: accent, blue, teal, green, gold, orange, red, pink
    if (b.on && b.times > 1) { it.style.setProperty("--times", String(Math.min(b.times - 1, 7))); it.classList.add("is-repeat"); }
    it.tabIndex = 0;
    // no aria-label: Obsidian would show it as a second tooltip next to the badge's own; the tip text is read instead
    // new today: the dot burst plays once, on the badge and on its game's tile
    if (b.on === T && store.get("burst-" + b.id, "") !== T) {
      store.set("burst-" + b.id, T);
      setTimeout(() => { dotBurst(it); if (b.game && tilesById[b.game]) dotBurst(tilesById[b.game]); }, 400);
    }
  }
  // two columns on half a screen, three when the pane is wide; the numbers take a cell among the coasters
  // always three columns; the numbers take the middle cell of the first row
  fixScreen(stage, screen, [
    { W: 836, H: 526, cls: "is-three" },
  ], (L) => { const scenes = [...grid.querySelectorAll(".kv-co-scene")]; grid.insertBefore(ov, scenes[L.cls === "is-three" ? 1 : 3] || null); }, shelf);
}

// ---- aces: the best possible result of a day
// Linkle, Catfishing and Magnitidal: every card of the run came out holo
const ACE = {
  linkle: (r, core) => !!core?.allHolo?.("linkle", r),
  magnitidal: (r, core) => !!core?.allHolo?.("magnitidal", r),
  catfishing: (r, core) => !!core?.allHolo?.("catfishing", r),
  driftle: (r) => r.state === "won" && (r.guesses || []).length <= 3 && !(r.hints || []).length,
  speedrun: (r) => r.state === "won" && r.score === 0,
};
const ACE_NAME = { linkle: "All-holo chain", magnitidal: "All-holo Magnitidal", catfishing: "All-holo Catfishing", driftle: "Driftle in three", speedrun: "Par in Speedrun" };
function earnedBadges(core, ready) {
  const out = [];
  // times: how often the badge has been earned (its hue shifts with it)
  const add = (id, name, on, hint, game, times = on ? 1 : 0) => out.push({ id, name, on: on || null, hint, game, times, short: hint.replace(" in a row", "").replace("best possible day", "") });
  const runsReaching = (dates, n) => { let run = 0, last = null, c = 0; for (const d of dates) { run = last && core.addDays(last, 1) === d ? run + 1 : 1; last = d; if (run === n) c++; } return c; };
  for (const g of ready) {
    const days = core.finished(g.id).filter(([, r]) => !r.archive).map(([d, r]) => [d, r]);
    const aces = ACE[g.id] ? days.filter(([, r]) => ACE[g.id](r, core)) : [];
    add("ace-" + g.id, ACE_NAME[g.id] || `${g.name} ace`, aces[0] ? aces[0][0] : null, ["linkle", "catfishing", "magnitidal"].includes(g.id) ? "every card holo in one run" : "best possible day", g.id, aces.length);
    // streaks: the day the run first reached 7 and 30
    let run = 0, last = null, at7 = null, at30 = null;
    for (const [d] of days) { run = last && core.addDays(last, 1) === d ? run + 1 : 1; last = d; if (run >= 7 && !at7) at7 = d; if (run >= 30 && !at30) at30 = d; }
    const ds = days.map(([d]) => d);
    add("s7-" + g.id, g.name, at7, "7 days in a row", g.id, runsReaching(ds, 7));
    add("s30-" + g.id, g.name, at30, "30 days in a row", g.id, runsReaching(ds, 30));
  }
  // every game on one day, and a full week of that
  const allDays = new Set(ready.flatMap((g) => core.finished(g.id).filter(([, r]) => !r.archive).map(([d]) => d)));
  const full = [...allDays].sort().filter((d) => ready.every((g) => { const r = core.record(g.id, d); return r && !r.archive && core.done(r); }));
  add("all-day", "All five in a day", full[0], "every game on one day", undefined, full.length);
  let run = 0, last = null, wk = null;
  for (const d of full) { run = last && core.addDays(last, 1) === d ? run + 1 : 1; last = d; if (run >= 7 && !wk) wk = d; }
  add("all-week", "A full week", wk, "all games, 7 days running", undefined, runsReaching(full, 7));
  // the eighteenth: 100 holo cards collected across the games (so the shelf has two even rows)
  if (core.holoFlags) {
    const holoDays = [];
    for (const g of ready) for (const [d, r] of Object.entries(core.records(g.id) || {})) { if (r && !r.archive) { const n = (core.holoFlags(g.id, r) || []).filter(Boolean).length; if (n) holoDays.push([d, n]); } }
    holoDays.sort((a, b) => a[0].localeCompare(b[0]));
    let sum = 0, at = null; for (const [d, n] of holoDays) { sum += n; if (sum >= 100 && !at) at = d; }
    add("holo-100", "Holo collector", at, "100 holo cards", undefined, Math.floor(sum / 100));
  }
  return out;
}
// a badge's face: a 7×7 dot matrix, seeded from its id, symmetric like a stamp
function dotGlyph(id, on) {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 70 70"); svg.setAttribute("class", "kv-badge-svg");
  const r = rng("badge-" + id);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 4; x++) {
    const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
    const lit = ring === 3 ? r() < 0.55 : ring === 0 ? true : r() < 0.5;
    for (const xx of x === 3 ? [3] : [x, 6 - x]) {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", 5 + xx * 10); c.setAttribute("cy", 5 + y * 10); c.setAttribute("r", lit ? 3.6 : 1.6);
      c.setAttribute("class", lit ? "is-lit" : "is-off");
      svg.appendChild(c);
    }
  }
  return svg;
}
// the dot burst: LED dots fly out from an element and fade (about 900 ms)
function dotBurst(target) {
  if (!target || !target.isConnected || document.body.classList.contains("knut-motion-still")) return;
  const b = target.getBoundingClientRect(), cv = document.createElement("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
  const pad = 60, W = b.width + pad * 2, H = b.height + pad * 2;
  cv.width = W * dpr; cv.height = H * dpr; cv.className = "kv-burst";
  Object.assign(cv.style, { left: b.left - pad + "px", top: b.top - pad + "px", width: W + "px", height: H + "px" });
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr);
  const color = getComputedStyle(target).getPropertyValue("--kv-accent").trim() || getComputedStyle(document.body).getPropertyValue("--interactive-accent").trim() || "#7d84ff";
  const r = rng("burst" + Date.now()), dots = Array.from({ length: 46 }, () => {
    const a = r() * Math.PI * 2, sp = 60 + r() * 140;
    return { x: W / 2 + (r() - 0.5) * b.width * 0.6, y: H / 2 + (r() - 0.5) * b.height * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, s: 2 + r() * 2.5 };
  });
  const t0 = performance.now();
  const step = (now) => {
    const t = (now - t0) / 900;
    ctx.clearRect(0, 0, W, H);
    if (t >= 1) { cv.remove(); return; }
    ctx.fillStyle = color;
    for (const d of dots) { const e = 1 - Math.pow(1 - t, 3); ctx.globalAlpha = 1 - t; ctx.beginPath(); ctx.arc(d.x + d.vx * e * 0.9, d.y + d.vy * e * 0.9, d.s * (1 - t * 0.5), 0, Math.PI * 2); ctx.fill(); }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// _meta/kv-config.json: written by the plugin's onboarding and settings tab
async function loadKV() {
  try { KV = JSON.parse(await app.vault.adapter.read("_meta/kv-config.json")) || {}; } catch (e) { KV = {}; }
  CATEGORIES = (KV.categories || []).filter((c) => c && c.name).map((c) => {
    let re = null; try { re = c.match ? new RegExp(c.match, "i") : null; } catch (e) {}
    return [c.name, c.courses || [], re];
  });
}
let CFG = null;
(async () => {
  try { CFG = JSON.parse(await app.vault.adapter.read("_meta/dashboard/current.json")); } catch (e) { CFG = null; }
  await loadKV();
  try { window.__kvPrevState = JSON.parse(await app.vault.adapter.read("_meta/dashboard/state.json")); } catch (e) {}
  render();
})();
