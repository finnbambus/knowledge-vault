#!/bin/sh
# Installs the tutor's agent and permissions (the skills live in .claude/skills, edit them there).
# Run from the vault root:  sh _meta/claude/install.sh
set -e
cd "$(dirname "$0")/../.."
mkdir -p .claude/agents _meta/tmp
cp -R _meta/claude/agents/. .claude/agents/

# Permissions: merge the tutor's allow rules into
#  1) the vault's .claude/settings.json (project rules; used once the folder is trusted), and
#  2) your user settings (~/.claude/settings.json), so the tutor's own commands never prompt,
#     even when Claude Code starts the session without the folder-trust step.
python3 - "$PWD" <<'PY'
import json, os, shutil, sys
vault = sys.argv[1]
base = json.load(open("_meta/claude/settings.json"))["permissions"]["allow"]
cmds = [r for r in base if r.startswith("Bash(python3 _meta/scripts/")]
user_rules = cmds + [f"Edit(/{vault}/_meta/tmp/**)", f"Read(/{vault}/_meta/tmp/**)", f"Edit(/{vault}/_meta/process/work/**)"]

def merge(path, rules, label):
    d = {}
    if os.path.exists(path):
        try:
            d = json.load(open(path))
        except ValueError:
            print(f"! {path} is not valid JSON; left unchanged. Add these rules by hand: {rules}")
            return
    allow = d.setdefault("permissions", {}).setdefault("allow", [])
    new = [r for r in rules if r not in allow]
    if not new:
        print(f"{label}: allow rules already in place")
        return
    if os.path.exists(path):
        shutil.copy(path, path + ".bak-tutor")
    allow.extend(new)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(d, open(path, "w"), indent=2)
    print(f"{label}: added {len(new)} allow rule(s) to {path}")

merge(".claude/settings.json", base, "vault settings")
cfg = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
merge(os.path.join(cfg, "settings.json"), user_rules, "user settings")
PY
echo "Tutor installed: $(ls .claude/skills | wc -l | tr -d ' ') commands. Restart the Claude session in the sidebar, then type /review"
