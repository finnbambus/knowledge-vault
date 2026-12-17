// Linkle — fill in the chain of linked cards between today's start and end card, from clues (course, a core truth).
// Rendered by Dailies/Linkle.md: dv.view("_meta/dailies/linkle"). Shared helpers: _meta/dailies/core.js.
const app = dv.app || window.app;
const core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app });
const { el } = core;
const root = dv.container;
root.classList.add("kv-dash", "kv-dly", "kv-dly-linkle");
core.fixGame(root, { H: 740 }); // one screen: no scrolling, scaled to the pane
const G = "linkle";
const ST = core.dayState("linkle"); // today on open; an archive day you pick stays while you play
await core.load();
const P = core.pool();
const EARLIEST = core.addDays(core.today(), -60);

// ---------------------------------------------------------------- puzzle
function makePuzzle(day) {
  const r = core.rng("linkle-" + day);
  const used = core.recentAnswers(G, day, "cards");
  const cand = P.cards.filter((c) => P.main.has(c.title) && P.adj.get(c.title).size >= 2 && !used.has(c.title));
  for (let tries = 0; tries < 50; tries++) {
    const s = core.weightedPick(cand, r);
    const { dist, parent } = core.bfs(s.title);
    let ends = cand.filter((c) => dist.get(c.title) === 4); // always 3 missing cards: 5 cards, 4 links
    const otherCourse = ends.filter((c) => !c.courses.some((k) => s.courses.includes(k)));
    if (otherCourse.length) ends = otherCourse;
    if (!ends.length) continue;
    const e = core.weightedPick(ends, r);
    const path = core.pathTo(parent, s.title, e.title);
    return { start: s.title, end: e.title, len: path.length - 1, path, cards: [s.title, e.title] };
  }
  return null;
}
async function getRecord(day) {
  let rec = core.record(G, day);
  // a stored puzzle stays; an unplayed one from an older rule (not 5 links) is rebuilt
  if (rec && rec.puzzle && P.byTitle[rec.puzzle.start] && P.byTitle[rec.puzzle.end] && !(rec.state === "new" && rec.puzzle.len !== 4)) return rec;
  const puzzle = makePuzzle(day);
  if (!puzzle) return null;
  rec = { puzzle, guesses: [], hints: 0, revealed: [], state: "new", score: null };
  await core.putRecord(G, day, rec);
  return rec;
}

// ---------------------------------------------------------------- rules
// one right card per slot: the cards between start and end on the puzzle's path
const missing = (rec) => rec.puzzle.path.slice(1, -1);
const known = (rec) => new Set([...rec.guesses, ...rec.revealed]);
const distCache = {};
const distFrom = (t) => (distCache[t] = distCache[t] || core.bfs(t).dist);
// a guess: right (one of the missing cards), or how many links it is from the nearest missing card
function closeness(rec, title) {
  const targets = missing(rec);
  if (targets.includes(title)) return 0;
  let best = Infinity;
  for (const t of targets) { const d = distFrom(t).get(title); if (d != null && d < best) best = d; }
  return best;
}
const colourOf = (d) => (d === 0 ? "green" : d === 1 ? "yellow" : d === 2 ? "orange" : "red");
const maxMoves = (rec) => rec.puzzle.len + 4;
const moves = (rec) => rec.guesses.length + rec.hints;
const solved = (rec) => missing(rec).every((t) => known(rec).has(t));
function score(rec) {
  const extra = Math.max(0, moves(rec) - missing(rec).length);
  return Math.max(1, 10 - extra - rec.hints);
}
async function act(day, rec, change) {
  if (rec.state === "new") { rec.state = "playing"; rec.started = new Date().toISOString(); rec.archive = day < core.today(); }
  change(rec);
  if (solved(rec)) { rec.state = "won"; rec.score = score(rec); }
  else if (moves(rec) >= maxMoves(rec)) { rec.state = "lost"; rec.score = 0; }
  if (rec.state === "won" || rec.state === "lost") {
    rec.finished = new Date().toISOString();
    rec.minutes = Math.max(1, Math.round((Date.parse(rec.finished) - Date.parse(rec.started)) / 6e4));
  }
  await core.putRecord(G, day, rec);
  render(true);
}

