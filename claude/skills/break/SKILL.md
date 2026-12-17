---
name: break
description: "Pause the session (time stops counting); /break again resumes where it stopped."
disable-model-invocation: true
---

Steering command inside a tutor session; keep following the `tutor` skill.

Run `python3 _meta/scripts/tutor.py break "<log path>"`. It toggles: the first call starts a break, the next call ends it, and break minutes are left out of the session's study time.

- **Starting a break** (output says "break started"): set the canvas status to `⏸ Break since HH:MM · /break to resume` with `tutor.py canvas "<log>" status "…"`. Tell them in one line that the clock is paused and where you stopped (the open question or the next card). Then stop and wait; don't ask anything new.
- **Ending a break** (output says "break ended"): restore the status line, give one line on how long the break was, then repeat the open question (or the next card's question) word for word so the student can pick up straight away.

If no session is running, say so; there is nothing to pause.
