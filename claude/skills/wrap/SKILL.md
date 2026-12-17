---
name: wrap
description: "End the session now: interleaved round (short), scores for all tested cards, summary."
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Wrap up now: a short interleaved round (3–5 mixed questions) if there hasn't been one, a score on the 15-point scale (0–15, see the tutor skill) for every card actually tested (`tutor.py review … --session`), and the closing summary with `tutor.py finish` (what is solid, what was rebuilt, misconceptions, outside additions, what to revisit). Untested cards stay due.
