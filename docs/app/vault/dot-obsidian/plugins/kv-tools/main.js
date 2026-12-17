/* Knowledge vault tools
 * 1. Topic cards (Topics/*.md), session logs (Sessions/*.md) and lecture notes (Degrees/**, type: lecture) get a
 *    card layout: a header built from
 *    the properties, the note's sections as the body, a footer with the remaining properties.
 *    The properties panel is hidden; the files stay plain markdown.
 * 2. The daily-note ribbon button, command and hotkey open the most recent tutor session note instead.
 */
const { Plugin, MarkdownView, Notice, setIcon, debounce, PluginSettingTab, Setting, Modal, FuzzySuggestModal, EditorSuggest, prepareFuzzySearch, editorInfoField, Menu, TFile, parseYaml } = require("obsidian");
const SLIDE_EXT = ["pdf", "pptx", "ppt", "key", "odp"];
let CM = null; // CodeMirror (for the capture dots in editing view); Obsidian provides it
try { CM = { view: require("@codemirror/view"), state: require("@codemirror/state") }; } catch (e) {}
try { if (CM) CM.language = require("@codemirror/language"); } catch (e) {}

const TOPICS = "Topics/";
const SESSIONS = "Sessions/";
const READING_BY_DEFAULT = true;
const GRADES = ["6", "5−", "5", "5+", "4−", "4", "4+", "3−", "3", "3+", "2−", "2", "2+", "1−", "1", "1+"];
const grade = (p) => (p == null || p === "" || isNaN(p) ? "" : GRADES[Math.max(0, Math.min(15, Math.round(+p)))]);
const band = (p) => (p == null || p === "" || isNaN(p) ? "none" : +p >= 10 ? "good" : +p >= 7 ? "ok" : "weak");
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const linkName = (v) => String(v || "").replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0];
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(linkName).filter(Boolean);
const slug = (s) => s.toLowerCase().replace(/\[\[|\]\]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const fmtDate = (d, year) => new Date(d).toLocaleDateString("en-GB", year ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
const hhmm = (v) => { const m = String(v || "").match(/T?(\d{1,2}:\d{2})/); return m ? m[1] : ""; };
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`);
const PARTS = ["kv-card-eyebrow", "kv-card-meta", "kv-card-footer"];
const kindOf = (path, fm) => (!path ? null : path.startsWith(TOPICS) ? "topic" : path.startsWith(SESSIONS) ? "session"
  : path.startsWith("Degrees/") && fm && fm.type === "lecture" ? "lecture" : fm && fm.type === "thesis-section" ? "section" : null);
const DIGEST_MARK = /^%% digest (\d{4}-\d\d-\d\d) · part (\d+) %%$/;

// the ## section a line belongs to, and the session's Scores table (memoised per document text)
let memo = { text: null, heads: [], h3: [], scores: {}, conf: {}, marks: [] };
function docInfo(text) {
  if (memo.text === text) return memo;
  const heads = [], scores = {}, marks = [], h3 = [];
  text.split("\n").forEach((l, i) => {
    const m = l.match(/^## (.+)$/); if (m) heads.push([i, slug(m[1])]);
    if (/^### /.test(l)) h3.push(i);
    const d = l.match(DIGEST_MARK); if (d) marks.push([i, d[1], +d[2]]);
  });
  const conf = {};
  for (const m of text.matchAll(/^\| \[\[([^\]|]+)(?:\|[^\]]*)?\]\] \| (\d{1,2}) \|([^\n]*)$/gm)) {
    scores[m[1]] = +m[2];
    const c = m[3].match(/felt (unsure|fairly sure|sure)/); if (c) conf[m[1]] = c[1];
  }
  memo = { text, heads, h3, scores, conf, marks };
  return memo;
}
// does a "## Heading" section have real content (not just empty bullets, placeholders or hidden markers)?
function sectionHasContent(text, heading) {
  const lines = text.split("\n"), i = lines.findIndex((l) => l.replace(/^##\s+/, "").trim() === heading && /^## /.test(l));
  if (i < 0) return true;
  let j = i + 1; while (j < lines.length && !/^## /.test(lines[j])) j++;
  const body = lines.slice(i + 1, j).join("\n")
    .replace(/%%[\s\S]*?%%/g, "").replace(/^\s*_(Filled in when|drop the PDF)[^\n]*_\s*$/gim, "").replace(/^>\s*\[!todo\][^\n]*(\n>.*)*/gim, "")
    .replace(/^\s*[-*+]\s*$/gm, "").trim();
  return /[\p{L}\p{N}]/u.test(body);
}
function notesWords(text) {
  const a = text.search(/^## Notes$/m);
  if (a < 0) return 0;
  const rest = text.slice(a + 9), b = rest.search(/^## /m);
  const notes = b < 0 ? rest : rest.slice(0, b);
  return (notes.replace(/!\[\[[^\]]*\]\]|%%[^%]*%%|\$[^$]*\$/g, " ").match(/[\p{L}\p{N}]+/gu) || []).length;
}

// =====================================================================================================
// shared design layer. Assets and settings live in _meta/kvt/; the toolkit is window.kvt,
// used by the dashboard, the games and these card views.
// =====================================================================================================
const KVT_DIR = "_meta/kv-tools";
const KVT_SETTINGS = KVT_DIR + "/settings.json";
const KVT_DEFAULTS = { motion: "full", seals: true, followSystem: true, slidePane: true, tickers: { review: true, semester: true, dailies: true, explore: true } };
// capture marks at the start of a line in lecture notes: ? = didn't get this, ! = exam-relevant, => = links to a card
const CAPTURE = /^\s*(?:[-*+]\s+|\d+\.\s+)?(\?|!(?!\[)|=>|⇒)\s+\S/;
const capKind = (m) => (m === "?" ? "q" : m === "!" ? "ex" : m === "=" ? "def" : "ln");
// a definition line: "term = meaning" — an = outside equations ($…$), code, ==highlights== and arrows (=>, <=, >=, ==)
const DEF_LINE = (s) => /(^|[^=<>!:≤≥])=(?![=>])/.test(String(s)
  .replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$|`[^`\n]*`|==[^=\n]+==|<!--[\s\S]*?-->|%%[\s\S]*?%%/g, " ")
  .replace(/\[\[[^\]]*\]\]|\]\([^)]*\)|https?:\/\/\S+/g, " "));
// the mark of one line: a capture mark at its start (? ! =>), else = for a definition line
const lineMark = (s) => { const m = String(s).match(CAPTURE); if (m) return m[1]; return /^\s*(\||#|---|```)/.test(s) ? null : DEF_LINE(s) ? "=" : null; };
const PAGE_ANCHOR = /\bpp?\.\s?(\d{1,3})\b/g, HAS_PAGE = /\bpp?\.\s?\d{1,3}\b/;

// a small seeded random generator (same title → same seal)
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const BAYER4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

// a 14×14 abstract dither pattern, drawn at 4 px per cell (shown at 28 px, crisp on retina)
const sealCache = new Map();
function sealURL(title) {
  if (sealCache.has(title)) return sealCache.get(title);
  const r = mulberry(hashStr(title || "?")), N = 14, P = 4;
  const g = 4, grid = Array.from({ length: g * g }, () => r());
  const val = (x, y) => { // smooth noise
    const gx = (x / (N - 1)) * (g - 1), gy = (y / (N - 1)) * (g - 1), x0 = Math.floor(gx), y0 = Math.floor(gy);
    const x1 = Math.min(g - 1, x0 + 1), y1 = Math.min(g - 1, y0 + 1), fx = gx - x0, fy = gy - y0;
    const at = (i, j) => grid[j * g + i];
    return at(x0, y0) * (1 - fx) * (1 - fy) + at(x1, y0) * fx * (1 - fy) + at(x0, y1) * (1 - fx) * fy + at(x1, y1) * fx * fy;
  };
  const ang = r() * Math.PI * 2, mix = 0.25 + r() * 0.35, bias = 0.08 + r() * 0.12;
  const c = document.createElement("canvas"); c.width = c.height = N * P;
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff";
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const ramp = ((x - N / 2) * Math.cos(ang) + (y - N / 2) * Math.sin(ang)) / N + 0.5;
    const v = val(x, y) * (1 - mix) + ramp * mix + bias;
    if (v > (BAYER4[y % 4][x % 4] + 0.5) / 16 * 0.9 + 0.12) ctx.fillRect(x * P, y * P, P, P);
  }
  const url = c.toDataURL("image/png");
  sealCache.set(title, url);
  return url;
}
// small generated textures: worn ink (for "less" seals) and a faint paper grain
function noiseURL(size, keep, seed, cell = 1, alpha = 1) {
  const r = mulberry(seed), c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d");
  for (let y = 0; y < size; y += cell) for (let x = 0; x < size; x += cell) {
    const v = r(); if (v < keep) { ctx.fillStyle = `rgba(255,255,255,${(keep >= 1 ? v : 1) * alpha})`; ctx.fillRect(x, y, cell, cell); }
  }
  return c.toDataURL("image/png");
}
// a tileable digital halftone: dots on a grid sized by a soft noise field, plus a little speckle
const toneCache = new Map();
function halftoneURL(size = 120, cell = 4, seed = 23) {
  const key = size + ":" + seed; if (toneCache.has(key)) return toneCache.get(key);
  const r = mulberry(seed), g = 3 + (seed % 4), grid = Array.from({ length: g * g }, () => r());
  const at = (i, j) => grid[((j % g) + g) % g * g + ((i % g) + g) % g];
  const sm = (t) => t * t * (3 - 2 * t);
  const val = (x, y) => { const gx = (x / size) * g, gy = (y / size) * g, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = sm(gx - x0), fy = sm(gy - y0);
    return at(x0, y0) * (1 - fx) * (1 - fy) + at(x0 + 1, y0) * fx * (1 - fy) + at(x0, y0 + 1) * (1 - fx) * fy + at(x0 + 1, y0 + 1) * fx * fy; };
  const c = document.createElement("canvas"); c.width = c.height = size; const ctx = c.getContext("2d"); ctx.fillStyle = "#fff";
  for (let y = 0; y < size; y += cell) for (let x = 0; x < size; x += cell) {
    const v = val(x, y) * 0.75 + r() * 0.25, rad = Math.sqrt(v) * cell * 0.5;
    if (rad > 0.45) { ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, rad, 0, Math.PI * 2); ctx.fill(); }
  }
  for (let i = 0; i < size * size * 0.025; i++) ctx.fillRect(Math.floor(r() * size), Math.floor(r() * size), 1, 1);
  const u = c.toDataURL("image/png"); toneCache.set(key, u); return u;
}
// view switches: a plain, quick crossfade
function fadeCSS() {
  return `@keyframes kvt-fade-out { to { opacity: 0; } }
@keyframes kvt-fade-in { from { opacity: 0; transform: translateY(4px); } }
::view-transition-group(kvt-view) { animation-duration: 240ms; }
::view-transition-old(kvt-view) { animation: kvt-fade-out 160ms ease both; }
::view-transition-new(kvt-view) { animation: kvt-fade-in 240ms cubic-bezier(.2, .8, .2, 1) 60ms both; }
::view-transition-old(root), ::view-transition-new(root) { animation: none; }`;
}
// (old) dissolve frames: 4×4 Bayer thresholds, 2 px cells, 9 steps — kept for reference, not used
function dissolveCSS() {
  const frames = [];
  for (let k = 0; k <= 16; k += 2) {
    const c = document.createElement("canvas"); c.width = c.height = 8; const ctx = c.getContext("2d"); ctx.fillStyle = "#000";
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (BAYER4[y][x] < k) ctx.fillRect(x * 2, y * 2, 2, 2);
    frames.push(c.toDataURL("image/png"));
  }
  const steps = frames.map((u, i) => `${Math.round((i / (frames.length - 1)) * 100)}% { -webkit-mask-image: url(${u}); mask-image: url(${u}); }`).join("\n");
  return `@keyframes kvt-dissolve { ${steps} }
::view-transition-group(kvt-view) { animation-duration: 300ms; }
::view-transition-old(kvt-view) { animation: none; opacity: 1; }
::view-transition-new(kvt-view) { animation: kvt-dissolve 300ms linear both; -webkit-mask-size: 8px 8px; mask-size: 8px 8px; -webkit-mask-repeat: repeat; mask-repeat: repeat; }
::view-transition-old(root), ::view-transition-new(root) { animation: none; }`;
}

class KvtSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this, k = this.plugin.kvt;
    containerEl.empty();
    kvSettings(containerEl, this.plugin);
    containerEl.createEl("h3", { text: "Look and motion" });
    new Setting(containerEl).setName("Motion").setDesc("Full: tilt on hover and scroll, foil moves, transitions. Calm: tilt on hover and transitions only. Still: nothing moves.")
      .addDropdown((d) => d.addOptions({ full: "Full", calm: "Calm", still: "Still" }).setValue(k.settings.motion).onChange(async (v) => { k.settings.motion = v; await k.save(); }));
    new Setting(containerEl).setName("Follow the system's reduced-motion setting").setDesc("When your system asks for reduced motion, everything behaves as Still.")
      .addToggle((t) => t.setValue(k.settings.followSystem).onChange(async (v) => { k.settings.followSystem = v; await k.save(); }));
    new Setting(containerEl).setName("Slides beside lecture notes").setDesc("Opening a lecture note opens its slide PDF in one pane on the right, reused for every lecture. Page anchors like p.12 in the note turn it to that page.")
      .addToggle((t) => t.setValue(k.settings.slidePane !== false).onChange(async (v) => { k.settings.slidePane = v; await k.save(); }));
    new Setting(containerEl).setName("Card seals").setDesc("The small dither seal on each card, with its finish (normal, less, ignored, starred, frontier).")
      .addToggle((t) => t.setValue(k.settings.seals).onChange(async (v) => { k.settings.seals = v; await k.save(); }));
    // the running ticker under the dashboard header, per tab; switched off it stays as an empty strip
    containerEl.createEl("h3", { text: "Dashboard tickers" });
    for (const [tab, name] of [["review", "Review"], ["semester", "This semester"], ["dailies", "Dailies"], ["explore", "Explore"]]) {
      new Setting(containerEl).setName(`Ticker on ${name}`).setDesc(tab === "review" ? "The running numbers under the dashboard header. Switched off, the strip stays empty so the layout and the tab switch don't change." : "")
        .addToggle((t) => t.setValue(k.settings.tickers?.[tab] !== false).onChange(async (v) => {
          k.settings.tickers = { ...(k.settings.tickers || {}), [tab]: v }; await k.save(); window.__kvDashRerender?.();
        }));
    }
    containerEl.createEl("p", { cls: "setting-item-description", text: `Saved to ${KVT_SETTINGS}. Fonts and the card back live in ${KVT_DIR}/.` });
  }
}

