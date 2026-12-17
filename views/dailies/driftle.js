// Driftle — find today's secret card. Every guess gets a closeness (0–100) and a rank among all cards,
// measured through the link web, and lands on a map with the secret card at the centre (Pimantle-style).
// Rendered by Dailies/Driftle.md: dv.view("_meta/dailies/driftle"). Shared helpers: _meta/dailies/core.js.
const app = dv.app || window.app;
const core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app });
const { el } = core;
const root = dv.container;
root.classList.add("kv-dash", "kv-dly", "kv-dly-driftle");
core.fixGame(root, { fill: true }); // one screen: no scrolling, scaled to the pane
const G = "driftle";
const ST = core.dayState("driftle"); // today on open; an archive day you pick stays while you play
await core.load();
const P = core.pool();
const EARLIEST = core.addDays(core.today(), -60);
const MAIN = P.cards.filter((c) => P.main.has(c.title)).map((c) => c.title);
const IDX = new Map(MAIN.map((t, i) => [t, i]));
const NBR = MAIN.map((t) => [...P.adj.get(t)].filter((x) => IDX.has(x)).map((x) => IDX.get(x)));
const DEG = NBR.map((n) => n.length);

// ---------------------------------------------------------------- closeness: random walks from the secret card
// personalised PageRank (restart 0.25) — cards tied to the secret one through many short paths score high;
// divided by √degree so big hub cards don't crowd the top
function closenessFrom(target) {
  const n = MAIN.length, t = IDX.get(target), a = 0.25;
  let p = new Float64Array(n); p[t] = 1;
  for (let it = 0; it < 60; it++) {
    const q = new Float64Array(n); q[t] = a;
    for (let i = 0; i < n; i++) { if (!p[i] || !DEG[i]) continue; const share = ((1 - a) * p[i]) / DEG[i]; for (const j of NBR[i]) q[j] += share; }
    p = q;
  }
  const s = MAIN.map((title, i) => ({ title, v: i === t ? Infinity : p[i] / Math.sqrt(DEG[i] + 1) }));
  s.sort((x, y) => y.v - x.v);
  const rank = new Map(s.map((x, i) => [x.title, i + 1]));
  return { rank, order: s.map((x) => x.title), n };
}
const closeness = (rank, n) => Math.max(0, Math.round(100 * (1 - Math.log(rank) / Math.log(n))));

// ---------------------------------------------------------------- map directions
// positions from link distances (pivot MDS: 50 pivot cards, their BFS distances, the two main axes);
// around the secret card the directions are then spread evenly (each card's angle → its percentile),
// so unrelated guesses land in different places while linked cards still point the same way
function layout() {
  if (window.__kvDriftLayout && window.__kvDriftLayout.n === MAIN.length) return window.__kvDriftLayout;
  const n = MAIN.length, k = Math.min(50, n);
  const bfs = (s) => { const d = new Int32Array(n).fill(-1); d[s] = 0; const q = [s]; for (let i = 0; i < q.length; i++) for (const y of NBR[q[i]]) if (d[y] < 0) { d[y] = d[q[i]] + 1; q.push(y); } return d; };
  const D = [bfs(0)], minD = Array.from(D[0]);
  while (D.length < k) { let b = 0; for (let i = 0; i < n; i++) if (minD[i] > minD[b]) b = i; const d = bfs(b); D.push(d); for (let i = 0; i < n; i++) minD[i] = Math.min(minD[i], d[i]); }
  const C = Array.from({ length: n }, (_, i) => D.map((d) => (d[i] < 0 ? 400 : d[i] * d[i])));
  const colM = Array(k).fill(0), rowM = Array(n).fill(0); let all = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { colM[j] += C[i][j] / n; rowM[i] += C[i][j] / k; all += C[i][j] / (n * k); }
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) C[i][j] = -0.5 * (C[i][j] - colM[j] - rowM[i] + all);
  const CtC = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => { let t = 0; for (let i = 0; i < n; i++) t += C[i][a] * C[i][b]; return t; }));
  const r = core.rng("driftle-layout"), vs = [];
  for (let e = 0; e < 2; e++) {
    let v = Array.from({ length: k }, () => r() - 0.5);
    for (let it = 0; it < 200; it++) {
      let w = CtC.map((row) => row.reduce((t, x, j) => t + x * v[j], 0));
      for (const u of vs) { const d = w.reduce((t, x, j) => t + x * u[j], 0); w = w.map((x, j) => x - d * u[j]); }
      const nn = Math.hypot(...w) || 1; v = w.map((x) => x / nn);
    }
    vs.push(v);
  }
  const pos = new Map(MAIN.map((t, i) => [t, vs.map((v) => C[i].reduce((a, x, j) => a + x * v[j], 0))]));
  return (window.__kvDriftLayout = { n, pos });
}
const angleCache = {};
function anglesFrom(target) {
  if (angleCache[target]) return angleCache[target];
  const L = layout(), t0 = L.pos.get(target);
  const raw = MAIN.map((t) => { const p = L.pos.get(t); return [t, Math.atan2(p[1] - t0[1], p[0] - t0[0])]; }).sort((a, b) => a[1] - b[1]);
  const ang = new Map(raw.map(([t], i) => [t, -Math.PI + (2 * Math.PI * i) / raw.length]));
  return (angleCache[target] = ang);
}

