// The demo's Claude Code pane: a scripted stand-in for the tutor skill. It cannot think, but it does what the real
// tutor does to the vault: it writes the same frontmatter and notes, so the real plugin and dashboard react to it.
(() => {
  "use strict";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const wait = (ms) => new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? Math.min(ms, 120) : ms));
  const LECTURE = "Population Ecology L08 - Harvesting";
  const LPATH = "Degrees/M.Sc. Ecology/Semester 3 (WS 2026-27)/Population Ecology/" + LECTURE + ".md";
  const NEW_CARDS = {
    "Surplus production": {
      one: "The growth a stock adds each year beyond what it needs to stay the same size.",
      truths: ["Surplus production is largest at half the carrying capacity.", "Taking exactly the surplus keeps the stock steady.", "It is zero at K and near zero for a tiny stock."],
      related: ["Maximum sustainable yield", "Logistic growth", "Carrying capacity"],
    },
    "Harvest control rules": {
      one: "Rules that set the catch from the state of the stock, decided before the season.",
      truths: ["Quotas limit the catch, effort controls limit the fishing.", "A rule cuts the catch as the stock falls below a threshold.", "Rules agreed in advance leave room for error that MSY does not."],
      related: ["Maximum sustainable yield", "Surplus production"],
    },
  };

  function Tutor(sim) {
    const host = sim.right; host.innerHTML = "";
    host.classList.add("cc");
    const head = host.appendChild(document.createElement("div")); head.className = "cc-head";
    head.innerHTML = `<span class="cc-star">✻</span><span><b>Claude Code</b><br><span class="cc-dim">tutor skill · Demo vault</span></span>`;
    const log = host.appendChild(document.createElement("div")); log.className = "cc-log";
    const form = host.appendChild(document.createElement("form")); form.className = "cc-input";
    form.innerHTML = `<span class="cc-caret">&gt;</span><input type="text" aria-label="Type a tutor command" placeholder="Try /review" autocomplete="off" spellcheck="false"><button type="submit" class="cc-run">Run</button>`;
    const input = form.querySelector("input");
    let busy = false, answerHook = null;
    const T = { busy: () => busy, sim };

    // ---------------------------------------------------------------- output
    const add = (cls, html) => { const d = document.createElement("div"); d.className = "cc-line " + cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; };
    const user = (t) => add("cc-user", esc(t));
    const say = async (t, ms = 350) => { add("cc-say", "⏺ " + t); await wait(ms); };
    const tool = async (name, arg, out) => {
      const d = add("cc-tool", `⏺ <b>${esc(name)}</b>(<span class="cc-arg">${esc(arg)}</span>)`);
      await wait(500);
      if (out) d.insertAdjacentHTML("beforeend", `<div class="cc-out">⎿ ${out}</div>`);
      log.scrollTop = log.scrollHeight; await wait(250);
    };
    const think = async (label = "Thinking", ms = 900) => {
      const d = add("cc-think", `<span class="cc-spin">✻</span> ${esc(label)}…`);
      await wait(ms); d.remove();
    };
    // AskUserQuestion: numbered options, click one (or type its number)
    const ask = (q, options) => new Promise((resolve) => {
      const box = add("cc-ask", `<div class="cc-q">${q}</div>`);
      options.forEach((o, i) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "cc-opt";
        b.innerHTML = `<span class="cc-n">${i + 1}.</span> ${esc(o)}`;
        b.addEventListener("click", () => pick(i));
        box.appendChild(b);
      });
      const pick = (i) => {
        if (!answerHook) return; answerHook = null;
        box.querySelectorAll(".cc-opt").forEach((b, j) => { b.disabled = true; b.classList.toggle("is-picked", j === i); });
        resolve(i);
      };
      answerHook = (txt) => { const n = parseInt(txt, 10); if (n >= 1 && n <= options.length) { pick(n - 1); return true; } return false; };
      log.scrollTop = log.scrollHeight;
    });

    // ---------------------------------------------------------------- vault edits, like the real scripts
    const today = sim.today;
    const fileText = (p) => sim.read(p) || "";
    const setLine = async (path, key, value) => {
      const t = fileText(path), re = new RegExp(`^${key}:.*$`, "m"), line = `${key}: ${value}`;
      await sim.write(path, re.test(t) ? t.replace(re, line) : t.replace(/^---\n/, `---\n${line}\n`));
    };
    const fmOf = (path) => sim.app.metadataCache.getCache(path)?.frontmatter || {};
    const card = (title) => "Topics/" + title + ".md";
    const truthsOf = (title) => (fileText(card(title)).match(/## Core truths\n\n((?:- .*\n)+)/) || [, ""])[1].split("\n").filter(Boolean).map((l) => l.slice(2));
    const addListItem = async (path, section, item) => {
      const t = fileText(path); if (t.includes(`- ${item}\n`)) return;
      const re = new RegExp(`(## ${section}\\n\\n(?:- .*\\n)*)`);
      await sim.write(path, re.test(t) ? t.replace(re, (m) => m + `- ${item}\n`) : t + `\n## ${section}\n\n- ${item}\n`);
    };
    const addToList = async (path, key, item) => {
      const fm = fmOf(path), list = [].concat(fm[key] || []); if (list.includes(item)) return;
      list.push(item); await setLine(path, key, JSON.stringify(list));
    };
    const isOpen = (p) => sim.leaf.view.file && sim.leaf.view.file.path === p;
    const show = async (p) => { if (isOpen(p)) await sim.rerender(); else await sim.open(p); };
    // the scheduler: first pass 3 / 5 / 7 days by score, then the interval grows with the ease; below 7 it comes back tomorrow
    function schedule(title, q) {
      const fm = fmOf(card(title)), n = +fm.review_count || 0, prev = +fm.review_interval_days || 0;
      let iv = q < 7 ? 1 : n === 0 || !prev ? (q >= 13 ? 7 : q >= 10 ? 5 : 3) : Math.round(prev * (q >= 13 ? 2.6 : q >= 10 ? 2.2 : 1.6));
      return { n: n + 1, iv, due: sim.dayOffset(iv) };
    }
    async function score(title, q, session) {
      const s = schedule(title, q), p = card(title);
      await tool("Bash", `python3 _meta/scripts/tutor.py review "${title}" ${q} --session "${session}"`, `${esc(title)}: ${q}/15 → next review ${s.due} (interval ${s.iv} d, reviews ${s.n})`);
      for (const [k, v] of [["review_last_score", q], ["review_count", s.n], ["review_interval_days", s.iv], ["review_due", s.due], ["review_last", today]]) await setLine(p, k, v);
      return s;
    }

    // ---------------------------------------------------------------- commands
    async function digest() {
      if (fmOf(LPATH).digest_parts) { await say(`${esc(LECTURE.split(" - ")[1])} is digested already. Next: <code>/process</code> turns it into cards.`); return; }
      await show(LPATH);
      await tool("Bash", `python3 _meta/scripts/tutor.py digest-show "${LECTURE}"`, "Notes · 5 lines · 2 themes · nothing digested yet");
      await say("Digest of <b>L08 · Harvesting</b>, theme 1 of 2: <b>why the largest lasting catch sits at half of K</b>. Say it in your own words.");
      const a = await ask("Your summary of theme 1", ["Growth is fastest at K/2, so taking just that surplus keeps the stock where it is.", "The catch is biggest when the stock is biggest, so fish at K."]);
      await think("Reading your summary");
      if (a === 0) await say("Spot on. One addition: at K the surplus is zero, so fishing a full stock gives nothing back.");
      else await say("Not quite: at K births equal deaths, so there is no surplus to take. The surplus peaks at K/2. I've written it in with the fix marked.");
      await say("Theme 2, <b>quota versus effort control</b>, in assisted mode: I wrote it from your notes for you to check.");
      const summary = (a === 0 ? "Growth is fastest at K/2, so taking just that surplus keeps the stock where it is. At K the surplus is zero." : "~~The catch is biggest when the stock is biggest~~ The surplus peaks at K/2: at K births equal deaths, so a full stock gives no lasting catch.")
        + "\n\nQuotas cap the catch, effort controls cap the fishing; both need a margin below MSY.";
      let t = fileText(LPATH).replace(/## Summary\n\n/, `## Summary\n\n${summary}\n\n`).replace(/(## Notes\n\n(?:- .*\n)*)/, `$1\n%% digest ${today} · part 1 %%\n`);
      await sim.write(LPATH, t);
      await setLine(LPATH, "digest_parts", 2); await setLine(LPATH, "digested", today); await setLine(LPATH, "status", "digested");
      await tool("Bash", `python3 _meta/scripts/tutor.py digest-save "${LECTURE}" --file _meta/tmp/log.md`, "Summary part 1 saved · notes digested up to here");
      await show(LPATH);
      await say("Done. Your summary is in the note. Run <code>/process</code> to turn the lecture into cards.");
    }

    async function process() {
      if (fmOf(LPATH).processed === true) { await say("L08 is processed already: its pack is on the <b>This semester</b> tab."); return; }
      if (!fmOf(LPATH).digest_parts) { await say("L08 isn't digested yet, so I'll process it from the slides and your notes (AI-only)."); }
      await tool("Bash", 'python3 _meta/scripts/note_tool.py packet "Population Ecology"', "L08 Harvesting · notes 5 lines · digest 2 parts · slides 22 pages");
      await think("Reading the slides and your digest", 1300);
      await tool("Write", "_meta/tmp/L08.json", "2 new cards · 2 updated · 1 correction");
      for (const [title, c] of Object.entries(NEW_CARDS)) {
        const fm = ["---", "type: topic", "aliases: []", `introduced_in: "[[${LECTURE}]]"`, "also_in: []", 'courses: ["[[Population Ecology]]"]', "projects: []",
          `related: ${JSON.stringify(c.related.map((r) => `[[${r}]]`))}`, "origin: course", "interest: normal", "review_due:", "review_interval_days: 0",
          "review_last_score:", "review_count: 0", `created: ${today}`, "---"].join("\n");
        const body = `\n# ${title}\n\n**In one line:** ${c.one}\n\n## Core truths\n\n${c.truths.map((x) => "- " + x).join("\n")}\n\n## Where I met it\n\n- [[${LECTURE}]]\n\n## Connections\n\n${c.related.map((r) => `- [[${r}]]`).join("\n")}\n\n## Sessions\n\n_Linked session files appear in backlinks._\n`;
        await sim.write(card(title), fm + body);
      }
      for (const [old, links] of [["Maximum sustainable yield", ["Surplus production", "Harvest control rules"]], ["Logistic growth", ["Surplus production"]]]) {
        for (const l of links) { await addToList(card(old), "related", `[[${l}]]`); await addListItem(card(old), "Connections", `[[${l}]]`); }
      }
      await addToList(card("Maximum sustainable yield"), "also_in", `[[${LECTURE}]]`);
      await addListItem(card("Maximum sustainable yield"), "Where I met it", `[[${LECTURE}]]`);
      for (const [k, v] of [["topics", JSON.stringify(["[[Surplus production]]", "[[Harvest control rules]]", "[[Maximum sustainable yield]]"])], ["processed", true], ["processed_on", today], ["status", "done"]]) await setLine(LPATH, k, v);
      await tool("Bash", "python3 _meta/scripts/note_tool.py apply _meta/tmp/L08.json",
        "+ Surplus production (new)<br>+ Harvest control rules (new)<br>~ Maximum sustainable yield (also in L08, +2 links)<br>~ Logistic growth (+1 link)");
      await say("Two new cards, and two old ones from earlier lectures now link to them. They arrive as a sealed pack on the <b>This semester</b> tab.");
      window.__kvPacksShown = false;
      await sim.dashTab("semester");
    }

    async function review() {
      let st = null; try { st = JSON.parse(sim.read("_meta/dashboard/state.json")); } catch (e) {}
      if (!st?.queue?.cards?.length) { await sim.dashTab("review"); await wait(600); try { st = JSON.parse(sim.read("_meta/dashboard/state.json")); } catch (e) {} }
      const cards = (st?.queue?.cards || []).map((c) => c.title).filter((t) => sim.files.has(card(t))).slice(0, 3);
      if (!cards.length) { await say("Today's queue is empty. Come back tomorrow."); return; }
      const structure = st.queue.structure || "hub";
      const path = `Sessions/${today} Review.md`;
      const fm = (o) => "---\n" + Object.entries(o).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n---\n";
      const base = { type: "session", date: today, kind: "queue", structure, topics: JSON.stringify(cards.map((c) => `[[${c}]]`)), started: `"${today}T18:00"`, status: "running" };
      const scores = [];
      const write = async (current, line, now) => {
        const rows = scores.map(([c, q, s]) => `| [[${c}]] | ${q} | ${s.due} (${s.iv} d) |`).join("\n");
        await sim.write(path, fm({ ...base, status_line: `"${line}"`, current: current ? `"[[${current}]]"` : '""' })
          + `# Review\n\n_queue session · ${today}_ · ${structure}\n\n## Now\n\n${now || ""}\n\n## Your answer\n\n\n## Cards\n\n${cards.map((c) => `- [[${c}]]`).join("\n")}\n\n## Log\n\n## Scores\n\n| Card | Points | Next |\n|---|---|---|\n${rows}\n`);
        await show(path);
      };
      await tool("Bash", `python3 _meta/scripts/tutor.py start queue "Review" --structure ${structure} --cards "${cards.join("|")}"`, path);
      await write(cards[0], `Card 1 of ${cards.length} · warming up`, "");
      await say(`Today's ${structure}: <b>${cards.map(esc).join("</b>, <b>")}</b>. The canvas on the left follows along.`);
      const others = [...sim.files.keys()].filter((p) => p.startsWith("Topics/")).map((p) => p.slice(7, -3)).filter((t) => !cards.includes(t));
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i], truths = truthsOf(c);
        const right = truths[(i + 1) % Math.max(1, truths.length)] || truths[0];
        const wrong = others.filter((o) => !fileText(card(c)).includes(`[[${o}]]`)).sort(() => Math.random() - 0.5).slice(0, 2).map((o) => truthsOf(o)[0]).filter(Boolean);
        const opts = [right, ...wrong].sort(() => Math.random() - 0.5);
        const q = `<b>Q${i + 1}</b> Which of these belongs on the <b>${esc(c)}</b> card?`;
        await write(c, `Card ${i + 1} of ${cards.length} · asking about ${c}`, `**Q${i + 1}** Which of these belongs on the ${c} card?`);
        const a = await ask(q, opts);
        await think("Scoring");
        const ok = opts[a] === right, pts = ok ? 10 + Math.floor(Math.random() * 4) : 4 + Math.floor(Math.random() * 2);
        await say(ok ? `${pts}/15: right. ${esc(right)}` : `${pts}/15: that one is about another card. On <b>${esc(c)}</b>: ${esc(right)}`);
        const s = await score(c, pts, path); scores.push([c, pts, s]);
        await write(cards[i + 1] || "", i + 1 < cards.length ? `Card ${i + 2} of ${cards.length}` : "Wrapping up", "");
      }
      const avg = scores.reduce((a, x) => a + x[1], 0) / scores.length;
      await sim.write(path, fileText(path).replace(/status: running/, "status: complete").replace(/^---\n/, `---\nscore_avg: ${avg.toFixed(1)}\nminutes: 24\nended: "${today}T18:24"\n`));
      await tool("Bash", `python3 _meta/scripts/tutor.py finish "${path}" --file _meta/tmp/log.md`, `session saved · ø ${avg.toFixed(1)}/15 · 24 min`);
      await say("Done. Every card you answered now shows its points and the reviewed sheen on its seal, and comes back on its own date.");
      await sim.open(card(cards[0]));
    }

    async function deepDive(arg) {
      const c = arg && sim.files.has(card(arg)) ? arg : "Logistic growth";
      await show(card(c));
      const rel = [].concat(fmOf(card(c)).related || []).map((x) => String(x).replace(/^\[\[|\]\]$/g, ""));
      await tool("Bash", `python3 _meta/scripts/tutor.py card "${c}"`, `${rel.length} links · ${rel.slice(0, 4).map(esc).join(" · ")}`);
      await say(`Deep dive on <b>${esc(c)}</b>: the same idea shows up in courses years apart. Let's tie two of them together.`);
      if (c === "Logistic growth") {
        const a = await ask("Lotka–Volterra competition (Community Ecology, last year) is logistic growth for two species. What does the competitor add?",
          ["An extra term that lowers growth as the other species fills up the habitat.", "A second carrying capacity that adds to K.", "A delay between births and deaths."]);
        await think("Reading your answer");
        await say(a === 0 ? "Exactly: each species counts the other into its own crowding, weighted by α." : "Close, but the competitor counts against your own K: each species counts the other into its crowding, weighted by α.");
        await tool("Bash", 'python3 _meta/scripts/connect.py relate "Logistic growth" "Lotka–Volterra competition"', "mutual link in related + Connections");
        await addToList(card(c), "related", "[[Lotka–Volterra competition]]"); await addListItem(card(c), "Connections", "[[Lotka–Volterra competition]]");
        await show(card(c));
        await say("The link is on both cards now, so they'll come up together in a chain.");
      } else {
        await say(`Open questions on ${esc(c)} take free answers in the real tutor; this demo only scripts the dive on Logistic growth.`);
      }
    }

    async function setState(kind, arg) {
      const c = arg && sim.files.has(card(arg)) ? arg : (sim.leaf.view.file?.path.startsWith("Topics/") ? sim.leaf.view.file.basename : "Logistic growth");
      if (kind === "edge") {
        await show(card(c));
        await think("Searching current research", 1100);
        await say(`🌐 One verified outside piece for <b>${esc(c)}</b> goes on the card, past what your lectures covered. The card is now on your <b>frontier</b>.`);
        await tool("Bash", `python3 _meta/scripts/tutor.py beyond "${c}" --file _meta/tmp/log.md`, "1 fact added to Beyond my notes · marked frontier");
        await setLine(card(c), "frontier", true);
      } else {
        await tool("Bash", `python3 _meta/scripts/tutor.py interest "${c}" ${kind}`, `${esc(c)}: interest ${kind}`);
        await setLine(card(c), "interest", kind);
        await say({ starred: `★ <b>${esc(c)}</b> is starred: it comes first in queues and wears the holo foil.`, less: `↓ <b>${esc(c)}</b> comes up later from now on. Its seal fades.`, ignored: `⊘ <b>${esc(c)}</b> leaves the review queue.`, normal: `<b>${esc(c)}</b> is back to normal.` }[kind]);
      }
      await show(card(c));
    }

    const HELP = "In this demo the tutor knows <code>/review</code>, <code>/digest</code>, <code>/process</code>, <code>/deep-dive</code>, <code>/star</code>, <code>/less</code>, <code>/edge</code> and <code>/ignore</code>. The real one has 27 commands.";
    async function run(raw) {
      const txt = String(raw || "").trim(); if (!txt) return;
      if (answerHook && answerHook(txt)) return;
      if (busy) return;
      busy = true; host.classList.add("is-busy");
      user(txt);
      const [cmd, ...rest] = txt.split(/\s+/), arg = rest.join(" ");
      try {
        switch (cmd.toLowerCase()) {
          case "/review": await review(); break;
          case "/digest": await digest(); break;
          case "/process": await process(); break;
          case "/deep-dive": case "/recap": case "/connect": await deepDive(arg); break;
          case "/star": await setState("starred", arg); break;
          case "/less": await setState("less", arg); break;
          case "/ignore": await setState("ignored", arg); break;
          case "/edge": await setState("edge", arg); break;
          case "/help": await say(HELP); break;
          default: await say(txt.startsWith("/") ? HELP : "I'm a scripted demo, so I only follow commands. " + HELP);
        }
      } catch (e) { console.error(e); await say("Something went wrong in the demo: " + esc(e.message)); }
      busy = false; host.classList.remove("is-busy");
      T.onDone && T.onDone(cmd);
    }
    form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value; input.value = ""; run(v); });
    T.run = run;
    T.suggest = (cmd) => { input.value = cmd; form.classList.toggle("is-suggest", !!cmd); };
    T.clear = () => { log.innerHTML = ""; };
    T.intro = () => { add("cc-dim", "Paste a command from the dashboard or type one below."); };
    T.intro();
    return T;
  }
  window.KVTutor = Tutor;
})();
