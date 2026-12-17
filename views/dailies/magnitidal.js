// Magnitidal — estimate five numbers taken from your core truths; score by how close you get.
// Rendered by Dailies/Magnitidal.md: dv.view("_meta/dailies/magnitidal"). Shared helpers: _meta/dailies/core.js.
const app = dv.app || window.app;
const core = new Function("ctx", await app.vault.adapter.read("_meta/dailies/core.js"))({ dv, app });
const { el } = core;
const root = dv.container;
root.classList.add("kv-dash", "kv-dly", "kv-dly-magnitidal");
core.fixGame(root, { H: 740 }); // the same scale as Linkle // one screen: no scrolling, scaled to the pane
const G = "magnitidal";
const ST = core.dayState("magnitidal"); // today on open; an archive day you pick stays while you play
await core.load();
const P = core.pool();
const EARLIEST = core.addDays(core.today(), -60);

// ---------------------------------------------------------------- questions: numbers with a unit (or %) and years in core truths
const UNITS = ["%", "‰", "°C", "°", "K", "km²", "m²", "km³", "km", "cm", "mm", "µm", "μm", "nm", "m", "kg", "mg", "g", "Gt", "Pg", "Tg", "Mt", "t", "ppm", "ppb", "psu", "PSU", "Sv", "W/m²", "dB", "Hz", "kHz", "m/s", "cm/s", "km/h", "knots", "years", "year", "yr", "million years", "Ma", "days", "day", "hours", "h", "minutes", "min", "species", "genera", "phyla", "times", "bp", "kb", "Mb", "chromosomes", "eggs", "individuals", "cells"];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const unitRe = UNITS.slice().sort((a, b) => b.length - a.length).map(esc).join("|");
const NUM = String.raw`\d{1,3}(?:[,  ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const RE = new RegExp(String.raw`(^|[\s(~≈])(about |around |roughly |approximately |over |some |up to |nearly |almost |~|≈)?(${NUM})(\s?(?:thousand|million|billion|trillion|Mio|Mrd))?\s?((?:${unitRe})(?:\/(?:[A-Za-zµμ]+[²³]?))?)(?![\w²³])`, "g");
const YEAR = /\b(in|since|by|from|until|around|before|after) (1[5-9]\d\d|20[0-2]\d)\b(?!\s*[-–]\s*\d)/g;
function parseNum(s) { return parseFloat(s.replace(/[,  ]/g, "")); }
function questionsFrom(sentence) {
  const out = [];
  if (/\$|`/.test(sentence)) return out;            // formulas
  for (const m of sentence.matchAll(RE)) {
    const start = m.index + m[1].length + (m[2] || "").length, numStr = m[3];
    const before = sentence.slice(0, start), after = sentence.slice(start + numStr.length);
    // skip ranges (5-10 m, 2–20 µm, 10 to 20 %) and comparisons (<, >, ≥)
    if (/[-–]\s*$|\bto\s*$|[<>≤≥]\s*$|\d\s*$/.test(before) || /^\s*(?:thousand|million|billion|trillion|Mio|Mrd)?\s?\S*\s*(?:[-–]|to\s)\s*\d/.test(after)) continue;
    // the same number elsewhere in the sentence would give it away
    if (sentence.split(numStr).length > 2) continue;
    let value = parseNum(numStr);
    if (!isFinite(value) || value === 0) continue;
    if (/^\s*(?:[×x·]|\*)\s*10/.test(after)) continue; // scientific notation
    const unit = m[5];
    const kind = unit === "%" ? "percent" : "log";
    if (kind === "percent" && value > 100) continue;
    // a scale word ("million") stays visible after the blank, so the answer is in those units
    out.push({ before, after, number: numStr, value, unit: ((m[4] || "").trim() + " " + unit).trim(), kind });
  }
  for (const m of sentence.matchAll(YEAR)) {
    const start = m.index + m[1].length + 1;
    if (/\(\s*$/.test(sentence.slice(0, start))) continue;
    out.push({ before: sentence.slice(0, start), after: sentence.slice(start + 4), number: m[2], value: +m[2], unit: "", kind: "year" });
  }
  return out;
}

