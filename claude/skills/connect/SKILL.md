---
name: connect
description: "Connect the current card to another card, course, project or their thesis."
argument-hint: "[card | course | project]"
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Connect the current card to $ARGUMENTS (default: the most useful link among its `related` cards, their projects, or their thesis context (`student` in `_meta/kv-config.json`)). Ask them first how the two relate; then make the real relation explicit (mechanism, cause → effect, method → application, part → whole, same idea in another course or degree) and test it with one bridge question.