// the palette: commands, cards, courses, lectures, games, the dashboard
// "=>" in a lecture note: suggest card titles, insert [[Title]]
class CardSuggest extends EditorSuggest {
  constructor(plugin) { super(plugin.app); this.plugin = plugin; this.limit = 12; }
  onTrigger(cursor, editor, file) {
    if (!file || !this.plugin.isLecture(file)) return null;
    const line = editor.getLine(cursor.line).slice(0, cursor.ch);
    const m = line.match(/^\s*(?:[-*+]\s+|\d+\.\s+)?(?:=>|⇒)\s?([^\[\]]{1,60})$/);
    if (!m || !m[1].trim()) return null;
    return { start: { line: cursor.line, ch: cursor.ch - m[1].length }, end: cursor, query: m[1].trim() };
  }
  getSuggestions(ctx) {
    const fz = prepareFuzzySearch(ctx.query), out = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(TOPICS)) continue;
      const al = (this.app.metadataCache.getFileCache(f)?.frontmatter?.aliases || []);
      let best = fz(f.basename), via = "";
      for (const a of Array.isArray(al) ? al : [al]) { const r = a && fz(String(a)); if (r && (!best || r.score > best.score)) { best = r; via = String(a); } }
      if (best) out.push({ title: f.basename, via, score: best.score });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, this.limit);
  }
  renderSuggestion(it, el) { el.createSpan({ text: it.title }); if (it.via) el.createSpan({ cls: "kvt-pal-hint", text: " " + it.via }); }
  selectSuggestion(it) { const c = this.context; if (!c) return; c.editor.replaceRange(`[[${it.title}]] `, c.start, c.end); }
}

class KvtPalette extends FuzzySuggestModal {
  constructor(app, items, onPick, placeholder) { super(app); this.items = items; this.onPick = onPick; this.setPlaceholder(placeholder || "Commands, cards, courses, lectures, games…"); this.limit = 60; }
  getItems() { return this.items; }
  getItemText(it) { return `${it.label} ${it.hint || ""} ${it.kind}`; }
  renderSuggestion(m, el) {
    const it = m.item; el.addClass("kvt-pal-row");
    el.createSpan({ cls: "kvt-pal-kind", text: it.kind });
    el.createSpan({ cls: "kvt-pal-label" + (it.kind === "command" ? " is-cmd" : ""), text: it.label });
    if (it.hint) el.createSpan({ cls: "kvt-pal-hint", text: it.hint });
  }
  onChooseItem(it) { this.onPick(it); }
}

// ================================================================ personal settings: _meta/kv-config.json
// Everything personal (name, degrees, review areas, what the tutor knows about the student) lives in this one file in
// the vault, never in the code. The onboarding writes it the first time; the settings tab edits it afterwards.
// The dashboard, the scripts (tutor.py, note_tool.py, connect.py) and the tutor skills read it.
const KV_CONFIG = "_meta/kv-config.json";
const KV_DEFAULTS = () => ({
  name: "", author: "", pronouns: "",
  student: { studies: "", field: "", thesis: "", angle: "" },
  degreeLabels: { "B.Sc.": "", "M.Sc.": "" },
  degreeOrder: [], categories: [], domains: {}, stopwords: [],
});
function kvNormalize(c) {
  const d = KV_DEFAULTS(), o = Object.assign(d, c || {});
  o.student = Object.assign(KV_DEFAULTS().student, (c && c.student) || {});
  o.degreeLabels = Object.assign(KV_DEFAULTS().degreeLabels, (c && c.degreeLabels) || {});
  for (const k of ["degreeOrder", "categories", "stopwords"]) if (!Array.isArray(o[k])) o[k] = [];
  if (!o.domains || typeof o.domains !== "object" || Array.isArray(o.domains)) o.domains = {};
  return o;
}
const kvLines = (t) => String(t || "").split(/\n|,/).map((x) => x.trim()).filter(Boolean);

// what the vault already holds, so the onboarding can offer it: degree folders and course notes
function kvDetect(app) {
  const degrees = [], courses = new Set();
  const root = app.vault.getAbstractFileByPath("Degrees");
  if (root && root.children) for (const f of root.children) if (f.children) degrees.push(f.name);
  for (const f of app.vault.getMarkdownFiles()) {
    if (!f.path.startsWith("Degrees/")) continue;
    const fm = app.metadataCache.getFileCache(f)?.frontmatter;
    if (fm && fm.type === "course") courses.add(f.basename);
  }
  return { degrees: degrees.sort(), courses: [...courses].sort((a, b) => a.localeCompare(b)) };
}

// choose which courses belong to one subject area: a searchable checklist of the vault's courses
class KvCoursePicker extends Modal {
  constructor(app, area, courses, onDone) { super(app); this.area = area; this.courses = courses; this.onDone = onDone; }
  onOpen() {
    const { contentEl: c } = this, a = this.area;
    this.modalEl.addClass("kv-course-picker");
    c.createEl("h3", { text: a.name ? `Courses in “${a.name}”` : "Courses in this area" });
    c.createEl("p", { cls: "setting-item-description", text: "Tick every course whose cards belong to this area. A course can be in more than one area." });
    const picked = new Set(a.courses || []);
    const all = [...new Set([...this.courses, ...picked])].sort((x, y) => x.localeCompare(y));
    const search = c.createEl("input", { type: "search", cls: "kv-cp-search", attr: { placeholder: "Filter courses…" } });
    const list = c.createDiv({ cls: "kv-cp-list" });
    const draw = () => {
      list.empty();
      const q = (search.value || "").toLowerCase();
      for (const name of all.filter((x) => x.toLowerCase().includes(q))) {
        const row = list.createEl("label", { cls: "kv-cp-row" });
        const box = row.createEl("input", { type: "checkbox" }); box.checked = picked.has(name);
        box.addEventListener("change", () => { box.checked ? picked.add(name) : picked.delete(name); });
        row.createSpan({ text: name });
      }
      if (!all.length) list.createEl("p", { cls: "setting-item-description", text: "No course notes found yet (notes in Degrees/ with type: course)." });
    };
    search.addEventListener("input", draw); draw();
    new Setting(c).addButton((b) => b.setButtonText("Done").setCta().onClick(() => { a.courses = [...picked]; this.close(); this.onDone(); }));
  }
}

// the subject areas: one line each (name, how many courses, change, remove)
function areaList(container, list, { app, courses, onChange }) {
  const wrap = container.createDiv({ cls: "kv-cfg-areas" });
  const draw = () => {
    wrap.empty();
    list.forEach((a, i) => {
      const n = (a.courses || []).length;
      new Setting(wrap).setName(a.name || "Unnamed area").setDesc(n ? `${n} course${n === 1 ? "" : "s"}: ${a.courses.slice(0, 4).join(", ")}${n > 4 ? ", …" : ""}` : "No courses yet")
        .addText((t) => t.setPlaceholder("Area name").setValue(a.name || "").onChange((v) => { a.name = v.trim(); onChange(); }))
        .addButton((b) => b.setButtonText("Choose courses").onClick(() => new KvCoursePicker(app, a, courses, () => { onChange(); draw(); }).open()))
        .addExtraButton((b) => b.setIcon("trash").setTooltip("Remove this area").onClick(() => { list.splice(i, 1); onChange(); draw(); }));
    });
    new Setting(wrap).addButton((b) => b.setButtonText("Add an area").onClick(() => { list.push({ name: "", courses: [] }); onChange(); draw(); }));
  };
  draw();
}
const AREAS_HELP = "Group your courses into a few subjects, e.g. Statistics or Ecology. Each area gets its own tile on the dashboard's Review tab, so you can review all its cards together, and the tutor suggests links between cards of the same area across different courses.";

class KvOnboarding extends Modal {
  constructor(app, plugin, cfg) {
    super(app); this.plugin = plugin; this.cfg = kvNormalize(cfg); this.step = 0; this.det = kvDetect(app);
    if (!this.cfg.degreeOrder.length) this.cfg.degreeOrder = [...this.det.degrees].reverse();
  }
  onOpen() { this.modalEl.addClass("kv-onboarding"); this.draw(); }
  draw() {
    const { contentEl: c } = this, cfg = this.cfg, S = cfg.student;
    c.empty();
    const steps = ["Welcome", "You", "Your studies", "Subject areas", "Done"];
    c.createDiv({ cls: "kv-ob-steps", text: steps.map((s, i) => (i === this.step ? `● ${s}` : `○ ${s}`)).join("   ") });
    const h = (t, p) => { c.createEl("h2", { text: t }); if (p) c.createEl("p", { cls: "setting-item-description", text: p }); };
    if (this.step === 0) {
      h("Welcome to Knowledge Vault", "Three quick questions so the dashboard and the tutor fit you. You can skip any of them and change everything later under Settings → Knowledge vault tools.");
    } else if (this.step === 1) {
      h("You");
      new Setting(c).setName("Your name").setDesc("The dashboard greets you with it, and the tutor calls you by it.")
        .addText((t) => t.setValue(cfg.name).onChange((v) => { cfg.name = v.trim(); }));
      new Setting(c).setName("Pronouns").setDesc("How the tutor refers to you, e.g. she/her, he/him, they/them.")
        .addText((t) => t.setValue(cfg.pronouns).onChange((v) => { cfg.pronouns = v.trim(); }));
    } else if (this.step === 2) {
      h("Your studies");
      new Setting(c).setName("Bachelor's programme").setDesc("Shown on the Review tab under the bachelor's progress ring.")
        .addText((t) => t.setValue(cfg.degreeLabels["B.Sc."]).onChange((v) => { cfg.degreeLabels["B.Sc."] = v.trim(); }));
      new Setting(c).setName("Master's programme").setDesc("Shown under the master's progress ring.")
        .addText((t) => t.setValue(cfg.degreeLabels["M.Sc."]).onChange((v) => { cfg.degreeLabels["M.Sc."] = v.trim(); }));
      new Setting(c).setName("Field of study").setDesc("The tutor picks its examples from this field.")
        .addText((t) => t.setValue(S.field).onChange((v) => { S.field = v.trim(); }));
      new Setting(c).setName("Thesis topic").setDesc("Optional. The tutor links cards to your thesis where it fits.")
        .addText((t) => t.setValue(S.thesis).onChange((v) => { S.thesis = v.trim(); }));
    } else if (this.step === 3) {
      h("Subject areas", AREAS_HELP);
      areaList(c, cfg.categories, { app: this.app, courses: this.det.courses, onChange: () => {} });
    } else {
      h("All set", "Open the dashboard to start. Everything can be changed under Settings → Knowledge vault tools.");
    }
    const nav = new Setting(c);
    if (this.step > 0 && this.step < 4) nav.addButton((b) => b.setButtonText("Back").onClick(() => { this.step--; this.draw(); }));
    if (this.step < 3) nav.addButton((b) => b.setButtonText(this.step === 0 ? "Start" : "Next").setCta().onClick(() => { this.step++; this.draw(); }));
    if (this.step === 3) nav.addButton((b) => b.setButtonText("Save").setCta().onClick(async () => { await this.save(); this.step = 4; this.draw(); }));
    if (this.step === 4) nav.addButton((b) => b.setButtonText("Open the dashboard").setCta().onClick(() => { this.close(); this.plugin.openDashboard(); }));
    if (this.step === 0) {
      nav.addButton((b) => b.setButtonText("Later").onClick(() => this.close()));
      nav.addButton((b) => b.setButtonText("Skip, don't ask again").onClick(async () => { await this.save(); this.close(); }));
    }
  }
  async save() {
    const cfg = this.cfg;
    cfg.categories = cfg.categories.filter((a) => a.name);
    cfg.onboarded = new Date().toISOString().slice(0, 10);
    await this.plugin.saveKvConfig(cfg);
  }
}

// the personal part of the settings tab: edits _meta/kv-config.json directly
function kvSettings(containerEl, plugin) {
  const box = containerEl.createDiv();
  box.createEl("p", { cls: "setting-item-description", text: "Loading your settings…" });
  plugin.loadKvConfig().then((raw) => {
    box.empty();
    const cfg = kvNormalize(raw), S = cfg.student, det = kvDetect(plugin.app);
    const save = debounce(() => plugin.saveKvConfig(cfg), 600, true);
    const text = (el, name, desc, get, set) => new Setting(el).setName(name).setDesc(desc).addText((t) => t.setValue(get()).onChange((v) => { set(v.trim()); save(); }));
    const area = (el, name, desc, get, set) => new Setting(el).setName(name).setDesc(desc)
      .addTextArea((t) => { t.setValue(get()).onChange((v) => { set(v); save(); }); t.inputEl.rows = 3; });

    new Setting(box).setName("About you").setHeading();
    text(box, "Name", "Used in the dashboard greeting; the tutor calls you by it.", () => cfg.name, (v) => (cfg.name = v));
    text(box, "Pronouns", "How the tutor refers to you.", () => cfg.pronouns, (v) => (cfg.pronouns = v));

    new Setting(box).setName("Studies").setHeading();
    text(box, "Bachelor's programme", "Shown on the Review tab under the bachelor's progress ring.", () => cfg.degreeLabels["B.Sc."], (v) => (cfg.degreeLabels["B.Sc."] = v));
    text(box, "Master's programme", "Shown under the master's progress ring.", () => cfg.degreeLabels["M.Sc."], (v) => (cfg.degreeLabels["M.Sc."] = v));
    text(box, "Field of study", "The tutor picks its examples from this field.", () => S.field, (v) => (S.field = v));
    text(box, "Thesis topic", "The tutor links cards to your thesis where it fits.", () => S.thesis, (v) => (S.thesis = v));

    new Setting(box).setName("Subject areas").setDesc(AREAS_HELP).setHeading();
    areaList(box, cfg.categories, { app: plugin.app, courses: det.courses, onChange: save });

    const adv = box.createEl("details", { cls: "kv-cfg-advanced" });
    adv.createEl("summary", { text: "Advanced" });
    text(adv, "Name on the thesis title page", "Empty: your name.", () => cfg.author, (v) => (cfg.author = v));
    area(adv, "Degree folders, newest first", `Folders in Degrees/, one per line. Lists show newer material first. Found: ${det.degrees.join(", ") || "none"}.`,
      () => cfg.degreeOrder.join("\n"), (v) => (cfg.degreeOrder = kvLines(v)));
    text(adv, "Your studies, for the tutor", "Degrees and years in a few words, so the tutor knows your background.", () => S.studies, (v) => (S.studies = v));
    text(adv, "Where the tutor looks for outside material", "Angles and sources that fit your field, e.g. agencies or journals.", () => S.angle, (v) => (S.angle = v));
    area(adv, "Words that don't count as a link", "When the tutor suggests links between cards, titles that share only these words are not matched. One per line.",
      () => cfg.stopwords.join("\n"), (v) => (cfg.stopwords = kvLines(v)));
    if (Object.keys(cfg.domains).length) new Setting(adv).setName("Link suggestions use their own course groups")
      .setDesc(`Your config file has separate groups for link suggestions (${Object.keys(cfg.domains).join(", ")}). Switch to use the subject areas above instead.`)
      .addButton((b) => b.setButtonText("Use subject areas").onClick(async () => { cfg.domains = {}; await plugin.saveKvConfig(cfg); plugin.settingTab.display(); }));
    new Setting(adv).setName("Setup").setDesc(`All of this is saved in ${KV_CONFIG}.`)
      .addButton((b) => b.setButtonText("Run the onboarding again").onClick(() => plugin.openOnboarding()));
  });
}

