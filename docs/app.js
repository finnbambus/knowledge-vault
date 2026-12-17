// Knowledge Vault product page: ticker, nav scramble, the card showcase, the live demo tour, counters, tutor commands.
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

  // ------------------------------------------------------------ the live demo: the real plugin and dashboard in a simulated Obsidian
  const LECT = "Degrees/M.Sc. Ecology/Semester 3 (WS 2026-27)/Population Ecology/Population Ecology L08 - Harvesting.md";
  let sim = null, tutor = null, booting = null;
  const thesis = async (on) => {
    const t = sim.read("_meta/dashboard/current.json"); if (!t) return;
    const c = JSON.parse(t); if (!!c.thesis?.on === on) return;
    c.thesis = { ...(c.thesis || {}), on }; await sim.write("_meta/dashboard/current.json", JSON.stringify(c, null, 2));
  };
  const tab = async (k) => { await thesis(false); await sim.dashTab(k); };
  const cardPath = (t) => `Topics/${t}.md`;
  const run = (cmd) => `<button class="try" type="button" data-run="${cmd}">Run ${cmd}</button>`;

  const STEPS = [
    { part: "The dashboard", tag: "Review", h: "Every day, a queue of linked cards.",
      p: "<p>The Review tab deals today's queue: three to five cards that link to each other, as a hub (one card and its neighbours) or a chain. Due cards and new ones are mixed. Draw a card for 15 more minutes, or reroll the deal.</p><p>Below it: an edge card that takes you past your notes, your activity, and recent sessions with their scores.</p><p><b>With the tutor:</b> Start session copies <code>/review</code> for Claude Code, which runs exactly this queue.</p>",
      go: () => tab("review"), cmd: "/review" },
    { tag: "This semester", h: "Lectures go in, cards come out.",
      p: "<p>This semester's courses as a carousel. Every lecture shows how far it got: draft, digested, processed. Exams count down, and the semester's numbers run along the ticker.</p><p><b>With the tutor:</b> <code>/digest</code> walks you through a lecture's notes, <code>/process</code> turns it into cards, <code>/exam</code> drills a course before its exam.</p>",
      go: () => tab("semester"), cmd: "/digest" },
    { tag: "Dailies", h: "Five small games, made from your cards.",
      p: "<p>Each game reads your own cards and links: find the secret card (Driftle), fill a chain of linked cards (Linkle), guess the numbers in your core truths (Magnitidal), spot a card from its links (Catfishing), click from card to card (Speedrun).</p><p>Streaks, holo cards and badges, and no AI needed.</p>",
      go: () => tab("dailies"), cmd: "" },
    { tag: "Explore", h: "The whole collection, in one place.",
      p: "<p>Every card you own, from every degree. Filter, search, and set a card's interest right on it: star it, mark it less interesting, or set it aside. The mastery map shows which areas are solid.</p><p><b>With the tutor:</b> the ↗ on any card copies <code>/deep-dive</code> for it.</p>",
      go: () => tab("explore"), cmd: "/deep-dive Logistic growth" },
    { part: "One lecture, all the way", tag: "Notes → /digest", h: "Take notes, then say them back.",
      p: `<p>Here is today's lecture, taken in Obsidian during class: messy is fine. The plugin gives lecture notes a header with the course, the date and their state.</p><p>Run <code>/digest</code>: you summarise each theme in your own words, the tutor corrects you, and your version goes into the note.</p>${run("/digest")}`,
      go: async () => { await thesis(false); await sim.open(LECT); }, cmd: "/digest" },
    { tag: "/process → a pack", h: "A processed lecture opens a pack.",
      p: `<p><code>/process</code> reads the slides and your digest and writes topic cards: new ones for new ideas, and links into the cards you already have, here into a lecture from a year ago.</p><p>The new cards come as a sealed pack on the semester tab. Click it to tear it open.</p>${run("/process")}`,
      go: async () => { await thesis(false); if (sim.read(LECT)?.includes("processed: true")) await sim.dashTab("semester"); else await sim.open(LECT); }, cmd: "/process" },
    { tag: "A card", h: "One card, one idea.",
      p: "<p>A card holds an idea in one line and a few core truths, then where you met it and what it connects to. Its seal is drawn from its title, so every card has its own.</p><p>The facts beside it say when it comes back. The buttons star it, fade it, set it aside or start a deep dive.</p>",
      go: async () => { await thesis(false); await sim.open(sim.files.has(cardPath("Surplus production")) ? cardPath("Surplus production") : cardPath("Maximum sustainable yield")); }, cmd: "/star" },
    { tag: "/review", h: "The tutor quizzes you, the cards keep score.",
      p: `<p>Run <code>/review</code>. The session note opens as a live canvas next to the tutor: the queue's cards in a row, the current one raised. Answer in the tutor's menu.</p><p>Each answer stamps points on the card, sets the day it comes back, and puts a sheen on its seal.</p>${run("/review")}`,
      go: () => tab("review"), cmd: "/review" },
    { tag: "Recap across years", h: "Tie your notes together.",
      p: `<p>A deep dive follows one card through every course it appears in. Here, logistic growth from this semester meets competition from last year, and the tutor links the two cards.</p><p>From then on they're dealt together, so the next review connects them again.</p>${run("/deep-dive Logistic growth")}`,
      go: async () => { await thesis(false); await sim.open(cardPath("Logistic growth")); }, cmd: "/deep-dive Logistic growth" },
    { tag: "Finishes", h: "Cards show how you study them.",
      p: `<ul><li><b>Reviewed:</b> a sheen on the seal, points on the card.</li><li><b>Starred:</b> holo foil, first in every queue.</li><li><b>Frontier:</b> a foil rim, after <code>/edge</code> took it past your notes.</li><li><b>Less interesting:</b> a worn seal, later in queues.</li><li><b>Ignored:</b> a red shine, out of reviews.</li></ul>${run("/star Logistic growth")} ${run("/edge Logistic growth")}`,
      go: async () => { await thesis(false); await sim.open(cardPath("Logistic growth")); }, cmd: "/star Logistic growth" },
    { tag: "A daily game", h: "Two minutes with Magnitidal.",
      p: "<p>Magnitidal takes the numbers out of your core truths and asks you to guess them. Slide, lock in, and see how close you got. A perfect run turns its cards holo.</p><p>It's the real game, running on the demo cards: try it.</p>",
      go: async () => { await thesis(false); await sim.open("Dailies/Magnitidal.md"); }, cmd: "" },
    { tag: "Pocket", h: "Review on the train.",
      p: "<p>Pocket opens on your phone through your synced vault: a daily round of “which card is this?” and a list to browse. No AI, no setup.</p><p>It only writes answer files, so the phone never fights the computer over a card. Back at the computer, the answers count lightly into the schedule.</p>",
      go: async () => { await thesis(false); await sim.open("Pocket.md"); }, cmd: "" },
    { tag: "Thesis mode", h: "Then write the thesis in the same place.",
      p: "<p>When the coursework is done, the semester tab turns into your thesis: sections with deadlines and to-dos, a plan on a timeline, words and hours per section.</p><p>Build turns every section's manuscript into Typst and compiles one PDF.</p>",
      go: async () => { await thesis(true); await sim.dashTab("semester"); }, cmd: "" },
  ];

  const stepsEl = $("#steps"), bars = $("#bars");
  stepsEl.innerHTML = STEPS.map((s, i) => `<li class="step" data-i="${i}">${s.part ? `<p class="part">${s.part}</p>` : ""}<p class="eyebrow"><span class="num">${String(i + 1).padStart(2, "0")} /</span> ${s.tag}</p><h3>${s.h}</h3>${s.p}</li>`).join("");
  bars.innerHTML = STEPS.map((_, i) => `<i data-i="${i}" title="Step ${i + 1}"></i>`).join("");
  let cur = -1, want = 0, going = Promise.resolve();

  function fit() {
    const h = $("#sim"); if (!h) return;
    h.classList.toggle("is-narrow", h.clientWidth < 720);
  }
  addEventListener("resize", fit); fit();

  async function boot() {
    if (booting) return booting;
    booting = (async () => {
      try { localStorage.setItem("kv-dash-tab", "review"); } catch (e) {}
      sim = await KVSim.boot({ base: "app/vault/", host: $("#sim"), side: false });
      tutor = KVTutor(sim);
      $("#simLoading").classList.add("is-done");
      buildShowcase();
      fit();
    })().catch((e) => { console.error(e); $("#simLoading").textContent = "The demo could not load in this browser."; });
    return booting;
  }

  function show(i) {
    want = i;
    document.querySelectorAll(".step").forEach((el, j) => el.classList.toggle("on", j === i));
    bars.querySelectorAll("i").forEach((b, j) => { b.className = j < i ? "done" : j === i ? "on" : ""; });
    $("#stepCount").textContent = `Step ${String(i + 1).padStart(2, "0")} / ${STEPS.length}`;
    const s = STEPS[i];
    $("#cap").innerHTML = `${s.part ? `<p class="part">${s.part}</p>` : ""}<p class="eyebrow"><span class="num">${String(i + 1).padStart(2, "0")} /</span> ${s.tag}</p><h3>${s.h}</h3>${s.p}`;
    $("#prev").disabled = i === 0; $("#next").disabled = i === STEPS.length - 1;
    // one scene change at a time; a newer step wins, and nothing changes under a running tutor command
    going = going.then(async () => {
      await boot(); if (!sim || want !== i || cur === i) return;
      if (tutor.busy()) return;
      cur = i;
      document.querySelectorAll(".kv-pack-overlay").forEach((x) => x.remove());
      try { await s.go(); } catch (e) { console.error(e); }
      tutor.suggest(s.cmd);
      $("#winPath").textContent = "Demo vault · " + (sim.leaf.view.file ? sim.leaf.view.file.basename : "Obsidian");
    });
  }
  // buttons inside a step run the tutor
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-run]"); if (!b) return;
    await boot(); if (!tutor || tutor.busy()) return;
    if (matchMedia("(min-width: 901px)").matches) $("#win").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    tutor.run(b.dataset.run);
  });
  $("#reset").addEventListener("click", () => location.reload());

  const wide = () => matchMedia("(min-width: 901px)").matches;
  const go = (i) => {
    i = Math.max(0, Math.min(STEPS.length - 1, i));
    if (wide()) stepsEl.children[i].scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    show(i);
  };
  $("#prev").addEventListener("click", () => go(want - 1));
  $("#next").addEventListener("click", () => go(want + 1));
  bars.addEventListener("click", (e) => { const b = e.target.closest("i"); if (b) go(+b.dataset.i); });
  const io = new IntersectionObserver((entries) => {
    if (!wide()) return;
    entries.forEach((en) => { if (en.isIntersecting) show(+en.target.dataset.i); });
  }, { rootMargin: "-45% 0px -45% 0px" });
  stepsEl.querySelectorAll(".step").forEach((el) => io.observe(el));
  show(0);
  // load the demo once the page is idle (or as soon as the cards or the tour come near)
  const near = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { near.disconnect(); boot(); } }, { rootMargin: "600px" });
  near.observe($("#cards")); near.observe($("#tour"));
  setTimeout(() => (window.requestIdleCallback || setTimeout)(() => boot()), 1500);

  // ------------------------------------------------------------ the card showcase: real cards, decorated by the plugin
  function buildShowcase() {
    const box = $("#showcase"); if (!box || !window.kvt) return;
    const items = [
      ["pack", "Sealed", "a processed lecture"],
      ["normal", "New", "fresh from a pack", "Surplus production", null, "Population Ecology"],
      ["reviewed", "Reviewed", "points and a sheen", "Carrying capacity", 11, "Introduction to Ecology"],
      ["starred", "Starred", "holo foil", "Trophic cascade", 14, "Introduction to Ecology"],
      ["frontier", "Frontier", "a foil rim, via /edge", "Metapopulation", 8, "Population Ecology"],
      ["less", "Less interesting", "a worn seal", "Succession", 6, "Introduction to Ecology"],
      ["ignored", "Ignored", "out of reviews", "Osmoregulation", null, "Animal Physiology"],
    ];
    box.innerHTML = "";
    for (const [state, label, sub, title, pts, course] of items) {
      const fig = document.createElement("figure");
      if (state === "pack") { fig.innerHTML = `<img class="pack" src="assets/pack.png" alt="A sealed card pack" width="150" height="214">`; }
      else {
        const c = document.createElement("div"); c.className = "kv-note-card";
        c.innerHTML = `<div class="kv-note-card-top"><div class="kv-note-card-meta">${state === "ignored" ? "B.Sc." : "M.Sc."}</div></div><div class="kv-note-card-title">${esc(title)}</div>${pts != null ? `<div class="kv-note-card-pts">${pts}</div>` : ""}<div class="kv-note-card-courses">${esc(course)}</div>`;
        window.kvt.decorate(c, title, state, c.querySelector(".kv-note-card-top"));
        fig.appendChild(c);
      }
      fig.insertAdjacentHTML("beforeend", `<figcaption><b>${label}</b>${sub}</figcaption>`);
      box.appendChild(fig);
    }
  }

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
