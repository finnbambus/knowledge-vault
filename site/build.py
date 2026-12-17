#!/usr/bin/env python3
"""Build the product page's live demo: deploy the repo's code into a copy of the demo vault and export
it to docs/app/vault/, where the page's Obsidian simulator (docs/app/sim.js) runs the real plugin and
dashboard on it. Run after changing the code or the demo vault:

  python3 site/demo_vault.py   # only when the demo content changed
  python3 site/build.py
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SRC = REPO / "site" / "demo-vault"
OUT = REPO / "docs" / "app" / "vault"
# what the browser needs: no Claude Code files, no Python scripts
SKIP = (".claude/", "_meta/scripts/", "_meta/claude/", "_meta/kv-terminal/", "_meta/process/", "CLAUDE.md")
TEXT = {".md", ".js", ".css", ".json", ".txt"}


def served(p: str) -> str:
    # GitHub Pages and some servers hide dot-folders: .obsidian/… is served as dot-obsidian/…
    return "/".join(("dot-" + s[1:]) if s.startswith(".") else s for s in p.split("/"))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        vault = Path(tmp) / "vault"
        shutil.copytree(SRC, vault)
        subprocess.run([sys.executable, str(REPO / "deploy.py"), str(vault)], check=True, stdout=subprocess.DEVNULL)
        if OUT.exists():
            shutil.rmtree(OUT)
        files = {}
        for f in sorted(vault.rglob("*")):
            if not f.is_file():
                continue
            rel = f.relative_to(vault).as_posix()
            if rel.startswith(SKIP) or rel.endswith(".DS_Store"):
                continue
            dst = OUT / served(rel)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, dst)
            files[rel] = {"url": served(rel), "text": f.suffix in TEXT, "size": f.stat().st_size}
        (OUT / "manifest.json").write_text(json.dumps({"files": files}, indent=0, ensure_ascii=False), encoding="utf-8")
    print(f"{len(files)} files in {OUT.relative_to(REPO)}")


if __name__ == "__main__":
    main()
