---
name: process
description: "Process a lecture (or a finished assignment's deliverable) into topic cards (slides digest, cards, conservative corrections, links) — after /digest, or AI-only as a backup."
argument-hint: "<lecture note name>"
disable-model-invocation: true
---

# /process $ARGUMENTS

Process the lecture note [[$ARGUMENTS]] into topic cards. Normally the lecture is already digested (`digest_parts` > 0, their own summary in `## Summary`): the dashboard's **Process** button sends it here after `/digest`. Without a digest this is the AI-only backup, and an AI summary is written when their notes have none.

0. If the lecture has `ignored: true` (set aside on the dashboard: no digest, processing or exam prep), say so and ask whether to process it anyway before doing anything.
1. Run `python3 _meta/scripts/tutor.py lecture-finish "$ARGUMENTS"` (marks it `status: finished` and files its slide PDFs under `Slides/<course>/`; safe to repeat). If the note looks like an unfinished draft (very short notes, dated today), ask them first.
2. Follow `_meta/process/WORKFLOW.md` with `python3 _meta/scripts/note_tool.py` (`topics`, `slides`, `apply`):
   - read the note completely and the **full** text of its slides;
   - write `_meta/process/work/$ARGUMENTS.json` with topics/cards (reuse existing titles; English titles, their terms as aliases), key_terms, a digest with page links, an ai_summary only if their notes are thin or have no summary (`null` when the Summary already has their own digest parts, `summary_source: own`), and conservative corrections of clear errors only;
   - run `apply`.
   - their **definition lines** (any line with an `=` outside an equation, e.g. `Biomass = dry weight per area`; the note shows them with an `=` mark) are definitions the student chose to write down: each one belongs on the card it defines, as a core truth or in its one-liner, in their terms (their term as an alias when it differs from the card title); check each against the slides and correct a wrong one through `corrections`.
3. Their `=>` lines in the notes (capture marks: `=> <card>` or `=> [[card]]`) name existing cards this lecture links to: relate the matching new cards to them first. Then link new cards to clearly related existing cards with `python3 _meta/scripts/connect.py relate "<A>" "<B>"`, then `python3 _meta/scripts/note_tool.py check` (expect 0 unresolved links).
**An assignment** (`type: assignment`, from the course card; its Process button has copied the finished report into the vault as `Slides/<course>/<assignment> - deliverable.pdf` and set it as `slides`): it becomes part of the course like a lecture. Skip step 1. In step 2 the source is the **deliverable** (read it completely: it is their own finished work, so cards follow what the student wrote and argued, with page links into it) plus the assignment note and the other notes in its folder (their drafts). Leave out `key_terms`, `digest` and `ai_summary`; `apply` writes the cards to `topics`, adds a "Linked topics" section and marks it `processed: true`. Steps 3 and 4 as usual. Never write to the assignment's folder outside the vault.

4. Report briefly: cards created and reused, corrections (old → new, why, page).
