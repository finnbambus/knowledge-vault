---
name: learn
description: "Teach a new topic from scratch (the original teach workflow): probe, plan, teach. Anchored in the vault where it overlaps."
argument-hint: "<topic or question>"
disable-model-invocation: true
---

Load and follow the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for the whole session: its principles, session shape, question rules and log format apply.


# /learn $ARGUMENTS

The original amosblomqvist/learn teaching process, for something the student wants to understand that is new or only partly in the vault.

1. Search the vault first: `grep -ril` in `Topics/` and the lecture notes for the topic and its synonyms; list what the student already has, which is their foundation.
2. `tutor.py start learn "$ARGUMENTS" --cards "<related existing cards>"`.
3. **Probe**: (a) their level, with graded questions bracketing the edge on every strand the lesson needs; (b) their goal, with AskUserQuestion until it is concrete (no right answer here).
4. **Plan**: scope the field with the `researcher` subagent (core concepts, real first principles, standard framings, gotchas). Present the approach in prose plus a small mermaid dependency map in the log (unconditional truths at the roots, their goal as the sink). Stress-test the roots, then **wait for their okay**.
5. **Teach**: node by node, motivate → establish → connect → check, Socratic or expository as fits. Connect every node to existing cards where possible. Feynman round at the end.
6. Offer to save the result as new topic cards (only on their yes, in the vault's card format, then `connect.py relate` to the existing cards). `tutor.py finish`.
