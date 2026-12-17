// Dailies — shared helpers for the daily games (Linkle, Mystery Card, Redacted, Ballpark) and the dashboard hub.
// Loaded with: new Function("ctx", source)({ dv, app }) → returns the API below. Game scripts and the dashboard use it.
// Results live in _meta/dailies/results.json: { version, games: { <game>: { <puzzle date>: record } } }.
const { dv } = ctx;
const app = ctx.app || dv.app || window.app;
const RESULTS = "_meta/dailies/results.json";

// ---------------------------------------------------------------- basics
const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = () => isoLocal(new Date());
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoLocal(d); };
const fmtDay = (iso, opts = { weekday: "long", day: "numeric", month: "long" }) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", opts);
const linkName = (l) => (l && l.path ? l.path.split("/").pop().replace(/\.md$/, "") : String(l || "").replace(/^\[\[|\]\]$/g, "").split("|")[0]);
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function toast(msg) { const t = el("div", "kv-toast", document.body, msg); setTimeout(() => t.remove(), 2600); }
function openNote(path, evt, split) {
  if (split) {
    const f = app.vault.getAbstractFileByPath(path);
    const open = app.workspace.getLeavesOfType("markdown").find((l) => l.view?.file?.path === path);
    // games always open in reading view (the game only renders there), also when the tab was left in editing mode
    if (open) {
      const vs = open.getViewState();
      if (vs.state?.mode !== "preview") open.setViewState({ ...vs, state: { ...vs.state, mode: "preview" } });
      app.workspace.revealLeaf(open); return;
    }
    if (f) { app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" }, active: true }); return; } // a new tab in the same window
  }
  app.workspace.openLinkText(path, dv.currentFilePath || "", evt && (evt.metaKey || evt.ctrlKey) ? "tab" : false);
}
function link(parent, title, path, cls = "kv-link") {
  const a = el("a", cls + " internal-link", parent, title);
  a.setAttribute("href", path); a.dataset.href = path;
  a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openNote(path, e); });
  a.addEventListener("mouseover", (e) => app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent: parent, targetEl: a, linktext: path, sourcePath: dv.currentFilePath || "" }));
  return a;
}

// ---------------------------------------------------------------- the card pool and the link web
let POOL = null;
function pool() {
  if (POOL) return POOL;
  const courseInterest = {}, courseInfo = {}, lectureSem = {};
  for (const p of dv.pages('"Degrees" or "Projects"')) {
    if (p.type === "lecture") lectureSem[p.file.name] = String(p.semester || "");
    if (p.type !== "course" && p.type !== "project") continue;
    courseInterest[p.file.name] = String(p.interest || "normal");
    const deg = String(p.degree?.path || p.degree || "");
    courseInfo[p.file.name] = { sem: String(p.semester || ""), degree: p.type === "project" ? "" : deg.includes("M.Sc") ? "M.Sc." : "B.Sc." };
  }
  const cards = [];
  for (const p of dv.pages('"Topics"')) {
    if (p.type !== "topic") continue;
    const interest = String(p.interest || "normal");
    const courses = (p.courses || []).map(linkName);
    const courseIgnored = courses.length > 0 && courses.every((c) => courseInterest[c] === "ignored") && interest !== "starred";
    if (interest === "ignored" || courseIgnored) continue;
    // degree and semester for the card's top-left corner, as on the dashboard
    const known = courses.filter((c) => courseInfo[c]);
    const degrees = [...new Set(known.map((c) => courseInfo[c].degree).filter(Boolean))];
    const introSem = lectureSem[linkName(p.introduced_in)] || known.map((c) => courseInfo[c].sem).filter(Boolean).sort()[0] || "";
    cards.push({ title: p.file.name, path: p.file.path, interest, courses, degrees, introSem, aliases: (p.aliases || []).map(String), related: (p.related || []).map(linkName),
      weight: interest === "starred" ? 2 : interest === "less" ? 0.5 : 1 });
  }
  const byTitle = Object.fromEntries(cards.map((c) => [c.title, c]));
  const adj = new Map(cards.map((c) => [c.title, new Set()]));
  for (const c of cards) for (const r of c.related) if (byTitle[r] && r !== c.title) { adj.get(c.title).add(r); adj.get(r).add(c.title); }
  // the main web: the largest connected component
  const seen = new Set(); let main = [];
  for (const c of cards) {
    if (seen.has(c.title)) continue;
    const comp = [c.title]; seen.add(c.title);
    for (let i = 0; i < comp.length; i++) for (const n of adj.get(comp[i])) if (!seen.has(n)) { seen.add(n); comp.push(n); }
    if (comp.length > main.length) main = comp;
  }
  // name lookup for guesses: titles and aliases
  const names = [];
  for (const c of cards) { names.push({ key: norm(c.title), label: c.title, card: c }); for (const a of c.aliases) if (norm(a)) names.push({ key: norm(a), label: a, card: c, alias: true }); }
  POOL = { cards, byTitle, adj, main: new Set(main), names };
  return POOL;
}
function bfs(from, adj = pool().adj, allowed = null) {
  const dist = new Map([[from, 0]]), parent = new Map(), q = [from];
  for (let i = 0; i < q.length; i++) {
    const x = q[i];
    for (const y of adj.get(x) || []) {
      if (dist.has(y) || (allowed && !allowed.has(y))) continue;
      dist.set(y, dist.get(x) + 1); parent.set(y, x); q.push(y);
    }
  }
  return { dist, parent };
}
function pathTo(parent, from, to) { const p = [to]; while (p[0] !== from) { const x = parent.get(p[0]); if (x == null) return null; p.unshift(x); } return p; }
function findCard(text) {
  const k = norm(text);
  if (!k) return null;
  const hit = pool().names.find((n) => n.key === k);
  return hit ? hit.card : null;
}
function weightedPick(list, r, weight = (c) => c.weight || 1) {
  const total = list.reduce((s, c) => s + weight(c), 0);
  let x = r() * total;
  for (const c of list) { x -= weight(c); if (x <= 0) return c; }
  return list[list.length - 1];
}
const oneLineCache = (window.__kvOneLine = window.__kvOneLine || {});
async function oneLine(card) {
  if (oneLineCache[card.path] == null) {
    const f = app.vault.getAbstractFileByPath(card.path);
    const t = f ? await app.vault.cachedRead(f) : "";
    oneLineCache[card.path] = (t.match(/\*\*In one line:\*\*\s*(.*)/) || [, ""])[1].replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").trim();
  }
  return oneLineCache[card.path];
}

