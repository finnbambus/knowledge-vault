// Study panel — the cards of the session you are in. Rendered by Study.md: dv.view("_meta/dashboard/study")
// Source of the card list, in order of preference:
//   1. _meta/dashboard/study.json (written by the dashboard's start buttons: label, cmd, cards)
//   2. today's session notes (Sessions/*.md, status: running first): cards the tutor adds join the panel live
//   3. today's queue from _meta/dashboard/state.json
const app = dv.app || window.app;
const root = dv.container;
root.classList.add("kv-dash", "kv-study");
const obs = (() => { try { return require("obsidian"); } catch (e) { return null; } })();
const CLOSED = (window.__kvStudyClosed = window.__kvStudyClosed || new Set()); // cards open by default; this holds the ones folded away
const ST = (window.__kvStudy = window.__kvStudy || { hideDone: false });

const el = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e; };
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const TODAY = todayISO();
const iso = (v) => (!v ? null : v.toISODate ? v.toISODate() : String(v).slice(0, 10));
const linkName = (l) => (l && l.path ? l.path.split("/").pop().replace(/\.md$/, "") : String(l || "").replace(/^\[\[|\]\]$/g, "").split("|")[0]);
const GRADES = ["6", "5−", "5", "5+", "4−", "4", "4+", "3−", "3", "3+", "2−", "2", "2+", "1−", "1", "1+"];
const grade = (p) => (p == null || p === "" || isNaN(p) ? "" : GRADES[Math.max(0, Math.min(15, Math.round(+p)))]);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
function toast(msg) { const t = el("div", "kv-toast", document.body, msg); setTimeout(() => t.remove(), 2600); }
function openNote(path, evt) { app.workspace.openLinkText(path, dv.currentFilePath, evt && (evt.metaKey || evt.ctrlKey) ? "tab" : false); }
function link(parent, title, path, cls) {
  const a = el("a", cls + " internal-link", parent, title);
  a.setAttribute("href", path); a.dataset.href = path;
  a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openNote(path, e); });
  a.addEventListener("mouseover", (e) => app.workspace.trigger("hover-link", { event: e, source: "preview", hoverParent: root, targetEl: a, linktext: path, sourcePath: dv.currentFilePath }));
  return a;
}
async function md(target, text, path) {
  target.empty?.() ?? (target.innerHTML = "");
  if (obs?.MarkdownRenderer?.render) await obs.MarkdownRenderer.render(app, text, target, path, dv.component);
  else if (obs?.MarkdownRenderer?.renderMarkdown) await obs.MarkdownRenderer.renderMarkdown(text, target, path, dv.component);
  else target.textContent = text;
  // internal links inside rendered markdown: open in the main area, keep this panel
  target.querySelectorAll("a.internal-link").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openNote(a.dataset.href || a.getAttribute("href"), e); }));
}

// split a topic card into its parts
function parseCard(text) {
  const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const one = (body.match(/\*\*In one line:\*\*\s*(.*)/) || [, ""])[1].trim();
  const sections = [];
  const re = /^## (.+)$/gm; let m, last = null;
  while ((m = re.exec(body))) { if (last) last.text = body.slice(last.start, m.index).trim(); last = { name: m[1].trim(), start: m.index + m[0].length }; sections.push(last); }
  if (last) last.text = body.slice(last.start).trim();
  const truthsSec = sections.find((s) => /core truths/i.test(s.name));
  const truths = truthsSec ? truthsSec.text.split("\n").filter((l) => /^\s*([-*]|\d+\.)\s+/.test(l)).map((l) => l.replace(/^\s*([-*]|\d+\.)\s+/, "")) : [];
  const rest = sections.filter((s) => s !== truthsSec && s.text && !/^_Linked session files appear in backlinks\._$/.test(s.text));
  return { one, truths, rest };
}

async function readJSON(p) { try { return JSON.parse(await app.vault.adapter.read(p)); } catch (e) { return null; } }

