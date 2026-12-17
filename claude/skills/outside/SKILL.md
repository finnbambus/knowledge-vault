---
name: outside
description: "Bring in one verified piece of outside knowledge on the current card (marked 🌐 with source)."
argument-hint: "[angle]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Brief the `researcher` subagent for one valuable piece of outside knowledge on the current card ($ARGUMENTS as the angle: recent finding, real case, updated numbers, controversy). Teach it anchored to a core truth the student holds, mark it 🌐 with the source in the log, and check it with one question. Offer to add it to the card (only on their yes).