// ---------------------------------------------------------------- puzzle + record
function makePuzzle(day) {
  const r = core.rng("driftle-" + day);
  const used = core.recentAnswers(G, day, "answer");
  const cand = P.cards.filter((c) => IDX.has(c.title) && DEG[IDX.get(c.title)] >= 3 && !used.has(c.title));
  return cand.length ? { answer: core.weightedPick(cand, r).title } : null;
}
async function getRecord(day) {
  let rec = core.record(G, day);
  if (rec && rec.puzzle && IDX.has(rec.puzzle.answer)) return rec;
  const puzzle = makePuzzle(day);
  if (!puzzle) return null;
  rec = { puzzle, guesses: [], hints: [], state: "new", score: null };
  await core.putRecord(G, day, rec);
  return rec;
}
// the score counts guesses; a hint counts as five guesses (as many hints as you like)
const HINT_COST = 5;
const countOf = (rec) => rec.guesses.length + HINT_COST * rec.hints.length;
const scoreOf = (rec) => Math.max(1, 100 - 2 * (countOf(rec) - 1));
async function act(day, rec, change) {
  if (rec.state === "new") { rec.state = "playing"; rec.started = new Date().toISOString(); rec.archive = day < core.today(); }
  change(rec);
  if (rec.guesses.includes(rec.puzzle.answer)) { rec.state = "won"; rec.score = scoreOf(rec); }
  if (rec.state === "won" || rec.state === "lost") {
    rec.finished = new Date().toISOString();
    rec.minutes = Math.max(1, Math.round((Date.parse(rec.finished) - Date.parse(rec.started)) / 6e4));
  }
  await core.putRecord(G, day, rec);
  render(true);
}

