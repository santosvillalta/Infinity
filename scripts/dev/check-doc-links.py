#!/usr/bin/env python3
"""Confere os links da documentação: todo link Markdown relativo e toda menção `docs/<...>.md`, em QUALQUER arquivo de texto
versionado (código, `.prisma`, `.env*.example`, dotfiles, CI), precisa apontar para um arquivo que existe; e referências curtas
como `docs/0N` (antigas abreviações de `0N-*.md`, como `05-DADOS-PENDENTES.md`, hoje ambíguas com as pastas `0N-*`) não são aceitas.
Ficam de fora só o registro histórico, que não se reescreve: migrations já aplicadas (`prisma/migrations/`) e
`docs/evidence/` (os caminhos antigos estão na tabela de movimentos de `docs/README.md`). Arquivos que não são UTF-8
(binários, `.gitignore` em Latin-1) são pulados. Sai com 1 e lista cada problema (arquivo:linha → destino).
Uso: python3 scripts/dev/check-doc-links.py   (a partir da raiz do repositório)
"""
import os, re, subprocess, sys

root = subprocess.run(["git", "rev-parse", "--show-toplevel"], check=True, capture_output=True, text=True).stdout.strip()
files = subprocess.run(["git", "-C", root, "ls-files"], check=True, capture_output=True, text=True).stdout.splitlines()
LINK = re.compile(r"\]\(([^)\s]+?)\)")
MENTION = re.compile(r"(?<![\w/.])(docs/[\w./-]+?\.md)(?![\w-])")
SHORT = re.compile(r"(?<![\w/.])(docs/0\d)(?![\w-])")
SKIP = ("docs/evidence/", "prisma/migrations/")
checked = 0
broken = []
for path in files:
    if path.startswith(SKIP) or path.endswith("pnpm-lock.yaml"):
        continue
    try:
        text = open(os.path.join(root, path), encoding="utf-8").read()
    except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
        continue
    checked += 1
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
        for short in SHORT.findall(line):
            broken.append(f"{path}:{n} → {short} (referência curta ambígua: use o caminho completo do arquivo)")
if broken:
    print("Links quebrados na documentação:\n" + "\n".join(broken))
    sys.exit(1)
print(f"Links da documentação: OK ({checked} arquivos de texto conferidos de {len(files)} versionados)")