// ---------------------------------------------------------------- puzzle: 5 numbers from 5 cards (at most 2 percentages)
const N_Q = 5;
async function makePuzzle(day) {
  const r = core.rng("magnitidal-" + day);
  const used = core.recentAnswers(G, day, "ids");
  const reported = await core.reportedCards();
  const order = P.cards.filter((c) => !reported.has(c.title));
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const qs = [];
  let pct = 0;
  for (const c of order) {
    if (qs.length >= N_Q) break;
    if (c.interest === "less" && r() < 0.5) continue; // less interesting cards come up less often
    const { truths, one } = await core.cardText(c);
    const cands = [];
    truths.forEach((t, ti) => questionsFrom(t).forEach((q, qi) => cands.push({ ...q, id: `${c.title}#${ti}.${qi}`, sentence: t })));
    const ok = cands.filter((q) => !used.has(q.id) && (q.kind !== "percent" || pct < 2));
    if (!ok.length) continue;
    const q = ok[Math.floor(r() * ok.length)];
    if (q.kind === "percent") pct++;
    q.card = c.title;
    q.range = sliderRange(q, r);
    qs.push(q);
  }
  return qs.length ? { questions: qs, ids: qs.map((q) => q.id), cards: qs.map((q) => q.card) } : null;
}
// swap one unanswered question for a question from another card (after a report)
async function replaceQuestion(day, rec, i) {
  const swaps = (rec.swaps = (rec.swaps || 0) + 1);
  const r = core.rng(`magnitidal-${day}-swap-${swaps}`);
  const used = core.recentAnswers(G, day, "ids"), reported = await core.reportedCards();
  const inPuzzle = new Set(rec.puzzle.cards);
  const qs = rec.puzzle.questions;
  const pct = qs.filter((q, k) => k !== i && q.kind === "percent").length;
  const order = P.cards.filter((c) => !reported.has(c.title) && !inPuzzle.has(c.title));
  for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
  for (const c of order.slice(0, 200)) {
    const { truths } = await core.cardText(c);
    const cands = [];
    truths.forEach((t, ti) => questionsFrom(t).forEach((q, qi) => cands.push({ ...q, id: `${c.title}#${ti}.${qi}`, sentence: t })));
    const ok = cands.filter((q) => !used.has(q.id) && (q.kind !== "percent" || pct < 2));
    if (!ok.length) continue;
    const q = ok[Math.floor(r() * ok.length)];
    q.card = c.title; q.range = sliderRange(q, r);
    (rec.replaced = rec.replaced || []).push(qs[i].id);
    qs[i] = q; rec.puzzle.ids = qs.map((x) => x.id); rec.puzzle.cards = qs.map((x) => x.card);
    await core.putRecord(G, day, rec);
    return true;
  }
  core.toast("No other card with a number to ask about");
  return false;
}

// the slider never centres on the answer: the true value sits at a random point of the range
function sliderRange(q, r) {
  if (q.kind === "percent") return { lo: 0, hi: 100, start: 50 };
  if (q.kind === "year") {
    const span = 300, off = Math.round((0.15 + 0.7 * r()) * span);
    let lo = q.value - off, hi = lo + span;
    const maxY = new Date().getFullYear();
    if (hi > maxY) { lo -= hi - maxY; hi = maxY; }
    return { lo, hi, start: Math.round((lo + hi) / 2) };
  }
  let f = r(); if (f > 0.4 && f < 0.6) f = f < 0.5 ? 0.3 : 0.7; // never right in the middle
  const lo = q.value / Math.pow(10, 0.5 + 3 * f), hi = lo * 1e4;
  return { lo, hi, start: Math.sqrt(lo * hi), log: true };
}

