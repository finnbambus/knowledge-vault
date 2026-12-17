---
name: edge
description: "Edge-knowledge session: start from a card the student knows and go beyond their notes with verified current research and adjacent ideas."
argument-hint: "<card>"
disable-model-invocation: true
---

Load and follow the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for the whole session: its principles, session shape, question rules and log format apply.


# /edge $ARGUMENTS

This is the one session type where outside material is the main course, but it is still anchored in their vault.

1. If `$ARGUMENTS` is empty, take `edge` from `python3 _meta/scripts/tutor.py today`.
2. Read the card and its links so you know exactly what the student already learned. `tutor.py start edge "<card> (edge)" --cards "<card>"`.
3. Quick retrieval check (3–4 questions) so you build on what the student really holds.
4. Brief the `researcher` subagent: what is new or contested about this topic (recent research, methods, numbers, policy, especially angles relevant to the student's field and thesis (`student` in `_meta/kv-config.json`)). Ask for sources.
5. Teach 2–4 edge items with the two principles: each one motivated, connected to a core truth the student holds, marked 🌐 with source. Check each with a question; one Feynman round at the end ("explain how the new finding changes the picture").
6. Offer, never force: new cards for anything worth keeping (create only on their yes, then `connect.py relate`), or new aliases or truths on the existing card.
7. **Reading list.** Write what the student learned beyond their notes to the card, one line per fact, each with its source (author year, journal or site): draft them in `_meta/tmp/log.md`, then `python3 _meta/scripts/tutor.py beyond "<card>" --file _meta/tmp/log.md`. It goes into the card's `## Beyond my notes` (dated) and marks the card as a frontier card (the strongest seal finish on the dashboard). Only facts the student engaged with and that you verified; no more than 4–6 per session.
8. `tutor.py review` the anchor card, then `tutor.py finish` with the sources listed.