async function gather() {
  const study = await readJSON("_meta/dashboard/study.json");
  const fresh = study && study.date === TODAY ? study : null;
  const todaySessions = dv.pages('"Sessions"').where((p) => p.type === "session" && iso(p.date) === TODAY).array()
    .sort((a, b) => (a.status === "running") - (b.status === "running") || String(a.started || "").localeCompare(String(b.started || "")));
  const live = todaySessions[todaySessions.length - 1] || null;
  let label, cmd, items = [];
  const add = (title, extra = {}) => { if (title && !items.some((x) => x.title === title)) items.push({ title, ...extra }); };
  if (fresh) {
    label = fresh.label; cmd = fresh.cmd;
    for (const c of fresh.cards || []) typeof c === "string" ? add(c) : add(c.title, c);
  }
  const startedMs = (s) => (!s ? 0 : s.toMillis ? s.toMillis() : Date.parse(String(s).replace(" ", "T")) || 0);
  if (live && (!fresh || startedMs(live.started) >= Date.parse(fresh.created) - 10 * 6e4)) {
    // the tutor's running session: its cards join (in the order they were added)
    for (const t of live.topics || []) add(linkName(t), { live: true });
    if (!fresh) label = `${live.file.name.replace(/^\d{4}-\d\d-\d\d /, "")} · ${live.kind || "session"}`;
  }
  if (!items.length) {
    const st = await readJSON("_meta/dashboard/state.json");
    if (st && st.date === TODAY && st.queue) {
      label = `Today's queue · ${st.queue.structure}${st.queue.hub ? ` around ${st.queue.hub}` : ""}`; cmd = "/review";
      for (const c of st.queue.cards || []) add(c.title, c);
    }
  }
  return { label, cmd, items, live };
}