// ---------------------------------------------------------------- scoring (0–100 per question)
function scoreOf(q, g) {
  if (g == null || !isFinite(g)) return 0;
  if (q.kind === "percent") return Math.max(0, Math.round(100 - 4 * Math.abs(g - q.value)));
  if (q.kind === "year") return Math.max(0, Math.round(100 - 2 * Math.abs(g - q.value)));
  if (g <= 0) return 0;
  const d = Math.abs(Math.log10(g / q.value)), ok = Math.log10(1.1), zero = Math.log10(2);
  return d <= ok ? 100 : Math.max(0, Math.round(100 * (1 - (d - ok) / (zero - ok))));
}
const band = (s) => (s >= 80 ? "green" : s >= 50 ? "yellow" : s >= 20 ? "orange" : "red");
function fmt(q, v) {
  if (v == null || !isFinite(v)) return "–";
  if (q.kind === "year") return String(Math.round(v));
  if (q.kind === "percent") return (Math.abs(v) < 10 ? +v.toFixed(1) : Math.round(v)).toLocaleString("en-GB");
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3;
  const s = Number(v.toPrecision(3));
  return s.toLocaleString("en-GB", { maximumFractionDigits: Math.max(digits, 0) });
}
function parseGuess(s) {
  s = String(s || "").trim().replace(/\s/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
  const v = parseFloat(s);
  return isFinite(v) ? v : null;
}

// ---------------------------------------------------------------- record
async function getRecord(day) {
  let rec = core.record(G, day);
  if (rec && rec.puzzle && rec.puzzle.questions && rec.puzzle.questions.length) return rec;
  const puzzle = await makePuzzle(day);
  if (!puzzle) return null;
  rec = { puzzle, answers: [], state: "new", score: null };
  await core.putRecord(G, day, rec);
  return rec;
}
// answers are kept in the order given; each knows its question (i). Old records without i are in question order.
const ansOf = (rec, i) => rec.answers.find((a, k) => (a.i ?? k) === i);
async function answer(day, rec, i, guess) {
  if (rec.state === "new") { rec.state = "playing"; rec.started = new Date().toISOString(); rec.archive = day < core.today(); }
  if (ansOf(rec, i)) return;
  const q = rec.puzzle.questions[i];
  rec.answers.push({ i, guess, score: scoreOf(q, guess) });
  if (rec.answers.length >= rec.puzzle.questions.length) {
    rec.state = "won";
    rec.score = rec.answers.reduce((a, x) => a + x.score, 0);
    rec.finished = new Date().toISOString();
    rec.minutes = Math.max(1, Math.round((Date.parse(rec.finished) - Date.parse(rec.started)) / 6e4));
  }
  await core.putRecord(G, day, rec);
}

// ---------------------------------------------------------------- view
function sentenceEl(parent, q, reveal, fromGuess) {
  const p = el("div", "kv-mag-sentence", parent);
  p.appendChild(document.createTextNode(q.before));
  const b = el("span", "kv-mag-blank" + (reveal ? " is-revealed" : " is-empty"), p, reveal ? q.number : "?");
  if (!reveal) b.setAttribute("aria-label", "the number to estimate");
  p.appendChild(document.createTextNode(q.after));
  if (reveal && fromGuess != null && isFinite(fromGuess)) countIn(b, q, fromGuess);
  return p;
}
// the true number comes in: it runs from your guess to the real value inside the cloze, then pops
function countIn(b, q, from) {
  const to = q.value, dur = 900, t0 = performance.now();
  const logScale = q.kind === "log" && from > 0 && to > 0;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  b.classList.add("is-counting");
  b.textContent = fmt(q, from);
  const step = (now) => {
    const t = Math.min(1, (now - t0) / dur), e = ease(t);
    const v = logScale ? from * Math.pow(to / from, e) : from + (to - from) * e;
    b.textContent = t < 1 ? fmt(q, v) : q.number;
    if (t < 1) requestAnimationFrame(step);
    else { b.classList.remove("is-counting"); b.classList.add("is-landed"); }
  };
  setTimeout(() => requestAnimationFrame(step), 250);
}
function cardLine(parent, q, withCourse = false) { // courses never share the title line; they go on the card's last line
  const c = P.byTitle[q.card];
  const row = el("div", "kv-mag-card", parent);
  if (c) core.link(row, q.card, c.path, "kv-mag-card-title"); else el("span", "kv-mag-card-title", row, q.card);
  if (withCourse) courseLine(row, q, "span");
  return row;
}
// the card's courses, as a quiet last line of the question card (with the report link on the right)
function courseLine(parent, q, tag = "div", onReported) {
  const c = P.byTitle[q.card];
  if (tag === "span") { if (c && c.courses.length) el("span", "kv-mag-card-course", parent, c.courses.slice(0, 2).join(" · ")); return; }
  const foot = el("div", "kv-mag-foot", parent);
  el("span", "kv-mag-card-course", foot, c && c.courses.length ? c.courses.slice(0, 2).join(" · ") : "");
  core.reportLink(foot, { game: "Magnitidal", card: q.card, context: `${q.before}[${q.number}]${q.after}`, onReported });
}

let renderSeq = 0;
async function render(focus) {
  const seq = ++renderSeq;
  const day = ST.day;
  root.innerHTML = "";
  const head = el("div", "kv-head", root);
  el("div", "kv-greet", el("div", "", head), "Magnitidal");
  core.dayPicker(el("div", "kv-head-actions", head), day, (d) => { core.pickDay(ST, d); ST.reveal = null; render(); }, EARLIEST);
  const wait = el("div", "kv-hint kv-mag-wait", root, "Picking today's numbers…");
  const rec = await getRecord(day);
  if (seq !== renderSeq) return;
  wait.remove();
  if (!rec) { el("div", "kv-empty kv-tile kv-panel", root, "No numbers with units found in your core truths yet."); return; }
  const qs = rec.puzzle.questions, over = rec.state === "won";
  const firstOpen = qs.findIndex((_, i) => !ansOf(rec, i));
  // the numbers come in order: card one first, the next once you move on; you can look back at played ones
  if (!ST.sel || ST.sel.day !== day) ST.sel = { day, i: firstOpen >= 0 ? firstOpen : 0 };
  if (!over && !ansOf(rec, ST.sel.i) && ST.sel.i !== firstOpen) ST.sel = { day, i: firstOpen };
  const sel = ST.sel.i;
  const col = el("div", "kv-mag kv-cat-board kv-mag-board", root);

  // the five cards the numbers come from: face down until answered, then turned over with the points
  const row = el("div", "kv-cat-beads kv-mag-beads", col);
  qs.forEach((q, i) => {
    const a = ansOf(rec, i), c = P.byTitle[q.card];
    const b = el("div", "kv-dly-bead" + (a ? " is-band-" + band(a.score) : "") + (i === sel ? " is-sel" : ""), row);
    b.setAttribute("role", "button"); b.tabIndex = 0;
    // face up: the cards already played and the one in play; the core truth with its number is the card's text
    const up = !!a || i === sel;
    const f = core.cardFace(b, { title: q.card, card: c, open: up, titleKey: `magnitidal:${day}:${i}:bead`, tag: up ? "" : `Number ${i + 1}`,
      status: a ? `${a.score} pts` : "", statusCls: a ? "is-band-" + band(a.score) : "", body: over ? null : (n) => sentenceEl(n, q, !!a) });
    core.gameCard(b, `magnitidal:${day}:${i}`, { open: up, title: q.card, card: c, sealParent: f.corner, holo: !!core.holoFlags("magnitidal", rec)[i] });
    if (!a && up) b.classList.add("is-playing");
    if (a && a.score === 0) b.classList.add("is-missed"); // no points: shown like a disabled card
    b.setAttribute("aria-label", a ? `${q.card}: ${a.score} points` : `Number ${i + 1}: show it`);
    // while playing: the numbers already played can be looked at again, and the next one turns over when clicked
    const isNext = !over && !a && i === firstOpen && !up;
    const canPick = over || !!a || isNext;
    if (isNext) {
      b.classList.add("is-next");
      const hint = el("div", "kv-mag-turnhint", row, "click to turn");
      hint.style.setProperty("--col", String(i));
    }
    if (!canPick) { b.removeAttribute("role"); b.tabIndex = -1; b.classList.add("is-locked"); }
    const pick = () => { if (!canPick) return; ST.sel = { day, i }; render(true); };
    b.addEventListener("click", pick);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
  const q = qs[sel], a = ansOf(rec, sel), c = P.byTitle[q.card];
  if (!a) {
  // the controls sit right under the cards, three cards wide: live value, slider with its ends, number field, lock in
  {
  const R = q.range, i = sel;
  const ctl = el("div", "kv-mag-controls", col);
  const live = el("div", "kv-mag-live", ctl);
  const toT = (v) => (R.log ? (1000 * Math.log10(v / R.lo)) / Math.log10(R.hi / R.lo) : (1000 * (v - R.lo)) / (R.hi - R.lo));
  const fromT = (t) => (R.log ? R.lo * Math.pow(R.hi / R.lo, t / 1000) : R.lo + ((R.hi - R.lo) * t) / 1000);
  let value = R.start;
  const sb = el("div", "kv-mag-sliderbox", ctl);
  const slider = el("input", "kv-mag-slider", sb); slider.type = "range"; slider.min = "0"; slider.max = "1000"; slider.step = "1"; slider.value = String(Math.round(toT(value)));
  const ends = el("div", "kv-mag-ends", sb); el("span", "", ends, `${fmt(q, R.lo)} ${q.unit}`.trim()); el("span", "", ends, `${fmt(q, R.hi)} ${q.unit}`.trim());
  const erow = el("div", "kv-mag-entry", ctl);
  const field = el("div", "kv-mag-field" + (q.unit ? " has-unit" : ""), erow);
  const inp = el("input", "kv-search kv-mag-num", field); inp.type = "text"; inp.inputMode = "decimal"; inp.placeholder = "or type it";
  if (q.unit) el("span", "kv-mag-unit", field, q.unit);
  const go = el("button", "kv-primary kv-mag-go", erow, "Lock in");
  const show = () => { live.textContent = `${fmt(q, value)} ${q.unit}`.trim(); };
  show();
  slider.addEventListener("input", () => { value = fromT(+slider.value); if (q.kind === "year") value = Math.round(value); inp.value = ""; show(); });
  inp.addEventListener("input", () => { const v = parseGuess(inp.value); if (v != null) { value = v; slider.value = String(Math.max(0, Math.min(1000, Math.round(toT(v))))); show(); } });
  const submit = async () => {
    if (inp.value.trim() && parseGuess(inp.value) == null) { core.toast("That's not a number"); return; }
    go.disabled = true;
    await answer(day, rec, i, q.kind === "year" ? Math.round(value) : value);
    ST.fresh = `${day}:${i}`; // the true number counts in from your guess
    render(true);
  };
  go.addEventListener("click", submit);
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  slider.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  if (focus) setTimeout(() => slider.focus(), 0);
  }
  }
  const total = rec.answers.reduce((a, x) => a + x.score, 0);
  el("div", "kv-mag-total", col, over ? `${total} / ${qs.length * 100}` : `${total} points so far · ${rec.answers.length} of ${qs.length} estimated`);

  // the selected number, in the shared panel: the card it comes from, the sentence as the clue, then the result
  const pn = core.panel(col, { title: q.card, card: c, open: true, cls: "kv-mag-panel" + (a ? " is-answered" : ""),
    tags: [{ text: `Number ${sel + 1} of ${qs.length}` }, a && { text: `${a.score} pts`, cls: "kv-gc-status is-band-" + band(a.score) }] });
  const clue = pn.sec("truth", "Core truth");
  sentenceEl(clue, q, !!a, a && ST.fresh === `${day}:${sel}` ? a.guess : null);
  if (a) {
    ST.fresh = null;
    const res = pn.sec("result", "Your estimate");
    const rr = el("div", "kv-mag-result", res);
    [["Your guess", `${fmt(q, a.guess)} ${q.unit}`.trim(), ""], ["True value", `${q.number} ${q.unit}`.trim(), ""], ["Points", String(a.score), "is-" + band(a.score)]]
      .forEach(([l, v, k]) => { const b = el("div", "kv-mag-rv " + k, rr); el("div", "kv-mag-rv-l", b, l); el("div", "kv-mag-rv-v", b, v); });
    const bar = el("div", "kv-mag-bar", res); el("div", "kv-mag-bar-fill is-" + band(a.score), bar).style.width = a.score + "%";
    const foot = el("div", "kv-mag-report", pn.top); // top right of the panel, not a row of its own
    core.reportLink(foot, { game: "Magnitidal", card: q.card, context: `${q.before}[${q.number}]${q.after}` });
    return;
  }
  const foot = el("div", "kv-mag-report", pn.top); // top right of the panel, not a row of its own
  core.reportLink(foot, { game: "Magnitidal", card: q.card, context: `${q.before}[${q.number}]${q.after}`, onReported: async () => { if (await replaceQuestion(day, rec, sel)) render(true); } });


}
await render();
