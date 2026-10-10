#!/usr/bin/env python3
"""Confere os links da documentação: todo link Markdown relativo e toda menção `docs/<...>.md` em arquivos versionados
precisa apontar para um arquivo que existe. Sai com 1 e lista cada link quebrado (arquivo:linha → destino).
Uso: python3 scripts/dev/check-doc-links.py   (a partir da raiz do repositório)
"""
import os, re, subprocess, sys

root = subprocess.run(["git", "rev-parse", "--show-toplevel"], check=True, capture_output=True, text=True).stdout.strip()
files = subprocess.run(["git", "-C", root, "ls-files"], check=True, capture_output=True, text=True).stdout.splitlines()
LINK = re.compile(r"\]\(([^)\s]+?)\)")
MENTION = re.compile(r"(?<![\w/.])(docs/[\w./-]+?\.md)(?![\w-])")
TEXT = re.compile(r"\.(md|ts|tsx|js|mjs|cjs|sh|ya?ml|json|sql|py|toml)$|(^|/)Dockerfile$")
broken = []
for path in files:
    if path.startswith("docs/evidence/") or path.endswith("pnpm-lock.yaml") or not TEXT.search(path):
        continue
    try:
        text = open(os.path.join(root, path), encoding="utf-8").read()
    except (UnicodeDecodeError, FileNotFoundError):
        continue
    for n, line in enumerate(text.split("\n"), 1):
        if path.endswith(".md"):
            for target in LINK.findall(line):
                if re.match(r"^[a-z][a-z0-9+.-]*:|^#|^/|^<|^\{", target):
                    continue
                file_part = target.split("#")[0]
                if file_part and not os.path.exists(os.path.normpath(os.path.join(root, os.path.dirname(path), file_part))):
                    broken.append(f"{path}:{n} → {target}")
        for mention in MENTION.findall(line):
            if not os.path.exists(os.path.join(root, mention)):
                broken.append(f"{path}:{n} → {mention}")
if broken:
    print("Links quebrados na documentação:\n" + "\n".join(broken))
    sys.exit(1)
print(f"Links da documentação: OK ({len(files)} arquivos versionados conferidos)")