const textCache = (window.__kvCardText = window.__kvCardText || {});
async function cardText(card) {
  if (!textCache[card.path]) {
    const f = app.vault.getAbstractFileByPath(card.path);
    const t = f ? await app.vault.cachedRead(f) : "";
    const plain = (x) => x.replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/\*\*|__|`/g, "").trim();
    const one = plain((t.match(/\*\*In one line:\*\*\s*(.*)/) || [, ""])[1]);
    const sec = (t.match(/^## Core truths\n([\s\S]*?)(?=^## |$(?![\s\S]))/m) || [, ""])[1];
    const truths = sec.split("\n").filter((l) => /^\s*([-*]|\d+\.)\s+/.test(l)).map((l) => plain(l.replace(/^\s*([-*]|\d+\.)\s+/, "")));
    textCache[card.path] = { one, truths };
  }
  return textCache[card.path];
}
// black out a card's own name (title, aliases and their longer words) in a clue
// the card's name (and its distinctive words) blacked out; maskParts keeps the pieces for the un-redact animation
function maskRe(card) {
  const names = [card.title, ...card.aliases].filter(Boolean);
  const words = new Set();
  const generic = /^(marine|ocean|oceanic|sea|species|model|models|method|methods|system|systems|analysis|theory|effect|effects|process|processes|cycle|water|global|change|biology|ecology|ecological|population|community|communities|structure|function|rate|rates|and|the|der|die|das|und|with|from|their|data|test|tests|diversity|dynamics|management|human|life|area|areas)$/i;
  for (const n of names) { words.add(n); for (const w of n.split(/[\s\-–(),/]+/)) if (w.length >= 4 && !generic.test(w)) words.add(w.replace(/s$/i, "")); }
  const esc = [...words].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return esc.length ? new RegExp(`(${esc.join("|")})\\w*`, "gi") : null;
}
const blocks = (m) => "▇".repeat(Math.min(10, Math.max(3, Math.round(m.length / 1.5))));
function mask(text, card) { const re = maskRe(card); return re ? text.replace(re, blocks) : text; }
function maskParts(text, card) {
  const re = maskRe(card), out = []; let last = 0;
  if (re) for (const m of text.matchAll(re)) { if (m.index > last) out.push({ t: text.slice(last, m.index) }); out.push({ t: m[0], hidden: true }); last = m.index + m[0].length; }
  if (last < text.length) out.push({ t: text.slice(last) });
  return out;
}

// ---------------------------------------------------------------- reveal animations
// Each revealable text has a key; what it showed last time decides how it appears now:
// empty / "?" → typed out; blacked out → the black bars wipe away like a highlighter in reverse.
const SEEN = (window.__kvSeen = window.__kvSeen || {});
function typeOut(node, text) {
  node.textContent = ""; node.classList.add("kv-typing");
  const step = Math.max(12, Math.min(40, 700 / Math.max(1, text.length)));
  let i = 0;
  const tick = () => {
    if (!node.isConnected && i > 0) return;
    i = Math.min(text.length, i + 1); node.textContent = text.slice(0, i);
    if (i < text.length) setTimeout(tick, step); else node.classList.remove("kv-typing");
  };
  setTimeout(tick, 60);
}
function unredact(node, text, card) {
  node.textContent = "";
  let k = 0;
  for (const p of maskParts(text, card)) {
    if (!p.hidden) { node.appendChild(document.createTextNode(p.t)); continue; }
    const s = el("span", "kv-unredact", node, p.t);
    s.style.setProperty("--d", `${120 + 140 * k++}ms`);
  }
}
// a card in the games: face down (the card back) while it is unknown, face up with its seal once known.
// The first time a key goes from face down to face up the card turns over.
const semLabel = (s) => { const m = String(s || "").match(/(\d{4})-(SS|WS)/); if (!m) return s || ""; return m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`; };
// the games' card: the dashboard card scaled down — degree/semester and seal on top, the title, a tag
// (Start, Card 2, End …), the courses on one row at the bottom. Returns { node, corner, title } to fill.
function cardFace(node, { title, card, open, tag, tagCls = "", status, statusCls = "", titleKey, body }) {
  node.classList.add("kv-gc");
  const top = el("div", "kv-gc-top", node);
  const meta = el("div", "kv-gc-meta", top);
  el("span", "", meta, open && card ? card.degrees.join(" · ") : "");
  el("span", "", meta, open && card ? semLabel(card.introSem) : "");
  const corner = el("div", "kv-gc-corner", top);
  const t = el("div", "kv-gc-title" + (open ? "" : " is-q"), node);
  t.textContent = open ? title : "?"; if (titleKey) SEEN[titleKey] = open ? "open" : "hidden"; // no typing: the card turning over is the reveal
  if (body && open) body(el("div", "kv-gc-body", node)); // a game's own text where the dashboard card has its one-liner
  const tags = el("div", "kv-gc-tags", node);
  if (tag) el("span", "kv-badge kv-gc-tag " + tagCls, tags, tag);
  if (status) el("span", "kv-badge kv-gc-status " + statusCls, tags, status);
  el("div", "kv-gc-courses", node, open && card ? card.courses.join(" · ") || "no course" : "");
  return { node, corner, title: t };
}
// the selected card's panel, the same in every game (Linkle's): title (or "?"), its courses, a row of tags;
// then boxes: a clue box ("truth": what you get to see), an answer box ("one": what the card says), a result box.
function panel(parent, { title, card, open = true, titleKey, tags = [], cls = "" }) {
  const box = el("div", "kv-tile kv-dly-panel " + cls, parent);
  const top = el("div", "kv-dly-panel-top", box);
  const left = el("div", "", top);
  let t;
  if (open && card) t = link(left, title, card.path, "kv-dly-link-title");
  else t = el("div", "kv-dly-link-title" + (open ? "" : " is-q"), left);
  if (!(open && card)) t.textContent = open ? title : "?"; // no typing: the card turning over is the reveal
  if (titleKey) SEEN[titleKey] = open ? "open" : "hidden";
  el("div", "kv-dly-link-course", left, open && card ? card.courses.slice(0, 3).join(" · ") || "no course" : "");
  const tg = el("div", "kv-dly-panel-tags", left);
  for (const x of tags) if (x) el("span", x.cls ? "kv-badge " + x.cls : "kv-dly-link-label kv-num-tag", tg, x.text);
  const sec = (kind, label) => { const b = el("div", "kv-dly-link-box is-" + kind, box); el("div", "kv-dly-link-boxlabel", b, label); return el("div", "kv-dly-link-boxtext", b); };
  return { box, top, left, tags: tg, sec };
}
function gameCard(node, key, { open, title, card, sealParent, holo }) {
  const k = "card:" + key, prev = SEEN[k]; SEEN[k] = open ? "up" : "down";
  node.classList.add("kv-gcard");
  node.classList.toggle("is-facedown", !open);
  node.querySelectorAll(":scope > .kv-gcard-back").forEach((b) => b.remove());
  if (!open) {
    // face down still a card in the hand: it swivels like the others, no seal
    if (window.knut?.decorate) window.knut.decorate(node, null, "normal"); else node.classList.add("knut-card");
    el("div", "kv-gcard-back knut-card-back", node).setAttribute("aria-hidden", "true"); return node;
  }
  // holo: a card you nailed (first try, or a top score) gets the frontier foil rim and seal
  const state = holo ? "frontier" : card && card.interest === "starred" ? "starred" : "normal";
  if (window.knut?.decorate) window.knut.decorate(node, title, state, sealParent); else node.classList.add("knut-card");
  if (prev === "down" && window.knut?.motion?.() !== "still") {
    const b = el("div", "kv-gcard-back knut-card-back is-turning", node); b.setAttribute("aria-hidden", "true");
    node.classList.add("is-turning");
    setTimeout(() => { b.remove(); node.classList.remove("is-turning"); }, 700);
  }
  return node;
}
// state: "hidden" (placeholder), "masked" (name blacked out) or "open"
function reveal(node, key, { state, text, card, placeholder = "?" }) {
  const prev = SEEN[key]; SEEN[key] = state;
  if (state === "hidden") { node.textContent = placeholder; return node; }
  if (state === "masked") { const m = card ? mask(text, card) : text; if (prev === "hidden") typeOut(node, m); else node.textContent = m; return node; }
  if (prev === "masked" && card) unredact(node, text, card);
  else if (prev === "hidden") typeOut(node, text);
  else node.textContent = text;
  return node;
}

// ---------------------------------------------------------------- reporting a card that doesn't make sense
// A quiet link; it opens a one-line comment box. Reports go to _meta/dailies/reports.md for revising the card.
const REPORTS = "_meta/dailies/reports.md";
function reportLink(parent, { game, card, context, onReported }) {
  const wrap = el("div", "kv-dly-report", parent);
  const a = el("button", "kv-dly-report-btn", wrap, "Report");
  a.setAttribute("aria-label", "Report this card: it doesn't make sense (add a comment so it can be revised)");
  a.addEventListener("click", (e) => {
    e.stopPropagation();
    if (wrap.querySelector(".kv-dly-report-form")) return;
    a.style.display = "none";
    const f = el("div", "kv-dly-report-form", wrap);
    const inp = el("input", "kv-dly-report-input", f); inp.type = "text"; inp.placeholder = "What's wrong with it?";
    const send = el("button", "kv-dly-report-send", f, "Send");
    const cancel = el("button", "kv-dly-report-cancel", f, "✕"); cancel.setAttribute("aria-label", "Cancel");
    const close = () => { f.remove(); a.style.display = ""; };
    const go = async () => {
      const note = inp.value.trim();
      if (!note) { inp.focus(); return; }
      const line = `- [ ] ${today()} · ${game} · [[${card}]] — ${note}${context ? `\n    - shown: ${context.replace(/\s+/g, " ").slice(0, 300)}` : ""}\n`;
      let t = "";
      try { t = await app.vault.adapter.read(REPORTS); } catch (err) { t = "# Card reports from the daily games\n\nCards that didn't make sense while playing. Fix the card, then tick the report.\n\n"; }
      await app.vault.adapter.write(REPORTS, t + line);
      REPORTED = null;
      f.remove(); a.style.display = ""; a.textContent = "Reported ✓"; a.disabled = true;
      if (onReported) { toast(`Reported ${card}: here's a new one`); await onReported(); }
      else toast(`Reported ${card}: saved to ${REPORTS}`);
    };
    send.addEventListener("click", go); cancel.addEventListener("click", close);
    inp.addEventListener("keydown", (e2) => { if (e2.key === "Enter") go(); if (e2.key === "Escape") close(); });
    setTimeout(() => inp.focus(), 0);
  });
  return wrap;
}

// cards with an open (unticked) report stay out of new puzzles until the card is fixed and the report ticked
let REPORTED = null;
async function reportedCards() {
  if (REPORTED) return REPORTED;
  let t = ""; try { t = await app.vault.adapter.read(REPORTS); } catch (e) {}
  REPORTED = new Set([...t.matchAll(/^- \[ \] .*?\[\[([^\]|]+)/gm)].map((m) => m[1]));
  return REPORTED;
}

// ---------------------------------------------------------------- results database
let DB = null;
const BACKUP = "_meta/dailies/backup";
const ad = () => app.vault.adapter;
async function load() {
  if (DB) return DB;
  let txt = null;
  try { txt = await ad().read(RESULTS); } catch (e) {}
  if (txt != null) {
    try { DB = JSON.parse(txt); } catch (e) {
      // a damaged file is kept aside and the newest backup is used, so nothing is overwritten with an empty record
      console.error("dailies: results.json could not be read, using the newest backup", e);
      try { await ad().write(RESULTS.replace(".json", `.broken-${Date.now()}.json`), txt); } catch (e2) {}
      DB = null;
      try { const { files } = await ad().list(BACKUP); const last = files.filter((f) => f.endsWith(".json")).sort().pop(); if (last) DB = JSON.parse(await ad().read(last)); } catch (e2) {}
    }
  }
  if (!DB || typeof DB !== "object") DB = { version: 1, games: {} };
  DB.games = DB.games || {};
  return DB;
}
async function reload() { DB = null; return load(); }
// one backup per day, the last 7 kept
async function backup() {
  try {
    if (!(await ad().exists(RESULTS))) return;
    if (!(await ad().exists(BACKUP))) await ad().mkdir(BACKUP);
    const day = new Date().toISOString().slice(0, 10), path = `${BACKUP}/results-${day}.json`;
    if (await ad().exists(path)) return;
    const cur = await ad().read(RESULTS); JSON.parse(cur); // only back up a file that reads
    await ad().write(path, cur);
    const { files } = await ad().list(BACKUP);
    const old = files.filter((f) => /results-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - 7))) await ad().remove(f);
  } catch (e) { console.warn("dailies: backup skipped", e); }
}
let saving = Promise.resolve();
function save() {
  const json = JSON.stringify(DB, null, 1);
  saving = saving.then(async () => {
    if (!(await ad().exists("_meta/dailies"))) await ad().mkdir("_meta/dailies");
    await backup();
    // write a temporary copy, check it reads back whole, then replace the real file
    const tmp = RESULTS + ".tmp";
    await ad().write(tmp, json);
    const back = await ad().read(tmp);
    if (back !== json) throw new Error("read-back mismatch");
    await ad().write(RESULTS, json);
    if ((await ad().read(RESULTS)) !== json) throw new Error("results.json read-back mismatch");
    await ad().remove(tmp);
  }).catch((e) => console.error("dailies: could not save results", e));
  return saving;
}
function records(game) { return (DB && DB.games[game]) || {}; }
function record(game, day) { return records(game)[day] || null; }
async function putRecord(game, day, rec) { await load(); (DB.games[game] = DB.games[game] || {})[day] = rec; await save(); return rec; }
// cards used as answers by this game in the 60 days before `day` (so answers do not repeat)
function recentAnswers(game, day, key = "answer") {
  const used = new Set();
  const from = addDays(day, -60);
  for (const [d, r] of Object.entries(records(game))) if (d < day && d >= from && r.puzzle) [].concat(r.puzzle[key] || []).forEach((t) => used.add(t));
  return used;
}

