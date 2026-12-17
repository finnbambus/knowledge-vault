// Speedrun — get from today's start card to the target card by clicking through links (Wiki-speedrun style).
// Score by clicks against the shortest route; time is shown and kept. Going back costs a click.
// Rendered by Dailies/Speedrun.md: dv.view("_meta/dailies/speedrun"). Shared helpers: _meta/dailies/core.js.
const app = dv.app || window.app;
const core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app });
const { el } = core;
const root = dv.container;
root.classList.add("kv-dash", "kv-dly", "kv-dly-speedrun");
core.fixGame(root, { H: 1040, boost: 1.2 }); // one screen: no scrolling, scaled to the pane
const G = "speedrun";
const ST = core.dayState("speedrun"); // today on open; an archive day you pick stays while you play
await core.load();
const P = core.pool();
const EARLIEST = core.addDays(core.today(), -60);
// runs scored before golf scoring (10 − extra clicks) are converted once
{
  let changed = false;
  for (const r of Object.values(core.records(G))) if (r.state === "won" && !r.golf) { r.score = Math.max(0, r.clicks - r.puzzle.shortest); r.golf = true; changed = true; }
  if (changed) await core.save();
}

// ---------------------------------------------------------------- puzzle: start and target 4–6 links apart
function makePuzzle(day) {
  const r = core.rng("speedrun-" + day);
  const used = core.recentAnswers(G, day, "cards");
  const cand = P.cards.filter((c) => P.main.has(c.title) && P.adj.get(c.title).size >= 2 && !used.has(c.title));
  for (let tries = 0; tries < 50; tries++) {
    const s = core.weightedPick(cand, r);
    const { dist, parent } = core.bfs(s.title);
    let ends = cand.filter((c) => [4, 5, 6].includes(dist.get(c.title)));
    const other = ends.filter((c) => !c.courses.some((k) => s.courses.includes(k)));
    if (other.length) ends = other;
    if (!ends.length) continue;
    const e = core.weightedPick(ends, r);
    const path = core.pathTo(parent, s.title, e.title);
    return { start: s.title, target: e.title, shortest: path.length - 1, path, cards: [s.title, e.title] };
  }
  return null;
}
async function getRecord(day) {
  let rec = core.record(G, day);
  if (rec && rec.puzzle && P.byTitle[rec.puzzle.start] && P.byTitle[rec.puzzle.target]) return rec;
  const puzzle = makePuzzle(day);
  if (!puzzle) return null;
  rec = { puzzle, trail: [puzzle.start], clicks: 0, state: "new", score: null };
  await core.putRecord(G, day, rec);
  return rec;
}
const here = (rec) => rec.trail[rec.trail.length - 1];
// golf: the score is the clicks over the shortest route (0 = par, lower is better)
const scoreOf = (rec) => Math.max(0, rec.clicks - rec.puzzle.shortest);
const golf = (x) => (x === 0 ? "par" : `+${x}`);
const elapsed = (rec) => Math.max(0, ((rec.finished ? Date.parse(rec.finished) : Date.now()) - Date.parse(rec.started)) / 1000);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
async function act(day, rec, change) {
  change(rec);
  if (rec.state === "playing" && here(rec) === rec.puzzle.target) { rec.state = "won"; rec.score = scoreOf(rec); rec.golf = true; }
  if (rec.state === "won" || rec.state === "lost") {
    rec.finished = new Date().toISOString();
    rec.seconds = Math.round(elapsed(rec));
    rec.minutes = Math.max(1, Math.round(rec.seconds / 60));
  }
  await core.putRecord(G, day, rec);
  render();
}