async function render() {
  const { label, cmd, items, live } = await gather();
  const pages = items.map((it) => ({ it, p: dv.page("Topics/" + it.title + ".md") || dv.pages('"Topics"').where((p) => p.file.name === it.title).first() })).filter((x) => x.p);
  root.innerHTML = "";

  // header
  const head = el("div", "kv-head kv-study-head", root);
  const hl = el("div", "", head);
  el("div", "kv-greet", hl, label || "No session yet");
  const done = pages.filter((x) => iso(x.p.review_last) === TODAY);
  const scores = done.map((x) => +x.p.review_last_score).filter((n) => !isNaN(n));
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  el("div", "kv-sub", hl, [new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }),
    `${done.length}/${pages.length} studied`, avg != null ? `⌀ ${avg.toFixed(1)} / 15` : "",
    live ? (live.status === "running" ? "session running" : "session complete") : ""].filter(Boolean).join(" · "));
  const acts = el("div", "kv-head-actions", head);
  if (live) { const b = el("button", "", acts, "Session log"); b.addEventListener("click", (e) => openNote(live.file.path, e)); }
  if (cmd) {
    const b = el("button", "", acts, "Copy prompt");
    b.addEventListener("click", async () => { try { await navigator.clipboard.writeText(cmd); toast(`Copied ${cmd.split(" ")[0]} — paste it into Claude Code`); } catch (e) { toast("Couldn't copy"); } try { const p = app.plugins?.plugins?.["claude-sidebar"]; p?.activateView?.(); } catch (e) {} });
  }
  const hd = el("button", ST.hideDone ? "is-on" : "", el("div", "kv-seg", acts), "Hide studied");
  hd.addEventListener("click", () => { ST.hideDone = !ST.hideDone; render(); });

  if (!pages.length) {
    el("div", "kv-empty kv-tile kv-panel", root, "Press a start button on the Dashboard (or start a session in Claude Code) and its cards appear here.");
    return;
  }
  const bar = el("div", "kv-study-progress", root);
  el("div", "kv-study-progress-fill", bar).style.width = `${(100 * done.length) / pages.length}%`;

  const semLabel = (x) => { const m = String(x || "").match(/(\d{4})-(SS|WS)/); return !m ? "" : m[2] === "SS" ? `SS ${m[1]}` : `WS ${m[1]}-${String(+m[1] + 1).slice(2)}`; };
  const courseCache = {};
  const coursePage = (n) => (n in courseCache ? courseCache[n] : (courseCache[n] = dv.pages('"Degrees" or "Projects"').where((x) => x.file.name === n).first() || null));
  const degSem = (p) => {
    const cs = (p.courses || []).map(linkName).map(coursePage).filter(Boolean);
    const degs = [...new Set(cs.map((c) => (String(c.degree?.path || c.degree || "").includes("M.Sc") ? "M.Sc." : "B.Sc.")))];
    const lec = p.introduced_in ? dv.pages('"Degrees"').where((x) => x.file.name === linkName(p.introduced_in)).first() : null;
    const sems = cs.map((c) => String(c.semester || "")).filter(Boolean).sort();
    return { deg: degs.join(" · "), sem: semLabel(lec?.semester || sems[0] || "") };
  };
  // the session's cards as a row of small cards; the chosen one opens below in full
  const shown = pages.filter(({ p }) => !(ST.hideDone && iso(p.review_last) === TODAY));
  if (!shown.some((x) => x.it.title === ST.sel)) ST.sel = (shown.find((x) => iso(x.p.review_last) !== TODAY) || shown[0] || {}).it?.title;
  const row = el("div", "kv-card-row kv-study-row", root);
  shown.forEach(({ it, p }, i) => {
    const isDone = iso(p.review_last) === TODAY;
    const c = el("div", "kv-row-card" + (it.title === ST.sel ? " is-current" : "") + (isDone ? " is-done" : ""), row);
    const top = el("div", "kv-row-top", c);
    if (it.role) el("span", "kv-row-role", top, it.role);
    el("div", "kv-row-title", c, it.title);
    if (isDone && p.review_last_score != null) el("div", "kv-row-pts", c, String(p.review_last_score));
    const st = p.interest === "ignored" ? "ignored" : (p.frontier === true || p.frontier === "true") ? "frontier" : p.interest === "starred" ? "starred" : p.interest === "less" ? "less" : +p.review_count > 0 ? "reviewed" : "normal";
    window.knut?.decorate(c, it.title, st, top);
    c.addEventListener("click", () => { ST.sel = it.title; render(); });
  });
  if (!live) el("div", "kv-hint kv-study-wait", root, "Paste the command into Claude Code. When the session starts, its live canvas takes over this panel.");
  const list = el("div", "kv-study-list", root);
  for (const { it, p } of pages) {
    if (it.title !== ST.sel) continue; // only the chosen card is shown in full
    const isDone = iso(p.review_last) === TODAY;
    if (ST.hideDone && isDone) continue;
    const open = true;
    const t = el("div", "kv-tile kv-study-card" + (isDone ? " is-done" : "") + (open ? " is-open" : "") + (it.role === "hub" ? " is-hub" : ""), list);
    // top: degree over semester on the left, the seal on the right
    const top = el("div", "kv-card-top", t);
    const dm = degSem(p);
    const metaBox = el("div", "kv-tile-meta", top);
    el("span", "", metaBox, dm.deg); el("span", "", metaBox, dm.sem);
    const corner = el("div", "kv-card-corner", top);
    window.knut?.decorate(t, it.title, p.interest === "ignored" ? "ignored" : (p.frontier === true || p.frontier === "true") ? "frontier" : p.interest === "starred" ? "starred" : p.interest === "less" ? "less" : +p.review_count > 0 ? "reviewed" : "normal", corner);
    const titleRow = el("div", "kv-study-title-row", t);
    link(titleRow, it.title, p.file.path, "kv-card-title");
    if (it.links_from) el("span", "kv-study-from", titleRow, `↔ ${it.links_from}`);
    // tags above the one-liner: card number / role, status, then the review facts
    const tags = el("div", "kv-card-tags", t);
    if (it.role) el("span", "kv-badge kv-badge-role" + (it.role === "hub" ? " kv-badge-hub" : ""), tags, it.role);
    if (isDone) el("span", "kv-badge kv-badge-done", tags, `✓ ${p.review_last_score ?? ""} / 15`);
    else if (it.why) el("span", "kv-badge kv-badge-" + it.why, tags, it.why);
    else if (it.live) el("span", "kv-badge", tags, "added");
    if (p.interest === "less") el("span", "kv-badge", tags, "↓ less");
    const meta = []; // facts the tags don't already say
    if (!isDone && p.review_last_score != null && p.review_last_score !== "" && +p.review_count) meta.push(`last ${p.review_last_score}/15`);
    if (+p.review_count) meta.push(`${p.review_count}× reviewed`); else if (it.why !== "new") meta.push("never reviewed");
    if (iso(p.review_due)) meta.push(`${isDone ? "next" : "due"} ${fmtDate(iso(p.review_due))}`);
    el("span", "kv-meta", tags, meta.join(" · "));
    const tog = el("button", "kv-icon kv-study-toggle", titleRow, open ? "▾" : "▸");
    tog.setAttribute("aria-label", open ? "Collapse" : "Show everything");

    const f = app.vault.getAbstractFileByPath(p.file.path);
    const parts = parseCard(f ? await app.vault.cachedRead(f) : "");
    if (parts.one) await md(el("div", "kv-study-one", t), parts.one, p.file.path);
    if (parts.truths.length) {
      const ol = el("ol", "kv-study-truths", t);
      for (const tr of parts.truths) await md(el("li", "", ol), tr, p.file.path);
    }
    const courses = (p.courses || []).map(linkName);
    if (courses.length) {
      const cs = el("div", "kv-study-courses", t);
      courses.forEach((c, i) => { if (i) cs.appendChild(document.createTextNode(" · ")); const cp = coursePage(c); cp ? link(cs, c, cp.file.path, "kv-study-course") : el("span", "kv-study-course", cs, c); });
    }
    if (open) {
      const more = el("div", "kv-study-more", t);
      if (p.introduced_in) { const r = el("div", "kv-study-intro", more); el("span", "kv-meta", r, "Introduced in "); const n = linkName(p.introduced_in); link(r, n, n, "kv-link"); }
      for (const s of parts.rest) {
        el("div", "kv-study-sec", more, s.name);
        await md(el("div", "kv-study-sec-body", more), s.text, p.file.path);
      }
      const back = dv.pages('"Sessions"').where((x) => (x.topics || []).some((l) => linkName(l) === it.title)).sort((x) => String(x.date), "desc").limit(5).array();
      if (back.length) {
        el("div", "kv-study-sec", more, "Past sessions");
        const bl = el("div", "kv-tags", more);
        for (const s of back) link(bl, s.file.name, s.file.path, "kv-tag");
      }
    }
    const flip = () => { CLOSED.has(it.title) ? CLOSED.delete(it.title) : CLOSED.add(it.title); render(); };
    tog.addEventListener("click", (e) => { e.stopPropagation(); flip(); });
    top.addEventListener("click", flip);
  }
}

// re-render when the dashboard writes a new study.json (Dataview already refreshes on note changes)
clearInterval(window.__kvStudyTimer);
let lastM = 0;
const tick = async () => {
  if (!root.isConnected) { clearInterval(window.__kvStudyTimer); return; }
  const s = await app.vault.adapter.stat("_meta/dashboard/study.json").catch(() => null);
  if (s && lastM && s.mtime !== lastM) render();
  if (s) lastM = s.mtime;
};
window.__kvStudyTimer = setInterval(tick, 1500);
tick();
render();