// ---------------------------------------------------------------- stats
const done = (r) => r && (r.state === "won" || r.state === "lost");
function streaks(game, isWin = (r) => r.state === "won") {
  // live streak: consecutive days (played on their own day, not from the archive) ending today or yesterday
  const recs = records(game);
  const ok = (d) => recs[d] && !recs[d].archive && done(recs[d]) && isWin(recs[d]);
  let cur = 0, d = today();
  if (!ok(d)) d = addDays(d, -1);
  while (ok(d)) { cur++; d = addDays(d, -1); }
  let best = 0, run = 0, last = null;
  for (const day of Object.keys(recs).sort()) {
    if (!ok(day)) continue;
    run = last && addDays(last, 1) === day ? run + 1 : 1;
    last = day; best = Math.max(best, run);
  }
  return { current: cur, best };
}
function finished(game) { return Object.entries(records(game)).filter(([, r]) => done(r)).sort((a, b) => a[0].localeCompare(b[0])); }
function allGamesStreak(gameIds) {
  const ok = (d) => gameIds.every((g) => { const r = record(g, d); return r && !r.archive && done(r); });
  let n = 0, d = today();
  if (!ok(d)) d = addDays(d, -1);
  while (ok(d)) { n++; d = addDays(d, -1); }
  return n;
}
// a strip of the last n days: one square per day, shaded by score (0..1), hollow when not played
function dayStrip(parent, game, frac, n = 30) {
  const strip = el("div", "kv-dly-strip", parent);
  for (let i = n - 1; i >= 0; i--) {
    const d = addDays(today(), -i), r = record(game, d);
    const sq = el("span", "kv-dly-sq", strip);
    if (done(r)) { const f = Math.max(0, Math.min(1, frac(r))); sq.classList.add(r.state === "won" ? "is-won" : "is-lost"); sq.style.setProperty("--f", f.toFixed(2)); }
    else if (r) sq.classList.add("is-open");
    sq.setAttribute("aria-label", `${fmtDay(d, { day: "numeric", month: "short" })}: ${done(r) ? (r.state === "won" ? "solved" : "not solved") + (r.score != null ? ` · ${r.score}` : "") : r ? "in progress" : "not played"}`);
  }
  return strip;
}

