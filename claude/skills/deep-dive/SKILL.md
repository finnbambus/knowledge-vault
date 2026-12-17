---
name: deep-dive
description: "Deep-dive one topic card: its core truths, every course and project it appears in, and its connected cards."
argument-hint: "<card>"
disable-model-invocation: true
---

Load and follow the `tutor` skill (`.claude/skills/tutor/SKILL.md`) for the whole session: its principles, session shape, question rules and log format apply.


# /deep-dive $ARGUMENTS

1. `python3 _meta/scripts/tutor.py card "$ARGUMENTS"`, then read the card, every lecture note in `introduced_in` / `also_in`, its projects, and skim its connected cards.
2. `tutor.py start deep-dive "$ARGUMENTS" --cards "$ARGUMENTS|<2–4 most important connected cards>"`.
3. Retrieval first ("tell me everything you remember about it, and where you met it"), then bracket the edge with graded questions.
4. Rebuild what didn't hold (unconditional truths → discovery path), then walk the connections: how it appears differently across their courses (B.Sc. vs M.Sc. framing), what each connected card adds, where the student used it in projects.
5. At least two Feynman rounds: the core, then the hardest connection. Finish with application questions (a new case, a calculation if the topic has one, a "what would change if…").
6. Allow at most two 🌐 outside additions that deepen it (verified with the `researcher` subagent).
7. Score the main card (and any connected card you genuinely tested) with `tutor.py review`, then `tutor.py finish`.
