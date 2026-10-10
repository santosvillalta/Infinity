#!/usr/bin/env python3
"""Reorganiza docs/ por categoria (uma vez), reescrevendo TODAS as referências do repositório.

- move com `git mv` os .md do topo de docs/ para docs/<categoria>/ (rollback/ e evidence/ ficam onde estão);
- reescreve links Markdown relativos (resolvidos a partir do local ANTIGO do arquivo que contém o link) e menções
  literais `docs/<arquivo>.md` em qualquer arquivo de texto versionado (código, scripts, skills, CI);
- insere, logo abaixo do título de cada documento movido, a linha padrão de navegação (índice + categoria).
Uso: python3 reorganize_docs.py <raiz-do-repo>   (idempotente: arquivos já movidos são ignorados)
"""
import os, re, subprocess, sys

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
CATEGORIES = {
    "00-comece-aqui": ("Comece aqui", ["START_HERE.md", "CURRENT_STATE.md", "NEXT_STEPS.md", "RODAR_LOCAL.md"]),
    "01-negocio-e-dados": ("Negócio e dados", ["00-RECONCILIACAO.md", "01-ANALISE-DADOS.md", "05-DADOS-PENDENTES.md", "06-PRINCIPIOS-UX.md"]),
    "02-arquitetura": ("Arquitetura", ["02-ARQUITETURA.md", "03-MODELO-DADOS.md", "CORE_PLATFORM_MAP.md", "banco.md", "seed.md"]),
    "03-funcionalidades": ("Funcionalidades", ["admin-estoque.md", "admin-precos.md", "admin-produtos.md", "auth-admin.md", "carrinho.md",
                                               "loja-publica.md", "ORCAMENTO_MANUTENCAO_UX.md"]),
    "04-pagamentos": ("Pagamentos", ["CHECKOUT_PRO.md", "HOMOLOGACAO_R06.md", "HOMOLOGACAO_LOCAL_RESULTADOS.md"]),
    "05-seguranca": ("Segurança", ["SECURITY_BASELINE.md", "SECURITY_HARDENING_PLAN.md", "THREAT_MODEL_ADMIN.md", "REVERSIBILITY_POLICY.md",
                                   "R-71_ACESSO_PEDIDO.md", "SEC-01_ORCAMENTO_PUBLICO.md", "SEC-01B_ORCAMENTOS_POR_EMAIL.md",
                                   "R-33_R-57_IP_CONFIAVEL.md", "R-72_ORCAMENTO_TEXTO_APOS_ENVIO.md"]),
    "06-riscos-e-bugs": ("Riscos e bugs", ["RISK_REGISTER.md", "BUG_TRIAGE.md"]),
    "07-lancamento": ("Lançamento", ["LAUNCH_READINESS.md", "PRODUCTION_ROLLOUT_PLAN.md", "04-PLANO-IMPLEMENTACAO.md"]),
    "08-historico": ("Histórico das etapas", ["HANDOFF_24B3.md", "HANDOFF_25.md", "HANDOFF_26.md", "HANDOFF_26A.md", "HANDOFF_26C.md"]),
}
MOVE = {}          # "docs/X.md" -> "docs/<cat>/X.md"
LABEL = {}         # novo caminho -> rótulo da categoria
for cat, (label, files) in CATEGORIES.items():
    for f in files:
        MOVE[f"docs/{f}"] = f"docs/{cat}/{f}"
        LABEL[f"docs/{cat}/{f}"] = label

def git(*a):
    return subprocess.run(["git", "-C", ROOT, *a], check=True, capture_output=True, text=True).stdout

tracked = [p for p in git("ls-files").splitlines()]
unknown = [p for p in tracked if re.fullmatch(r"docs/[^/]+\.md", p) and p not in MOVE and p != "docs/README.md"]
if unknown:
    sys.exit(f"documentos sem categoria (defina antes de mover): {unknown}")
moves = {o: n for o, n in MOVE.items() if o in tracked}
for old, new in moves.items():
    os.makedirs(os.path.join(ROOT, os.path.dirname(new)), exist_ok=True)
    git("mv", old, new)

new_of = dict(moves)                                    # caminho antigo -> novo
old_of = {n: o for o, n in moves.items()}               # caminho novo -> antigo (para resolver links do arquivo movido)
TEXT = re.compile(r"\.(md|ts|tsx|js|mjs|cjs|sh|ya?ml|json|sql|py|txt|toml)$|(^|/)(Dockerfile|\.gitignore|\.dockerignore)$")
LINK = re.compile(r"(\[(?:`)?)([^\]`]*)((?:`)?\]\()([^)\s]+?)(\))")
changed = 0
for path in git("ls-files").splitlines():
    if path.startswith(("docs/evidence/", "prisma/migrations/")) or path.endswith("pnpm-lock.yaml") or not TEXT.search(path):
        continue
    full = os.path.join(ROOT, path)
    try:
        src = open(full, encoding="utf-8").read()
    except (UnicodeDecodeError, FileNotFoundError):
        continue
    out = src
    if path.endswith(".md"):
        origin_dir = os.path.dirname(old_of.get(path, path))     # links foram escritos a partir do local antigo
        here_dir = os.path.dirname(path)
        def fix(m):
            text, target = m.group(2), m.group(4)
            if re.match(r"^[a-z][a-z0-9+.-]*:|^#|^/", target):
                return m.group(0)
            file_part, _, frag = target.partition("#")
            if not file_part:
                return m.group(0)
            resolved = os.path.normpath(os.path.join(origin_dir, file_part))
            resolved = new_of.get(resolved, resolved)
            rel = os.path.relpath(resolved, here_dir or ".")
            if not os.path.exists(os.path.join(ROOT, resolved)):
                return m.group(0)                                 # não é arquivo do repositório: não mexe
            if text == file_part and "/" in file_part:           # texto visível que mostrava o caminho antigo
                text = rel
            return f"{m.group(1)}{text}{m.group(3)}{rel}{'#' + frag if frag else ''}{m.group(5)}"
        out = LINK.sub(fix, out)
    for old, new in new_of.items():                               # menções literais com o caminho completo
        out = re.sub(rf"(?<![\w/]){re.escape(old)}(?![\w-])(?!\.\w)", new, out)
    if out != src:
        open(full, "w", encoding="utf-8").write(out)
        changed += 1

for new, label in LABEL.items():                                  # linha padrão de navegação
    full = os.path.join(ROOT, new)
    if not os.path.exists(full):
        continue
    lines = open(full, encoding="utf-8").read().split("\n")
    nav = f"> [Índice da documentação](../README.md) › **{label}**"
    if any(l.startswith("> [Índice da documentação]") for l in lines[:6]):
        continue
    at = next((i for i, l in enumerate(lines) if l.startswith("# ")), -1)
    lines.insert(at + 1, "")
    lines.insert(at + 2, nav)
    open(full, "w", encoding="utf-8").write("\n".join(lines))
print(f"movidos: {len(moves)} · arquivos com referências atualizadas: {changed}")
