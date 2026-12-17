// Pocket: the vault on the phone — a daily multiple-choice review and a simple Explore list. No AI, no Node, works on iOS.
// Answers go to _meta/pocket/answers/answers-<date>.json only (cards are never written from the phone, so no sync conflicts);
// `tutor.py pocket` on the computer counts them lightly into the schedule (it also runs before today/start).
const app = dv.app, root = dv.container;
root.classList.add("kp");
[...root.querySelectorAll(":scope > .kp-app")].forEach((x) => x.remove());
const ui = document.createElement("div"); ui.className = "kp-app"; ui.lang = "en"; root.appendChild(ui);

// ---------- small helpers
// pills are drawn as divs, not <button>s: Obsidian (desktop and iOS) styles real buttons and inputs its own way
const el = (tag, cls, parent, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (cls && cls.includes("kp-btn")) { n.setAttribute("role", "button"); n.tabIndex = 0; } if (text != null) n.textContent = text; if (parent) parent.appendChild(n); return n; };
const pad = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = dayOf(new Date());
const addDays = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return dayOf(d); };
const iso = (v) => { if (!v) return null; if (v.toISODate) return v.toISODate(); const m = String(v).match(/\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
const ln = (x) => (x && x.path ? x.path.split("/").pop().replace(/\.md$/, "") : String(x || "").replace(/^\[\[|\]\]$/g, "").split("|")[0].split("/").pop());
const rng = (seed) => { let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const shuffle = (a, r) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const store = { get: (k, d) => { try { return localStorage.getItem("kp-" + k) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem("kp-" + k, v); } catch (e) {} } };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const openNote = (path) => app.workspace.openLinkText(path, "", false);
const BUILD = "26 Oct 22:50"; // shown under the card count in Explore: tells which version the phone is running
// the build in the file on disk, to tell "sync didn't bring it" from "Obsidian still runs the old copy"
let DISK_BUILD = null;
try { DISK_BUILD = ((await dv.app.vault.adapter.read("_meta/pocket/view.js")).match(/const BUILD = "([^"]+)"/) || [])[1] || null; } catch (e) {}
const DIR = "_meta/pocket", ANS = `${DIR}/answers`, FILE = `${ANS}/answers-${TODAY}.json`; // answers/ is the one folder that syncs both ways
const adapter = app.vault.adapter;
const readJSON = async (p, d) => { try { return JSON.parse(await adapter.read(p)); } catch (e) { return d; } };

// ---------- the cards
let CFG = await readJSON("_meta/dashboard/current.json", null);
const courseInfo = {};
for (const p of dv.pages('"Degrees" or "Projects"')) if (p.type === "course" || p.type === "project")
  courseInfo[p.file.name] = { interest: String(p.interest || "normal"), current: p.current === true, path: p.file.path, exam: iso(p.exam_date),
    sem: String(p.semester || ""), degree: String(p.degree?.path || p.degree || "").includes("M.Sc") ? "M.Sc." : "B.Sc." };
const semKey = (s) => { const m = String(s || "").match(/(\d{4})-(SS|WS)/); return m ? +m[1] * 2 + (m[2] === "WS" ? 1 : 0) : 0; };
const semLabel = (s) => { const m = String(s || "").match(/(\d{4})-(SS|WS)/); if (!m) return s || ""; return m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`; };
const semDir = CFG && !CFG.archived ? `Degrees/${CFG.degree}/${CFG.semesterFolder}` : null;
const currentCourses = new Set(Object.entries(courseInfo).filter(([, v]) => v.current || (semDir && v.path.startsWith(semDir + "/"))).map(([k]) => k));
const cards = [];
for (const p of dv.pages('"Topics"')) {
  if (p.type !== "topic") continue;
  const courses = (p.courses || []).map(ln).concat((p.projects || []).map(ln)).filter((c) => courseInfo[c]);
  const interest = String(p.interest || "normal");
  const off = interest === "ignored" || (courses.length > 0 && courses.every((k) => courseInfo[k].interest === "ignored") && interest !== "starred");
  cards.push({ title: p.file.name, path: p.file.path, interest, off, courses, due: iso(p.review_due), count: +p.review_count || 0,
    score: p.review_last_score === "" || p.review_last_score == null ? null : +p.review_last_score,
    aliases: (p.aliases || []).map(String), related: (p.related || []).map(ln), frontier: p.frontier === true || p.frontier === "true",
    degrees: [...new Set(courses.map((k) => courseInfo[k].degree))], sem: semLabel(courses.map((k) => courseInfo[k].sem).filter(Boolean).sort((a, b) => semKey(a) - semKey(b))[0]) });
}
const byTitle = new Map(cards.map((c) => [c.title, c]));
const active = cards.filter((c) => !c.off);
const level = (c) => (!c.count || c.score == null ? 0 : c.score < 7 ? 1 : c.score < 10 ? 2 : c.score < 13 ? 3 : 4);
const isDue = (c) => c.due && c.due <= TODAY;
const oneCache = new Map();
async function oneLine(c) {
  if (oneCache.has(c.title)) return oneCache.get(c.title);
  let s = "";
  try { const f = app.vault.getAbstractFileByPath(c.path); const t = await app.vault.cachedRead(f); const m = t.match(/\*\*In one line:\*\*\s*(.*)/); s = m ? m[1].replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1").replace(/[*_`]/g, "").trim() : ""; } catch (e) {}
  oneCache.set(c.title, s); return s;
}

// ---------- a card, drawn like the dashboard's game cards (meta + seal, title, courses), flat: no tilt
const kvtState = (c) => (c.off ? "ignored" : c.frontier ? "frontier" : c.interest === "starred" ? "starred" : c.interest === "less" ? "less" : c.count > 0 ? "reviewed" : "normal");
function cardEl(parent, c, opts = {}) {
  const n = el("button", "kp-gc" + (opts.cls ? " " + opts.cls : ""), parent);
  const top = el("div", "kp-gc-top", n), meta = el("div", "kp-gc-meta", top);
  el("span", "", meta, c.degrees.join(" · ")); el("span", "", meta, c.sem);
  const corner = el("div", "kp-gc-corner", top);
  el("div", "kp-gc-title", n, c.title);
  if (opts.oneLine) { const s = el("div", "kp-gc-one", n, ""); oneLine(c).then((v) => (s.textContent = v)); }
  const foot = el("div", "kp-gc-foot", n);
  if (opts.dot) el("i", "kp-dot kp-m" + level(c) + (isDue(c) ? " is-due" : ""), foot);
  el("span", "kp-gc-courses", foot, c.courses.slice(0, 2).join(" · ") || "no course");
  // the seal and the card's halftone come from the kv-tools plugin when it runs here; the tilt is switched off
  try { if (window.kvt?.decorate) { window.kvt.decorate(n, c.title, kvtState(c), corner); n.classList.remove("kvt-tilt"); } } catch (e) {}
  if (!corner.childElementCount && c.interest === "starred") el("span", "kp-star", corner, "★");
  return n;
}

// ---------- today's log (resumes where you left off)
let DAY = await readJSON(FILE, null);
const save = async () => { try { if (!(await adapter.exists(ANS))) await adapter.mkdir(ANS); await adapter.write(FILE, JSON.stringify(DAY, null, 1)); } catch (e) { toast("Could not save: " + e.message); } };
// cards answered right on the phone in the last 3 days stay out of the set (the computer may not have merged them yet)
async function recentRight() {
  const out = new Set();
  for (let i = 1; i <= 3; i++) { const d = await readJSON(`${ANS}/answers-${addDays(TODAY, -i)}.json`, null); for (const a of d?.answers || []) if (a.first && a.ok) out.add(a.card); }
  return out;
}

// the words that would give the answer away, blanked out of the sentence
function mask(text, c) {
  let s = text;
  const terms = [c.title, c.title.replace(/\s*\(.*?\)\s*/g, " ").trim(), ...c.aliases].filter((t) => t && (t.length >= 4 || (t.length >= 2 && t === t.toUpperCase()))).sort((a, b) => b.length - a.length);
  for (const t of terms) s = s.replace(new RegExp(`(^|[^\\p{L}])${esc(t)}(?=[^\\p{L}]|$)`, "giu"), "$1＿＿＿");
  return s;
}
const words = (s) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3));
// an alias that names the card without repeating its title
function goodAlias(c, r) {
  const tw = words(c.title), tl = c.title.toLowerCase();
  const ok = c.aliases.filter((a) => { const al = a.toLowerCase(); if (al.length < 3 || tl.includes(al) || al.includes(tl)) return false; const aw = [...words(a)]; return !aw.length || aw.filter((w) => tw.has(w)).length / aw.length < 0.5; });
  return ok.length ? ok[Math.floor(r() * ok.length)] : null;
}
// three wrong answers that look plausible: linked cards first, then the same course, then anything
function distractors(c, r, avoid) {
  const bad = (x) => !x || x === c || x.off || avoid.has(x.title) || c.aliases.some((a) => a.toLowerCase() === x.title.toLowerCase());
  const pool = [];
  for (const t of shuffle(c.related, r)) { const x = byTitle.get(t); if (!bad(x) && !pool.includes(x)) pool.push(x); if (pool.length >= 2) break; }
  const same = shuffle(active.filter((x) => x.courses.some((k) => c.courses.includes(k))), r);
  for (const x of same) { if (pool.length >= 3) break; if (!bad(x) && !pool.includes(x)) pool.push(x); }
  for (const x of shuffle(active, r)) { if (pool.length >= 3) break; if (!bad(x) && !pool.includes(x)) pool.push(x); }
  return pool;
}
async function makeQuestion(c, r) {
  const line = await oneLine(c), alias = goodAlias(c, r);
  const masked = line ? mask(line, c) : "";
  let kind = alias && (!masked || r() < 0.4) ? "term" : masked ? "sentence" : null;
  if (!kind) return null;
  const opts = shuffle([c, ...distractors(c, r, new Set())], r).map((x) => x.title);
  if (opts.length < 3) return null;
  return { card: c.title, kind, prompt: kind === "term" ? alias : masked, options: opts };
}
// today's set: due cards (oldest first), then weak ones, then cards from this semester's courses, 10–15 in all
async function buildSet(n, skip) {
  const r = rng("phone-" + TODAY + "-" + (DAY?.set?.length || 0));
  const recent = await recentRight();
  const taken = new Set([...(skip || []), ...recent]);
  const pick = [];
  const add = (list, max) => { for (const c of list) { if (pick.length >= max) break; if (!taken.has(c.title)) { taken.add(c.title); pick.push(c); } } };
  const rank = (c) => (c.interest === "starred" ? -1 : c.interest === "less" ? 1 : 0);
  add(active.filter(isDue).sort((a, b) => rank(a) - rank(b) || a.due.localeCompare(b.due)), Math.max(n, 15));
  add(shuffle(active.filter((c) => c.count > 0 && c.score != null && c.score < 7), r), Math.max(n, Math.min(15, pick.length + 4)));
  const cur = active.filter((c) => c.courses.some((k) => currentCourses.has(k)));
  add(shuffle(cur, r).sort((a, b) => level(a) - level(b) || rank(a) - rank(b)), n);
  add(shuffle(active, r).sort((a, b) => level(a) - level(b)), n);
  const qs = [];
  for (const c of pick) { const q = await makeQuestion(c, r); if (q) qs.push(q); }
  return qs;
}
if (!DAY || !Array.isArray(DAY.set)) { DAY = { date: TODAY, set: await buildSet(12), answers: [] }; await save(); }

