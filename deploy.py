#!/usr/bin/env python3
"""Install Knowledge Vault into an Obsidian vault, check it, or pull edits back.

  python3 deploy.py <vault>            copy the code into the vault (only files that changed)
  python3 deploy.py <vault> --check    list files where the vault and this repo differ (exit 1 if any)
  python3 deploy.py <vault> --pull     copy edits made inside the vault back into this repo
  add --dry-run to see what would happen without writing anything

The code goes to the exact paths the vault uses (plugin folder, _meta/…, .claude/…), so Obsidian,
Dataview and the phone sync see ordinary files. Nothing here touches your notes or the data files
the dashboard writes (state.json, results.json, current.json, …): only files that exist in this repo
are copied. Files from vault-template/ are only created when missing; the plugin's onboarding writes
_meta/kv-config.json on first start.
"""
import argparse
import filecmp
import json
import shutil
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent

# repo folder or file -> vault path(s)
CODE = [
    ("plugin", [".obsidian/plugins/kv-tools"]),
    ("styles/kv-dashboard.css", [".obsidian/snippets/kv-dashboard.css"]),
    ("views/dashboard", ["_meta/dashboard"]),
    ("views/pocket", ["_meta/pocket"]),
    ("views/dailies", ["_meta/dailies"]),
    ("assets/knut", ["_meta/knut"]),
    ("scripts", ["_meta/scripts"]),
    ("claude/skills", [".claude/skills"]),
    ("claude/agents", [".claude/agents", "_meta/claude/agents"]),
    ("claude/install.sh", ["_meta/claude/install.sh"]),
    ("claude/settings.json", ["_meta/claude/settings.json"]),
    ("process/WORKFLOW.md", ["_meta/process/WORKFLOW.md"]),
    ("knut-terminal", ["_meta/knut-terminal"]),
]
# created once, never overwritten (they are yours to change)
TEMPLATES = [("vault-template", "")]  # _meta/kv-config.json is written by the plugin's onboarding
SKIP = {".DS_Store", "__pycache__"}


def files_under(src: Path):
    if src.is_file():
        yield src, Path()
        return
    for f in sorted(src.rglob("*")):
        if f.is_file() and not SKIP.intersection(f.relative_to(src).parts):
            yield f, f.relative_to(src)


def pairs(vault: Path, table):
    for rel, targets in table:
        src = REPO / rel
        targets = targets if isinstance(targets, list) else [targets]
        for f, sub in files_under(src):
            for t in targets:
                dst = vault / t / sub if sub.parts else vault / t
                yield f, dst


def same(a: Path, b: Path) -> bool:
    return b.exists() and filecmp.cmp(a, b, shallow=False)


def copy(a: Path, b: Path, dry: bool):
    if not dry:
        b.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(a, b)


def merge_json(path: Path, edit, dry: bool, label: str):
    data = {}
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            print(f"! {path} is not valid JSON, left unchanged ({label})")
            return
    before = json.dumps(data, sort_keys=True)
    edit(data)
    if json.dumps(data, sort_keys=True) != before:
        print(f"  merged {label}: {path}")
        if not dry:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def install(vault: Path, dry: bool):
    changed = 0
    for a, b in pairs(vault, CODE):
        if not same(a, b):
            print(f"  {'update' if b.exists() else 'add'} {b.relative_to(vault)}")
            copy(a, b, dry)
            changed += 1
    for rel, target in TEMPLATES:
        src = REPO / rel
        for f, sub in files_under(src):
            dst = vault / target / sub if sub.parts else vault / target
            if not dst.exists():
                print(f"  create {dst.relative_to(vault)}")
                copy(f, dst, dry)
                changed += 1

    # Obsidian: enable the plugin and the CSS snippet (adds only, never removes)
    cp =vault / ".obsidian/community-plugins.json"
    lst = json.loads(cp.read_text(encoding="utf-8")) if cp.exists() else []
    if "kv-tools" not in lst:
        print("  enable kv-tools in .obsidian/community-plugins.json")
        if not dry:
            cp.parent.mkdir(parents=True, exist_ok=True)
            cp.write_text(json.dumps(lst + ["kv-tools"], indent=2) + "\n", encoding="utf-8")

    def snippet(d):
        s = d.setdefault("enabledCssSnippets", [])
        if "kv-dashboard" not in s:
            s.append("kv-dashboard")
    merge_json(vault / ".obsidian/appearance.json", snippet, dry, "CSS snippet")

    # Claude Code: the tutor's permission rules, plus absolute-path variants for this vault
    base = json.loads((REPO / "claude/settings.json").read_text(encoding="utf-8"))
    rules = list(base["permissions"]["allow"])
    for q in ('"', "'"):
        rules.append(f"Bash(python3 {q}{vault}/_meta/scripts/*)")

    def perms(d):
        p = d.setdefault("permissions", {})
        p.setdefault("defaultMode", base["permissions"].get("defaultMode", "acceptEdits"))
        allow = p.setdefault("allow", [])
        allow.extend(r for r in rules if r not in allow)
    merge_json(vault / ".claude/settings.json", perms, dry, "Claude Code permissions")

    print(f"{'Would change' if dry else 'Changed'} {changed} file(s).")
    if changed and not dry:
        print("Reload Obsidian (or toggle Knowledge vault tools off and on) to pick up plugin changes.")


def check(vault: Path) -> int:
    diff = [(a, b) for a, b in pairs(vault, CODE) if not same(a, b)]
    for a, b in diff:
        print(f"  {'differs' if b.exists() else 'missing'}: {b.relative_to(vault)}")
    print("In sync." if not diff else f"{len(diff)} file(s) differ. --pull takes the vault's version, a plain run the repo's.")
    return 1 if diff else 0


def pull(vault: Path, dry: bool):
    n, seen = 0, set()
    for a, b in pairs(vault, CODE):
        if a in seen:  # a file deployed to two places is pulled from the first one
            continue
        seen.add(a)
        if b.exists() and not same(a, b):
            print(f"  pull {b.relative_to(vault)} -> {a.relative_to(REPO)}")
            copy(b, a, dry)
            n += 1
    print(f"{'Would pull' if dry else 'Pulled'} {n} file(s). Review them with git diff before committing (no personal data in the repo).")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("vault", type=Path)
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--check", action="store_true")
    g.add_argument("--pull", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    vault = a.vault.expanduser().resolve()
    if not (vault / ".obsidian").is_dir():
        sys.exit(f"{vault} is not an Obsidian vault (no .obsidian folder).")
    if a.check:
        sys.exit(check(vault))
    if a.pull:
        pull(vault, a.dry_run)
    else:
        install(vault, a.dry_run)


if __name__ == "__main__":
    main()