// ---------------------------------------------------------------- result: where today's score lands among earlier days
// a normal curve fitted to the earlier scores (mean, sd), a tick per earlier day, and a line for today
function distribution(parent, game, day, max, opts = {}) {
  const fmtV = opts.fmt || ((v) => String(v));
  const today = record(game, day);
  if (!done(today) || today.score == null) return null;
  const past = Object.entries(records(game)).filter(([d, r]) => d !== day && done(r) && r.score != null).map(([, r]) => +r.score);
  if (opts.lowerBetter) max = Math.max(max, +today.score, ...past);
  const box = el("div", "kv-dly-dist", parent);
  const W = 600, H = 150, padL = 14, padR = 14, top = 16, base = H - 28, x = (v) => padL + ((W - padL - padR) * Math.max(0, Math.min(max, v))) / max;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "kv-dly-dist-svg"); svg.setAttribute("role", "img");
  const mk = (tag, attrs) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.appendChild(e); return e; };
  mk("line", { x1: padL, x2: W - padR, y1: base, y2: base, class: "kv-dly-dist-axis" });
  const enough = past.length >= 3;
  let label;
  if (enough) {
    const mean = past.reduce((a, b) => a + b, 0) / past.length;
    let sd = Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / (past.length - 1));
    if (!(sd > 0)) sd = max * 0.05;
    const pdf = (v) => Math.exp(-0.5 * ((v - mean) / sd) ** 2);
    const pts = [];
    for (let i = 0; i <= 120; i++) { const v = (max * i) / 120; pts.push([x(v), base - (base - top) * pdf(v)]); }
    mk("path", { d: `M${x(0)},${base} ` + pts.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(" ") + ` L${x(max)},${base} Z`, class: "kv-dly-dist-area" });
    mk("path", { d: "M" + pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" L"), class: "kv-dly-dist-curve" });
    mk("line", { x1: x(mean), x2: x(mean), y1: base, y2: top, class: "kv-dly-dist-mean" });
    const better = Math.round((100 * past.filter((v) => (opts.lowerBetter ? v > today.score : v < today.score)).length) / past.length);
    label = `Better than ${better} % of your ${past.length} earlier days · your average is ${opts.lowerBetter ? "+" : ""}${Math.round(mean * 10) / 10}`;
  } else label = past.length ? `Your first days — the curve appears after ${3 - past.length} more` : "Your first game — the curve appears after a few more days";
  // earlier days as small dots on the axis; today as a line from the axis to the curve's height, labelled under the axis
  for (const v of past) mk("circle", { cx: x(v), cy: base, r: 2.6, class: "kv-dly-dist-tick" });
  const tx = x(today.score);
  mk("line", { x1: tx, x2: tx, y1: base, y2: top, class: "kv-dly-dist-you" });
  mk("circle", { cx: tx, cy: top, r: 4.5, class: "kv-dly-dist-dot" });
  mk("circle", { cx: tx, cy: base, r: 3.2, class: "kv-dly-dist-dot" });
  const t = mk("text", { x: Math.max(40, Math.min(W - 40, tx)), y: base + 20, "text-anchor": "middle", class: "kv-dly-dist-you-l" });
  t.textContent = `today ${fmtV(+today.score)}`;
  const lo = mk("text", { x: padL, y: base + 20, "text-anchor": "start", class: "kv-dly-dist-end" }); lo.textContent = "0";
  const hi = mk("text", { x: W - padR, y: base + 20, "text-anchor": "end", class: "kv-dly-dist-end" }); hi.textContent = String(max);
  // keep the end labels clear of today's label
  if (tx < padL + 70) lo.textContent = ""; if (tx > W - padR - 70) hi.textContent = "";
  svg.setAttribute("aria-label", `Today's score ${today.score} of ${max}. ${label}`);
  box.appendChild(svg);
  el("div", "kv-dly-dist-label", box, label);
  return box;
}

