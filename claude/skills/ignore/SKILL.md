---
name: ignore
description: "Ignore a card (it leaves the review queue)."
argument-hint: "[card]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Run `python3 _meta/scripts/tutor.py interest "<$ARGUMENTS or the current card>" ignored` and confirm in one line. If we were in the middle of that card, move on to the next.
