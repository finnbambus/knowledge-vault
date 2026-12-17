---
name: less
description: "Mark a card as less interesting: it stays in reviews but comes up later in queues (the opposite of /star)."
argument-hint: "[card]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Run `python3 _meta/scripts/tutor.py interest "<$ARGUMENTS or the current card>" less` and confirm in one line. The card is not removed: due reviews still come back, just behind other cards, and new less-interesting cards are picked rarely. If we were in the middle of that card, finish it briefly or move on, as the student prefers.
