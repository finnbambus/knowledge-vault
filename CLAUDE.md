# Knowledge Vault (repo)

Source of the Knowledge Vault Obsidian setup. The README maps each folder to its place in a vault.

- Edit here, then install with `python3 deploy.py "<vault>"`. Edits made inside a vault come back with `--pull`; `--check` shows drift.
- Never commit personal data: no names, home paths, emails, degree or course names, or note content. Personal values are read at runtime from the vault's `_meta/kv-config.json`; the plugin's onboarding and settings tab write it.
- Skills refer to "the student" and take name, pronouns, field and thesis from `student` in `_meta/kv-config.json`.
- `plugin/main.js` and everything under `views/` is plain JavaScript loaded as is (Obsidian plugin, Dataview `dv.view`, Pocket loads its files from disk); there is no build step.
