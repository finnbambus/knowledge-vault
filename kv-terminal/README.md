# kv-terminal

A Claude Code mod for tutor sessions in this vault. It only wakes up when Claude Code runs in a folder with `_meta/scripts/tutor.py`.

- **Leader above the prompt** while a session runs: session type, card n of m, minutes; the card and the session log as links (open in Obsidian); the question from the canvas's Now block; a 15-dot meter for the card (last score before the session, then today's score, and the confidence you picked); a dot strip of all cards in the session.
- **Digest mode:** the lecture as a link and a 20-dot bar showing how much of its Notes is digested (words before the last `%% digest … %%` marker), plus the words still to go.
- **One-key replies** (type the digit into the empty prompt and pause):
  review: `1` hint · `2` don't know · `3` answered in file ("see canvas")
  digest: `1` hint · `2` skip this point · `3` answered in file · `4` done
  Confidence stays in the tutor's own question dialog, which already takes one key.
- **Quiet tool rows:** tutor.py calls, card and lecture reads, and drafts to `_meta/tmp/` show as one dim line each (`· scored Sponges: 11/15`). Errors and every other tool show as usual; ctrl+o shows everything.
- **A bit of personality:** spinner words ("Reading your answer", "Checking the slides"), a turn footer with the card or digest progress, toasts on start, on each score and at the end.

Everything is read from the session log and the lecture note that tutor.py writes, so the skills are unchanged.

## Install (once)

In Claude Code, in the vault:

```
/plugin marketplace add "<path to your vault>/_meta/kv-terminal"
/plugin install kv-terminal@knowledge-vault
```

The plugin is read from this folder, so after editing it run `/reload-plugins`. Needs Claude Code 2.1.287 or newer (`claude --version`).

## Check

`claude plugin validate _meta/kv-terminal` and `claude plugin test _meta/kv-terminal` (7 tests).
