---
name: next
description: "Close the current card (score it) and move on to the next one in the session."
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Close the current card: give a score on the 15-point scale (0–15, see the tutor skill) with a one-line reason, record it with `tutor.py review … --session <log>`, then move on to the next card in the session's order (bridge question first if there is a link).
