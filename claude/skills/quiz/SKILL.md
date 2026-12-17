---
name: quiz
description: "Run a burst of graded multiple-choice questions on the current card(s) or a given topic."
argument-hint: "[n] [card or topic]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Run a burst of graded questions ($ARGUMENTS; default 5 questions on the current card or cards) with AskUserQuestion, following the tutor's option-construction rules. Adapt the difficulty after each answer to bracket their edge. Grade each with ✓/✗, the correct answer and a short explanation; log questions and results.
