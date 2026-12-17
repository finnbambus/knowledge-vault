# Knowledge Vault

Turns an Obsidian vault into a study companion: a library of everything you studied (topic cards that link to each other), a space for the current semester (lecture notes, digesting, assignments, exam prep), a thesis mode, and a Claude Code tutor that teaches from your own notes.

## What's inside

| Folder | What it is | Goes to (in the vault) |
|---|---|---|
| `plugin/` | **Knowledge vault tools** (`kv-tools`), the Obsidian plugin: card layout for topic cards, session logs and lecture notes, slide pane, thesis-section timer, the vault palette. Plain JavaScript, no build step. | `.obsidian/plugins/kv-tools/` |
| `views/dashboard/` | The dashboard (Dataview JS): Semester / Thesis, Review and Dailies tabs; `study.js` is the study panel; `assignment/` the assignment view; `thesis/` thesis mode (sections, Gantt, word and time stats, Typst build). | `_meta/dashboard/` |
| `views/pocket/` | Pocket, the phone mode (daily multiple choice review, no AI). | `_meta/pocket/` |
| `views/dailies/` | Daily games built from your cards (Driftle, Linkle, Magnitidal, Catfishing, Speedrun) and their shared core. | `_meta/dailies/` |
| `styles/kv-dashboard.css` | Dashboard styles (CSS snippet). | `.obsidian/snippets/` |
| `assets/` | Fonts and the card back used by the dashboard. | `_meta/kv-tools/` |
| `scripts/` | `tutor.py` (queues, scheduling, session logs), `note_tool.py` (cards, slides, lecture processing), `connect.py` (links between cards). | `_meta/scripts/` |
| `claude/skills/` | The **tutor** skill and its commands (`/review`, `/digest`, `/process`, `/exam`, `/deep-dive`, `/edge`, `/learn`, `/recap`, `/feynman`, `/why`, …). | `.claude/skills/` |
| `claude/agents/`, `claude/settings.json`, `claude/install.sh` | The `researcher` subagent and the permission rules the tutor needs. | `.claude/agents/`, `_meta/claude/` |
| `process/WORKFLOW.md` | How `/process` turns a lecture into topic cards. | `_meta/process/` |
| `kv-terminal/` | A Claude Code plugin that shows the running session above the prompt. | `_meta/kv-terminal/` |
| `vault-template/` | `Dashboard.md`, `Study.md`, `Pocket.md`, the Dailies notes and a starter `CLAUDE.md`. | vault root (only if missing) |
| `config.example.json` | What `_meta/kv-config.json` looks like (the onboarding writes the real one). | not copied |

## Install into a vault

Needs Obsidian with the **Dataview** community plugin (JavaScript queries on), Python 3, and Claude Code for the tutor. Typst is optional (thesis PDF), as are pandoc and the `claude-sidebar` plugin.

```sh
git clone <this repo> ~/code/knowledge-vault
python3 ~/code/knowledge-vault/deploy.py "/path/to/your vault"
```

`deploy.py` copies every file to the path the vault uses and changes only files that differ. It never touches your notes or the data files the dashboard writes (`state.json`, `current.json`, `results.json`, …). It also enables the plugin and the CSS snippet and adds the tutor's permission rules to `.claude/settings.json` (it only ever adds). Then reload Obsidian and open `Dashboard.md`.

Files are copied rather than linked, so a synced vault (phone included) gets real files.

## Your settings: `_meta/kv-config.json`

On first start the plugin opens a short onboarding (name, studies, review areas) and writes this file. Change it later under **Settings → Knowledge vault tools**, or run the command *Set up Knowledge Vault (onboarding)* again. Everything personal stays in the vault, never in this repo:

- `pronouns`, `student` (`studies`, `field`, `thesis`, `angle`): what the tutor skills know about you.

- `name`, `author`: the dashboard greeting and the thesis title page.
- `degreeLabels`: the labels under the B.Sc. and M.Sc. gauges on the Review tab.
- `degreeOrder`: degree folder prefixes, newest first (card ordering in the scripts).
- `categories` (*Subject areas* in the settings): groups of courses. Each is a tile on the Review tab (`name`, `courses`, optional `match` regex on card titles), and `connect.py` uses them to suggest links between cards.
- `domains`, `stopwords` (Advanced): separate course groups for link suggestions if you want them (empty = use the subject areas), and words that don't count as a match.

Who the tutor is teaching (name, pronouns, studies, field, thesis, research angle) is in the same file, under `name`, `pronouns` and `student`.

## Working on the code

Change files here, then run `deploy.py` again. If something was edited straight inside the vault:

```sh
python3 deploy.py "/path/to/your vault" --check   # what differs
python3 deploy.py "/path/to/your vault" --pull    # take the vault's version into the repo
```

Check `git diff` before committing: no names, paths or course content in the repo.

## Fonts

Doto, JetBrains Mono and Silkscreen are under the SIL Open Font License; Permanent Marker under the Apache License 2.0.

## Product page

`docs/` is the project's web page (plain HTML, CSS and JavaScript, no build), served by GitHub Pages from the `docs` folder of `main`. Open `docs/index.html` in a browser to preview it.