// ---------------------------------------------------------------- autocomplete over card titles and aliases
function cardInput(parent, { placeholder = "Name a card…", exclude = () => false, onPick, disabled = false } = {}) {
  const wrap = el("div", "kv-dly-input", parent);
  const inp = el("input", "kv-search", wrap); inp.type = "text"; inp.placeholder = placeholder; inp.disabled = disabled;
  inp.setAttribute("autocomplete", "off"); inp.spellcheck = false;
  const list = el("div", "kv-dly-suggest", wrap);
  let items = [], active = 0;
  const close = () => { list.innerHTML = ""; list.style.display = "none"; items = []; };
  const pick = (c) => { close(); inp.value = ""; onPick && onPick(c); };
  const draw = () => {
    const k = norm(inp.value);
    list.innerHTML = "";
    if (!k) { close(); return; }
    const seen = new Set(); items = [];
    const all = pool().names;
    for (const pass of [(n) => n.key.startsWith(k), (n) => n.key.includes(" " + k), (n) => n.key.includes(k)]) {
      for (const n of all) {
        if (items.length >= 8) break;
        if (seen.has(n.card.title) || exclude(n.card) || !pass(n)) continue;
        seen.add(n.card.title); items.push(n);
      }
    }
    if (!items.length) { el("div", "kv-dly-suggest-empty", list, "No card by that name"); list.style.display = ""; return; }
    active = Math.min(active, items.length - 1);
    items.forEach((n, i) => {
      const row = el("div", "kv-dly-suggest-row" + (i === active ? " is-active" : ""), list);
      el("span", "", row, n.card.title);
      if (n.alias) el("span", "kv-dly-suggest-alias", row, n.label);
      row.addEventListener("mousedown", (e) => { e.preventDefault(); pick(n.card); });
    });
    list.style.display = "";
  };
  inp.addEventListener("input", () => { active = 0; draw(); });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(active + 1, items.length - 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(active - 1, 0); draw(); }
    else if (e.key === "Escape") close();
    else if (e.key === "Enter") {
      e.preventDefault();
      const exact = findCard(inp.value);
      if (exact && !exclude(exact)) pick(exact);
      else if (items[active]) pick(items[active].card);
      else toast("That's not a card in your vault");
    }
  });
  inp.addEventListener("blur", () => setTimeout(close, 150));
  close();
  return inp;
}