// ---------------------------------------------------------------- view
function miniCard(parent, title, kind) {
  const c = P.byTitle[title];
  const t = el("div", "kv-run-end kv-dly-bead is-" + kind, parent);
  const f = core.cardFace(t, { title, card: c, open: true, tag: kind === "start" ? "▶ Start" : "⚑ Target", tagCls: "is-" + kind });
  if (c) { f.title.textContent = ""; core.link(f.title, title, c.path, "kv-gc-link"); core.cardText(c).then((x) => { if (x.one) t.title = x.one; }); }
  core.gameCard(t, `speedrun:${kind}:${title}`, { open: true, title, card: c, sealParent: f.corner });
  return t;
}
function trailEl(parent, titles, cls = "") {
  const row = el("div", "kv-run-trail " + cls, parent);
  titles.forEach((t, i) => { if (i) el("span", "kv-dly-arrow", row, "→"); el("span", "kv-dly-chip is-path", row, t); });
  return row;
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  clearInterval(window.__kvRunTimer);
  const day = ST.day;
  const rec = await getRecord(day);
  if (seq !== renderSeq) return;
  root.innerHTML = "";
  const head = el("div", "kv-head", root);
  el("div", "kv-greet", el("div", "", head), "Speedrun");
  core.dayPicker(el("div", "kv-head-actions", head), day, (d) => { core.pickDay(ST, d); render(); }, EARLIEST);
  if (!rec) { el("div", "kv-empty kv-tile kv-panel", root, "Your link web is too small for a speedrun yet."); return; }
  const over = rec.state === "won" || rec.state === "lost";
  const col = el("div", "kv-run", root);

  // start → target, and the run's numbers
  const ends = el("div", "kv-run-ends", col);
  miniCard(ends, rec.puzzle.start, "start");
  const conn = el("div", "kv-run-conn", ends);
  el("span", "kv-run-conn-line", conn);
  el("span", "kv-run-conn-label", conn, `${rec.puzzle.shortest} links`);
  miniCard(ends, rec.puzzle.target, "target");
  const bar = el("div", "kv-run-bar", over ? document.createElement("div") : col); // the result below says it once the run is over
  const clicksEl = el("span", "kv-run-stat", bar);
  clicksEl.textContent = `${rec.clicks} click${rec.clicks === 1 ? "" : "s"} · par ${rec.puzzle.shortest}`;
  const timeEl = el("span", "kv-run-stat kv-run-time", bar, rec.started ? clock(elapsed(rec)) : "0:00");

  // not started yet: a start button (the clock starts with it)
  if (rec.state === "new") {
    const go = el("button", "kv-primary kv-run-go", col, "Start the run");
    go.addEventListener("click", () => act(day, rec, (x) => { x.state = "playing"; x.started = new Date().toISOString(); x.archive = day < core.today(); }));
    return;
  }
  if (!over) window.__kvRunTimer = setInterval(() => { if (!root.isConnected) clearInterval(window.__kvRunTimer); else timeEl.textContent = clock(elapsed(rec)); }, 1000);

  if (over) {
    // the result: the score, three numbers, then your route against a shortest one
    const res = el("div", "kv-run-sum is-" + rec.state, col);
    el("div", "kv-run-sum-v", res, rec.state === "won" ? golf(rec.score) : "–");
    el("div", "kv-run-sum-l", res, rec.state === "won" ? (rec.score === 0 ? "a shortest route" : "clicks over par") : "run abandoned");
    const nums = el("div", "kv-run-sum-nums", res);
    const num = (v, l) => { const b = el("div", "kv-run-sum-num", nums); el("div", "kv-run-sum-num-v", b, v); el("div", "kv-run-sum-num-l", b, l); };
    num(String(rec.clicks), "clicks"); num(String(rec.puzzle.shortest), "par"); num(clock(rec.seconds || 0), "time");
    const route = (label, titles, cls) => { const sec = el("div", "kv-run-route " + cls, col); el("div", "kv-run-route-l", sec, label); trailEl(sec, titles); };
    route(`Your route · ${rec.trail.length - 1} step${rec.trail.length === 2 ? "" : "s"}`, rec.trail, "is-yours");
    route(`A shortest route · ${rec.puzzle.shortest} links`, rec.puzzle.path, "is-best");
    return;
  }

  // the route so far
  trailEl(col, rec.trail);

  // the card you're on: its text, and its links as the way forward
  const cur = here(rec), c = P.byTitle[cur];
  const pn = core.panel(col, { title: cur, card: c, open: true, cls: "kv-run-card",
    tags: [{ text: rec.trail.length === 1 ? "You are here · start" : `You are here · step ${rec.trail.length - 1}` }] });
  const card = pn.box;
  const oneT = pn.sec("one", "In one line");
  const trT = pn.sec("truth", "Core truths"); const trL = el("ul", "kv-run-truths", trT);
  if (c) core.cardText(c).then((x) => { oneT.textContent = x.one; for (const t of x.truths) el("li", "", trL, t); });
  const lk = pn.sec("links", "Links — click one to move there");
  const links = el("div", "kv-run-links", lk);
  const visited = new Set(rec.trail);
  for (const t of [...P.adj.get(cur)].sort((a, b) => a.localeCompare(b))) {
    const b = el("button", "kv-run-link" + (visited.has(t) ? " is-visited" : ""), links, t);
    b.addEventListener("click", () => act(day, rec, (x) => { x.trail.push(t); x.clicks++; }));
  }
  const ctl = el("div", "kv-dly-dotrow", col);
  const back = el("button", "kv-dly-hintbtn", ctl, "← Back (1 click)");
  back.disabled = rec.trail.length < 2;
  back.addEventListener("click", () => act(day, rec, (x) => { x.trail.pop(); x.clicks++; }));
  const gu = el("button", "kv-dly-hintbtn", ctl, "Give up");
  gu.addEventListener("click", () => act(day, rec, (x) => { x.state = "lost"; x.score = null; }));
}
await render();