// ---------------------------------------------------------------- view
// the chain as small cards on one line (title + courses); one clue panel shows the selected card
function isOpen(rec, i, over) { const n = rec.puzzle.path.length; return i === 0 || i === n - 1 || over || known(rec).has(rec.puzzle.path[i]); }
function defaultSel(rec, over) {
  const path = rec.puzzle.path;
  if (over) return 1;
  for (let i = 1; i < path.length - 1; i++) if (!known(rec).has(path[i])) return i;
  return 1;
}
function beads(parent, rec, over, sel, onSel) {
  const row = parent, made = [];
  const at = (e, col) => { e.style.gridRow = "1"; e.style.order = "1"; e.style.gridColumn = String(col); made.push(e); return e; };
  const path = rec.puzzle.path, n = path.length;
  path.forEach((title, i) => {
    if (i) at(el("span", "kv-dly-bead-line" + (isOpen(rec, i - 1, over) && isOpen(rec, i, over) ? " is-on" : ""), row), 2 * i);
    const isEnd = i === 0 || i === n - 1;
    const open = isOpen(rec, i, over);
    // a div, not a button: Obsidian's button styles keep text on one line
    const b = at(el("div", "kv-dly-bead" + (isEnd ? " is-end" : open ? " is-found" : "") + (rec.revealed.includes(title) ? " is-revealed" : "") + (i === sel ? " is-sel" : ""), row), 2 * i + 1);
    b.setAttribute("role", "button"); b.tabIndex = 0;
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSel(i); } });
    const c = P.byTitle[title];
    const f = core.cardFace(b, { title, card: c, open, titleKey: `linkle:${ST.day}:${i}:bead`,
      tag: i === 0 ? "Start" : i === n - 1 ? "End" : `Card ${i}`, tagCls: isEnd ? "is-end" : "" });
    // found before any wrong guess: the foil rim
    const clean = !isEnd && !!core.holoFlags("linkle", rec)[i - 1];
    core.gameCard(b, `linkle:${ST.day}:${i}`, { open, title, card: c, sealParent: f.corner, holo: clean });
    // not guessed: shown like a disabled card — a card shown by a hint right away, the rest once the day is over
    if (!isEnd && (rec.revealed.includes(title) || (over && !rec.guesses.includes(title)))) b.classList.add("is-missed");
    b.setAttribute("aria-label", open ? title : `Card ${i}: show its clue`);
    b.addEventListener("click", () => onSel(i));
  });
  return made;
}
function panel(parent, rec, i, over, truthPick) {
  const path = rec.puzzle.path, n = path.length, title = path[i], c = P.byTitle[title];
  const isEnd = i === 0 || i === n - 1;
  const open = isOpen(rec, i, over);
  const box = el("div", "kv-tile kv-dly-panel" + (isEnd ? " is-end" : open ? " is-found" : ""), parent);
  const top = el("div", "kv-dly-panel-top", box);
  const left = el("div", "", top);
  const tkey = `linkle:${ST.day}:${i}:panel`;
  if (open && c) core.link(left, title, c.path, "kv-dly-link-title"); // no typing: the card turning over is the reveal
  else core.reveal(el("div", "kv-dly-link-title is-q", left), tkey, { state: "hidden" });
  el("div", "kv-dly-link-course", left, c ? c.courses.slice(0, 2).join(" · ") || "no course" : ""); // third row, under the title
  el("div", "kv-dly-link-label kv-num-tag", left, i === 0 ? "Start" : i === n - 1 ? "End" : `Card ${i} of ${n - 2}`); // the number as a tag, where card tags sit
  const sec = (cls, label) => { const b = el("div", "kv-dly-link-box " + cls, box); el("div", "kv-dly-link-boxlabel", b, label); return el("div", "kv-dly-link-boxtext", b); };
  const truth = isEnd ? null : sec("is-truth", "Core truth");
  const one = sec("is-one", "In one line");
  if (!c) return box;
  core.cardText(c).then(({ one: o, truths }) => {
    if (truth) {
      // prefer a truth that stays readable once the card's name is blacked out
      const hidden = (t) => (core.mask(t, c).match(/▇+/g) || []).length / Math.max(1, t.split(/\s+/).length);
      const order = truths.map((t, k) => truths[(k + Math.floor(truthPick * truths.length)) % truths.length]);
      const tr = order.find((t) => hidden(t) <= 0.2) || order.sort((a, b) => hidden(a) - hidden(b))[0] || o;
      core.reveal(truth, `linkle:${ST.day}:${i}:truth`, { state: open ? "open" : "masked", text: tr, card: c });
    }
    const okey = `linkle:${ST.day}:${i}:one`;
    if (isEnd || open) core.reveal(one, okey, { state: "open", text: o, card: c });
    else if (rec.hints >= 1) core.reveal(one, okey, { state: "masked", text: o, card: c });
    else { core.reveal(one, okey, { state: "hidden", placeholder: "Locked — use the first hint to show it" }); one.parentElement.classList.add("is-locked"); }
  });
  return box;
}

