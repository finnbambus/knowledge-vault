---
name: map
description: "Draw the dependency map of the current topic or session as a small mermaid graph in the session log."
argument-hint: "[topic]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Draw a small ```mermaid``` dependency map of $ARGUMENTS (default: the current session's cards) in the session log: unconditional truths at the roots, derived nodes above them, cards as nodes, real relations as edge labels. Few nodes, short labels. Walk them through it in two or three sentences.
