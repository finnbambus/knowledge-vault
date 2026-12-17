// Catfishing — five mystery cards a day; for each you see only the cards it links to, and get one guess.
// Rendered by Dailies/Catfishing.md: dv.view("_meta/dailies/catfishing"). Shared helpers: _meta/dailies/core.js.
const app = dv.app || window.app;
const core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app });
const { el } = core;
const root = dv.container;
root.classList.add("kv-dash", "kv-dly", "kv-dly-catfishing");
core.fixGame(root, { H: 760 }); // one screen: no scrolling, scaled to the pane
const G = "catfishing";
const ST = core.dayState("catfishing"); // today on open; an archive day you pick stays while you play
await core.load();
const P = core.pool();
const EARLIEST = core.addDays(core.today(), -60);
const N = 5, MIN_LINKS = 4;

// ---------------------------------------------------------------- puzzle: five cards with at least four links each
function makePuzzle(day) {
  const r = core.rng("catfishing-" + day);
  const used = core.recentAnswers(G, day, "cards");
  let cand = P.cards.filter((c) => P.adj.get(c.title).size >= MIN_LINKS && !used.has(c.title));
  const picks = [];
  while (picks.length < N && cand.length) {
    const c = core.weightedPick(cand, r);
    picks.push(c.title);
    // no two cards of one day that link to each other (one would give the other away)
    cand = cand.filter((x) => x !== c && !P.adj.get(c.title).has(x.title));
  }
  return picks.length ? { cards: picks } : null;
}
async function getRecord(day) {
  let rec = core.record(G, day);
  if (rec && rec.puzzle && rec.puzzle.cards && rec.puzzle.cards.every((t) => P.byTitle[t])) return rec;
  const puzzle = makePuzzle(day);
  if (!puzzle) return null;
  rec = { puzzle, answers: [], state: "new", score: null };
  await core.putRecord(G, day, rec);
  return rec;
}
// answers are kept in the order given; each knows its card (i). Old records without i are in card order.
const ansOf = (rec, i) => rec.answers.find((a, k) => (a.i ?? k) === i);
async function guess(day, rec, i, title) {
  if (rec.state === "new") { rec.state = "playing"; rec.started = new Date().toISOString(); rec.archive = day < core.today(); }
  if (ansOf(rec, i)) return;
  rec.answers.push({ i, guess: title, right: title === rec.puzzle.cards[i] });
  if (rec.answers.length >= rec.puzzle.cards.length) {
    rec.state = "won";
    rec.score = rec.answers.filter((a) => a.right).length;
    rec.finished = new Date().toISOString();
    rec.minutes = Math.max(1, Math.round((Date.parse(rec.finished) - Date.parse(rec.started)) / 6e4));
  }
  await core.putRecord(G, day, rec);
}

// ---------------------------------------------------------------- view
// the clue: every card linked to the mystery card, alphabetically, one under the other
function linksEl(parent, title) {
  const wrap = el("div", "kv-cat-links is-stack", parent);
  const links = [...P.adj.get(title)].sort((a, b) => a.localeCompare(b));
  for (const t of links) el("span", "kv-cat-link", wrap, t);
  return links.length;
}

