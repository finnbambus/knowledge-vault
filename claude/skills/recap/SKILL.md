---
name: recap
description: "Recap a study day: recall what you learned (today or a given date), close the gaps, and build the day's summary together."
argument-hint: "[date | today | yesterday]"
disable-model-invocation: true
---

Load and follow the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for the whole session: its principles, question rules, log format and the no-permission-prompt workflow (draft in `_meta/tmp/log.md`, then `--file`) apply.


# /recap — what did I learn that day?

A recap is a short, retrieval-first look back over one day's sessions (default: today; with no session today, the latest day that had one). The goal is a summary of the day **built from the student's own recall**, not a re-teach of every card. Typically 15–25 minutes.

1. **Gather.** Run `python3 _meta/scripts/tutor.py day [date]`. It lists the day's sessions (path, kind, minutes, scores per card, log outline, summary), each card's one-liner and a ready `--cards "…"` string. Read the session logs it names (the `## Log` and `## Summary` sections) so you know what was actually taught, which misconceptions came up and which rebuilds happened. Do **not** show any of it yet.
2. **Start the log.** `python3 _meta/scripts/tutor.py start recap "<title>" --of <date> --cards "<from day>"`. Title: `Recap` when the date is today, otherwise `Recap of <date>`. The recap is linked to the day's sessions automatically and links back from them on `finish`.
3. **Free recall (blank page).** Ask: *"Without looking: what did you learn on <day>? Everything you can get out — the ideas, how they connect, anything that surprised you."* Let them answer fully; then one prompt for more (*"Anything else, e.g. about <session theme, not a card name>?"*). Log their answer condensed, in their words.
4. **Compare against the day.** Go through the day's cards and the key points from the logs (the core truths that were taught, rebuilds, corrected misconceptions). Sort them, briefly, into:
   - ✓ **recalled** (unprompted, correct),
   - ~ **partly / imprecise**,
   - ✗ **missing** (not mentioned),
   - ⚠ **misconception back** (an error corrected that day reappears — highest priority).
   Show this as a compact checklist in the chat and log it.
5. **Close the gaps (retrieval, not lecture).** For each ⚠ and ✗ (at most ~6, misconceptions first), ask one targeted cue question — the cue the session used, or the relation to a card the student did recall ("How does X connect to the <recalled idea>?"). Only if that fails, give the answer in one or two sentences tied to an unconditional truth, then ask them to restate it. Interleave across sessions rather than going card by card.
6. **One connecting question.** One synthesis question that needs ideas from at least two of the day's cards (or two sessions).
7. **Build the summary together.** Ask them to state the day's 3–5 key takeaways in one sentence each. Sharpen them (precision, correct terms, add the missing link) — keep their phrasing where it's right. Then write the final summary with `finish` (via the draft file) in this shape:

   ```markdown
   ### Day recap · <date>
   **Studied:** [[Session 1]] · [[Session 2]] — <cards, n> · <minutes total>

   **Key takeaways**
   1. …
   2. …

   **How it connects:** one or two sentences (or a small mermaid graph) linking the day's ideas.

   **Still shaky:** [[Card]] — what exactly; [[Card]] — …
   **Recall score:** recalled x / partly y / missing z of n key points.
   ```

8. **Scheduling.** A recap does not re-score cards by default (they were scored in their sessions). Exception: a card whose point was ✗ missing *and* still failed after the cue, or a ⚠ misconception that came back — then rescore it with `tutor.py review "<card>" <points> --session "<recap path>" --note "recap"` so it comes back within a couple of days. Say so in one line when you do.

Keep the energy up: this is a quick consolidation, not a second session. If the student wants to go deeper on one card, offer `/deep-dive <card>` after the recap is finished.
