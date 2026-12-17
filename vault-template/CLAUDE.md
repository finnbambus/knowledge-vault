# Knowledge vault — orientation for Claude Code

This is a study vault (Obsidian): course notes of past and current degrees, interlinked topic cards, projects and slides. The student uses it mainly through `Dashboard.md` and a Claude Code session running beside it.

## The student

<!-- The tutor skills read this section: who they are teaching and how. Fill it in. -->
- Name and how to address them: <name>, <pronouns>.
- Studies: <degree(s), field, years>.
- Thesis or main project: <topic>, if any; the tutor connects cards to it.
- Field angle: <the kind of examples and outside research that fit, e.g. agencies and journals of the field>.

## Layout

- `Topics/` — topic cards (one concept each): `**In one line:**`, `## Core truths`, `## Where I met it`, `## Connections`, `## Sessions`. Frontmatter holds `aliases`, `introduced_in`, `also_in`, `courses`, `projects`, `related`, `interest` (starred/normal/less/ignored; *less* lowers queue priority without removing the card) and the review fields `review_due`, `review_interval_days`, `review_last_score`, `review_count`, `review_ease`.
- `Degrees/<degree>/<semester>/<course>/` — course note `<course>.md` and lecture notes `<course> Lxx - <title>.md` (sections: Summary, Notes, Key terms, Seed cards, Slides digest, Corrections). Current-semester lectures go draft → digested → processed: `/digest` has the student summarise their notes themselves (parts under `## Summary`, `digest_parts`/`digested` in the frontmatter, hidden `%% digest … %%` markers in the notes; never remove those markers; notes after the last marker = partly digested); `/process` then turns a digested lecture into cards (or AI-only, without a digest).
- `Projects/<name>/` — project notes and their files. `Slides/<course>/` — slide PDFs; their text is in `_meta/slides-text/` (read with `note_tool.py slides`).
- `Sessions/` — one log per tutoring session (written via `tutor.py`); `kind: recap` logs summarise a day and link to its sessions (`recap_of`).
- `Study.md` — the study panel (cards of the current session), opened by the dashboard's start buttons; `Dashboard.md` — the dashboard. The `kv-tools` plugin styles `Topics/` cards and maps the daily-note button to the last session.
- `Pocket.md` — the phone mode (no AI): a daily multiple-choice review and Explore. It only writes `_meta/pocket/answers/answers-<date>.json` (the one folder that syncs phone → Mac); `tutor.py pocket` (run by itself before today/start/day) counts those answers lightly into `review_due`.
- `_meta/` — scripts, dashboard code, `/process` workflow (`_meta/process/`). Not for the student to read.
- Lecture, course and assignment notes carry `processed: true|false` (turned into cards by `/process` or not) and `processed_on`.

## Tools (run from the vault root)

- `python3 _meta/scripts/tutor.py` — today's queue and exam sets, card and course lookups, session logs, scheduling (`review`), interest.
- `python3 _meta/scripts/note_tool.py` — `topics`, `slides <pdf> [a-b]`, `apply <json>` (lecture processing), `check`.
- `python3 _meta/scripts/connect.py` — `relate`, `merge`, `show` for card links.

## Rules

- For any learning, review or explanation: use the `tutor` skill. Its commands (`/review`, `/deep-dive`, `/edge`, `/exam`, `/learn`, `/recap`, `/digest`, `/feynman`, `/why`, … — `tutor.py commands` lists them) are how the student steers a session.
- Never change the student's lecture notes except through an agreed, logged correction. Review fields only via `tutor.py review`.
- Card titles are in one language (terms from other languages as aliases); set it here: <language>.
- Don't edit the same note in Obsidian and from here at once — the sync can overwrite one side's changes.