// ---------------------------------------------------------------- day picker (today + archive)
function dayPicker(parent, day, onChange, earliest) {
  const box = el("div", "kv-dly-day", parent);
  // "Today" sits on the left, so the arrows and the date never move
  if (day < today()) { const t = el("button", "kv-dly-today", box, "Today"); t.addEventListener("click", () => onChange(today())); }
  const prev = el("button", "kv-icon", box, "‹"); prev.setAttribute("aria-label", "Previous day (archive)");
  const lab = el("span", "kv-dly-day-label", box, day === today() ? `Today · ${fmtDay(day, { day: "numeric", month: "short" })}` : fmtDay(day, { weekday: "short", day: "numeric", month: "short" }));
  const next = el("button", "kv-icon", box, "›"); next.setAttribute("aria-label", "Next day");
  prev.disabled = earliest && day <= earliest;
  next.disabled = day >= today();
  prev.addEventListener("click", () => onChange(addDays(day, -1)));
  next.addEventListener("click", () => onChange(addDays(day, 1)));
  if (day < today()) el("span", "kv-dly-archive", box, "archive · doesn't count for streaks");
  return box;
}

// a game's day selection: today when the game is opened, and again after 20 idle minutes;
// an archive day you picked stays while you play it
const DAY_KEY = (id) => "__kv" + id[0].toUpperCase() + id.slice(1);
function dayState(id) {
  const k = DAY_KEY(id), ST = (window[k] = window[k] || {}), now = Date.now();
  if (!ST.day || ST.day > today() || !ST.at || now - ST.at > 20 * 60e3) { ST.day = today(); ST.view = null; ST.reveal = null; }
  ST.at = now;
  return ST;
}
function pickDay(ST, d) { ST.day = d; ST.at = Date.now(); }