let renderSeq = 0;
async function render(focus) {
  const seq = ++renderSeq;
  const day = ST.day;
  const rec = await getRecord(day);
  if (seq !== renderSeq) return;
  root.innerHTML = "";
  const head = el("div", "kv-head", root);
  const hl = el("div", "", head);
  el("div", "kv-greet", hl, "Linkle");
  core.dayPicker(el("div", "kv-head-actions", head), day, (d) => { core.pickDay(ST, d); render(); }, EARLIEST);
  if (!rec) { el("div", "kv-empty kv-tile kv-panel", root, "Couldn't build a puzzle for this day — your link web may be too small."); return; }
  const over = rec.state === "won" || rec.state === "lost";

  // one grid for the whole game: the chain's cards sit in odd columns, connectors in even ones;
  // input, guess dots, clue panel and guesses span the middle cards (all but start and end)
  const n = rec.puzzle.path.length;
  const game = el("div", "kv-dly-game", root);
  game.style.setProperty("--n", n);
  game.style.gridTemplateColumns = Array.from({ length: 2 * n - 1 }, (_, k) => (k % 2 ? "minmax(14px, 1fr)" : "minmax(0, 160px)")).join(" ");
  const mid = (e, row) => { e.style.gridRow = String(row); e.style.order = String(row); e.style.gridColumn = `3 / ${2 * n - 2}`; return e; };
  const left = maxMoves(rec) - moves(rec);

  // 1. the guess box (pill); greyed out once the game is over, showing the result
  {
    const box = mid(el("div", "kv-dly-pillrow", game), 2); // chain first, then input + tries/jokers, then the card on show
    const taken = new Set([rec.puzzle.start, rec.puzzle.end, ...known(rec)]);
    const result = rec.state === "won" ? `Solved · ${rec.score} / 10${rec.archive ? " · archive day" : ""}` : "Not solved — the chain shows the answer";
    const inp = core.cardInput(box, {
      placeholder: over ? result : "Name a missing card…",
      disabled: over,
      exclude: (c) => taken.has(c.title),
      onPick: (c) => {
        // the same card again: no guess used, just a note
        if (rec.guesses.includes(c.title)) { ST.repeat = { day, title: c.title }; render(true); return; }
        ST.repeat = null;
        // solving the card on show: keep it on show a moment so its text is seen un-redacting, then move on
        const cur = ST.sel && ST.sel.day === day ? ST.sel.i : null;
        if (cur != null && rec.puzzle.path[cur] === c.title) {
          ST.sel = { day, i: cur, auto: false };
          setTimeout(() => { if (ST.sel && ST.sel.day === day && ST.sel.i === cur && !ST.sel.moved) { ST.sel = null; render(); } }, 2200);
        } else ST.sel = null;
        act(day, rec, (x) => x.guesses.push(c.title));
      },
    });
    inp.closest(".kv-dly-input").classList.add("is-pill");
    if (over) inp.closest(".kv-dly-input").classList.add("is-done", "is-" + rec.state);
    if (focus && !over) setTimeout(() => inp.focus(), 0);
  }
  // 2. guess dots, and the two hints
  const dotRow = mid(el("div", "kv-dly-dotrow", game), 3);
  const dots = el("span", "kv-dly-dots", dotRow);
  dots.setAttribute("aria-label", over ? `${moves(rec)} of ${maxMoves(rec)} guesses used` : `${left} of ${maxMoves(rec)} guesses left`);
  for (let i = 0; i < maxMoves(rec); i++) el("span", "kv-dly-dot" + (i < moves(rec) ? " is-used" : ""), dots);
  {
    // the two jokers stay visible all game, marked once used
    const canHint = !over && left > 1;
    const h1 = el("button", "kv-dly-hintbtn" + (rec.hints >= 1 ? " is-used" : ""), dotRow, "One-liners");
    h1.disabled = rec.hints >= 1 || !canHint;
    h1.setAttribute("aria-label", "Hint: show the one-line summary of every missing card. Costs one guess.");
    h1.addEventListener("click", () => act(day, rec, (x) => { x.hints = 1; }));
    const h2 = el("button", "kv-dly-hintbtn" + (rec.hints >= 2 ? " is-used" : ""), dotRow, "Reveal a card");
    h2.disabled = rec.hints !== 1 || !canHint;
    h2.setAttribute("aria-label", "Hint: reveal one missing card. Costs one guess.");
    h2.addEventListener("click", () => act(day, rec, (x) => {
      x.hints = 2;
      const miss = missing(x).find((t) => !known(x).has(t));
      if (miss) x.revealed.push(miss);
    }));
  }

  // 3. the chain and 4. the clue panel of the selected card
  const picks = (() => { const r = core.rng("linkle-truth-" + day); return rec.puzzle.path.map(() => r()); })();
  ST.sel = ST.sel && ST.sel.day === day && ST.sel.i < n && !(ST.sel.auto && isOpen(rec, ST.sel.i, over)) ? ST.sel : { day, i: defaultSel(rec, over), auto: true };
  let drawn = [];
  const draw = () => {
    drawn.forEach((e) => e.remove());
    drawn = beads(game, rec, over, ST.sel.i, (i) => { ST.sel = { day, i, auto: false, moved: true }; draw(); });
    drawn.push(mid(panel(game, rec, ST.sel.i, over, picks[ST.sel.i]), 4));
  };
  draw();

  // 5. the last guess only, coloured by how far it is from a right card (none once the game is over)
  const list = el("div", "kv-dly-guesses", game); list.style.gridRow = "5"; list.style.order = "5"; list.style.gridColumn = `1 / ${2 * n}`; // the full width of the chain, start to end card
  const repeat = !over && ST.repeat && ST.repeat.day === day ? ST.repeat.title : null;
  if (repeat) el("span", "kv-dly-repeat", list, `${repeat} was already guessed — no guess used`);
  for (const t of over || repeat ? [] : rec.guesses.slice(-1)) {
    const d = closeness(rec, t);
    const c = P.byTitle[t];
    const ch = el("span", "kv-dly-chip is-" + colourOf(d), list);
    if (c) core.link(ch, t, c.path, "kv-dly-chip-link"); else ch.textContent = t;
    if (d > 0) el("span", "kv-dly-chip-n", ch, d === Infinity ? "–" : String(d));
  }
  // 6. result: today's score against the curve of earlier days
}
await render();