let renderSeq = 0;
async function render(focus) {
  const seq = ++renderSeq;
  const day = ST.day;
  const rec = await getRecord(day);
  if (seq !== renderSeq) return;
  root.innerHTML = "";
  const head = el("div", "kv-head", root);
  el("div", "kv-greet", el("div", "", head), "Catfishing");
  core.dayPicker(el("div", "kv-head-actions", head), day, (d) => { core.pickDay(ST, d); ST.sel = null; render(); }, EARLIEST);
  if (!rec) { el("div", "kv-empty kv-tile kv-panel", root, "Not enough linked cards for a game yet."); return; }
  const cards = rec.puzzle.cards, over = rec.state === "won";
  const firstOpen = cards.findIndex((_, i) => !ansOf(rec, i));
  // the selected card: what you picked, else the first one still face down (or the first card once the day is done)
  if (!ST.sel || ST.sel.day !== day) ST.sel = { day, i: firstOpen >= 0 ? firstOpen : 0 };
  if (!over && !ansOf(rec, ST.sel.i) && ST.sel.i !== firstOpen) ST.sel = { day, i: firstOpen };
  const sel = ST.sel.i;
  const col = el("div", "kv-cat kv-cat-board", root);

  // the five cards: face down until guessed, then turned over. As in Magnitidal you play them in order: the next
  // one lies ready with a hint above it and is picked by clicking it; played ones can be looked at again
  const row = el("div", "kv-cat-beads kv-mag-beads", col);
  cards.forEach((t, i) => {
    const a = ansOf(rec, i);
    const b = el("div", "kv-dly-bead" + (a ? (a.right ? " is-found" : " is-wrong") : "") + (i === sel ? " is-sel" : ""), row);
    b.setAttribute("role", "button"); b.tabIndex = 0;
    const f = core.cardFace(b, { title: t, card: P.byTitle[t], open: !!a, titleKey: `catfishing:${day}:${i}:bead`, tag: `Card ${i + 1}`,
      status: a ? "" : `${P.adj.get(t).size} links` });
    core.gameCard(b, `catfishing:${day}:${i}`, { open: !!a, title: t, card: P.byTitle[t], sealParent: f.corner, holo: !!core.holoFlags("catfishing", rec)[i] }); // a right card in a streak of two or more
    if (a && !a.right) b.classList.add("is-missed"); // a wrong guess: shown like a disabled card right away
    b.setAttribute("aria-label", a ? `${t}: ${a.right ? "right" : "wrong"}` : `Card ${i + 1}: show its links`);
    const isNext = !over && !a && i === firstOpen && i !== sel;
    const canPick = over || !!a || i === firstOpen;
    if (isNext) {
      b.classList.add("is-next");
      el("div", "kv-mag-turnhint", row, "click to play").style.setProperty("--col", String(i));
    }
    if (!canPick) { b.removeAttribute("role"); b.tabIndex = -1; b.classList.add("is-locked"); }
    const pick = () => { if (!canPick) return; ST.sel = { day, i }; render(true); };
    b.addEventListener("click", pick);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
  // the guess field sits right under the cards, then the count
  const t = cards[sel], a = ansOf(rec, sel), c = P.byTitle[t];
  if (!a) {
    const grow = el("div", "kv-dly-pillrow kv-cat-guess", col);
    const inp = core.cardInput(grow, {
      placeholder: `One guess for card ${sel + 1}…`,
      exclude: (x) => P.adj.get(t).has(x.title), // the linked cards themselves can't be the answer
      onPick: async (x) => { await guess(day, rec, sel, x.title); render(true); },
    });
    inp.closest(".kv-dly-input").classList.add("is-pill");
    if (focus) setTimeout(() => inp.focus(), 0);
  }
  const right = rec.answers.filter((a) => a.right).length;
  el("div", "kv-mag-total", col, over ? `${right} / ${cards.length} right` : `${right} right so far · ${rec.answers.length} of ${cards.length} guessed`);

  // the selected card, in the same panel as Linkle's: title, course and tag on top, then what you know
  const pn = core.panel(col, { title: t, card: c, open: !!a, titleKey: `catfishing:${day}:${sel}:answer`, cls: "kv-cat-panel" + (a ? (a.right ? " is-found" : " is-wrong") : ""),
    tags: [{ text: `Card ${sel + 1} of ${cards.length}` }, !a && { text: `${P.adj.get(t).size} links`, cls: "kv-gc-status" }] });
  const box = pn.box;
  if (a) {
    if (!a.right) el("div", "kv-dly-verdict", box, `You said ${a.guess}`);
  }
  const n = P.adj.get(t).size;
  const lk = pn.sec("truth", a ? `Links to ${n} cards` : `Links to these ${n} cards — which card is it?`);
  linksEl(lk, t);
}
await render();