// ---------------------------------------------------------------- fixed screen for a game note
// The game fills the note pane without scrolling: it is laid out at a design width and scaled to fit, centred,
// with generous padding on the sides. fill: the game sizes itself to the pane (Driftle's map), so only pad it.
function fixGame(root, { fill = false, W = 800, H: HD = 0, boost = 1 } = {}) {
  root.classList.add("kv-fixed-game");
  let ro = null;
  const fit = () => {
    if (!root.isConnected) { ro?.disconnect(); return; }
    const sc = root.closest(".markdown-preview-view") || root.closest(".cm-scroller"), host = root.parentElement;
    if (!sc || !host) return;
    if (sc.scrollTop) sc.scrollTop = 0;
    const sb = sc.getBoundingClientRect(), hb = host.getBoundingClientRect();
    const w = hb.width, h = Math.max(200, sb.bottom - hb.top - 10);
    const padX = Math.max(48, w * 0.1), padY = Math.max(10, h * 0.03);
    if (fill) { root.style.paddingLeft = root.style.paddingRight = padX + "px"; return; }
    host.style.height = h + "px"; host.style.position = "relative"; host.style.overflow = "hidden";
    Object.assign(root.style, { position: "absolute", left: "0", top: "0", width: W + "px", transformOrigin: "0 0", margin: "0" });
    // a fixed design height (the tallest result screen), so the cards keep one size from day to day and screen to
    // screen; only content taller than that makes it shrink
    const H = Math.max(HD, root.offsetHeight || 1);
    // boost: a game drawn a bit larger, as long as what's on screen still fits the pane
    const k = Math.max(0.2, Math.min(Math.min((w - 2 * padX) / W, (h - 4 - padY) / H, 1.4) * boost, (h - 4 - padY) / (root.offsetHeight || 1), (w - padX) / W));
    const x = (w - W * k) / 2, y = 4; // the heading sits right at the top
    root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(4)})`;
  };
  if (window.ResizeObserver) {
    ro = new ResizeObserver(() => requestAnimationFrame(fit));
    ro.observe(root);
    const sc = root.closest(".markdown-preview-view") || root.closest(".cm-scroller"); if (sc) ro.observe(sc);
  }
  requestAnimationFrame(fit); setTimeout(fit, 150); setTimeout(fit, 600);
  return fit;
}

// ---------------------------------------------------------------- holo cards
// A card you nailed gets the foil. Per game, one flag per playable card (null: the game has no cards to nail).
//   Linkle: a middle card found before any wrong guess · Catfishing: a right card in a streak of two or more
//   Magnitidal: a number scoring 90 or more
function holoFlags(game, r) {
  if (!r || !r.puzzle) return null;
  if (game === "linkle") {
    const path = r.puzzle.path || [], g = r.guesses || [];
    return path.slice(1, -1).map((t) => { const k = g.indexOf(t); return k >= 0 && g.slice(0, k + 1).every((x) => path.includes(x)); });
  }
  if (game === "catfishing") {
    const n = (r.puzzle.cards || []).length, ans = r.answers || [];
    const right = Array.from({ length: n }, (_, i) => !!(ans.find((a, k) => (a.i ?? k) === i) || {}).right);
    return right.map((ok, i) => ok && (right[i - 1] || right[i + 1]));
  }
  if (game === "magnitidal") {
    const n = (r.puzzle.questions || []).length, ans = r.answers || [];
    return Array.from({ length: n }, (_, i) => ((ans.find((a, k) => (a.i ?? k) === i) || {}).score || 0) >= 90);
  }
  return null;
}
const holoCount = (game) => Object.values(records(game)).reduce((s, r) => s + ((holoFlags(game, r) || []).filter(Boolean).length), 0);
const allHolo = (game, r) => { const f = holoFlags(game, r); return !!(f && f.length && done(r) && f.every(Boolean)); };

// ---------------------------------------------------------------- the games (for the hub)
const GAMES = [
  { id: "linkle", name: "Linkle", note: "Dailies/Linkle.md", rule: "Fill in the chain of linked cards between two cards, from clues.", ready: true,
    extra: (fin) => `${fin.filter((r) => r.state === "won" && r.score === 10).length} perfect runs`,
    summary: (r) => (r.state === "won" ? `Solved · score ${r.score}/10` : r.state === "lost" ? "Not solved" : `In progress · ${(r.guesses || []).length} guesses`),
    frac: (r) => (r.state === "won" ? r.score / 10 : 0) },
  { id: "magnitidal", name: "Magnitidal", note: "Dailies/Magnitidal.md", rule: "Estimate five numbers from your core truths.", ready: true,
    summary: (r) => (r.state === "won" ? `Score ${r.score} / 500` : `In progress · ${(r.answers || []).length} of 5 answered`),
    frac: (r) => (r.score || 0) / 500,
    tileStats: (fin, sk) => {
      const sc = fin.map((r) => r.score || 0);
      const qs = fin.flatMap((r) => (r.answers || []).map((a) => a.score));
      return [[String(fin.length), "played"], [sc.length ? String(Math.round(sc.reduce((a, b) => a + b, 0) / sc.length)) : "–", "avg day"],
        [sc.length ? String(Math.max(...sc)) : "–", "best day"], [qs.length ? String(Math.round(qs.reduce((a, b) => a + b, 0) / qs.length)) : "–", "avg question"], [String(sk.current), "streak"]];
    } },
  { id: "catfishing", name: "Catfishing", note: "Dailies/Catfishing.md", rule: "Name five cards from nothing but the cards they link to. One guess each.", ready: true,
    summary: (r) => (r.state === "won" ? `${r.score} / 5 right` : `In progress · ${(r.answers || []).length} of 5 guessed`),
    frac: (r) => (r.score || 0) / 5,
    tileStats: (fin, sk) => {
      const sc = fin.map((r) => r.score || 0);
      return [[String(fin.length), "played"], [sc.length ? (sc.reduce((a, b) => a + b, 0) / sc.length).toFixed(1) : "–", "avg / 5"],
        [String(sc.filter((x) => x === 5).length), "perfect"], [String(sk.current), "streak"], [String(sk.best), "best"]];
    } },
  { id: "driftle", name: "Driftle", note: "Dailies/Driftle.md", rule: "Find the secret card; every guess shows how close it is on a map of your link web.", ready: true,
    summary: (r) => { const n = (r.guesses || []).length + 5 * (r.hints || []).length; return r.state === "won" ? `Found in ${n} · ${r.score} / 100` : r.state === "lost" ? "Given up" : `In progress · ${n} guesses`; },
    frac: (r) => (r.state === "won" ? (r.score || 0) / 100 : 0),
    tileStats: (fin, sk) => {
      const won = fin.filter((r) => r.state === "won"), g = won.map((r) => (r.guesses || []).length + 5 * (r.hints || []).length);
      return [[String(fin.length), "played"], [fin.length ? `${Math.round((100 * won.length) / fin.length)} %` : "–", "found"],
        [g.length ? (g.reduce((a, b) => a + b, 0) / g.length).toFixed(1) : "–", "avg guesses"], [g.length ? String(Math.min(...g)) : "–", "best"], [String(sk.current), "streak"]];
    } },

  { id: "speedrun", name: "Speedrun", note: "Dailies/Speedrun.md", rule: "Click your way from one card to another through their links, in as few clicks as you can.", ready: true,
    summary: (r) => (r.state === "won" ? `${r.score === 0 ? "par" : "+" + r.score} · ${r.clicks} clicks · ${Math.floor((r.seconds || 0) / 60)}:${String((r.seconds || 0) % 60).padStart(2, "0")}` : r.state === "lost" ? "Abandoned" : r.state === "playing" ? `Running · ${r.clicks} clicks` : "Ready"),
    frac: (r) => (r.state === "won" ? Math.max(0.1, 1 - (r.score || 0) / 8) : 0),
    tileStats: (fin, sk) => {
      const won = fin.filter((r) => r.state === "won"), extra = won.map((r) => r.score || 0), secs = won.map((r) => r.seconds || 0);
      const t = (x) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, "0")}`;
      return [[String(fin.length), "played"], [extra.length ? `+${(extra.reduce((a, b) => a + b, 0) / extra.length).toFixed(1)}` : "–", "avg over par"],
        [String(extra.filter((x) => x === 0).length), "par runs"], [secs.length ? t(Math.min(...secs)) : "–", "best time"], [String(sk.current), "streak"]];
    } },
];
const NOTE_SRC = (id) => `---\ncssclasses:\n  - kv-dashboard\n---\n\`\`\`dataviewjs\nawait dv.view("_meta/dailies/${id}")\n\`\`\`\n`;
async function openGame(g, evt) {
  const ST = window[DAY_KEY(g.id)]; if (ST) { ST.day = today(); ST.at = Date.now(); ST.view = null; ST.reveal = null; } // always open on today
  if (!app.vault.getAbstractFileByPath(g.note)) {
    if (!app.vault.getAbstractFileByPath("Dailies")) await app.vault.createFolder("Dailies").catch(() => {});
    await app.vault.create(g.note, NOTE_SRC(g.id)).catch(() => {});
  }
  openNote(g.note, evt, true);
}

return {
  app, el, today, addDays, fmtDay, norm, rng, toast, openNote, link, linkName,
  pool, bfs, pathTo, findCard, weightedPick, oneLine, cardText, mask, maskParts, reveal, typeOut, gameCard, cardFace, semLabel, panel, holoFlags, holoCount, allHolo, fixGame,
  load, reload, save, records, record, putRecord, recentAnswers,
  done, streaks, finished, allGamesStreak, dayStrip, distribution,
  cardInput, dayPicker, dayState, pickDay, reportLink, reportedCards, GAMES, openGame,
};
