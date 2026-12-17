// Knowledge Vault product page: ticker, nav scramble, the guided demo, counters, tutor commands.
// Plain JavaScript, no build step (same as the plugin).
(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // ------------------------------------------------------------ tutor commands (also feed the ticker)
  const CMDS = [
    ["review", "Start today's recall session on the dashboard's queue: 5 to 15 connected cards."],
    ["digest", "Go through a lecture theme by theme. You summarise each one in your own words, the tutor corrects it and saves it into the note."],
    ["process", "Turn a digested lecture into topic cards: core truths, sources, links, and logged corrections to older cards."],
    ["exam", "Exam prep for a current course: a daily set, a weak-spot drill, or a mock exam on screen or on paper."],
    ["learn", "Learn a new topic from scratch: probe what you know, plan, teach. Anchored in your vault where it overlaps."],
    ["deep-dive", "One card in depth: its core truths, every course and project it shows up in, and the cards around it."],
    ["feynman", "You explain the card simply, the tutor asks back until the gaps show."],
    ["why", "Show how the last fact could have been discovered, step by step from first principles."],
    ["edge", "Start from a card you know and go past your notes, with verified current research."],
    ["recap", "Recall what you learned on a day, close the gaps, and write the day's summary together."],
    ["quiz", "A quick burst of graded multiple-choice questions on the current card or a topic."],
    ["connect", "Link the current card to another card, a course, a project or your thesis."],
    ["outside", "Bring in one verified piece of outside knowledge, marked with its source."],
    ["source", "Show where the current point comes from in your notes and slides, with page links."],
    ["map", "Draw the dependency map of the topic as a small graph in the session log."],
    ["hint", "A hint for the current question, without giving the answer away."],
    ["harder", "Raise the difficulty: application, edge cases, calculations, synthesis across cards."],
    ["easier", "Step back to more basic truths and smaller steps."],
    ["star", "Star a card: it comes first in queues."],
    ["less", "Mark a card as less interesting: it stays in reviews but comes up later."],
    ["skip", "Skip the current card without a score. It stays due."],
    ["ignore", "Take a card out of the review queue."],
    ["next", "Score the current card and move on."],
    ["status", "Where the session stands: cards done, scores so far, what's next."],
    ["break", "Pause the session clock. /break again picks up where you stopped."],
    ["wrap", "End the session: a short interleaved round, scores for every card, a summary."],
  ];

  // ticker
  const track = $(".ticker-track");
  if (track) {
    const items = ["Library", "Semester", "Tutor", "Dailies", "Pocket", "Thesis"].map((w, i) => `<span><b>00${i + 1}</b> ${w}</span>`)
      .concat(CMDS.slice(0, 12).map(c => `<span><b>/</b>${c[0]}</span>`));
    track.innerHTML = items.join("") + items.join("");
  }

  // nav: letter scramble on hover
  const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/*+";
  document.querySelectorAll("[data-scramble]").forEach(a => {
    const word = a.textContent; let timer = null;
    a.addEventListener("mouseenter", () => {
      if (reduce) return;
      let f = 0; clearInterval(timer);
      timer = setInterval(() => {
        a.textContent = [...word].map((ch, i) => i < f / 2 ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join("");
        if (++f > word.length * 2) { clearInterval(timer); a.textContent = word; }
      }, 28);
    });
    a.addEventListener("mouseleave", () => { clearInterval(timer); a.textContent = word; });
  });

  // ------------------------------------------------------------ demo vault
  const TREE = [
    ["d", "Semester"], ["f", "Population Ecology", "course"], ["f", "L07 Density dependence", "lecture"],
    ["d", "Library"], ["f", "Logistic growth", "lg"], ["f", "Carrying capacity", "cc"], ["f", "Exponential growth", "eg"], ["f", "Fisheries yield", "fy"],
    ["d", "Dailies"], ["f", "Magnitidal", "mag"],
    ["d", "Thesis"], ["f", "Thesis", "thesis"], ["f", "Sections", "sections"],
    ["d", "·"], ["f", "Dashboard", "dash"], ["f", "Pocket", "pocket"],
  ];
  const state = { answered: false, confOn: 9, est: null, pocket: false, built: false, node: "lg" };

  const conf = n => `<div class="conf" aria-label="Confidence ${n} of 15">${Array.from({ length: 15 }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}<span>${n} / 15</span></div>`;

  const lectureNote = digest => `
    <h4 class="n-h">L07 · Density dependence</h4>
    <div class="n-meta"><span class="chip o">Population Ecology</span><span class="chip">Lecture 07</span><span class="chip">slides p. 1–24</span></div>
    <div class="n-sec">Notes</div>
    <ul class="n-ul">
      <li>growth slows near K (why??)</li>
      <li>dN/dt = rN (1 − N/K)</li>
      <li>max growth at K/2 → fisheries!</li>
      <li>K set by births? ask</li>
    </ul>
    ${digest ? `<div class="n-sec">Digest · theme 1 of 3</div>
    <div class="digest line"><p>Growth slows because every extra individual leaves less food and space for the rest, so each one adds fewer offspring.</p>
    <div class="fix">K is where <s>births stop</s> births equal deaths.</div></div>` : ""}`;

  const card = () => `
    <h4 class="n-h">Logistic growth</h4>
    <div class="n-meta"><span class="chip o">Ecology</span><span class="chip">Population Ecology · L07</span><span class="chip t">new</span></div>
    <div class="n-sec">Core truths</div>
    <ol class="n-ol">
      <li>Per-capita growth falls in a straight line as N rises toward K.</li>
      <li>The curve is S-shaped: fastest growth at K/2.</li>
      <li>At K, births equal deaths.</li>
    </ol>
    <div class="n-sec">Links</div>
    <div class="links"><span class="chip o">Carrying capacity</span><span class="chip o">Exponential growth</span><span class="chip t">Fisheries yield</span><span class="chip">Nonlinear regression</span></div>
    ${conf(0)}`;

  const NODES = {
    lg: [150, 92, "#ff6a3d", "Logistic growth", "The curve is S-shaped: fastest growth at K/2."],
    cc: [72, 44, "#ff6a3d", "Carrying capacity", "K is the population size the habitat can hold for good."],
    eg: [62, 146, "#ff6a3d", "Exponential growth", "With unlimited resources, growth is proportional to N."],
    fy: [248, 42, "#7fc4b2", "Fisheries yield", "Harvesting at K/2 gives the largest catch that lasts."],
    pp: [246, 150, "#ff6a3d", "Predator–prey cycles", "Predator peaks lag prey peaks by a quarter cycle."],
    nr: [150, 186, "#e8c66a", "Nonlinear regression", "Fit r and K to counts with least squares."],
    mr: [292, 98, "#c3a6ec", "Metabolic rate", "Rate scales with body mass to the power 3/4."],
  };
  const EDGES = [["lg", "cc"], ["lg", "eg"], ["lg", "fy", 1], ["lg", "pp"], ["cc", "fy"], ["lg", "nr"], ["pp", "mr"], ["eg", "nr"], ["fy", "mr"]];
  const graph = () => {
    const e = EDGES.map(([a, b, hot]) => `<line class="e${hot ? " hot" : ""}" x1="${NODES[a][0]}" y1="${NODES[a][1]}" x2="${NODES[b][0]}" y2="${NODES[b][1]}"/>`).join("");
    const n = Object.entries(NODES).map(([k, [x, y, c, t]]) => `<g class="node${k === state.node ? " sel" : ""}" data-node="${k}" tabindex="0" role="button" aria-label="${t}">
      <circle cx="${x}" cy="${y}" r="${k === "lg" ? 9 : 6}" fill="${c}"/><text x="${x}" y="${y + (y > 120 ? 19 : -12)}" text-anchor="middle">${t}</text></g>`).join("");
    const [, , , t, truth] = NODES[state.node];
    return `<h4 class="n-h">Library</h4>
      <div class="n-meta"><span class="chip">412 cards</span><span class="chip">1 083 links</span><span class="chip">click a card</span></div>
      <svg class="graph" viewBox="0 10 330 196">${e}${n}</svg>
      <div class="legend"><span><b style="background:#ff6a3d"></b>Ecology</span><span><b style="background:#7fc4b2"></b>Resource management</span><span><b style="background:#c3a6ec"></b>Physiology</span><span><b style="background:#e8c66a"></b>Statistics</span></div>
      <div class="fix" id="truth"><b>${t}</b> · ${truth}</div>`;
  };

  const AREAS = [["Ecology", 72], ["Resource mgmt.", 58], ["Physiology", 41], ["Statistics", 64]];
  const up = (i, v) => i === 0 && state.answered && state.score >= 7 ? v + 3 : v;
  const review = () => `
    <div class="tabs"><span>Semester</span><span class="on">Review</span><span>Dailies</span></div>
    <div class="gauges"><div class="gauge"><div class="v">78%</div><div class="k">Bachelor</div></div><div class="gauge"><div class="v">${state.answered && state.score >= 7 ? "64" : "63"}%</div><div class="k">Master</div></div></div>
    <div class="areas">${AREAS.map(([a, v], i) => `<div class="area"><span>${a}</span><span class="bar"><i style="width:${up(i, v)}%"></i></span><span class="pc">${up(i, v)}%</span></div>`).join("")}</div>
    <div class="n-sec">Today's queue · chain · 8 cards</div>
    <div class="queue">
      <div class="q ${state.answered ? "" : "cur"}"><span>Logistic growth</span><span>${state.answered ? state.score + "/15 ✓" : "now"}</span></div>
      <div class="q ${state.answered ? "cur" : ""}"><span>Fisheries yield</span><span>${state.answered ? "now" : "next"}</span></div>
      <div class="q"><span>Predator–prey cycles</span><span>due</span></div>
    </div>`;

  const dailies = () => `
    <div class="tabs"><span>Semester</span><span>Review</span><span class="on">Dailies</span></div>
    <div class="coasters">
      ${[["Driftle", "find the secret card"], ["Linkle", "fill the chain"], ["Magnitidal", "guess the number"], ["Catfishing", "who links here?"], ["Speedrun", "click to the target"]]
        .map(([g, s]) => `<div class="coaster${g === "Linkle" || (g === "Magnitidal" && state.est !== null) ? " played" : ""}"><span class="gn">${g}</span><span class="gs">${s}</span></div>`).join("")}
    </div>
    <div class="est">
      <div class="row"><span>Magnitidal · 1 of 5 · from “Logistic growth”</span></div>
      <p style="margin:8px 0;font-size:13.5px">At what share of K does a logistic population grow fastest?</p>
      <div class="row"><span class="big" id="estV">${state.est ?? 30}%</span>${state.est === null ? `<button type="button" id="estGo">Lock in</button>` : `<span>${estScore(state.est)}</span>`}</div>
      <input type="range" min="0" max="100" value="${state.est ?? 30}" id="estR" aria-label="Your estimate in percent of K" ${state.est !== null ? "disabled" : ""}>
    </div>`;
  const estScore = v => { const off = Math.abs(v - 50); return `answer 50% · ${Math.max(0, 10 - Math.round(off / 5))}/10`; };

  const pocket = () => `
    <div class="phone" aria-label="Pocket on a phone">
      <div class="notch"></div>
      <div class="ph"><span>Pocket</span><span>3 / 10</span></div>
      <div class="qq">Which curve flattens out at the carrying capacity?</div>
      <div class="mc" id="pmc">
        ${["Exponential", "Logistic", "Linear"].map(o => `<button type="button" data-o="${o}">${o}</button>`).join("")}
      </div>
    </div>`;

  const SECTIONS = [["Introduction", 0, 30, 80], ["Methods", 18, 52, 55], ["Results", 40, 78, 20], ["Discussion", 66, 96, 0]];
  const thesis = () => `
    <div class="tabs"><span class="on">Thesis</span><span>Review</span><span>Dailies</span></div>
    <h4 class="n-h">Thesis · 4 sections</h4>
    <div class="gantt">${SECTIONS.map(([n, a, b, p]) => `<div class="g-row"><span>${n}</span><span class="g-track"><span class="g-bar" style="left:${a}%;width:${b - a}%"><i style="width:${p}%"></i></span>${n === "Introduction" ? `<span class="g-today" style="left:34%"></span>` : ""}</span><span class="st">${p}% done</span></div>`).join("")}</div>
    <div class="thesis-stats"><div class="gauge"><div class="v">6240</div><div class="k">words</div></div><div class="gauge"><div class="v">41 h</div><div class="k">writing</div></div><div class="gauge"><div class="v">168</div><div class="k">days left</div></div></div>
    <div class="build"><button type="button" id="build">${state.built ? "Build again" : "Build PDF"}</button><span id="buildMsg">${state.built ? "main.pdf · 18 pages" : "Markdown → Typst → PDF"}</span></div>`;

  // each step: tree highlight, title path, pane html, terminal script, optional hook
  const STEPS = [
    { tag: "Notes", h: "Take notes like you always do.",
      p: "Write in Obsidian during the lecture, as messy as you like. The plugin gives each lecture note a header with the course, the date and the slides, and the Semester tab lists today's lectures.",
      file: "lecture", path: "Semester / Population Ecology / L07 Density dependence.md", pane: () => lectureNote(false),
      term: [["mut", "Claude Code · Knowledge vault"], ["think", "Waiting for you"], ["mut", "The tutor never rewrites your notes. Corrections are logged."]] },
    { tag: "Digest", h: "Say it back in your own words.",
      p: "Type <code>/digest</code> in Claude Code. For every theme of the lecture you write a short summary; the tutor fixes what's wrong and saves it into the note. Your wording stays.",
      file: "lecture", path: "Semester / Population Ecology / L07 Density dependence.md", pane: () => lectureNote(true),
      term: [["prompt", "/digest"], ["mut", "Theme 1 of 3 · Why growth slows down. Your words?"], ["you", "every new one leaves less food for the rest, so fewer offspring each. K is where births stop."], ["think", "Reading your answer"], ["ok", "Good mechanism. One fix: at K births equal deaths, they don't stop."], ["mut", "Saved to the note · theme 2 of 3 next"]] },
    { tag: "Process", h: "Turn the lecture into cards.",
      p: "<code>/process</code> reads the slides and your digest and makes topic cards: a few core truths each, where they came from, and links. Changes to older cards are logged, never silent.",
      file: "lg", path: "Library / Logistic growth.md", pane: card,
      term: [["prompt", "/process L07"], ["mut", "Slides read · 24 pages"], ["think", "Writing cards"], ["ok", "+ Logistic growth"], ["ok", "+ Carrying capacity"], ["acc", "~ Exponential growth · 1 correction, logged"], ["mut", "4 links suggested · open Logistic growth"]] },
    { tag: "Library", h: "Watch the library grow a web.",
      p: "Every card links to the cards it touches, across courses and years. The new card already connects ecology to resource management. Click a card in the graph to see one of its core truths.",
      file: "lg", path: "Library · graph", pane: graph,
      term: [["prompt", "/connect Fisheries yield"], ["think", "Looking for the link"], ["ok", "Logistic growth ↔ Fisheries yield"], ["mut", "Same curve: the largest lasting catch is at K/2."], ["mut", "Link added to both cards."]] },
    { tag: "Review", h: "Get quizzed from your own notes.",
      p: "<code>/review</code> takes today's queue from the dashboard. Answer in the terminal: the tutor scores you on a 15-point scale and picks the next date. Try it.",
      file: "dash", path: "Dashboard.md · Review", pane: review, term: "review" },
    { tag: "Dailies", h: "Two minutes, five games.",
      p: "The Dailies tab has small games built from your own cards: Driftle, Linkle, Magnitidal, Catfishing and Speedrun. They need no AI. Try today's Magnitidal.",
      file: "mag", path: "Dashboard.md · Dailies", pane: dailies,
      term: [["mut", "No tutor needed here."], ["mut", "Magnitidal takes its numbers from your cards' core truths."], ["think", "Waiting for your estimate"]] },
    { tag: "Pocket", h: "Review on the train.",
      p: "Pocket opens on your phone through your synced vault: a daily multiple-choice round, no AI and no setup. Back at the computer, your answers count lightly into the schedule.",
      file: "pocket", path: "Pocket.md · on your phone", pane: pocket,
      term: [["mut", "Pocket only writes answer files,"], ["mut", "so the phone never fights the computer over a card."]] },
    { tag: "Thesis", h: "Then write the thesis in the same place.",
      p: "Switch the Semester tab to thesis mode: sections with deadlines and to-dos, a Gantt, words and hours per section. Build turns every section into Typst and compiles one PDF.",
      file: "thesis", path: "Dashboard.md · Thesis", pane: thesis,
      term: [["mut", "Thesis mode · 4 sections"], ["think", "Press Build PDF"]] },
  ];

  // ------------------------------------------------------------ terminal player
  const termEl = $("#term"); let run = 0;
  const sleep = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms));
  function line(kind, text) {
    const d = document.createElement("div");
    d.className = "line " + kind;
    if (kind === "think") d.innerHTML = `<span class="spark">✻</span> ${esc(text)}`; else d.textContent = text;
    termEl.querySelectorAll(".think").forEach(t => t.remove());
    termEl.appendChild(d); termEl.scrollTop = termEl.scrollHeight;
    return d;
  }
  async function type(kind, text, id) {
    const d = line(kind + " caret", "");
    for (let i = 1; i <= text.length; i++) { if (id !== run) return; d.textContent = text.slice(0, i); await sleep(26); }
    d.classList.remove("caret");
  }
  async function play(script, id) {
    for (const [kind, text] of script) {
      if (id !== run) return;
      if (kind === "prompt" || kind === "you") await type(kind, text, id); else line(kind, text);
      await sleep(kind === "think" ? 900 : 420);
    }
  }
  const Q = { q: "Why does growth slow down as N nears K?", o: [
    ["Births stop once the population reaches K.", 4, "4/15: K isn't a stop for births, it's where births equal deaths. Back tomorrow."],
    ["Each new individual leaves fewer resources per head, so per-capita growth falls.", 11, "11/15: mechanism solid, missed the K/2 peak. Next review in 5 days."],
    ["Deaths stay the same but the habitat shrinks.", 2, "2/15: the habitat stays; resources per head shrink. Back tomorrow."]] };
  async function reviewTerm(id) {
    await play([["prompt", "/review"], ["mut", "Queue · chain of 8 · first: Logistic growth"], ["acc", Q.q]], id);
    if (id !== run) return;
    const box = document.createElement("div"); box.className = "mc line";
    box.innerHTML = Q.o.map((o, i) => `<button type="button" data-i="${i}">${"ABC"[i]}  ${esc(o[0])}</button>`).join("");
    termEl.appendChild(box); termEl.scrollTop = termEl.scrollHeight;
    if (state.answered) { mark(box, state.pick); line("ok", Q.o[state.pick][2]); return; }
    box.addEventListener("click", async e => {
      const b = e.target.closest("button"); if (!b || state.answered) return;
      const i = +b.dataset.i; state.answered = true; state.pick = i; state.score = Q.o[i][1];
      mark(box, i); line("think", "Scoring"); await sleep(800); if (id !== run) return;
      line(i === 1 ? "ok" : "acc", Q.o[i][2]);
      $("#pane").innerHTML = review();
    });
  }
  function mark(box, i) { box.querySelectorAll("button").forEach((b, j) => { b.disabled = true; if (j === 1) b.classList.add("right"); else if (j === i) b.classList.add("wrong"); }); }

  // ------------------------------------------------------------ tour wiring
  const stepsEl = $("#steps"), pane = $("#pane"), tree = $("#tree"), bars = $("#bars");
  stepsEl.innerHTML = STEPS.map((s, i) => `<li class="step" data-i="${i}"><p class="eyebrow"><span class="num">${String(i + 1).padStart(2, "0")} /</span> ${s.tag}</p><h3>${s.h}</h3><p>${s.p}</p></li>`).join("");
  bars.innerHTML = STEPS.map((_, i) => `<i data-i="${i}" title="Step ${i + 1}"></i>`).join("");
  let cur = -1;

  function show(i) {
    if (i === cur) return; cur = i; const s = STEPS[i]; const id = ++run;
    tree.innerHTML = TREE.map(([k, t, key]) => k === "d" ? `<div class="d">${t === "·" ? "" : "▾ " + t}</div>` : `<div class="f${key === s.file ? " hl" : ""}">${t}</div>`).join("");
    $("#winPath").textContent = s.path;
    pane.innerHTML = s.pane(); pane.scrollTop = 0;
    termEl.innerHTML = "";
    if (s.term === "review") reviewTerm(id); else play(s.term, id);
    document.querySelectorAll(".step").forEach((el, j) => el.classList.toggle("on", j === i));
    bars.querySelectorAll("i").forEach((b, j) => { b.className = j < i ? "done" : j === i ? "on" : ""; });
    $("#stepCount").textContent = `Step ${String(i + 1).padStart(2, "0")} / ${String(STEPS.length).padStart(2, "0")}`;
    $("#cap").innerHTML = `<p class="eyebrow"><span class="num">${String(i + 1).padStart(2, "0")} /</span> ${s.tag}</p><h3>${s.h}</h3><p>${s.p}</p>`;
    $("#prev").disabled = i === 0; $("#next").disabled = i === STEPS.length - 1;
  }

  // interactions inside the pane (delegated, so re-renders keep working)
  pane.addEventListener("click", e => {
    const node = e.target.closest("[data-node]");
    if (node) { state.node = node.dataset.node; pane.innerHTML = graph(); return; }
    if (e.target.id === "estGo") {
      state.est = +$("#estR").value; pane.innerHTML = dailies();
      line("ok", `Magnitidal · ${estScore(state.est)}`); return;
    }
    const pb = e.target.closest("#pmc button");
    if (pb && !state.pocket) {
      state.pocket = true;
      pane.querySelectorAll("#pmc button").forEach(b => { b.disabled = true; if (b.dataset.o === "Logistic") b.classList.add("right"); else if (b === pb) b.classList.add("wrong"); });
      line(pb.dataset.o === "Logistic" ? "ok" : "acc", pb.dataset.o === "Logistic" ? "Right. Saved to today's answers file." : "Not quite: the logistic curve levels off at K.");
      return;
    }
    if (e.target.id === "build") {
      const id = run; state.built = false;
      $("#buildMsg").textContent = "building…";
      play([["mut", "Introduction.md → sections/01-introduction.typ"], ["mut", "Methods.md → sections/02-methods.typ"], ["mut", "Results.md → sections/03-results.typ"], ["mut", "Discussion.md → sections/04-discussion.typ"], ["prompt", "typst compile main.typ"], ["ok", "main.pdf · 18 pages · opened in a new tab"]], id)
        .then(() => { if (id === run) { state.built = true; const m = $("#buildMsg"); if (m) m.textContent = "main.pdf · 18 pages"; const b = $("#build"); if (b) b.textContent = "Build again"; } });
    }
  });
  pane.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.dataset.node) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); } });
  pane.addEventListener("input", e => { if (e.target.id === "estR") $("#estV").textContent = e.target.value + "%"; });

  // scrolling drives the steps on wide screens; buttons scroll to the step (or just switch on narrow screens)
  const wide = () => matchMedia("(min-width: 901px)").matches;
  const go = i => {
    i = Math.max(0, Math.min(STEPS.length - 1, i));
    if (wide()) stepsEl.children[i].scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    show(i);
  };
  $("#prev").addEventListener("click", () => go(cur - 1));
  $("#next").addEventListener("click", () => go(cur + 1));
  bars.addEventListener("click", e => { const b = e.target.closest("i"); if (b) go(+b.dataset.i); });

  const io = new IntersectionObserver(entries => {
    if (!wide()) return;
    entries.forEach(en => { if (en.isIntersecting) show(+en.target.dataset.i); });
  }, { rootMargin: "-45% 0px -45% 0px" });
  stepsEl.querySelectorAll(".step").forEach(el => io.observe(el));
  show(0);

  // ------------------------------------------------------------ counters
  const cio = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return; cio.unobserve(en.target);
    const el = en.target, to = +el.dataset.to, pad = el.textContent.length, t0 = performance.now(), dur = reduce ? 0 : 1400;
    const tick = now => {
      const k = dur ? Math.min(1, (now - t0) / dur) : 1, v = Math.round(to * (1 - Math.pow(1 - k, 3)));
      el.textContent = String(v).padStart(pad, "0");
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: .6 });
  document.querySelectorAll(".count").forEach(el => cio.observe(el));

  // ------------------------------------------------------------ tutor commands
  const cmds = $("#cmds"), desc = $("#cmdDesc");
  cmds.innerHTML = CMDS.map(([c]) => `<button class="cmd" type="button" data-c="${c}">/${c}</button>`).join("");
  const pick = b => {
    cmds.querySelectorAll(".cmd").forEach(x => x.classList.toggle("on", x === b));
    const c = CMDS.find(x => x[0] === b.dataset.c); desc.innerHTML = `<b>/${c[0]}</b> · ${esc(c[1])}`;
  };
  cmds.addEventListener("mouseover", e => { const b = e.target.closest(".cmd"); if (b) pick(b); });
  cmds.addEventListener("focusin", e => { const b = e.target.closest(".cmd"); if (b) pick(b); });
  cmds.addEventListener("click", e => { const b = e.target.closest(".cmd"); if (b) pick(b); });
  pick(cmds.firstElementChild);

  // ------------------------------------------------------------ copy install commands
  $("#copy").addEventListener("click", async () => {
    const text = $("#installCode").textContent.replace(/^\$ /gm, "");
    try { await navigator.clipboard.writeText(text); $("#copy").textContent = "Copied"; } catch { $("#copy").textContent = "Select and copy"; }
    setTimeout(() => { $("#copy").textContent = "Copy"; }, 1800);
  });
})();