module.exports = class KvTools extends Plugin {
  async onload() {
    await this.kvtInit();
    this.thesisTimer();
    // ---------- one tooltip per item: Obsidian shows an aria-label as a tooltip at the item, the browser shows a title
    // as a second one at the cursor. In the vault's own views (anything inside a kv-… element: dashboard, study panel,
    // assignment view, dailies, pocket, cards, popups) a title is moved into aria-label, so only Obsidian's shows.
    const oneTip = (e) => {
      if (!(e instanceof Element) || !e.hasAttribute("title") || e.closest("svg") || !e.closest('[class*="kv-"]')) return;
      const t = e.getAttribute("title"); e.removeAttribute("title");
      if (t && !e.getAttribute("aria-label")) e.setAttribute("aria-label", t);
    };
    const sweep = (n) => { if (!(n instanceof Element)) return; oneTip(n); n.querySelectorAll("[title]").forEach(oneTip); };
    const tipObs = new MutationObserver((ms) => { for (const m of ms) m.type === "attributes" ? oneTip(m.target) : m.addedNodes.forEach(sweep); });
    tipObs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
    this.register(() => tipObs.disconnect());
    sweep(document.body);
    // ---------- tag the rendered blocks so the stylesheet can shape the card body
    this.registerMarkdownPostProcessor((el, ctx) => {
      const srcFile = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
      if (!ctx.frontmatter && srcFile) ctx = Object.assign(Object.create(ctx), { frontmatter: this.fmOf(srcFile), getSectionInfo: ctx.getSectionInfo?.bind(ctx), sourcePath: ctx.sourcePath });
      const kind = kindOf(ctx.sourcePath, ctx.frontmatter);
      if (!kind) return;
      const block = (n) => (n && n.parentElement) || el; // el is the block div, or a wrapper around it
      const info = ctx.getSectionInfo && ctx.getSectionInfo(el);
      const doc = info ? docInfo(info.text) : null;
      if (doc) { // which ## section this block sits in
        let sec = "intro";
        for (const [line, s] of doc.heads) if (line <= info.lineStart) sec = s;
        el.classList.add("kv-in-" + sec);
      }
      const h2 = el.querySelector("h2");
      if (h2) block(h2).classList.add("kv-sec", "kv-sec-" + slug(h2.textContent || ""));
      const h1 = el.querySelector("h1");
      if (h1) block(h1).classList.add("kv-h1-block");

      if (kind === "topic") {
        const strong = el.querySelector("p > strong:first-child");
        if (strong && /^In one line:?$/i.test((strong.textContent || "").trim())) {
          block(strong.parentElement).classList.add("kv-oneline-block");
          strong.classList.add("kv-oneline-label");
        }
        const em = el.querySelector("p > em:only-child");
        if (em && /Linked session files appear in backlinks/.test(em.textContent || "")) block(em.parentElement).classList.add("kv-placeholder");
        const intro = linkName(ctx.frontmatter && ctx.frontmatter.introduced_in);
        if (intro) el.querySelectorAll("li a.internal-link").forEach((a) => {
          if (linkName(a.getAttribute("data-href") || a.textContent) === intro) a.closest("li")?.classList.add("kv-first-met");
        });
      } else if (kind === "lecture") {
        // the "**Slides:**" line (the header links the slides) and "_Filled in when…_" placeholders
        const st = el.querySelector("p > strong:first-child");
        if (st && /^Slides:?$/.test(st.textContent.trim())) block(st.parentElement).classList.add("kv-placeholder"); // the header has the slides button
        // a ## section shows only once it has content
        if (h2 && srcFile) { const head = h2.textContent.trim(), b2 = block(h2); this.app.vault.cachedRead(srcFile).then((t) => b2.classList.toggle("kv-sec-empty", !sectionHasContent(t, head))); }
        const em = el.querySelector("p > em:only-child");
        if (em && /^(Filled in when|drop the PDF)/i.test(em.textContent.trim())) block(em.parentElement).classList.add("kv-placeholder");
        // "digested up to here" dividers from the hidden %% digest %% markers
        if (doc && info) {
          const mk = doc.marks.filter(([ln]) => ln >= info.lineStart && ln <= info.lineEnd + 1).pop();
          if (mk) { el.classList.add("kv-digest-mark"); el.dataset.digest = `summarised up to here · part ${mk[2]} · ${fmtDate(mk[1])}`; }
        }
        el.querySelectorAll("h3").forEach((h) => { if (/^Part \d+ ·/.test(h.textContent.trim())) h.classList.add("kv-part-head"); });
        // capture marks: a small accent dot in the margin, the text unchanged
        if (el.classList.contains("kv-in-notes")) el.querySelectorAll("li, p").forEach((n) => {
          const own = [...n.childNodes].filter((c) => !(c.nodeType === 1 && /^(UL|OL)$/.test(c.tagName))).map((c) => c.textContent).join("").trimStart();
          const m = lineMark(own);
          if (m) n.classList.add("kv-cap", "kv-cap-" + capKind(m));
        });
        // page anchors (p.12): click to turn the slide pane to that page
        this.pageAnchors(el, ctx.sourcePath);
      } else {
        // canvas sections show only with content (Your answer only while the session runs)
        if (h2 && srcFile) {
          const head = h2.textContent.trim(), b2 = block(h2), running = (ctx.frontmatter || {}).status === "running";
          if (head === "Your answer") b2.classList.toggle("kv-sec-empty", !running);
          else if (["Now", "Board", "Parking lot"].includes(head)) this.app.vault.cachedRead(srcFile).then((t) => b2.classList.toggle("kv-sec-empty", !sectionHasContent(t, head)));
        }
        // the log's ### parts are folded by default: click a part's heading to open it
        if (!this.nativeFold() && doc && info && el.classList.contains("kv-in-log")) {
          const part = doc.h3.filter((ln) => ln <= info.lineStart).pop();
          const logStart = (doc.heads.find(([, sl]) => sl === "log") || [Infinity])[0];
          if (part != null && part > logStart) {
            const key = ctx.sourcePath + ":" + part, open = (this.logOpen = this.logOpen || new Set()).has(key);
            el.dataset.logPart = String(part);
            const h3 = el.querySelector("h3");
            if (h3 && info.lineStart === part) {
              el.classList.add("kv-log-head"); el.classList.toggle("is-open", open);
              el.addEventListener("click", (e) => {
                if (e.target.closest("a")) return;
                const now = !this.logOpen.has(key); now ? this.logOpen.add(key) : this.logOpen.delete(key);
                const sizer = el.parentElement;
                sizer?.querySelectorAll(`[data-log-part="${part}"]`).forEach((b) => b.classList.toggle("is-open", now));
              });
            } else { el.classList.add("kv-log-body"); el.classList.toggle("is-open", open); }
          }
        }
        // the "_queue session · date_ · hub" subtitle line: the header shows it
        const p = el.querySelector("p");
        const em0 = p && p.firstElementChild && p.firstElementChild.tagName === "EM" ? p.firstElementChild : null;
        if (em0 && / session · \d{4}-\d\d-\d\d/.test(em0.textContent || "")) block(p).classList.add("kv-placeholder");
        // questions, answers, feedback
        el.querySelectorAll("p").forEach((pp) => {
          const s = pp.firstElementChild && pp.firstElementChild.tagName === "STRONG" && pp.firstChild === pp.firstElementChild ? pp.firstElementChild.textContent.trim() : "";
          if (/^Q\d+\b/.test(s)) pp.classList.add("kv-q");
          else if (/^Answers?\b/i.test(s)) pp.classList.add("kv-a");
          else if (/^Feedback\b/i.test(s)) pp.classList.add("kv-fb");
          else if (/^(Motivate|Establish|Your own notes|Where you met it)/i.test(s)) pp.classList.add("kv-step");
        });
        el.querySelectorAll("li").forEach((li) => {
          const t = (li.textContent || "").trim();
          const c = /^✓/.test(t) ? "kv-ok" : /^✗/.test(t) ? "kv-bad" : /^~/.test(t) ? "kv-part" : /^⚠/.test(t) ? "kv-warn" : /^Missing\b/i.test(t) ? "kv-miss" : "";
          if (c) li.classList.add("kv-mark", c);
        });
        // score badges: Scores table and the Cards chips
        el.querySelectorAll("table tbody tr").forEach((tr) => {
          const td = tr.children[1];
          const n = td && td.textContent.trim();
          if (n && /^\d{1,2}$/.test(n)) { td.textContent = ""; td.createSpan({ cls: "kv-score-badge is-" + band(+n), text: n }); }
        });
        // the Cards list becomes a grid of small card tiles
        const ul = el.querySelector(":scope > ul");
        if (ul && el.classList.contains("kv-in-cards") && !el.classList.contains("kv-sec")) {
          const names = [...ul.querySelectorAll(":scope > li")].map((li) => { const a = li.querySelector("a.internal-link"); return a ? linkName(a.getAttribute("data-href") || a.textContent) : null; }).filter(Boolean);
          const fm = ctx.frontmatter || {};
          if (names.length) ul.replaceWith(this.miniGrid(names, ctx.sourcePath, {
            scores: doc ? doc.scores : {}, running: fm.status === "running",
            role: (i) => (fm.structure === "hub" ? (i === 0 ? "hub" : "spoke") : fm.structure === "chain" ? String(i + 1) : ""),
          }));
        }
      }
      soon();
    });
    const refresh = () => this.decorateAll();
    const soon = debounce(refresh, 120, true);
    this.registerEvent(this.app.workspace.on("layout-change", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", refresh));
    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      this.readingDefault(file); refresh();
      // only a note newly opened in its pane: coming back to it (e.g. after closing the slides) changes nothing
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      const fresh = !!(file && view && view.file === file && view.leaf.__kvLastFile !== file.path);
      if (view && file) view.leaf.__kvLastFile = file.path;
      if (!fresh) return;
      this.slidesFor(file);
      if (this.isLecture(file)) this.foldAll(view, file);
    }));
    this.registerEditorSuggest(new CardSuggest(this));
    // a new running session log takes over the study panel: it is the live canvas
    this.app.workspace.onLayoutReady(() => this.registerEvent(this.app.vault.on("create", (f) => {
      if (!(f instanceof TFile) || f.extension !== "md" || !f.path.startsWith(SESSIONS) || Date.now() - f.stat.ctime > 120000) return;
      let tries = 0;
      const go = () => {
        const fm = this.fmOf(f);
        if (fm.status !== "running") { if (++tries < 10) setTimeout(go, 400); return; }
        const leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file?.path === "Study.md");
        if (leaf) leaf.openFile(f, { state: { mode: "preview" }, active: false });
      };
      setTimeout(go, 400);
    })));
    if (CM) this.registerEditorExtension([this.captureExtension(), this.quietHeadingsExtension()]);
    this.registerEvent(this.app.metadataCache.on("changed", (file, _d, cache) => { if (kindOf(file.path, cache && cache.frontmatter)) this.decorateAll(file.path); }));
    // typing arrows like in Notion: "->" becomes →, "<-" becomes ←, "<->" (← then >) becomes ↔. Only while typing
    // (pasting and undo are left alone; one undo brings the typed characters back), not inside code (fenced blocks or
    // `inline`), not in the properties, and not the end of an HTML comment ("-->").
    try {
      const { EditorView } = require("@codemirror/view");
      let iso = null; try { iso = require("@codemirror/commands").isolateHistory; } catch (e) {}
      this.registerEditorExtension(EditorView.inputHandler.of((view, from, to, text) => {
        if (text !== ">" && text !== "-") return false;
        const st = view.state, line = st.doc.lineAt(from), before = st.sliceDoc(line.from, from) + text;
        let n = 0, arrow = "";
        if (before.endsWith("<->")) { n = 3; arrow = "↔"; }
        else if (before.endsWith("←>")) { n = 2; arrow = "↔"; }
        else if (before.endsWith("->") && !before.endsWith("-->")) { n = 2; arrow = "→"; }
        else if (before.endsWith("<-") && !before.endsWith("<!-")) { n = 2; arrow = "←"; }
        if (!n) return false;
        if (((before.match(/`/g) || []).length % 2) === 1) return false; // inside inline code
        let fence = false, fm = false;
        for (let i = 1; i < line.number; i++) {
          const l = st.doc.line(i).text;
          if (i === 1 && l.trim() === "---") { fm = true; continue; }
          if (fm) { if (l.trim() === "---" || l.trim() === "...") fm = false; continue; }
          if (/^\s*(```|~~~)/.test(l)) fence = !fence;
        }
        if (fence || fm) return false;
        // first the typed character as typed, then the arrow as its own step, so undo gives the characters back
        view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: "input.type" });
        const start = from + text.length - n;
        view.dispatch({ changes: { from: start, to: from + text.length, insert: arrow }, selection: { anchor: start + arrow.length }, userEvent: "input.type.arrow",
          ...(iso ? { annotations: iso.of("before") } : {}) });
        return true;
      }));
    } catch (e) { console.warn("Knowledge vault: arrow typing unavailable", e); }
    this.app.workspace.onLayoutReady(refresh);

    // ---------- last session instead of today's daily note
    // the core daily-note ribbon icon stays (so the ribbon settings keep working); its click is taken over
    this.addCommand({ id: "open-last-session", name: "Open last session note", callback: () => this.openLastSession() });
    // dashboard button
    this.addRibbonIcon("layout-dashboard", "Open dashboard", () => this.openDashboard());
    this.addCommand({ id: "open-dashboard", name: "Open dashboard", callback: () => this.openDashboard() });
    const DAILY = '.side-dock-ribbon-action[aria-label="Open today\'s daily note"], .side-dock-ribbon-action.kv-daily';
    const tag = () => document.querySelectorAll(DAILY).forEach((b) => { b.classList.add("kv-daily"); b.setAttribute("aria-label", "Open last session"); });
    this.registerDomEvent(document, "click", (e) => {
      const b = e.target instanceof Element && e.target.closest(DAILY);
      if (!b) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      this.openLastSession();
    }, { capture: true });
    this.app.workspace.onLayoutReady(() => {
      tag();
      const cmd = this.app.commands?.commands?.["daily-notes"];
      if (!cmd || cmd.__kv) return;
      this.dailyOrig = { callback: cmd.callback, checkCallback: cmd.checkCallback };
      cmd.callback = () => this.openLastSession();
      delete cmd.checkCallback;
      cmd.__kv = true;
    });
    this.registerEvent(this.app.workspace.on("layout-change", tag));
  }

  onunload() {
    this.flushThesis();
    document.body.classList.remove("kv-show-props");
    document.querySelectorAll(".kv-daily").forEach((b) => { b.classList.remove("kv-daily"); b.setAttribute("aria-label", "Open today's daily note"); });
    const cmd = this.app.commands?.commands?.["daily-notes"];
    if (cmd && cmd.__kv && this.dailyOrig) {
      cmd.callback = this.dailyOrig.callback;
      if (this.dailyOrig.checkCallback) cmd.checkCallback = this.dailyOrig.checkCallback;
      delete cmd.__kv;
    }
    document.querySelectorAll(PARTS.map((c) => "." + c).join(",")).forEach((e) => e.remove());
    document.querySelectorAll(".kv-card-view").forEach((e) => e.classList.remove("kv-card-view", "kv-topic", "kv-session"));
  }

  // ---------------------------------------------------------------- sessions
  lastSession() {
    let best = null, bestKey = "";
    for (const f of this.app.vault.getMarkdownFiles()) {
      if (!f.path.startsWith(SESSIONS)) continue;
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter || {};
      if (fm.type && fm.type !== "session") continue;
      const key = String(fm.date || f.basename.slice(0, 10)) + String(fm.started || "") + String(f.stat.ctime).padStart(15, "0");
      if (key > bestKey) { bestKey = key; best = f; }
    }
    return best;
  }
  // ------------------------------------------------------------------ Knowledge Vault: shared layer
  // vaults set up before the rename keep their settings and data in an older assets folder: move them to _meta/kv-tools once
  async migrateOldDir() {
    const ad = this.app.vault.adapter, OLD = "_meta/" + "kn" + "ut";
    try {
      if (!(await ad.exists(OLD))) return;
      if (!(await ad.exists(KVT_DIR))) await ad.mkdir(KVT_DIR);
      const walk = async (dir) => {
        const ls = await ad.list(dir);
        for (const f of ls.folders) await walk(f);
        for (const f of ls.files) {
          let to = KVT_DIR + f.slice(OLD.length);
          if (to === KVT_DIR + "/" + "kn" + "ut.json") to = KVT_SETTINGS;
          if (await ad.exists(to)) await ad.remove(f);
          else { const d = to.slice(0, to.lastIndexOf("/")); if (!(await ad.exists(d))) await ad.mkdir(d); await ad.rename(f, to); }
        }
      };
      await walk(OLD);
      await ad.rmdir(OLD, true);
    } catch (e) { console.warn("Knowledge vault: moving old settings failed", e); }
  }
  async kvtInit() {
    const app = this.app, plugin = this, ad = app.vault.adapter;
    await this.migrateOldDir();
    const k = (this.kvt = { settings: { ...KVT_DEFAULTS } });
    try { Object.assign(k.settings, JSON.parse(await ad.read(KVT_SETTINGS))); } catch (e) {}
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    k.motion = () => (k.settings.followSystem && media.matches ? "still" : k.settings.motion);
    k.apply = () => {
      const b = document.body;
      b.classList.remove("kvt-motion-full", "kvt-motion-calm", "kvt-motion-still");
      b.classList.add("kvt-motion-" + k.motion());
      b.classList.toggle("kvt-seals-off", !k.settings.seals);
    };
    k.save = async () => {
      if (!(await ad.exists(KVT_DIR))) await ad.mkdir(KVT_DIR);
      await ad.write(KVT_SETTINGS, JSON.stringify(k.settings, null, 2));
      k.apply();
    };
    k.apply();
    this.registerDomEvent(media, "change", () => k.apply());
    this.settingTab = new KvtSettingTab(app, this);
    this.addSettingTab(this.settingTab);
    // first run: no personal settings yet, so offer the onboarding once the vault has loaded
    this.addCommand({ id: "onboarding", name: "Set up Knowledge Vault (onboarding)", callback: () => this.openOnboarding() });
    this.app.workspace.onLayoutReady(async () => { if (!(await this.app.vault.adapter.exists(KV_CONFIG))) this.openOnboarding(); });

    // fonts and the card back, from the vault (works offline)
    k.urls = [];
    const blobURL = async (path, type) => { const u = URL.createObjectURL(new Blob([await ad.readBinary(path)], { type })); k.urls.push(u); return u; };
    const loadFont = async (family, path, desc) => { try { const f = new FontFace(family, await ad.readBinary(path), desc); await f.load(); document.fonts.add(f); (k.fonts = k.fonts || []).push(f); } catch (e) { console.warn("Knowledge vault: font", path, e); } };
    await Promise.all([
      loadFont("Doto", KVT_DIR + "/fonts/Doto.woff2", { weight: "100 900" }),
      loadFont("JetBrains Mono", KVT_DIR + "/fonts/JetBrainsMono-400.woff2", { weight: "400" }),
      loadFont("JetBrains Mono", KVT_DIR + "/fonts/JetBrainsMono-600.woff2", { weight: "600" }),
    ]);
    try { document.body.style.setProperty("--kvt-card-back", `url(${await blobURL(KVT_DIR + "/card-back.png", "image/png")})`); } catch (e) {}
    document.body.style.setProperty("--kvt-wear", `url(${noiseURL(56, 0.72, 7, 4)})`);
    document.body.style.setProperty("--kvt-grain", `url(${halftoneURL()})`);
    const st = document.createElement("style"); st.id = "kvt-dissolve"; st.textContent = fadeCSS(); document.head.appendChild(st); k.style = st;

    // tilt: the card under the cursor follows it; scrolling tilts visible cards a little and settles
    k.tilt = (el) => {
      if (!el || el.__kvtTilt) return; el.__kvtTilt = true;
      el.classList.add("kvt-tilt");
      el.addEventListener("pointermove", (e) => {
        if (k.motion() === "still") return;
        const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        el.style.setProperty("--rx", `${((0.5 - py) * 7).toFixed(2)}deg`); el.style.setProperty("--ry", `${((px - 0.5) * 7).toFixed(2)}deg`);
        el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`); el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
        el.classList.add("is-tilting");
      });
      el.addEventListener("pointerleave", () => { el.classList.remove("is-tilting"); ["--rx", "--ry", "--mx", "--my"].forEach((p) => el.style.removeProperty(p)); });
    };
    let sv = 0, raf = 0, lastTop = new WeakMap();
    const settle = () => { sv *= 0.9; if (Math.abs(sv) < 0.02) sv = 0; document.body.style.setProperty("--kvt-scroll", sv.toFixed(3)); raf = sv ? requestAnimationFrame(settle) : 0; };
    this.registerDomEvent(document, "scroll", (e) => {
      if (k.motion() !== "full") return;
      const t = e.target; if (!(t instanceof Element)) return;
      const prev = lastTop.get(t) ?? t.scrollTop; lastTop.set(t, t.scrollTop);
      sv = Math.max(-1, Math.min(1, sv + (t.scrollTop - prev) / 70));
      if (!raf) raf = requestAnimationFrame(settle);
    }, { capture: true, passive: true });

    // a card: seal + finish state + tilt. state: normal | less | ignored | starred | frontier
    k.seal = sealURL;
    // the dashboard's slides button: a lecture's decks as tabs of the slide pane beside the dashboard
    k.openDecks = (files) => { const pdfs = files.filter((f) => f.extension === "pdf"); files.filter((f) => f.extension !== "pdf").forEach((f) => this.app.openWithDefaultApp?.(f.path)); return this.openDeckTabs(pdfs, this.app.workspace.getMostRecentLeaf(), pdfs[0]); };
    k.decorate = (el, title, state = "normal", sealParent) => {
      if (!el) return el;
      el.classList.add("kvt-card");
      ["normal", "reviewed", "less", "ignored", "starred", "frontier"].forEach((s) => el.classList.toggle("kvt-" + s, s === state));
      if (title) {
        let s = el.querySelector(":scope .kvt-seal");
        if (!s) { s = createSpan({ cls: "kvt-seal" }); s.setAttribute("aria-hidden", "true"); (sealParent || el).appendChild(s); }
        s.style.setProperty("--seal", `url(${sealURL(title)})`);
        // the card's own halftone, from the same seed as its seal
        const h = hashStr("tone:" + title);
        el.style.setProperty("--kvt-tex", `url(${halftoneURL(160, 4, h)})`);
        el.style.setProperty("--kvt-tex-pos", `${h % 160}px ${(h >>> 8) % 160}px`);
      }
      k.tilt(el);
      return el;
    };
    k.setState = (el, state) => { ["normal", "reviewed", "less", "ignored", "starred", "frontier"].forEach((s) => el.classList.toggle("kvt-" + s, s === state)); };

    // the ✻ pill: what was copied, and where to paste it
    k.pill = (text, sub = "paste into Claude Code") => {
      document.querySelectorAll(".kvt-pill").forEach((p) => p.remove());
      const p = document.body.createDiv({ cls: "kvt-pill" });
      p.createSpan({ cls: "kvt-pill-star", text: "✻" });
      p.createSpan({ cls: "kvt-pill-cmd", text });
      if (sub) p.createSpan({ cls: "kvt-pill-sub", text: sub });
      setTimeout(() => p.classList.add("is-out"), 3800);
      setTimeout(() => p.remove(), 4300);
    };
    // every copied prompt also opens the Claude Code sidebar (the claude-sidebar plugin) with its terminal focused,
    // so the prompt only needs pasting
    k.openAgent = () => { try { const p = this.app.plugins?.plugins?.["claude-sidebar"]; if (p?.activateView) { p.activateView(); return true; } } catch (e) {} return false; };
    k.copy = async (cmd, sub, shown) => { try { await navigator.clipboard.writeText(cmd); } catch (e) {} k.pill(shown || cmd, sub); k.openAgent(); };

    // the dither dissolve between two states of a view
    k.transition = (el, update) => {
      if (!document.startViewTransition || k.motion() === "still" || !el) { update(); return; }
      el.style.viewTransitionName = "kvt-view";
      const vt = document.startViewTransition(() => update());
      vt.finished.finally(() => { if (el.isConnected) el.style.viewTransitionName = ""; });
    };

    // the palette (Cmd/Ctrl+K)
    this.addCommand({ id: "kvt-palette", name: "Open the vault palette", callback: () => this.openPalette() });
    this.registerDomEvent(window, "keydown", (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      const t = e.target;
      if (t instanceof Element && t.closest(".cm-editor, input, textarea, [contenteditable='true'], .modal-container")) return; // editing: keep Insert link
      e.preventDefault(); e.stopPropagation(); this.openPalette();
    }, { capture: true });
    window.kvt = k;
    this.register(() => { if (window.kvt === k) delete window.kvt; k.urls.forEach((u) => URL.revokeObjectURL(u)); (k.fonts || []).forEach((f) => document.fonts.delete(f)); k.style?.remove();
      document.body.classList.remove("kvt-motion-full", "kvt-motion-calm", "kvt-motion-still", "kvt-seals-off");
      ["--kvt-card-back", "--kvt-wear", "--kvt-grain", "--kvt-scroll"].forEach((p) => document.body.style.removeProperty(p)); });
  }

  async skillCommands() {
    const ad = this.app.vault.adapter, out = [];
    try {
      const { folders } = await ad.list(".claude/skills");
      for (const f of folders) {
        try {
          const t = await ad.read(f + "/SKILL.md");
          const name = f.split("/").pop();
          const desc = (t.match(/^description:\s*"?(.*?)"?\s*$/m) || [, ""])[1];
          const hint = (t.match(/^argument-hint:\s*"?(.*?)"?\s*$/m) || [, ""])[1];
          if (["tutor"].includes(name)) continue;
          out.push({ kind: "command", label: "/" + name, hint, desc });
        } catch (e) {}
      }
    } catch (e) {}
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }
  async openPalette() {
    const app = this.app, mc = app.metadataCache, k = this.kvt;
    const files = app.vault.getMarkdownFiles();
    const fm = (f) => mc.getFileCache(f)?.frontmatter || {};
    const cards = files.filter((f) => f.path.startsWith(TOPICS)).map((f) => ({ kind: "card", label: f.basename, file: f }));
    const courses = files.filter((f) => fm(f).type === "course").map((f) => ({ kind: "course", label: f.basename, file: f }));
    const lectures = files.filter((f) => fm(f).type === "lecture").map((f) => ({ kind: "lecture", label: f.basename, file: f }));
    const games = files.filter((f) => f.path.startsWith("Dailies/")).map((f) => ({ kind: "game", label: f.basename, file: f }));
    const cmds = await this.skillCommands();
    const items = [{ kind: "view", label: "Dashboard", open: () => this.openDashboard() }, ...cmds, ...games, ...courses, ...lectures, ...cards];
    const open = (f) => app.workspace.getLeaf(false).openFile(f, { state: { mode: "preview" } });
    const argFor = (hint) => (/card/i.test(hint) ? cards : /course/i.test(hint) ? [...courses, ...lectures] : /lecture/i.test(hint) ? lectures : /topic/i.test(hint) ? cards : null);
    new KvtPalette(app, items, (it) => {
      if (it.open) return it.open();
      if (it.kind !== "command") return open(it.file);
      const args = it.hint && /^</.test(it.hint.trim()) ? argFor(it.hint) : null; // required argument: pick it next
      if (!args) return k.copy(it.label);
      new KvtPalette(app, args, (a) => k.copy(`${it.label} ${a.label}`), `${it.label} ${it.hint}`).open();
    }).open();
  }

  async loadKvConfig() {
    try { return JSON.parse(await this.app.vault.adapter.read(KV_CONFIG)) || {}; } catch (e) { return {}; }
  }
  async saveKvConfig(cfg) {
    const ad = this.app.vault.adapter, dir = KV_CONFIG.slice(0, KV_CONFIG.lastIndexOf("/"));
    if (!(await ad.exists(dir))) await ad.mkdir(dir);
    await ad.write(KV_CONFIG, JSON.stringify(cfg, null, 2) + "\n");
    window.__kvDashRerender?.(true);
  }
  async openOnboarding() { new KvOnboarding(this.app, this, await this.loadKvConfig()).open(); }
  async openDashboard() {
    const f = this.app.vault.getAbstractFileByPath("Dashboard.md");
    if (!f) { new Notice("Dashboard.md not found in the vault root"); return; }
    const open = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file?.path === "Dashboard.md");
    if (open) { this.app.workspace.setActiveLeaf(open, { focus: true }); this.app.workspace.revealLeaf(open); return; }
    await this.app.workspace.getLeaf(false).openFile(f, { state: { mode: "preview" } });
  }
  async openLastSession() {
    const f = this.lastSession();
    if (!f) { new Notice("No session notes yet — they appear in Sessions/ after your first tutor session."); return; }
    await this.app.workspace.getLeaf(false).openFile(f);
  }

  // ---------------------------------------------------------------- card views
  fmOf(file) { return (file && this.app.metadataCache.getFileCache(file)?.frontmatter) || {}; }
  readingDefault(file) {
    if (!READING_BY_DEFAULT || !file) return;
    const fm = this.fmOf(file), kind = kindOf(file.path, fm);
    if (!kind || (kind === "lecture" && fm.status === "draft") || kind === "section") return; // a draft lecture or a thesis section is being written: stay in editing
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.file !== file || view.getMode() === "preview") return;
    const leaf = view.leaf, st = leaf.getViewState();
    if (st.state && st.state.mode === "source") { st.state.mode = "preview"; leaf.setViewState(st); }
  }

  // ---- slides of a lecture: kept in the frontmatter (slides: ["[[deck.pdf]]"]), files live in Slides/<course>/
  slidesMenu(e, file, decks) {
    const m = new Menu();
    if (decks.length) {
      // one "Show" per deck: with two or more slide sets each can be put in the slide pane
      if (decks.length === 1) m.addItem((i) => i.setTitle("Show beside the note").setIcon("presentation").onClick(() => this.showDeck(file, decks)));
      else for (const d of decks) m.addItem((i) => i.setTitle(`Show ${d.name}`).setIcon("presentation").onClick(() => this.showDeck(file, decks, d)));
      m.addSeparator();
      m.addItem((i) => i.setTitle("Replace slides…").setIcon("replace").onClick(() => this.chooseDecks(file, (fs) => this.setDecks(file, fs))));
      m.addItem((i) => i.setTitle("Add another deck…").setIcon("plus").onClick(() => this.chooseDecks(file, (fs) => this.setDecks(file, [...decks, ...fs]))));
      for (const d of decks) m.addItem((i) => i.setTitle(`Remove ${d.name}`).setIcon("x").onClick(() => this.setDecks(file, decks.filter((x) => x !== d), d)));
    } else {
      m.addItem((i) => i.setTitle("Import from this computer…").setIcon("upload").onClick(() => this.importDecks(file).then((fs) => fs.length && this.setDecks(file, fs))));
      m.addItem((i) => i.setTitle("Choose from the vault…").setIcon("search").onClick(() => this.chooseDecks(file, (fs) => this.setDecks(file, fs), true)));
    }
    m.showAtMouseEvent(e);
  }
  showDeck(file, decks, pick) {
    const pdf = pick ? (pick.extension === "pdf" ? pick : null) : decks.find((d) => d.extension === "pdf");
    if (pdf) {
      const src = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view.file === file);
      return this.openDeckTabs(decks, src, pdf);
    }
    const d = pick || decks[0]; // PowerPoint and friends: Obsidian can't show them, so they open in their own app
    if (this.app.openWithDefaultApp) this.app.openWithDefaultApp(d.path); else new Notice(`Open ${d.name} from the file explorer`);
  }
  chooseDecks(file, done, vaultOnly) {
    const course = linkName(this.fmOf(file).course);
    const files = this.app.vault.getFiles().filter((f) => SLIDE_EXT.includes(f.extension))
      .sort((a, b) => (b.path.startsWith(`Slides/${course}/`) - a.path.startsWith(`Slides/${course}/`)) || b.stat.mtime - a.stat.mtime);
    const items = [...(vaultOnly ? [] : [{ kind: "import", label: "Import from this computer…" }]), ...files.map((f) => ({ kind: f.extension, label: f.path, file: f }))];
    new KvtPalette(this.app, items, async (it) => { if (it.kind === "import") { const fs = await this.importDecks(file); if (fs.length) done(fs); } else done([it.file]); }, "Slides for this lecture: pick a file, or import one").open();
  }
  async importDecks(file, list) {
    const pick = list ? Promise.resolve(list) : new Promise((res) => {
      const inp = document.createElement("input"); inp.type = "file"; inp.multiple = true; inp.accept = SLIDE_EXT.map((x) => "." + x).join(",");
      inp.addEventListener("change", () => res([...(inp.files || [])])); inp.click();
    });
    const files = (await pick).filter((f) => SLIDE_EXT.includes(f.name.split(".").pop().toLowerCase()));
    const course = linkName(this.fmOf(file).course) || "Unsorted", dir = `Slides/${course}`, out = [];
    if (files.length && !this.app.vault.getAbstractFileByPath(dir)) { try { await this.app.vault.createFolder(dir); } catch (e) {} }
    for (const f of files) {
      let path = `${dir}/${f.name}`;
      if (this.app.vault.getAbstractFileByPath(path)) { const fm = this.fmOf(file), dot = f.name.lastIndexOf("."); path = `${dir}/${f.name.slice(0, dot)} (L${String(fm.lecture || "").padStart(2, "0")})${f.name.slice(dot)}`; }
      let n = 2; while (this.app.vault.getAbstractFileByPath(path)) { const dot = path.lastIndexOf("."); path = path.slice(0, dot).replace(/ \d+$/, "") + ` ${n++}` + path.slice(dot); }
      out.push(await this.app.vault.createBinary(path, await f.arrayBuffer()));
    }
    return out;
  }
  async setDecks(file, decks, removed) {
    const uniq = [...new Map(decks.map((d) => [d.path, d])).values()];
    // one JSON-style line, as the vault's scripts write it
    const line = `slides: ${JSON.stringify(uniq.map((d) => `[[${d.name}]]`))}`;
    await this.app.vault.process(file, (t) => {
      if (!t.startsWith("---\n")) return `---\n${line}\n---\n` + t;
      const end = t.indexOf("\n---", 4), head = t.slice(0, end), rest = t.slice(end);
      const h2 = /^slides:/m.test(head) ? head.replace(/^slides:.*(?:\n[ \t]+-.*)*/m, line) : head + "\n" + line;
      return h2 + rest;
    });
    new Notice(removed ? `Removed ${removed.name} from this lecture (the file stays in ${removed.parent?.path || "the vault"})` : uniq.length ? `Slides: ${uniq.map((d) => d.name).join(", ")}` : "No slides");
    if (!removed && uniq.some((d) => d.extension === "pdf")) setTimeout(() => this.slidesFor(file, null, true), 300);
  }
  // one-off diagnostics: which folding hooks this Obsidian offers (written to _meta/kv-tools/fold-probe.json)
  async foldProbe(view, file) {
    if (this.probed) return; this.probed = true;
    try {
      const fns = (o) => { const out = new Set(); let x = o; for (let i = 0; x && i < 4; i++, x = Object.getPrototypeOf(x)) Object.getOwnPropertyNames(x).forEach((k) => { try { if (typeof o[k] === "function") out.add(k); } catch (e) {} }); return [...out].filter((k) => /fold|collapse|section|render/i.test(k)).sort(); };
      const pm = view.previewMode, r = pm?.renderer, fmgr = this.app.foldManager;
      let saved = null; try { saved = fmgr?.load ? await fmgr.load(file) : null; } catch (e) { saved = String(e); }
      const sec = r?.sections?.find?.((x) => x?.el?.querySelector?.("h3"));
      const data = { obsidian: (window.electron && navigator.userAgent) || "", foldManager: fmgr ? fns(fmgr) : null, savedFolds: saved,
        previewMode: pm ? fns(pm) : null, renderer: r ? fns(r) : null, rendererKeys: r ? Object.keys(r).slice(0, 60) : null,
        section: sec ? { keys: Object.keys(sec), fns: fns(sec) } : null,
        foldHeading: this.app.vault.getConfig ? this.app.vault.getConfig("foldHeading") : null };
      await this.app.vault.adapter.write(KVT_DIR + "/fold-probe.json", JSON.stringify(data, null, 1));
    } catch (e) { try { await this.app.vault.adapter.write(KVT_DIR + "/fold-probe.json", JSON.stringify({ error: String(e) })); } catch (e2) {} }
  }
  nativeFold() { return typeof this.app.foldManager?.load === "function" && typeof this.app.foldManager?.save === "function"; }
  // session logs open with every ### part of the Log folded, using Obsidian's own heading folds (scrolling stays
  // smooth). Done once per log (remembered in _meta/kv-tools/folded-logs.json); after that Obsidian keeps what you open.
  async foldLog(view, file) {
    const store = KVT_DIR + "/folded-logs.json", ad = this.app.vault.adapter;
    if (!this.foldDefaults) { try { this.foldDefaults = JSON.parse(await ad.read(store)); } catch (e) { this.foldDefaults = {}; } }
    if (this.foldDefaults[file.path]) return;
    this.foldDefaults[file.path] = todayISO();
    try {
      const fmgr = this.app.foldManager;
      const lines = (await this.app.vault.cachedRead(file)).split("\n");
      const logAt = lines.findIndex((l) => /^## Log\s*$/.test(l));
      const folds = [];
      if (logAt >= 0) for (let i = logAt + 1; i < lines.length; i++) {
        if (/^## /.test(lines[i])) break;
        if (!/^### /.test(lines[i])) continue;
        let j = i + 1; while (j < lines.length && !/^#{2,3} /.test(lines[j])) j++;
        let end = j - 1; while (end > i && !lines[end].trim()) end--;
        if (end > i) folds.push({ from: i, to: end });
      }
      if (!folds.length) return;
      let saved = null; try { saved = await fmgr.load(file); } catch (e) {}
      const byFrom = new Map(((saved && saved.folds) || []).map((f) => [f.from, f]));
      for (const f of folds) byFrom.set(f.from, f);
      const info = { folds: [...byFrom.values()].sort((x, y) => x.from - y.from), lines: lines.length };
      await fmgr.save(file, info);
      const apply = () => { if (view.file === file) view.previewMode?.applyFoldInfo?.(info); };
      apply(); setTimeout(apply, 250); setTimeout(apply, 1000); // after Obsidian has drawn the page
      await ad.write(store, JSON.stringify(this.foldDefaults, null, 1));
    } catch (e) { console.warn("kv-tools: could not fold the log", e); delete this.foldDefaults[file.path]; }
  }
  // a lecture opens with every heading folded (Obsidian's own folds, so opening one shows its sub-headings folded too)
  async foldAll(view, file) {
    if (!this.nativeFold()) return;
    try {
      const lines = (await this.app.vault.cachedRead(file)).split("\n");
      let i0 = 0;
      if (lines[0] === "---") { const e = lines.indexOf("---", 1); if (e > 0) i0 = e + 1; }
      // a summary that has content stays open (with everything under it); every other heading is folded
      const text = lines.join("\n"), sAt = lines.findIndex((l) => /^## Summary\s*$/.test(l));
      let sEnd = sAt; if (sAt >= 0) { sEnd = sAt + 1; while (sEnd < lines.length && !/^## /.test(lines[sEnd])) sEnd++; }
      const keepSummary = sAt >= 0 && sectionHasContent(text, "Summary");
      const folds = [];
      for (let i = i0; i < lines.length; i++) {
        const m = /^(#{2,6}) /.exec(lines[i]); if (!m) continue;
        if (keepSummary && i >= sAt && i < sEnd) continue;
        const lv = m[1].length;
        let j = i + 1; while (j < lines.length && !(/^(#{1,6}) /.test(lines[j]) && /^#+/.exec(lines[j])[0].length <= lv)) j++;
        let end = j - 1; while (end > i && !lines[end].trim()) end--;
        if (end > i) folds.push({ from: i, to: end });
      }
      if (!folds.length) return;
      const info = { folds, lines: lines.length };
      await this.app.foldManager.save(file, info);
      const apply = () => { if (view.file !== file) return; try { view.currentMode?.applyFoldInfo?.(info); } catch (e) {} try { view.previewMode?.applyFoldInfo?.(info); } catch (e) {} };
      apply(); setTimeout(apply, 200); setTimeout(apply, 700);
    } catch (e) { console.warn("kv-tools: could not fold the lecture", e); }
  }
  followCanvas(view, file, fm) {
    const seen = (this.canvasSeen = this.canvasSeen || {}), s0 = seen[file.path] || {};
    const nowAt = String(fm.now_at || ""), cur = linkName(fm.current);
    if (nowAt && nowAt !== s0.nowAt) setTimeout(() => { // the question changed: bring Now into view below the header
      const sc = view.containerEl.querySelector(".markdown-preview-view"), now = sc && sc.querySelector(".kv-sec-now");
      const head = sc && sc.querySelector(".mod-header");
      if (now) sc.scrollTo({ top: Math.max(0, now.offsetTop - (head ? head.offsetHeight : 0) - 12), behavior: "smooth" });
    }, 350);
    if (cur && cur !== s0.cur) { // the card changed: the slide pane turns to where that card came from
      const cf = this.app.metadataCache.getFirstLinkpathDest(cur, file.path);
      if (cf && this.kvt?.settings.slidePane !== false) this.app.vault.cachedRead(cf).then((t) => {
        const m = t.match(/\[\[([^\]|#]+\.pdf)#page=(\d+)/i);
        let pdf = m && this.app.metadataCache.getFirstLinkpathDest(m[1], cf.path), page = m ? +m[2] : null;
        if (!pdf) { // no slide link on the card: the slides of the lecture it was introduced in
          const lf = this.app.metadataCache.getFirstLinkpathDest(linkName(this.fmOf(cf).introduced_in), cf.path);
          pdf = lf ? this.slidePdfs(lf)[0] : null;
        }
        if (pdf) this.openDeck(pdf, page, view.leaf);
      });
    }
    seen[file.path] = { nowAt, cur };
  }
  // ---- the slide pane: one split on the right, reused for every lecture; a lecture's decks are tabs in it
  slideGroupLeaves() {
    const out = []; const g = this.slideGroup;
    if (g) this.app.workspace.iterateAllLeaves((l) => { if (l.parent === g) out.push(l); });
    return out;
  }
  // open these PDFs as tabs of the slide pane (made beside `src` when there is none), show `focus` (at `page`).
  // prune: tabs of other lectures' slides in the pane are reused or closed, so the pane holds just these decks
  async openDeckTabs(decks, src, focus, page, prune = true) {
    const ws = this.app.workspace, want = decks.filter((d) => d && d.extension === "pdf");
    if (!want.length) return;
    let tabs = this.slideGroupLeaves();
    if (!tabs.length) { if (!src) return; const leaf = ws.createLeafBySplit(src, "vertical"); this.slideGroup = leaf.parent; tabs = [leaf]; }
    const group = this.slideGroup;
    const isSlideTab = (l) => { const t = l.view?.getViewType?.(); return t === "pdf" || t === "empty"; };
    const used = new Set(), at = new Map();
    for (const d of want) { const l = tabs.find((x) => !used.has(x) && x.view?.file?.path === d.path); if (l) { used.add(l); at.set(d.path, l); } }
    for (const d of want) {
      if (at.has(d.path)) continue;
      let l = tabs.find((x) => !used.has(x) && isSlideTab(x) && (prune || x.view?.getViewType?.() === "empty"));
      if (!l) { try { l = ws.createLeafInParent(group, group.children.length); } catch (e) { l = ws.createLeafBySplit(tabs[0], "vertical"); } }
      used.add(l); at.set(d.path, l);
      await l.openFile(d, { active: false });
    }
    if (prune) for (const x of tabs) if (!used.has(x) && isSlideTab(x)) x.detach();
    const target = at.get((focus && at.has(focus.path) ? focus : want[0]).path);
    try { group.selectTab ? group.selectTab(target) : ws.revealLeaf(target); } catch (e) {}
    if (page != null) target.setEphemeralState({ subpath: `#page=${page}` });
  }
  // one PDF, shown in the slide pane next to whatever is there (the study panel follows the current card with it)
  async openDeck(pdf, page, src) { return this.openDeckTabs([pdf], src, pdf, page, false); }
  isLecture(file) { const fm = this.fmOf(file); return kindOf(file.path, fm) === "lecture"; }
  isSection(file) { const fm = this.fmOf(file); return kindOf(file.path, fm) === "section"; }
  slidePdfs(file) {
    const fm = this.fmOf(file) || {}, mc = this.app.metadataCache;
    let pdfs = asList(fm.slides).map((n) => mc.getFirstLinkpathDest(n, file.path)).filter((f) => f && f.extension === "pdf");
    if (!pdfs.length) pdfs = (mc.getFileCache(file)?.links || []).map((l) => mc.getFirstLinkpathDest(l.link.split("#")[0], file.path)).filter((f) => f && f.extension === "pdf");
    return pdfs;
  }
  // a lecture's slides: every deck as a tab of the slide pane; a page anchor turns the deck whose tab is showing
  async slidesFor(file, page, force) {
    if (!file || file.extension !== "md" || !this.isLecture(file)) return;
    if (page == null && !force && this.kvt?.settings.slidePane === false) return;
    const pdfs = this.slidePdfs(file);
    if (!pdfs.length) { if (page != null) new Notice("This lecture has no slides yet"); return; }
    const g = this.slideGroupLeaves().length ? this.slideGroup : null;
    const shownTab = g && g.children ? g.children[g.currentTab] || null : null; // the tab in front of the slide pane
    const focus = pdfs.find((p) => shownTab && shownTab.view?.file?.path === p.path) || pdfs[0];
    const src = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view.file === file);
    await this.openDeckTabs(pdfs, src, focus, page, true);
  }
  pageAnchors(el, sourcePath) {
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest("a, code, pre, .kv-page") ? NodeFilter.FILTER_REJECT : HAS_PAGE.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    const nodes = []; let n; while ((n = walker.nextNode())) nodes.push(n);
    for (const t of nodes) {
      PAGE_ANCHOR.lastIndex = 0;
      const frag = document.createDocumentFragment(); let last = 0, m;
      while ((m = PAGE_ANCHOR.exec(t.data))) {
        frag.append(t.data.slice(last, m.index));
        const a = createEl("a", { cls: "kv-page", text: m[0], attr: { "aria-label": `Show slide ${m[1]}` } });
        const pg = +m[1];
        a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); this.slidesFor(file, pg); });
        frag.append(a); last = m.index + m[0].length;
      }
      frag.append(t.data.slice(last));
      t.replaceWith(frag);
    }
  }
  // editing view of a lecture: the title line and the "Slides:" line are hidden (the header shows both). Every
  // "## …" heading stays, but an empty section is compact: its blank lines and placeholder are hidden and the heading
  // sits close to the next one. A hidden line shows again while the cursor is on it.
  quietHeadingsExtension() {
    const { StateField } = CM.state, { Decoration, EditorView } = CM.view, plugin = this;
    const emptyHead = Decoration.line({ class: "kv-h2-empty" });
    const build = (state) => {
      let file = null; try { file = state.field(editorInfoField, false)?.file; } catch (e) {}
      if (!file || !(plugin.isLecture(file) || plugin.isSection(file))) return Decoration.none;
      const doc = state.doc, text = doc.toString(), ranges = [];
      const sel = state.selection.ranges;
      const touched = (from, to) => sel.some((r) => r.to >= from && r.from <= to);
      const hideLine = (line) => { if (!touched(line.from, line.to)) ranges.push(Decoration.replace({ block: true }).range(line.from, line.to)); };
      let inFront = false, quiet = false; // quiet: inside an empty section, or right after a hidden line
      for (let n = 1; n <= doc.lines; n++) {
        const line = doc.line(n), t = line.text;
        if (n === 1 && t === "---") { inFront = true; continue; }
        if (inFront) { if (t === "---") inFront = false; continue; }
        if (/^# /.test(t) || /^\*\*Slides:\*\*/.test(t)) { hideLine(line); quiet = true; continue; }
        if (/^## /.test(t)) {
          const empty = !sectionHasContent(text, t.slice(3).trim());
          if (empty) ranges.push(emptyHead.range(line.from));
          quiet = empty; continue;
        }
        if (/^#{3,6} /.test(t)) { quiet = false; continue; }
        const filler = !t.trim() || /^\s*_(Filled in when|drop the PDF)[^\n]*_\s*$/i.test(t);
        if (quiet && filler && n < doc.lines) hideLine(line);
        else if (t.trim()) quiet = false;
      }
      return Decoration.set(ranges, true);
    };
    return StateField.define({
      create: (state) => build(state),
      update: (deco, tr) => (tr.docChanged || tr.selection || tr.effects.length ? build(tr.state) : deco),
      provide: (f) => EditorView.decorations.from(f),
    });
  }
  // editing view: the same capture dots, as line classes
  captureExtension() {
    const { ViewPlugin, Decoration } = CM.view, { RangeSetBuilder } = CM.state, plugin = this;
    const marks = { q: Decoration.line({ class: "kv-cap-line kv-cap-q" }), ex: Decoration.line({ class: "kv-cap-line kv-cap-ex" }), ln: Decoration.line({ class: "kv-cap-line kv-cap-ln" }), def: Decoration.line({ class: "kv-cap-line kv-cap-def" }) };
    const build = (view) => {
      const b = new RangeSetBuilder();
      let file = null; try { file = view.state.field(editorInfoField)?.file; } catch (e) {}
      if (!file || !plugin.isLecture(file)) return b.finish();
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = view.state.doc.lineAt(pos);
          const m = lineMark(line.text);
          if (m) b.add(line.from, line.from, marks[capKind(m)]);
          pos = line.to + 1;
        }
      }
      return b.finish();
    };
    return ViewPlugin.fromClass(class {
      constructor(view) { this.decorations = build(view); }
      update(u) { if (u.docChanged || u.viewportChanged) this.decorations = build(u.view); }
    }, { decorations: (v) => v.decorations });
  }

  decorateAll(onlyPath) {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (!(v instanceof MarkdownView)) return;
      const kind = kindOf(v.file && v.file.path, this.fmOf(v.file));
      const c = v.containerEl;
      c.classList.toggle("kv-card-view", !!kind);
      c.classList.toggle("kv-topic", kind === "topic");
      c.classList.toggle("kv-session", kind === "session");
      c.classList.toggle("kv-lecture", kind === "lecture" || kind === "section"); // a thesis section looks like a lecture note
      c.classList.toggle("kv-thesis-section", kind === "section");
      if (!kind) { c.querySelectorAll([...PARTS, "kv-sticky-head"].map((x) => "." + x).join(",")).forEach((e) => e.remove()); return; }
      if (onlyPath && v.file.path !== onlyPath) return;
      this.decorate(v, kind);
    });
  }

  place(host, cls, build, ref, stamp) {
    if (!host) return;
    const old = host.querySelector(":scope > ." + cls);
    if (old && old.dataset.stamp === stamp) return;
    const el = build();
    el.dataset.stamp = stamp;
    if (old) old.replaceWith(el);
    else if (ref && ref.parentElement === host) host.insertBefore(el, ref);
    else host.appendChild(el);
  }

  // reading view of a card: the card layer (::before of the sizer) ends at the bottom of the last visible block,
  // not at the height Obsidian reserves for the page; kept up to date as sections render, fold or the pane resizes
  fitCard(reading) {
    const sz = reading.querySelector(".markdown-preview-sizer");
    if (!sz || sz.__kvFit) return;
    sz.__kvFit = true;
    let raf = 0;
    const fit = () => {
      raf = 0;
      if (!sz.isConnected) return;
      let bottom = 0;
      for (const ch of sz.children) {
        if (ch.classList.contains("markdown-preview-pusher") || !ch.offsetHeight) continue;
        bottom = Math.max(bottom, ch.offsetTop + ch.offsetHeight + (parseFloat(getComputedStyle(ch).marginBottom) || 0));
      }
      const pad = parseFloat(getComputedStyle(sz).paddingBottom) || 0;
      if (bottom) sz.style.setProperty("--kv-card-h", Math.ceil(bottom + pad) + "px");
    };
    const later = () => { if (!raf) raf = requestAnimationFrame(fit); };
    const ro = new ResizeObserver(later);
    const watch = () => { ro.disconnect(); ro.observe(sz); for (const ch of sz.children) ro.observe(ch); later(); };
    new MutationObserver(watch).observe(sz, { childList: true });
    watch();
  }

  decorate(view, kind) {
    const file = view.file;
    const cache = this.app.metadataCache.getFileCache(file) || {};
    const fm = cache.frontmatter || {};
    // lectures are edited live during class: rebuild their header only when the properties change
    const stamp = kind + ":" + file.path + ":" + (kind === "lecture" || kind === "section" ? JSON.stringify(fm) : file.stat.mtime);
    const reading = view.containerEl.querySelector(".markdown-reading-view");
    const source = view.containerEl.querySelector(".markdown-source-view");
    view.containerEl.classList.toggle("kv-no-inline-title", !view.containerEl.querySelector(".inline-title"));
    const parts = kind === "topic"
      ? { eyebrow: () => this.topicEyebrow(file, fm), meta: () => this.topicMeta(file, fm), footer: () => this.topicFooter(file, fm) }
      : kind === "lecture"
      ? { eyebrow: () => this.lectureEyebrow(file, fm), meta: () => this.lectureMeta(file, fm, cache), footer: () => this.lectureFooter(file, fm) }
      : kind === "section"
      ? { eyebrow: () => this.sectionEyebrow(file, fm), meta: () => this.sectionMeta(file, fm, cache), footer: () => this.sectionFooter(file, fm) }
      : { eyebrow: () => this.sessionEyebrow(file, fm), meta: () => this.sessionMeta(file, fm, cache), footer: () => this.sessionFooter(file, fm) };
    for (let [host, afterSel] of [[reading && reading.querySelector(".mod-header"), null], [source && source.querySelector(".cm-sizer"), ".cm-contentContainer"]]) {
      if (!host) continue;
      const sticky = kind === "lecture" || kind === "section" || (kind === "session" && (fm.status === "running" || fm.status === "planned"));
      if (!sticky) host.querySelectorAll(":scope > .kv-sticky-head").forEach((e) => e.remove()); // a pinned header from the file shown before
      if (sticky) { // the header stays on top while the page scrolls
        let w = host.querySelector(":scope > .kv-sticky-head");
        if (!w) { w = createDiv({ cls: "kv-sticky-head" }); const ref = afterSel ? host.querySelector(":scope > " + afterSel) : null; ref ? host.insertBefore(w, ref) : host.appendChild(w); }
        host.querySelectorAll(":scope > .kv-card-eyebrow, :scope > .kv-card-meta").forEach((e) => e.remove());
        host = w; afterSel = null;
        if (!w.__kvDrop) {
          w.__kvDrop = true;
          w.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items || [])].some((x) => x.kind === "file")) { e.preventDefault(); w.classList.add("is-drop"); } });
          w.addEventListener("dragleave", () => w.classList.remove("is-drop"));
          w.addEventListener("drop", async (e) => {
            const fs = [...(e.dataTransfer?.files || [])]; w.classList.remove("is-drop");
            if (!fs.length) return; e.preventDefault(); e.stopPropagation();
            if (kind !== "lecture") return;
            const f = view.file, cur = asList(this.fmOf(f).slides).map((n) => this.app.metadataCache.getFirstLinkpathDest(n, f.path)).filter(Boolean);
            const added = await this.importDecks(f, fs);
            if (added.length) this.setDecks(f, [...cur, ...added]); else new Notice("Only PDF or PowerPoint files can be added as slides");
          });
        }
      }
      const title = host.querySelector(":scope > .inline-title");
      this.place(host, "kv-card-eyebrow", parts.eyebrow, title || host.firstElementChild, stamp);
      this.place(host, "kv-card-meta", parts.meta, afterSel ? host.querySelector(":scope > " + afterSel) : null, stamp);
    }
    const foot = reading && reading.querySelector(".mod-footer");
    this.place(foot, "kv-card-footer", parts.footer, foot && foot.firstElementChild, stamp);
    if (kind === "topic" && reading) this.fitCard(reading);
    if (kind === "session" && fm.status === "running") this.followCanvas(view, file, fm);
    if (kind === "session" && this.nativeFold()) this.foldLog(view, file);
    if (kind === "lecture" || kind === "session" || kind === "section") for (const sc of view.containerEl.querySelectorAll(".markdown-preview-view, .cm-scroller")) {
      if (sc.__kvCompact) continue; sc.__kvCompact = true;
      // the header shrinks once you scroll down and grows back near the top. Its height change moves the page, and the
      // browser keeps the text in place by shifting the scroll position by that much — which used to push the position
      // straight back across the other threshold, so near the top the header flipped back and forth and blocked scrolling
      // up. The two thresholds are now further apart than the header's height change (measured), with a short pause.
      let on = false, delta = 160, quiet = 0;
      sc.addEventListener("scroll", () => {
        if (performance.now() < quiet) return;
        const y = sc.scrollTop;
        const want = on ? y > 8 : y > delta + 60;
        if (want === on) return; on = want;
        const heads = [...sc.querySelectorAll(".kv-sticky-head")], h0 = heads[0]?.offsetHeight || 0;
        heads.forEach((h) => h.classList.toggle("is-compact", on));
        const mh = sc.querySelector(".mod-header"); if (mh) mh.classList.toggle("kv-compact", on);
        const h1 = heads[0]?.offsetHeight || 0;
        if (h0 && h1) delta = Math.max(delta, Math.abs(h0 - h1));
        quiet = performance.now() + 250;
      }, { passive: true });
    }
    if (kind === "section") this.app.vault.cachedRead(file).then((t) => this.sectionStats(view, file, fm, t));
    if (kind === "lecture") this.app.vault.cachedRead(file).then((t) => {
      const n = notesWords(t);
      // how much of the notes is digested: words up to the last %% digest %% marker
      const notes = (t.match(/^## Notes\n([\s\S]*?)(?=^## (?!#)|$(?![\s\S]))/m) || [, ""])[1];
      const cut = notes.search(/^%% digest [^\n]*%%\s*$(?![\s\S]*^%% digest )/m);
      const words = (x) => (x.replace(/!\[\[[^\]]*\]\]|%%[^%]*%%/g, " ").match(/[\p{L}\p{N}]+/gu) || []).length;
      const all = words(notes), done = (fm.processed === true || String(fm.processed) === "true") ? all : cut >= 0 ? words(notes.slice(0, cut)) : 0;
      const pct = all ? Math.round((100 * done) / all) : 0;
      const caps = { q: 0, ex: 0, ln: 0, def: 0 };
      for (const l of notes.replace(/\$\$[\s\S]*?\$\$|```[\s\S]*?```/g, "").split("\n")) { const m = lineMark(l); if (m) caps[capKind(m)]++; }
      view.containerEl.querySelectorAll(".kv-lect-edge").forEach((e) => { e.querySelector(".kv-lect-edge-fill").style.width = pct + "%"; e.setAttribute("aria-label", `${pct} % of the notes digested`); });
      view.containerEl.querySelectorAll(".kv-lect-words").forEach((e) => e.setText(n ? `${n.toLocaleString("en-GB")} words` : "no notes yet"));
      const mk = [caps.q && `${caps.q} ?`, caps.ex && `${caps.ex} !`, caps.def && `${caps.def} =`, caps.ln && `${caps.ln} ⇒`].filter(Boolean);
      view.containerEl.querySelectorAll(".kv-lect-marks").forEach((e) => { e.empty(); if (mk.length) { e.createSpan({ cls: "kv-lect-sep", text: "·" }); e.appendText(mk.join(" · ")); } });
    });
  }

  // ---------------------------------------------------------------- shared bits
  link(parent, name, sourcePath, cls) {
    const a = parent.createEl("a", { cls: "internal-link " + cls, text: name.replace(/^\d{4}-\d\d-\d\d /, ""), href: name });
    a.dataset.href = name;
    a.addEventListener("click", (e) => { e.preventDefault(); this.app.workspace.openLinkText(name, sourcePath, e.metaKey || e.ctrlKey); });
    a.addEventListener("mouseover", (e) => this.app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent: parent, targetEl: a, linktext: name, sourcePath }));
    return a;
  }
  button(parent, label, content, onClick, on) {
    const b = parent.createEl("button", { cls: "kv-card-btn" + (on ? " is-on" : ""), attr: { "aria-label": label } });
    if (content.startsWith("icon:")) setIcon(b, content.slice(5)); else b.setText(content);
    b.addEventListener("click", onClick);
    return b;
  }
  async copy(text, msg) { try { await navigator.clipboard.writeText(text); new Notice(msg); } catch (e) { new Notice("Couldn't copy"); } window.kvt?.openAgent?.(); }
  stat(strip, label, value, cls = "") { const s = strip.createDiv({ cls: "kv-card-stat " + cls }); s.createSpan({ cls: "kv-card-stat-l", text: label }); s.createSpan({ cls: "kv-card-stat-v", text: value }); return s; }
  score(strip, value, empty) {
    const s = strip.createDiv({ cls: "kv-card-score is-" + band(value) });
    const has = value != null && value !== "" && !isNaN(value);
    s.createSpan({ cls: "kv-card-score-n", text: has ? (Number.isInteger(+value) ? String(value) : (+value).toFixed(1)) : "–" });
    s.createSpan({ cls: "kv-card-score-l", text: has ? "/ 15" : empty });
  }
  editLink(box, file) {
    const edit = box.createEl("a", { cls: "kv-card-edit", text: "Edit properties" });
    edit.addEventListener("click", (e) => {
      e.preventDefault();
      const leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view.file === file);
      if (!leaf) return;
      document.body.classList.add("kv-show-props");
      new Notice("Properties shown until you open another note");
      const ref = this.app.workspace.on("file-open", () => { document.body.classList.remove("kv-show-props"); this.app.workspace.offref(ref); });
      const st = leaf.getViewState(); st.state.mode = "source"; leaf.setViewState(st);
    });
  }

  // ---------------------------------------------------------------- topic card
  // the card note view: the card itself on the left (seal, finish, tilt), its facts printed beside it as quiet text
  topicEyebrow(file, fm) {
    const box = createDiv({ cls: "kv-card-eyebrow kv-topic-head" });
    const interest = String(fm.interest || "normal");
    const state = interest === "ignored" ? "ignored" : (fm.frontier === true || fm.frontier === "true") ? "frontier" : interest === "starred" ? "starred" : interest === "less" ? "less" : +fm.review_count > 0 ? "reviewed" : "normal";
    // the card
    const card = box.createDiv({ cls: "kv-note-card" });
    const ct = card.createDiv({ cls: "kv-note-card-top" });
    const degs = [...new Set(asList(fm.courses).map((c) => { const f = this.app.metadataCache.getFirstLinkpathDest(c, file.path); const d = String(this.fmOf(f).degree || ""); return d.includes("M.Sc") ? "M.Sc." : d ? "B.Sc." : ""; }).filter(Boolean))];
    ct.createDiv({ cls: "kv-note-card-meta", text: degs.join(" · ") });
    card.createDiv({ cls: "kv-note-card-title", text: file.basename });
    const scored = +fm.review_count > 0 && fm.review_last_score != null && fm.review_last_score !== "";
    if (scored) card.createDiv({ cls: "kv-note-card-pts", text: String(fm.review_last_score) });
    card.createDiv({ cls: "kv-note-card-courses", text: asList(fm.courses).slice(0, 2).join(" · ") });
    if (this.kvt) this.kvt.decorate(card, file.basename, state, ct);
    // the facts
    const facts = box.createDiv({ cls: "kv-note-facts" });
    facts.createDiv({ cls: "kv-note-kind", text: "Topic card" });
    const al = (fm.aliases || []).filter(Boolean);
    if (al.length) facts.createDiv({ cls: "kv-note-aliases", text: al.slice(0, 8).join(" · ") + (al.length > 8 ? ` +${al.length - 8}` : "") });
    const row = (label, fill) => { const r = facts.createDiv({ cls: "kv-note-fact" }); r.createSpan({ cls: "kv-note-fact-l", text: label }); const v = r.createSpan({ cls: "kv-note-fact-v" }); fill(v); return r; };
    const courses = asList(fm.courses), projects = asList(fm.projects);
    if (courses.length || projects.length) row("Courses", (v) => [...courses, ...projects].forEach((c, i) => { if (i) v.appendText(" · "); this.link(v, c, file.path, "kv-note-link"); }));
    if (fm.introduced_in) row("Introduced in", (v) => this.link(v, linkName(fm.introduced_in), file.path, "kv-note-link"));
    const today = todayISO(), due = fm.review_due ? String(fm.review_due).slice(0, 10) : "";
    row("Review", (v) => v.setText(+fm.review_count > 0
      ? [`last ${fm.review_last_score}/15`, `${fm.review_count}× reviewed`, !due ? "" : due < today ? `overdue since ${fmtDate(due)}` : due === today ? "due today" : `next ${fmtDate(due)}`, +fm.review_interval_days ? `every ${fm.review_interval_days} d` : ""].filter(Boolean).join(" · ")
      : due ? `new · first review ${fmtDate(due)}` : "new card · not reviewed yet"));
    const links = asList(fm.related).length;
    row("Links", (v) => v.setText(`${links} connected card${links === 1 ? "" : "s"}` + (interest !== "normal" ? ` · ${interest === "less" ? "less interesting" : interest}` : "")));
    // quiet actions
    const acts = facts.createDiv({ cls: "kv-card-actions kv-note-actions" });
    for (const [val, glyph, label] of [["starred", "★", "Star"], ["less", "↓", "Less interesting"], ["ignored", "⊘", "Ignore"]])
      this.button(acts, interest === val ? `${label} (click for normal)` : label, glyph, () => this.setInterest(file, interest === val ? "normal" : val), interest === val);
    this.button(acts, "Copy /deep-dive for this card", "icon:copy", () => this.copy(`/deep-dive ${file.basename}`, "Copied /deep-dive — paste it into Claude Code"));
    return box;
  }
  topicMeta(file, fm) { return createDiv({ cls: "kv-card-meta kv-topic-meta-empty" }); } // everything lives in the header now
  topicFooter(file, fm) {
    const box = createDiv({ cls: "kv-card-footer" });
    const bits = [];
    if (fm.created) bits.push(`created ${fmtDate(String(fm.created).slice(0, 10), true)}`);
    if (fm.origin) bits.push(`from ${fm.origin}`);
    const interest = String(fm.interest || "normal");
    if (interest !== "normal") bits.push(interest === "less" ? "less interesting" : interest);
    box.createSpan({ text: bits.join(" · ") });
    this.editLink(box, file);
    return box;
  }
  async setInterest(file, value) {
    const re = /^interest:.*$/m;
    await this.app.vault.process(file, (t) => (re.test(t) ? t.replace(re, `interest: ${value}`) : t.replace(/^---\n/, `---\ninterest: ${value}\n`)));
    new Notice(value === "normal" ? `${file.basename}: back to normal` : value === "less" ? `${file.basename}: less interesting — comes up later, still reviewed` : `${file.basename}: ${value}`);
  }

  // ---------------------------------------------------------------- session log
  sessionEyebrow(file, fm) {
    const box = createDiv({ cls: "kv-card-eyebrow" });
    const left = box.createDiv({ cls: "kv-card-where" });
    left.createSpan({ cls: "kv-card-kind", text: "Session" });
    if (fm.kind) left.createSpan({ cls: "kv-card-tag is-kind", text: String(fm.kind) });
    if (fm.structure) left.createSpan({ cls: "kv-card-tag", text: String(fm.structure) });
    if (fm.course) this.link(left, linkName(fm.course), file.path, "kv-card-course");
    if (fm.status === "running") { const live = left.createSpan({ cls: "kv-card-live" }); live.createSpan({ cls: "kv-live-dot" }); live.appendText("running"); }
    return box;
  }
  sessionMeta(file, fm, cache) {
    const box = createDiv({ cls: "kv-card-meta" });
    const h1 = (cache.headings || []).find((h) => h.level === 1);
    box.createDiv({ cls: "kv-card-title", text: h1 ? h1.heading : file.basename.replace(/^\d{4}-\d\d-\d\d /, "") });
    const date = String(fm.date || file.basename.slice(0, 10)).slice(0, 10);
    const span = [hhmm(fm.started), hhmm(fm.ended)].filter(Boolean).join("–");
    const sub = box.createDiv({ cls: "kv-card-sub" });
    sub.setText([new Date(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), span].filter(Boolean).join(" · "));
    if (fm.kind === "recap" && fm.recap_of) {
      const r = box.createDiv({ cls: "kv-card-sub kv-card-recapof" });
      r.appendText("Recap of ");
      asList(fm.recap_of).forEach((s, i) => { if (i) r.appendText(", "); this.link(r, s, file.path, "kv-card-inline-link"); });
    }
    // the live canvas: status line and the session's cards as a row (current one raised, done ones with points)
    if (fm.status === "running" && fm.status_line) { const sl = box.createDiv({ cls: "kv-canvas-status" }); sl.createSpan({ cls: "kvt-pill-star", text: "✻" }); sl.createSpan({ text: String(fm.status_line) }); }
    if (fm.status === "planned") { // the canvas is open before the session: say what to paste
      const sl = box.createDiv({ cls: "kv-canvas-status is-waiting" }); sl.createSpan({ cls: "kvt-pill-star", text: "✻" });
      sl.createSpan({ text: "waiting for Claude Code · paste " }); const c = sl.createEl("code", { text: String(fm.planned_cmd || "") });
      c.addEventListener("click", () => this.copy(String(fm.planned_cmd || ""), "Copied — paste it into Claude Code"));
    }
    const rowCards = asList(fm.topics);
    if (rowCards.length) {
      const row = box.createDiv({ cls: "kv-card-row" });
      const cur = linkName(fm.current);
      this.app.vault.cachedRead(file).then((t) => {
        const sc = docInfo(t).scores, cf = docInfo(t).conf;
        rowCards.forEach((name, i) => {
          const f = this.app.metadataCache.getFirstLinkpathDest(name, file.path), cfm = this.fmOf(f);
          const c = row.createDiv({ cls: "kv-row-card" + (name === cur ? " is-current" : "") + (sc[name] != null ? " is-done" : "") });
          const role = fm.structure === "hub" ? (i === 0 ? "hub" : "") : fm.structure === "chain" ? String(i + 1) : "";
          const top = c.createDiv({ cls: "kv-row-top" });
          if (role) top.createSpan({ cls: "kv-row-role", text: role });
          c.createDiv({ cls: "kv-row-title", text: name });
          if (sc[name] != null) {
            const foot = c.createDiv({ cls: "kv-row-foot" });
            if (cf[name]) { // confidence before answering; marked when it and the points disagree
              const off = (cf[name] === "sure" && sc[name] < 7) || (cf[name] === "unsure" && sc[name] >= 10);
              foot.createDiv({ cls: "kv-row-conf" + (off ? " is-off" : ""), text: (off ? "≠ " : "") + "felt " + cf[name] });
            }
            foot.createDiv({ cls: "kv-row-pts", text: String(sc[name]) });
          }
          const state = cfm.interest === "ignored" ? "ignored" : cfm.frontier === true ? "frontier" : cfm.interest === "starred" ? "starred" : cfm.interest === "less" ? "less" : +cfm.review_count > 0 ? "reviewed" : "normal";
          if (this.kvt) this.kvt.decorate(c, name, state, top);
          c.addEventListener("click", () => this.app.workspace.openLinkText(name, file.path, true));
        });
      });
    }
    const strip = box.createDiv({ cls: "kv-card-review" + (fm.status === "running" || fm.status === "planned" ? " is-hidden" : "") });
    // average from frontmatter, else from the Scores table (memo holds the last rendered text)
    let avg = fm.score_avg != null && fm.score_avg !== "" ? +fm.score_avg : null;
    const cards = asList(fm.topics);
    this.app.vault.cachedRead(file).then((t) => {
      const sc = docInfo(t).scores, vals = Object.values(sc);
      const n = strip.querySelector(".kv-card-stat-scored .kv-card-stat-v");
      if (n) n.setText(`${vals.length} / ${cards.length}`);
      if (avg == null && vals.length) { const s = strip.querySelector(".kv-card-score"); const v = vals.reduce((a, b) => a + b, 0) / vals.length; const tmp = createDiv(); this.score(tmp, v, ""); s.replaceWith(tmp.firstChild); }
    });
    this.score(strip, avg, fm.status === "running" ? "in progress" : "no scores");
    this.stat(strip, "Duration", +fm.minutes ? fmtMin(+fm.minutes) : fm.status === "running" ? "running" : "–");
    this.stat(strip, "Cards scored", `– / ${cards.length}`, "kv-card-stat-scored");
    this.stat(strip, "Status", fm.status === "complete" ? "complete" : fm.status === "running" ? "running" : String(fm.status || "–"), fm.status === "running" ? "is-due" : "");
    if (fm.kind !== "recap") { // the session's action sits at the end of the bar
      const date = String(fm.date || file.basename.slice(0, 10)).slice(0, 10);
      const acts = strip.createDiv({ cls: "kv-card-actions kv-strip-actions" });
      this.button(acts, `Recap this day: copies /recap ${date}`, "icon:rotate-ccw", () => this.copy(`/recap ${date}`, "Copied /recap — paste it into Claude Code"));
    }
    return box;
  }
  sessionFooter(file, fm) {
    const box = createDiv({ cls: "kv-card-footer" });
    const bits = [];
    if (fm.started) bits.push(`started ${hhmm(fm.started)}`);
    if (fm.ended) bits.push(`ended ${hhmm(fm.ended)}`);
    if (fm.minutes) bits.push(`${fm.minutes} min studied`);
    box.createSpan({ text: bits.join(" · ") || file.basename });
    this.editLink(box, file);
    return box;
  }
  // small card tiles (dashboard style): session Cards section, lecture header
  miniGrid(names, sourcePath, o = {}) {
    const grid = createDiv({ cls: "kv-mini-grid" });
    names.forEach((name, i) => {
      const f = this.app.metadataCache.getFirstLinkpathDest(name, sourcePath);
      const cfm = this.fmOf(f);
      const sc = o.scores ? o.scores[name] : undefined;
      const role = o.role ? o.role(i) : "";
      const t = grid.createDiv({ cls: "kv-mini" + (sc != null ? " is-scored is-" + band(sc) : "") + (role === "hub" ? " is-hub" : "") + (f ? "" : " is-missing") });
      const top = t.createDiv({ cls: "kv-mini-top" });
      if (role) top.createSpan({ cls: "kv-mini-badge" + (role === "hub" ? " is-hub" : ""), text: role });
      if (cfm.interest === "starred") top.createSpan({ cls: "kv-mini-badge is-star", text: "★" });
      if (o.scores) {
        if (sc != null) top.createSpan({ cls: "kv-score-badge is-" + band(sc), text: String(sc) });
        else top.createSpan({ cls: "kv-mini-badge is-open", text: o.running ? "to do" : "not scored" });
      } else {
        const last = +cfm.review_count > 0 ? cfm.review_last_score : null;
        if (last != null && last !== "") top.createSpan({ cls: "kv-score-badge is-" + band(last), text: String(last) });
        else top.createSpan({ cls: "kv-mini-badge is-open", text: "new" });
      }
      t.createDiv({ cls: "kv-mini-title", text: name });
      const one = t.createDiv({ cls: "kv-mini-one" });
      if (f) this.app.vault.cachedRead(f).then((txt) => { one.setText((txt.match(/\*\*In one line:\*\*\s*(.*)/) || [, ""])[1].replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/[*_`]/g, "").trim()); });
      const foot = t.createDiv({ cls: "kv-mini-foot" });
      const courses = asList(cfm.courses);
      foot.createSpan({ cls: "kv-mini-course", text: courses.length ? courses[0] + (courses.length > 1 ? ` +${courses.length - 1}` : "") : "" });
      const due = cfm.review_due ? String(cfm.review_due).slice(0, 10) : "";
      if (due) foot.createSpan({ cls: "kv-mini-due", text: `next ${fmtDate(due)}` });
      t.addEventListener("click", (e) => { e.preventDefault(); this.app.workspace.openLinkText(name, sourcePath, e.metaKey || e.ctrlKey); });
      t.addEventListener("mouseover", (e) => this.app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent: grid, targetEl: t, linktext: name, sourcePath }));
    });
    return grid;
  }

  // ---------------------------------------------------------------- thesis section (thesis mode, see _meta/dashboard/thesis/)
  // A section note (type: thesis-section) is written like a lecture: To dos · Notes · Manuscript, in editing view, with a
  // sticky header: where it sits in the thesis, its deadline, how many to dos are done (the header's bottom edge),
  // the manuscript's words and the time spent on it. Time counts while the note is the active one, the window has
  // focus and there was a key, click or scroll in the last 3 minutes; it is kept in _meta/thesis/time.json.
  async openThesisTab() {
    let was = ""; try { was = localStorage.getItem("kv-dash-tab"); localStorage.setItem("kv-dash-tab", "semester"); } catch (x) {}
    await this.openDashboard();
    if (was !== "semester") setTimeout(() => window.__kvDashRerender && window.__kvDashRerender(), 50);
  }
  sectionEyebrow(file, fm) {
    const box = createDiv({ cls: "kv-card-eyebrow kv-lect-eyebrow" });
    const left = box.createDiv({ cls: "kv-card-where" });
    const th = left.createEl("a", { cls: "kv-lect-course", text: "Thesis" });
    th.setAttribute("aria-label", "Open the Thesis tab of the dashboard");
    th.addEventListener("click", (e) => { e.preventDefault(); this.openThesisTab(); });
    left.createSpan({ cls: "kv-lect-sep", text: "·" });
    left.createSpan({ cls: "kv-lect-no", text: "§" + (fm.order != null ? fm.order : "?") });
    const d = fm.deadline ? String(fm.deadline).slice(0, 10) : "";
    if (d) {
      const n = Math.round((Date.parse(d + "T12:00") - Date.parse(todayISO() + "T12:00")) / 864e5);
      left.createSpan({ cls: "kv-lect-sep", text: "·" });
      left.createSpan({ cls: n < 0 ? "kv-sec-late" : "", text: `due ${fmtDate(d)} · ${n === 0 ? "today" : n === 1 ? "tomorrow" : n > 0 ? `in ${n} days` : `${-n} days late`}` });
    }
    return box;
  }
  sectionMeta(file, fm, cache) {
    const box = createDiv({ cls: "kv-card-meta kv-lect-meta" });
    const row = box.createDiv({ cls: "kv-lect-titlerow" });
    const h1 = (cache.headings || []).find((h) => h.level === 1);
    row.createDiv({ cls: "kv-card-title", text: h1 ? h1.heading : file.basename });
    const acts = row.createDiv({ cls: "kv-card-actions kv-lect-actions" });
    this.button(acts, "Open the thesis plan (dashboard)", "icon:layout-dashboard", () => { this.openThesisTab(); });
    const line = box.createDiv({ cls: "kv-lect-line" });
    line.createSpan({ cls: "kv-sec-todos", text: "…" });
    line.createSpan({ cls: "kv-lect-sep", text: "·" });
    line.createSpan({ cls: "kv-sec-words", text: "…" });
    line.createSpan({ cls: "kv-lect-sep", text: "·" });
    line.createSpan({ cls: "kv-sec-time", text: "…" });
    const edge = box.createDiv({ cls: "kv-lect-edge" });
    edge.createDiv({ cls: "kv-lect-edge-fill" });
    return box;
  }
  sectionFooter(file, fm) {
    const box = createDiv({ cls: "kv-card-footer" });
    const bits = [];
    if (fm.start) bits.push(`started ${fmtDate(String(fm.start).slice(0, 10), true)}`);
    bits.push("to dos: 🛫 start and 📅 due, e.g. 🛫 2027-01-11 📅 2027-01-29");
    box.createSpan({ text: bits.join(" · ") });
    this.editLink(box, file);
    return box;
  }
  async sectionStats(view, file, fm, t) {
    const part = (re) => (t.match(new RegExp(`^## (?:${re})[ \\t]*\\n([\\s\\S]*?)(?=^## (?!#)|(?![\\s\\S]))`, "mi")) || [, ""])[1];
    const todos = part("To ?-?dos?|Tasks").split("\n").map((l) => l.match(/^\s*[-*+] \[([ xX])\]\s*(.*)$/)).filter((m) => m && m[2].trim());
    const done = todos.filter((m) => m[1] !== " ").length, pct = todos.length ? Math.round((100 * done) / todos.length) : 0;
    const words = (part("Manuscript").replace(/```[\s\S]*?```|%%[\s\S]*?%%|<!--[\s\S]*?-->|!\[\[[^\]]*\]\]/g, " ").match(/[\p{L}\p{N}]+/gu) || []).length;
    let secs = 0;
    try { const all = JSON.parse(await this.app.vault.adapter.read("_meta/thesis/time.json")); secs = Object.values(all[String(fm.id || file.basename)] || {}).reduce((a, b) => a + b, 0); } catch (e) {}
    secs += Object.values((this.thesisPending || {})[String(fm.id || file.basename)] || {}).reduce((a, b) => a + b, 0);
    const m = Math.round(secs / 60), time = m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
    const c = view.containerEl;
    c.querySelectorAll(".kv-sec-todos").forEach((e) => e.setText(todos.length ? `${done}/${todos.length} to dos · ${pct} %` : "no to dos yet"));
    c.querySelectorAll(".kv-sec-words").forEach((e) => e.setText(`${words.toLocaleString("en-GB")} words`));
    c.querySelectorAll(".kv-sec-time").forEach((e) => e.setText(`${time} spent`));
    c.querySelectorAll(".kv-thesis-section .kv-lect-edge").forEach((e) => { e.querySelector(".kv-lect-edge-fill").style.width = pct + "%"; e.setAttribute("aria-label", `${pct} % of the to dos done`); });
  }
  // the writing-time counter: 15-second ticks into thesisPending, written to time.json every 2 minutes (and on unload)
  thesisTimer() {
    this.thesisPending = {}; this.thesisPoke = 0;
    const poke = () => { this.thesisPoke = Date.now(); };
    for (const ev of ["keydown", "mousedown", "wheel"]) this.registerDomEvent(document, ev, poke, { capture: true, passive: true });
    this.registerInterval(window.setInterval(() => {
      if (!document.hasFocus() || Date.now() - this.thesisPoke > 180000) return;
      const view = this.app.workspace.getActiveViewOfType(MarkdownView), f = view && view.file;
      if (!f || !this.isSection(f)) return;
      const id = String(this.fmOf(f).id || f.basename), day = todayISO(), b = (this.thesisPending[id] = this.thesisPending[id] || {});
      b[day] = (b[day] || 0) + 15;
    }, 15000));
    this.registerInterval(window.setInterval(() => this.flushThesis(), 120000));
  }
  async flushThesis() {
    const pend = this.thesisPending; if (!pend || !Object.keys(pend).length) return;
    this.thesisPending = {};
    const p = "_meta/thesis/time.json", ad = this.app.vault.adapter;
    let all = {}; try { all = JSON.parse(await ad.read(p)); } catch (e) {}
    for (const [id, days] of Object.entries(pend)) { const b = (all[id] = all[id] || {}); for (const [d, s] of Object.entries(days)) b[d] = (b[d] || 0) + s; }
    try { if (!(await ad.exists("_meta/thesis"))) await ad.mkdir("_meta/thesis"); await ad.write(p, JSON.stringify(all, null, 1)); }
    catch (e) { for (const [id, days] of Object.entries(pend)) for (const [d, s] of Object.entries(days)) { const b = (this.thesisPending[id] = this.thesisPending[id] || {}); b[d] = (b[d] || 0) + s; } }
  }

  // ---------------------------------------------------------------- lecture note
  lectureState(fm) { return (fm.processed === true || String(fm.processed) === "true") ? "processed" : +fm.digest_parts > 0 ? "digested" : fm.status === "draft" || fm.status === "finished" ? "draft" : "archived"; }
  // lecture header: one small line, title with quiet buttons, one line of facts, the digest progress as its bottom edge
  lectureEyebrow(file, fm) {
    const box = createDiv({ cls: "kv-card-eyebrow kv-lect-eyebrow" });
    const left = box.createDiv({ cls: "kv-card-where" });
    left.createSpan({ cls: "kv-lect-no", text: "L" + String(fm.lecture || "?").padStart(2, "0") });
    if (fm.course) { left.createSpan({ cls: "kv-lect-sep", text: "·" }); this.link(left, linkName(fm.course), file.path, "kv-lect-course"); }
    const d = fm.date ? String(fm.date).slice(0, 10) : "";
    if (d) { left.createSpan({ cls: "kv-lect-sep", text: "·" }); left.createSpan({ text: new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) }); }
    const lang = { de: "German", no: "Norwegian", nb: "Norwegian", fr: "French", es: "Spanish" }[fm.language];
    if (lang) { left.createSpan({ cls: "kv-lect-sep", text: "·" }); left.createSpan({ text: lang }); }
    return box;
  }
  lectureActions(acts, file, fm) {
    const st = this.lectureState(fm);
    const decks = asList(fm.slides).map((n) => this.app.metadataCache.getFirstLinkpathDest(n, file.path)).filter(Boolean);
    this.button(acts, decks.length ? `Slides: ${decks.map((f) => f.name).join(", ")} — show, replace, add or remove` : "Add slides (PDF or PowerPoint) — or drop the file onto this header",
      decks.length ? "icon:presentation" : "icon:file-plus", (e) => this.slidesMenu(e, file, decks));
    // the same flow as the dashboard: Digest → Process → Recap
    if (st === "processed") {
      this.button(acts, "Recap this lecture: you summarise it, then questions on its cards (copies /exam … recap)", "icon:rotate-ccw", () => this.copy(`/exam ${file.basename} recap`, "Copied the lecture recap — paste it into Claude Code"));
    } else {
      this.button(acts, "Digest: summarise the notes so far yourself, guided by questions (copies /digest)", "icon:scroll-text", () => this.copy(`/digest ${file.basename}`, "Copied /digest — paste it into Claude Code"));
      if (+fm.digest_parts > 0) this.button(acts, "Process: turn the digested lecture into topic cards (copies /process)", "icon:layers", () => this.copy(`/process ${file.basename}`, "Copied /process — paste it into Claude Code"));
      else this.button(acts, "AI only (backup): process without your own summary (copies /process)", "AI", () => this.copy(`/process ${file.basename}`, "Copied /process (AI only) — paste it into Claude Code")).addClass("kv-card-btn-text");
    }
  }
  lectureMeta(file, fm, cache) {
    const box = createDiv({ cls: "kv-card-meta kv-lect-meta" });
    const row = box.createDiv({ cls: "kv-lect-titlerow" });
    const h1 = (cache.headings || []).find((h) => h.level === 1);
    row.createDiv({ cls: "kv-card-title", text: h1 ? h1.heading : file.basename.replace(/^.* L\d+ - /, "") });
    this.lectureActions(row.createDiv({ cls: "kv-card-actions kv-lect-actions" }), file, fm);
    // facts that matter in this state, as plain text
    const line = box.createDiv({ cls: "kv-lect-line" });
    const bit = (text, cls = "") => { if (line.childElementCount) line.createSpan({ cls: "kv-lect-sep", text: "·" }); return line.createSpan({ cls, text }); };
    const st = this.lectureState(fm), parts = +fm.digest_parts || 0, topics = asList(fm.topics), slides = asList(fm.slides);
    if (st === "processed") {
      bit("processed", "is-state is-processed");
      bit(`${topics.length} card${topics.length === 1 ? "" : "s"}`);
      bit(fm.recapped ? "✓ recapped" : "not recapped yet");
    } else if (parts) {
      bit("digested", "is-state is-digested");
      bit(`${parts} summary part${parts === 1 ? "" : "s"}`);
      if (fm.digest_check) bit(`check ${fm.digest_check}`);
      bit("…", "kv-lect-words");
    } else {
      bit(st === "archived" ? "archived" : st, "is-state is-" + st);
      bit("…", "kv-lect-words");
      line.createSpan({ cls: "kv-lect-marks" });
    }
    if (slides.length) bit(`${slides.length} slide deck${slides.length === 1 ? "" : "s"}`);
    // the digest progress is the header's bottom edge
    const edge = box.createDiv({ cls: "kv-lect-edge" });
    edge.createDiv({ cls: "kv-lect-edge-fill" });
    return box;
  }
  lectureFooter(file, fm) {
    const box = createDiv({ cls: "kv-card-footer" });
    const topics = asList(fm.topics);
    if (topics.length) { // the lecture's cards, at the end of the note (the header stays slim)
      const cards = box.createDiv({ cls: "kv-lect-cards" });
      cards.createDiv({ cls: "kv-card-label", text: `Cards from this lecture · ${topics.length}` });
      cards.appendChild(this.cardRow(topics, file.path, fm));
    }
    const bits = [];
    if (fm.source) bits.push(`written in ${fm.source === "obsidian" ? "Obsidian" : fm.source === "notion" ? "Notion" : fm.source}`);
    if (fm.processed_on) bits.push(`processed ${fmtDate(String(fm.processed_on).slice(0, 10), true)}`);
    if (+fm.corrections) bits.push(`${fm.corrections} correction${+fm.corrections > 1 ? "s" : ""}`);
    box.createSpan({ text: bits.join(" · ") });
    this.editLink(box, file);
    return box;
  }
  // a lecture's cards as on the dashboard: the games' simplified card faces in one row, overlapping more as the
  // pane gets narrower (the leftmost on top); a click opens the card
  cardRow(topics, srcPath, fm) {
    const row = createDiv({ cls: "kv-asg-cardrow kv-lfan-row kv-lect-cardrow" });
    const semL = (s_) => { const m = String(s_ || "").match(/(\d{4})-(SS|WS)/); return m ? (m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`) : ""; };
    topics.map((x) => String(x).replace(/^\[\[|\]\]$/g, "").split("|")[0]).forEach((name, i) => {
      const cf = this.app.metadataCache.getFirstLinkpathDest(name, srcPath);
      const cm = (cf && this.app.metadataCache.getFileCache(cf)?.frontmatter) || {};
      const c = row.createEl("a", { cls: "kv-fan-card kv-gc" + (cf ? "" : " is-missing") });
      c.title = name; c.style.setProperty("--i", i);
      const top = c.createDiv({ cls: "kv-gc-top" }), meta = top.createDiv({ cls: "kv-gc-meta" });
      meta.createSpan({ text: semL(fm.semester) });
      meta.createSpan({ text: cm.review_count ? `${cm.review_last_score ?? "–"}/15` : "new" });
      const corner = top.createDiv({ cls: "kv-gc-corner" });
      c.createDiv({ cls: "kv-gc-title", text: name });
      c.createDiv({ cls: "kv-gc-courses", text: asList(cm.courses).join(" · ") });
      c.addEventListener("click", (e) => { e.preventDefault(); if (cf) this.app.workspace.openLinkText(cf.path, srcPath, e.metaKey || e.ctrlKey); });
      const state = cm.interest === "starred" ? "starred" : cm.interest === "less" ? "less" : cm.frontier ? "frontier" : cm.review_count ? "reviewed" : "normal";
      if (this.kvt) this.kvt.decorate(c, name, state, corner);
    });
    const lay = () => {
      const cards = [...row.children]; if (!cards.length || !row.isConnected) return;
      const W = cards[0].offsetWidth, N = cards.length, GAP = 12, avail = row.clientWidth;
      const step = N > 1 ? Math.min(W + GAP, (avail - W) / (N - 1)) : 0;
      row.classList.toggle("is-tight", step < W + GAP);
      cards.forEach((c, i) => { c.style.marginLeft = i ? (step - W).toFixed(1) + "px" : "0"; });
    };
    new ResizeObserver(() => requestAnimationFrame(lay)).observe(row);
    return row;
  }
  async setLine(file, key, value) {
    const re = new RegExp(`^${key}:.*$`, "m");
    await this.app.vault.process(file, (t) => (re.test(t) ? t.replace(re, `${key}: ${value}`) : t.replace(/^---\n/, `---\n${key}: ${value}\n`)));
  }

  async openStudy(file, fm, cards) {
    const data = { date: todayISO(), created: new Date().toISOString(), label: `${file.basename.replace(/^\d{4}-\d\d-\d\d /, "")} · ${fmtDate(String(fm.date || file.basename).slice(0, 10))}`, cmd: "", cards: cards.map((title) => ({ title })) };
    await this.app.vault.adapter.write("_meta/dashboard/study.json", JSON.stringify(data, null, 1));
    const f = this.app.vault.getAbstractFileByPath("Study.md");
    if (!f) { new Notice("Study.md not found — open the Dashboard once"); return; }
    const open = this.app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file?.path === "Study.md");
    if (open) { this.app.workspace.revealLeaf(open); return; }
    await this.app.workspace.getLeaf("split", "vertical").openFile(f, { state: { mode: "preview" }, active: false });
  }
};