// ---------------------------------------------------------------- view
const band = (c) => (c >= 85 ? "hot" : c >= 65 ? "warm" : c >= 40 ? "mild" : "cold");
// the map: world coordinates (radius = 100 − closeness, angle = direction); zoom and pan change only the view
function drawMap(parent, rec, C, over, latest, overlay) {
  // the canvas takes the box's own shape (it fills the view down to the bottom); the rings fit the part above the overlay
  let W = 1000, H = 410, R = 195, cx = W / 2, cy = H / 2;
  const V = (ST.view = ST.view && ST.view.day === ST.day ? ST.view : { day: ST.day, k: 1, x: 0, y: 0 });
  const wrap = el("div", "kv-drift-mapbox", parent);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "kv-drift-map");
  wrap.appendChild(svg);
  const layout = () => {
    const bw = wrap.clientWidth || 1000, bh = wrap.clientHeight || 410;
    H = Math.max(200, Math.round((W * bh) / bw));
    const cover = overlay && overlay.offsetHeight ? ((overlay.offsetHeight + 12) * W) / bw : 0; // the part hidden by the overlay
    // the map lies behind the whole game: the rings fit between the controls on top and the overlay at the bottom
    const ctl = parent.closest(".kv-drift")?.querySelector(".kv-dly-dotrow");
    const topPx = ctl ? Math.max(0, ctl.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top + 10) : 0;
    const top = (topPx * W) / bw;
    tools.style.top = Math.round(topPx) + "px";
    const vis = Math.max(160, H - cover - top);
    R = Math.max(80, Math.min(W * 0.46, vis * 0.46));
    cx = W / 2; cy = top + vis / 2;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  };
  // sonar: a fine halftone field on a canvas behind the map; dots grow towards the secret card, and every 10 s a slow
  // pulse wave runs out from the centre (still frame when motion is off)
  const cv = el("canvas", "kv-drift-sonar", wrap); wrap.insertBefore(cv, svg);
  const sonar = { ox: 0, oy: 0, reach: 1, t0: performance.now(), raf: 0 };
  sonar.paint = (now = performance.now()) => {
    const bw = wrap.clientWidth, bh = wrap.clientHeight; if (!bw || !bh) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(bw * dpr) || cv.height !== Math.round(bh * dpr)) { cv.width = Math.round(bw * dpr); cv.height = Math.round(bh * dpr); }
    const ctx = cv.getContext("2d"), k = bw / W; // svg units → css px (the svg fills the box width)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, bw, bh);
    ctx.fillStyle = getComputedStyle(wrap).getPropertyValue("--kv-accent").trim() || "#7d84ff";
    const ox = sonar.ox * k, oy = sonar.oy * k, reach = sonar.reach * k, cell = 6;
    const phase = ((now - sonar.t0) / 10000) % 1, front = phase * reach * 1.3, band = reach * 0.12, fade = 1 - phase;
    for (let y = (oy % cell) - cell; y < bh + cell; y += cell) for (let x = (ox % cell) - cell; x < bw + cell; x += cell) {
      const dist = Math.hypot(x - ox, y - oy), d = dist / reach;
      if (d > 1.3) continue;
      let r = cell * 0.34 * Math.max(0.1, Math.min(1, 1.05 - d));
      const w = Math.abs(dist - front) < band ? Math.cos(((dist - front) / band) * Math.PI / 2) : 0; // the pulse
      r *= 1 + 0.9 * w * fade;
      ctx.globalAlpha = 0.16 + 0.22 * w * fade;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
  const moving = () => !document.body.classList.contains("knut-motion-still") && !document.body.classList.contains("knut-motion-calm") && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  let lastPaint = 0;
  const loop = (now) => {
    if (!cv.isConnected) return;
    if (now - lastPaint > 1000 / 24) { lastPaint = now; sonar.paint(now); }
    sonar.raf = requestAnimationFrame(loop);
  };
  if (moving()) sonar.raf = requestAnimationFrame(loop);
  const tools = el("div", "kv-drift-tools", wrap);
  const zb = (label, aria, fn) => { const b = el("button", "kv-drift-tool", tools, label); b.setAttribute("aria-label", aria); b.addEventListener("click", fn); };
  const ang = anglesFrom(rec.puzzle.answer);
  const pts = [...rec.guesses.map((t) => ({ t, hint: false })), ...rec.hints.map((t) => ({ t, hint: true }))]
    .filter((p) => p.t !== rec.puzzle.answer)
    .map((p) => { const rank = C.rank.get(p.t) || C.n, c = closeness(rank, C.n), a = ang.get(p.t) || 0, d = 1 - c / 100 + 0.03; return { ...p, rank, c, wx: d * Math.cos(a), wy: d * Math.sin(a) }; });
  const draw = () => {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const mk = (tag, attrs, text, parentEl = svg) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k2, v] of Object.entries(attrs)) e.setAttribute(k2, v); if (text != null) e.textContent = text; parentEl.appendChild(e); return e; };
    const sx = (wx) => cx + (wx - V.x) * R * V.k, sy = (wy) => cy + (wy - V.y) * R * V.k;
    sonar.ox = sx(0); sonar.oy = sy(0); sonar.reach = R * V.k * 1.15; sonar.paint();
    for (const [f, lab] of [[1, "0"], [0.75, "25"], [0.5, "50"], [0.25, "75"], [0.1, "90"]]) {
      mk("circle", { cx: sx(0), cy: sy(0), r: f * R * V.k, class: "kv-drift-ring" + (f === 0.1 ? " is-inner" : "") });
      mk("text", { x: sx(0) + 3, y: sy(0) - f * R * V.k + 11, class: "kv-drift-ringl" }, lab);
    }
    const nLabels = V.k >= 2.5 ? 999 : V.k >= 1.5 ? 12 : 6;
    const labelled = new Set([...pts].sort((a, b) => a.rank - b.rank).slice(0, nLabels).map((p) => p.t));
    for (const p of pts) {
      const x = sx(p.wx), y = sy(p.wy);
      if (x < -40 || x > W + 40 || y < -40 || y > H + 40) continue;
      const g = mk("g", { class: "kv-drift-pt is-" + band(p.c) + (p.t === latest ? " is-latest" : "") + (p.hint ? " is-hint" : "") });
      mk("circle", { cx: x, cy: y, r: p.t === latest ? 6.5 : 4.5 }, null, g);
      mk("title", {}, `${p.t} · closeness ${p.c} · #${p.rank}`, g);
      if (labelled.has(p.t) || p.t === latest) mk("text", { x: x + (x > cx ? 8 : -8), y: y + 4, "text-anchor": x > cx ? "start" : "end", class: "kv-drift-ptl" }, p.t.length > 28 ? p.t.slice(0, 27) + "…" : p.t, g);
    }
    mk("circle", { cx: sx(0), cy: sy(0), r: over ? 9 : 7, class: "kv-drift-centre" + (rec.state === "won" ? " is-won" : "") });
    core.reveal(mk("text", { x: sx(0), y: sy(0) + 24, "text-anchor": "middle", class: "kv-drift-centrel" }), `driftle:${ST.day}:centre`, { state: over ? "open" : "hidden", text: rec.puzzle.answer });
  };
  const zoomAt = (f, px = cx, py = cy) => {
    const k2 = Math.max(1, Math.min(12, V.k * f));
    const wx = V.x + (px - cx) / (R * V.k), wy = V.y + (py - cy) / (R * V.k);
    V.x = wx - (px - cx) / (R * k2); V.y = wy - (py - cy) / (R * k2); V.k = k2;
    if (V.k === 1) { V.x = 0; V.y = 0; }
    draw();
  };
  const toSvg = (e) => { const b = svg.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * W, ((e.clientY - b.top) / b.height) * H]; };
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const [px, py] = toSvg(e); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, px, py); }, { passive: false });
  let drag = null;
  svg.addEventListener("pointerdown", (e) => { drag = { p: toSvg(e), x: V.x, y: V.y }; svg.setPointerCapture(e.pointerId); svg.classList.add("is-dragging"); });
  svg.addEventListener("pointermove", (e) => { if (!drag) return; const [px, py] = toSvg(e); V.x = drag.x - (px - drag.p[0]) / (R * V.k); V.y = drag.y - (py - drag.p[1]) / (R * V.k); draw(); });
  const end = () => { drag = null; svg.classList.remove("is-dragging"); };
  svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
  svg.addEventListener("dblclick", (e) => { const [px, py] = toSvg(e); zoomAt(2, px, py); });
  zb("+", "Zoom in", () => zoomAt(1.5));
  zb("−", "Zoom out", () => zoomAt(1 / 1.5));
  zb("⟲", "Reset the view", () => { V.k = 1; V.x = 0; V.y = 0; draw(); });
  layout(); draw();
  if (window.ResizeObserver) {
    let last = "";
    const ro = new ResizeObserver(() => {
      if (!wrap.isConnected) { ro.disconnect(); return; }
      const key = `${wrap.clientWidth}x${wrap.clientHeight}x${overlay ? overlay.offsetHeight : 0}`;
      if (key !== last) { last = key; layout(); draw(); }
    });
    ro.observe(wrap); if (overlay) ro.observe(overlay);
  }
}

