---
name: source
description: "Show where the current point comes from in their notes and slides (with page links)."
argument-hint: "[point]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Show where $ARGUMENTS (default: the current point) comes from in their vault: the lecture note(s) and slide pages (`note_tool.py slides`), quoted briefly with `[[deck.pdf#page=N|p. N]]` links in the log, plus the card section it lives in. If the vault and the slides disagree, say so.
