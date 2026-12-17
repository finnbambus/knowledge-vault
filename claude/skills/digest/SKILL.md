---
name: digest
description: "Digest lecture notes theme by theme: the student summarises each theme in their own words (or, in assisted mode, recaps the main points and you write the full summary), you correct it and save it straight into the lecture note (processing into cards is a separate step: /process). No argument: today's lectures. A lecture name: that lecture. A date: that day. Add 'assisted' for the quicker mode."
argument-hint: "[lecture | date | yesterday] [assisted]"
disable-model-invocation: true
---

Load the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for its tone and the no-permission-prompt workflow (draft text in `_meta/tmp/log.md`, then `--file`). Nothing is graded here, and **the live canvas is not used**: no `canvas` calls, no "Your answer" box. Everything happens in the terminal, and the output goes straight into the lecture note.

# /digest — summarise your own lecture notes, one theme at a time

The student writes outline notes (bullets) in class. A digest turns them into a summary **in their own words**: you ask them to summarise one theme (one `###` heading of their notes), the student writes it, you correct and complete it, and the corrected version goes into the lecture note's `## Summary` right away. Then the next theme. You steer and correct; the student writes.

Progress is saved after every theme: the corrected text is in the note, and the hidden `%% digest … %%` marker moves past that theme (the dashboard's digest bar and the next `/digest` start there). If the session stops at any point, nothing the student wrote is lost.

## 0. Full or assisted

Two ways to digest; they save the same way (step 4) and move progress the same way.

- **Full** (default): the student writes each theme's summary in their own words, you correct and complete it. Slower, the strongest for learning.
- **Assisted** (time saver): the student recaps each theme's **main points only**, in a few words or bullets (2–4 points), and **you write the coherent summary**, filling in the details, definitions, numbers and examples from their notes and slides around their points.

If `$ARGUMENTS` contains `assisted` (or `quick`), use assisted and drop that word from the lecture/date argument. Otherwise ask once at the start, one line: *"Full digest (you write each theme) or assisted (you give the main points, I write it out)?"* The student can switch at any theme ("assist this one", "I'll write this one").

## 1. Pick the lectures

- **`$ARGUMENTS` empty → day mode, today.** `python3 _meta/scripts/tutor.py digest-day`. If it lists lectures, name them in one line and start with the first. If nothing is due today, it lists recent days with undigested notes: ask which.
- **A date or `yesterday`** → `tutor.py digest-day <date>`.
- **Anything else → lecture mode:** `$ARGUMENTS` names a lecture (full name or a unique part). Use it with `digest-show`; if ambiguous, ask which.

Record the study time quietly: `python3 _meta/scripts/tutor.py start digest "Digest" --lectures "A|B"` once at the start, `finish` once at the end. That session note is only a time record; don't write to it during the session and don't point them to it.

## 2. Per lecture: theme by theme

1. **Read.** `tutor.py digest-show "<lecture>"` prints the notes still to digest, the summary so far, the **themes still to go** (their note headings, in order) and their capture marks (`?` didn't get it, `!` exam-relevant, `=` a definition the student wrote down — any line with an `=` outside an equation, `=>` links to a card). Read the notes closely; for each theme build a private checklist of the points that carry a fact, definition, mechanism, formula, number or example. Every `=` definition line is on the checklist: the summary must keep that definition, exactly and correctly (check it against the slides). Skim the slides (`note_tool.py slides`) only where a bullet is too terse. Refer to slide pages as `p.12`.
2. **Ask for the next theme.** One short line: the lecture and the theme, e.g. *"L02 Population dynamics — first theme: Logistic growth. Summarise it in your own words."* If the theme has `?` lines, clear those up in one or two sentences first. Don't give the content away.
3. **The student writes their summary of the theme.** Then correct it, in one reply:
   - **Corrections**: each factual error, one line each (what the student wrote → what's right, with the note or `p.12` as source).
   - **Missing**: the checklist points the student left out, in a few words each. If a **major** point is missing (a key concept, a core mechanism, a result the rest builds on), ask them to add that one in their words before you save; minor ones you add yourself.
   - Keep it short. No grading, no praise paragraphs.
4. **Save the corrected theme at once.** Write the corrected and completed version: their wording and voice, their language (the note's `language`), grammar and order fixed, errors corrected, missing minor points added briefly from their notes/slides, formulas in LaTeX as in their notes, no material that is in neither. **Always flowing prose**: full sentences joined into short paragraphs, never bullet points, numbered lists or fragments, even when their answer or their notes were bullets (turn them into sentences that connect the points). No heading (the tool adds `#### <theme>`). Draft it to `_meta/tmp/log.md`, then:
   `python3 _meta/scripts/tutor.py digest-theme "<lecture>" --theme "<theme heading>" --file _meta/tmp/log.md`
   It goes into today's `### Part N · <date>` under `## Summary` as `#### <theme>`, and progress moves past that theme. Show them the saved text in the terminal and offer one line: *"Saved. Change anything?"* If the student wants changes, run `digest-theme` again with the same `--theme`: it replaces that block (and never moves progress back).
5. **Next theme** (step 2) until the lecture's notes are done or the student stops. Small themes may be grouped: ask for two at once, save each with its own `digest-theme` call.
**Assisted theme** (instead of steps 2–4):
   - Ask for the theme's main points: *"L02 · Essential Biodiversity Variables — the main points, a few words each."* Clear up `?` lines first, as in full mode.
   - The student gives 2–4 points. Check them in one short reply: wrong points corrected (with `p.12` or the note as source); if the student missed a **major** point, name it in a few words and ask whether that's right before you write (one line, no lecture).
   - Write the full theme summary yourself: their points as the backbone and in their order, joined into flowing prose (same rules as step 4: their language, their notes' terms and formulas, the `=` definitions kept exact, nothing that is in neither their notes nor the slides). Fill in what makes it coherent: the definitions, the mechanism between their points, the key numbers and one example. Keep it about as long as a full-mode theme, not longer.
   - Save it with `digest-theme` exactly as in step 4, show it, and offer one line: *"Saved (assisted). Change anything?"*
   - The digest check (step 6) matters more after assisted themes: ask at least one question on a detail you filled in.

6. **When the lecture is fully digested**, optionally the digest check: three quick retrieval questions on today's themes, one at a time, short answers, no hints (at least one from a `!` line if any). Then `tutor.py digest-check "<lecture>" <right 0-3>`. The student can say "skip check".

**Stopping early** is always safe: every theme the student finished is already saved. Say in one line where the next digest will pick up ("Next time: Taxonomic diversity").

## 3. Digested → processed (a separate step)

Digest only summarises. Processing (topic cards, slide digest) is its own step, from the dashboard's **Process** button on a fully digested lecture (copies `/process <lecture>`). Don't process unless the student explicitly asks; then follow `.claude/skills/process/SKILL.md` (the summary is their own, `ai_summary` is `null`; you may smooth transitions between parts and themes, but don't rewrite them).

## 4. Next lecture, then wrap up

In day mode, move to the next lecture with one line. At the end, `finish` the session with a two-line closing summary (lectures and themes digested, which of them assisted, where each continues). Mention `/recap` or `/review` only if natural.

## AI-only processing (backup)

When the student has no time to digest, `/process <lecture>` (the dashboard's "AI only" button) processes a finished lecture without them; it writes an AI summary when their notes have none. A later `/digest` of that lecture is still possible but is not needed.