// the map reaches the bottom of the view; the note itself doesn't scroll while Driftle is open
function fillView(mapwrap) {
  const scroller = mapwrap.closest(".markdown-preview-view") || mapwrap.closest(".view-content");
  const game = mapwrap.closest(".kv-dly");
  if (!scroller || !game) return;
  scroller.scrollTop = 0;
  // the map is the background of the whole game: it covers the pane, edge to edge, under the header and controls
  const size = () => {
    if (!mapwrap.isConnected) { window.removeEventListener("resize", size); return false; }
    const gb = game.getBoundingClientRect(), sb = scroller.getBoundingClientRect();
    game.style.position = "relative"; game.style.height = Math.max(320, sb.bottom - gb.top - 2) + "px";
    Object.assign(mapwrap.style, { position: "absolute", top: -(gb.top - sb.top) + "px", bottom: "0", left: "0", right: "0", height: "auto", margin: "0" });
    return true;
  };
  size(); requestAnimationFrame(size); window.addEventListener("resize", size);
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!size()) ro.disconnect(); }); ro.observe(scroller); }
}

let renderSeq = 0;
async function render(focus) {
  const seq = ++renderSeq;
  const day = ST.day;
  const rec = await getRecord(day);
  if (seq !== renderSeq) return;
  root.innerHTML = "";
  const head = el("div", "kv-head", root);
  el("div", "kv-greet", el("div", "", head), "Driftle");
  core.dayPicker(el("div", "kv-head-actions", head), day, (d) => { core.pickDay(ST, d); ST.view = null; render(); }, EARLIEST);
  if (!rec) { el("div", "kv-empty kv-tile kv-panel", root, "Your link web is too small for Driftle yet."); return; }
  const C = closenessFrom(rec.puzzle.answer);
  const over = rec.state === "won" || rec.state === "lost";
  const col = el("div", "kv-drift", root);

  // guess box (greyed out with the result once over), hint and give up
  const box = el("div", "kv-dly-pillrow", col);
  const taken = new Set([...rec.guesses, ...rec.hints]);
  const result = rec.state === "won" ? `Found in ${countOf(rec)} guess${countOf(rec) === 1 ? "" : "es"} · ${rec.score} / 100` : "Given up";
  const inp = core.cardInput(box, {
    placeholder: over ? result : "Guess a card…", disabled: over,
    exclude: (c) => taken.has(c.title),
    onPick: (c) => act(day, rec, (x) => { x.guesses.push(c.title); }),
  });
  inp.closest(".kv-dly-input").classList.add("is-pill");
  if (over) inp.closest(".kv-dly-input").classList.add("is-done", "is-" + (rec.state === "won" ? "won" : "lost"));
  if (focus && !over) setTimeout(() => inp.focus(), 0);
  const ranks = [...rec.guesses, ...rec.hints].map((t) => C.rank.get(t) || C.n);
  const best = ranks.length ? Math.min(...ranks) : null;
  const ctl = el("div", "kv-dly-dotrow", col);
  el("span", "kv-drift-count", ctl, `${countOf(rec)} guess${countOf(rec) === 1 ? "" : "es"}${rec.hints.length ? ` (${rec.hints.length} hint${rec.hints.length === 1 ? "" : "s"})` : ""}${best && !over ? ` · best #${best}` : ""}`);
  const hb = el("button", "kv-dly-hintbtn", ctl, `Hint${rec.hints.length ? ` · ${rec.hints.length}` : ""}`);
  hb.disabled = over;
  hb.setAttribute("aria-label", `Reveal a card ranked about halfway between your own best guess (not a hint) and the secret card (counts as ${HINT_COST} guesses)`); hb.title = hb.getAttribute("aria-label");
  hb.addEventListener("click", () => act(day, rec, (x) => {
    // halfway between your own best guess and the secret card (earlier hints never move the target)
    const gr = x.guesses.map((t) => C.rank.get(t) || C.n), bestGuess = gr.length ? Math.min(...gr) : C.n;
    const target = Math.max(2, Math.ceil(bestGuess / 2));
    const pick = C.order.slice(target - 1).find((t) => !x.guesses.includes(t) && !x.hints.includes(t)) || C.order.slice(1).find((t) => !x.guesses.includes(t) && !x.hints.includes(t));
    if (pick) x.hints.push(pick);
  }));
  const gu = el("button", "kv-dly-hintbtn", ctl, "Give up");
  gu.disabled = over;
  gu.addEventListener("click", () => act(day, rec, (x) => { x.state = "lost"; x.score = 0; }));
  col.insertBefore(ctl, box); // count, hint and give up above the guess field, so its suggestions drop down over the map

  // the map
  const latest = rec.guesses[rec.guesses.length - 1];
  // the map fills the rest of the view; the answer and the guess list float over its bottom edge
  const mapwrap = el("div", "kv-drift-mapwrap", col);
  const overlay = el("div", "kv-drift-overlay");

  // the answer once over
  if (over) {
    // the secret card, in the shared panel: what it says, and its nearest cards
    const c = P.byTitle[rec.puzzle.answer], won = rec.state === "won";
    const pn = core.panel(overlay, { title: rec.puzzle.answer, card: c, open: true, titleKey: `driftle:${day}:answer`, cls: "kv-drift-answer " + (won ? "is-won is-found" : "is-lost is-wrong"),
      tags: [{ text: "Secret card" }, { text: won ? `found in ${countOf(rec)} · ${rec.score} / 100` : "given up", cls: "kv-gc-status " + (won ? "is-right" : "is-wrong") }] });
    const oneT = pn.sec("one", "In one line"); if (c) core.cardText(c).then((t) => (oneT.textContent = t.one));
    const near = pn.sec("truth", "Closest cards");
    const nl = el("div", "kv-cat-links is-stack", near);
    for (const t of C.order.slice(1, 6)) el("span", "kv-cat-link", nl, t);
  }

  // all guesses, closest first
  const list = el("div", "kv-drift-list", overlay);
  const rows = [...rec.guesses.map((t) => ({ t, hint: false })), ...rec.hints.map((t) => ({ t, hint: true }))]
    .map((x) => ({ ...x, rank: C.rank.get(x.t) || C.n })).sort((a, b) => a.rank - b.rank);
  for (const r of rows) {
    const c = closeness(r.rank, C.n);
    const row = el("div", "kv-drift-row is-" + band(c) + (r.t === latest ? " is-latest" : "") + (r.t === rec.puzzle.answer ? " is-answer" : ""), list);
    el("span", "kv-drift-rank", row, r.t === rec.puzzle.answer ? "★" : `#${r.rank}`);
    const name = el("span", "kv-drift-name", row);
    const card = P.byTitle[r.t];
    if (card && over) core.link(name, r.t, card.path, "kv-dly-chip-link"); else name.textContent = r.t;
    if (r.hint) el("span", "kv-drift-tag", row, "hint"); // hint cards: no bar, just the tag
    else { const bar = el("span", "kv-drift-bar", row); el("span", "kv-drift-bar-fill", bar).style.width = c + "%"; }
    el("span", "kv-drift-c", row, String(c));
  }
  if (!overlay.childElementCount || (!over && !rows.length)) overlay.classList.add("is-empty");
  drawMap(mapwrap, rec, C, over, latest, overlay.classList.contains("is-empty") ? null : overlay);
  mapwrap.appendChild(overlay);
  fillView(mapwrap);
}
await render();