// ---------- the frame: title, the two modes
// no header row: the screen is content, then the bottom row
const body = el("div", "kp-body", ui);
// the controls live at the bottom, where the thumb is: the mode switch is the last row
const dock = el("div", "kp-dock", ui);
const tools = el("div", "kp-tools", dock); // the current tab's own buttons, left of the switcher
const seg = el("div", "kp-seg", dock);
const ind = el("span", "kp-seg-ind", seg);
let MODE = store.get("mode", "review");
const tabs = {};
for (const [k, label] of [["review", "Review"], ["explore", "Explore"]]) {
  const b = el("div", "kp-btn kp-seg-b", seg, label); tabs[k] = b;
  b.addEventListener("click", () => { MODE = k; store.set("mode", k); place(true); draw(); });
}
function place(anim) {
  const b = tabs[MODE]; for (const x of Object.values(tabs)) x.classList.toggle("is-on", x === b);
  if (!b.offsetWidth) return requestAnimationFrame(() => place(false));
  if (!anim) ind.style.transition = "none";
  ind.style.width = b.offsetWidth + "px"; ind.style.transform = `translateX(${b.offsetLeft - 3}px)`;
  if (!anim) requestAnimationFrame(() => (ind.style.transition = ""));
}
let toastT;
function toast(msg) { let t = ui.querySelector(".kp-toast"); if (!t) t = el("div", "kp-toast", ui); t.textContent = msg; t.classList.add("is-on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("is-on"), 2200); }
// Explore keeps the page still (only its card grid scrolls); Review scrolls normally
const scroller = () => root.closest(".markdown-preview-view") || root.closest(".cm-scroller") || root.parentElement;
let fitRO = null;
function fixPage(on) {
  fitRO?.disconnect(); fitRO = null;
  ui.classList.toggle("is-fixed", on); ui.style.height = "";
  if (!on) return;
  const sc = scroller(); sc.scrollTop = 0;
  // the screen ends at the bottom of the note pane, or above Obsidian's floating bar if that is showing
  const fit = () => {
    if (!ui.isConnected) return;
    const ub = ui.getBoundingClientRect();
    let bottom = Math.min(sc.getBoundingClientRect().bottom, window.innerHeight);
    const nb = document.querySelector(".mobile-navbar");
    if (nb && nb.offsetParent && getComputedStyle(nb).display !== "none") bottom = Math.min(bottom, nb.getBoundingClientRect().top);
    ui.style.height = Math.max(240, bottom - ub.top - 8) + "px";
  };
  fitRO = new ResizeObserver(() => requestAnimationFrame(fit)); fitRO.observe(sc);
  window.addEventListener("resize", () => requestAnimationFrame(fit));
  fit(); setTimeout(fit, 150);
}
function draw() { body.innerHTML = ""; tools.innerHTML = ""; body.dataset.mode = MODE; fixPage(true); MODE === "explore" ? explore() : review(); }

// ---------- review
const answered = () => new Set(DAY.answers.filter((a) => a.first).map((a) => a.card));
// a card answered wrong comes back once at the end of the round (only the first try counts)
function nextQuestion() {
  const firsts = answered();
  const q = DAY.set.find((x) => !firsts.has(x.card));
  if (q) return { q, retry: false };
  const again = DAY.set.find((x) => DAY.answers.some((a) => a.card === x.card && a.first && !a.ok) && !DAY.answers.some((a) => a.card === x.card && !a.first));
  return again ? { q: again, retry: true } : null;
}
function review() {
  const firsts = DAY.answers.filter((a) => a.first);
  const total = DAY.set.length, done = firsts.length;
  const prog = el("div", "kp-prog", body);
  const bar = el("div", "kp-prog-bar", prog);
  for (const q of DAY.set) { const a = firsts.find((x) => x.card === q.card); el("i", a ? (a.ok ? "is-ok" : "is-bad") : "", bar); }
  el("div", "kp-prog-n", prog, `${Math.min(done, total)} / ${total}`);
  const nx = nextQuestion();
  if (!nx) return finish();
  const { q, retry } = nx;
  const card = el("div", "kp-card", body);
  const top = el("div", "kp-card-top", card);
  el("span", "kp-kicker", top, retry ? "Once more" : q.kind === "term" ? "Which card is this term?" : "Which card is this?");
  const c = byTitle.get(q.card);
  el("div", q.kind === "term" ? "kp-prompt is-term" : "kp-prompt", card, q.prompt);
  // the four answers in one row like a hand of cards, each overlapping the one before by a fifth (later ones on top, so every title's start shows)
  const opts = el("div", "kp-opts", body);
  const foot = tools;
  body.insertBefore(prog, opts); // the progress bar sits right above the answer cards
  let locked = false;
  const opts_ = retry ? shuffle(q.options, rng(q.card + "retry")) : q.options;
  for (const t of opts_) {
    const oc = byTitle.get(t); if (!oc) continue;
    const b = cardEl(opts, oc, { cls: "kp-opt" }); b.dataset.title = t; b.style.zIndex = String(1 + opts.childElementCount);
    b.addEventListener("click", async () => {
      if (locked) return; locked = true;
      const ok = t === q.card;
      b.classList.add(ok ? "is-ok" : "is-bad");
      if (!ok) [...opts.children].find((x) => x.dataset.title === q.card)?.classList.add("is-right");
      [...opts.children].forEach((x) => x !== b && x.dataset.title !== q.card && x.classList.add("is-dim"));
      opts.classList.add("is-locked");
      DAY.answers.push({ card: q.card, kind: q.kind, picked: t, ok, first: !retry, at: new Date().toISOString() });
      save();
      if (!ok) {
        // what the two cards actually say, so the miss teaches something
        const why = el("div", "kp-why", card);
        const right = byTitle.get(q.card), wrong = byTitle.get(t);
        for (const [x, cls] of [[right, "is-right"], [wrong, "is-picked"]]) {
          if (!x) continue;
          const r = el("div", "kp-why-row " + cls, why);
          el("div", "kp-why-t", r, x.title);
          const s = el("div", "kp-why-s", r, "…"); oneLine(x).then((v) => (s.textContent = v || "No one-liner yet."));
        }
      }
      skip.remove();
      const open = el("div", "kp-btn kp-chip kp-tool", foot, "Open"); open.addEventListener("click", () => openNote(c.path));
      const go = el("div", "kp-btn kp-next" + (ok ? "" : " is-quiet"), foot, ok ? "Next" : "Got it");
      go.addEventListener("click", draw);
    });
  }
  const skip = el("div", "kp-btn kp-chip kp-tool", foot, "Skip");
  // skip: a new question moves to the end of the round; a second-chance one is just dropped
  skip.addEventListener("click", () => {
    if (retry) DAY.answers.push({ card: q.card, kind: q.kind, picked: null, ok: false, first: false, at: new Date().toISOString() });
    else { DAY.set.splice(DAY.set.indexOf(q), 1); DAY.set.push(q); }
    save(); draw();
  });
  if (DAY.set.length - done <= 1 && !retry) skip.remove();
}
function finish() {
  const firsts = DAY.answers.filter((a) => a.first), right = firsts.filter((a) => a.ok).length;
  const box = el("div", "kp-done", body);
  el("div", "kp-done-big", box, `${right} / ${firsts.length}`);
  el("div", "kp-done-sub", box, right === firsts.length ? "All right on the first try." : `${firsts.length - right} to look at again. They come back sooner.`);
  const list = el("div", "kp-list", el("div", "kp-done-scroll", body));
  for (const a of firsts) {
    const c = byTitle.get(a.card); if (!c) continue;
    const r = el("button", "kp-row", list);
    el("span", "kp-mark " + (a.ok ? "is-ok" : "is-bad"), r, a.ok ? "✓" : "✗");
    el("span", "kp-row-t", r, c.title);
    r.addEventListener("click", () => openNote(c.path));
  }
  const more = el("div", "kp-btn kp-next", tools, "5 more");
  more.addEventListener("click", async () => {
    more.disabled = true; more.textContent = "…";
    const add = await buildSet(5, DAY.set.map((x) => x.card));
    if (!add.length) { toast("No more cards to ask today"); more.remove(); return; }
    DAY.set.push(...add); await save(); draw();
  });
  el("div", "kp-note", body, "Your answers are saved here and counted lightly into the schedule the next time the tutor runs on your computer.");
}

// ---------- explore: search, a few filters, one card per row
const EX = { q: store.get("ex-q", ""), course: store.get("ex-course", ""), show: store.get("ex-show", "all"), n: 24 };
function explore() {
  const count = el("div", "kp-count", body);
  const scroll = el("div", "kp-ex-scroll", body);
  const bar = el("div", "kp-ex-bar", body);
  // filters: one button in the bottom row that folds a menu out upwards
  const fWrap = el("div", "kp-filter", tools);
  const fBtn = el("div", "kp-btn kp-chip kp-tool kp-filter-btn", fWrap, "Filter");
  const fPop = el("div", "kp-filter-pop", fWrap);
  el("div", "kp-filter-l", fPop, "Course");
  const chips = el("div", "kp-chips", fPop);
  const fShow = el("div", "kp-filter-l", fPop, "Show");
  const chips2 = el("div", "kp-chips", fPop);
  const syncF = () => { const n = (EX.course ? 1 : 0) + (EX.show !== "all" ? 1 : 0); fBtn.textContent = n ? `Filter · ${n}` : "Filter"; fBtn.classList.toggle("is-on", n > 0); };
  const closeF = (e) => { if (!fWrap.contains(e.target)) { fWrap.classList.remove("is-open"); document.removeEventListener("pointerdown", closeF, true); } };
  fBtn.addEventListener("click", () => { const open = !fWrap.classList.contains("is-open"); fWrap.classList.toggle("is-open", open); if (open) setTimeout(() => document.addEventListener("pointerdown", closeF, true), 0); });
  const s = el("input", "kp-search", bar); s.type = "search"; s.placeholder = "Search cards…"; s.value = EX.q;
  const sel = el("select", "kp-select", chips);
  el("option", "", sel, "All courses").value = "";
  const used = new Map(); for (const c of active) for (const k of c.courses) used.set(k, (used.get(k) || 0) + 1);
  const names = [...used.keys()].sort((a, b) => (currentCourses.has(b) - currentCourses.has(a)) || a.localeCompare(b));
  for (const k of names) { const o = el("option", "", sel, (currentCourses.has(k) ? "● " : "") + k); o.value = k; }
  sel.value = EX.course;
  for (const [k, label] of [["all", "All"], ["due", "Due"], ["weak", "Weak"], ["starred", "★"], ["new", "New"]]) {
    const b = el("div", "kp-btn kp-chip" + (EX.show === k ? " is-on" : ""), chips2, label);
    b.addEventListener("click", () => { EX.show = k; EX.n = 24; store.set("ex-show", k); [...chips2.querySelectorAll(".kp-chip")].forEach((x) => x.classList.toggle("is-on", x === b)); syncF(); list(); });
  }
  const box = el("div", "kp-ex-list", scroll);
  const more = el("div", "kp-btn kp-more", scroll, "Show more");
  more.addEventListener("click", () => { EX.n += 24; list(); });
  new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && more.style.display !== "none") more.click(); }, { root: scroll, rootMargin: "300px" }).observe(more);
  let tmr;
  s.addEventListener("input", () => { clearTimeout(tmr); tmr = setTimeout(() => { EX.q = s.value; EX.n = 24; store.set("ex-q", EX.q); list(); }, 150); });
  sel.addEventListener("change", () => { EX.course = sel.value; EX.n = 24; store.set("ex-course", EX.course); syncF(); list(); });
  syncF();
  function list() {
    const q = EX.q.trim().toLowerCase();
    let l = active.filter((c) => (!EX.course || c.courses.includes(EX.course)) &&
      (EX.show === "all" || (EX.show === "due" && isDue(c)) || (EX.show === "weak" && level(c) === 1) || (EX.show === "starred" && c.interest === "starred") || (EX.show === "new" && !c.count)) &&
      (!q || c.title.toLowerCase().includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q))));
    l.sort((a, b) => (q ? (b.title.toLowerCase().startsWith(q) - a.title.toLowerCase().startsWith(q)) : 0) || a.title.localeCompare(b.title));
    count.textContent = `${l.length} card${l.length === 1 ? "" : "s"} · build ${BUILD}${DISK_BUILD && DISK_BUILD !== BUILD ? ` · file on phone: ${DISK_BUILD} (restart Obsidian)` : ""}`;
    if (EX.n === 24) scroll.scrollTop = 0;
    box.innerHTML = "";
    for (const c of l.slice(0, EX.n)) {
      const r = cardEl(box, c, { oneLine: true, dot: true, cls: "kp-ex-card" });
      r.addEventListener("click", () => openNote(c.path));
    }
    more.style.display = l.length > EX.n ? "" : "none";
  }
  list();
}

draw();
place(false);
document.fonts?.ready?.then(() => place(false));
