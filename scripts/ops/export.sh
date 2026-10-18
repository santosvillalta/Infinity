#!/usr/bin/env bash
# Exporta o projeto para um ZIP autocontido e SEGURO (sem segredos nem artefatos regeneráveis).
# Uso: bash scripts/ops/export.sh <arquivo-saida.zip>
#
# Por que este script existe: exclusões do `tar` sem âncora (ex.: --exclude=storage) casam com QUALQUER
# pasta de mesmo nome — um pacote anterior perdeu src/modules/storage e src/integrations/storage assim.
# Aqui toda exclusão é ANCORADA na raiz do projeto e o resultado é conferido arquivo a arquivo.
set -euo pipefail
OUT_ARG="${1:?informe o arquivo de saída .zip}"
OUT="$(cd "$(dirname "$OUT_ARG")" && pwd)/$(basename "$OUT_ARG")"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NAME="$(basename "$ROOT")"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

# Somente caminhos da RAIZ. Nada aqui pode casar com pastas de código.
# `.next-*` = distDirs alternativos de build/teste (NEXT_DIST_DIR), ancorado: só casa na raiz.
ROOT_EXCLUDES=(node_modules .next .next-preview .next-e2e '.next-*' src/generated storage backups test-results playwright-report public/uploads .env .env.production .env.local .env.development.local .env.test.local coverage)

cd "$ROOT"
args=(--anchored)
for p in "${ROOT_EXCLUDES[@]}"; do args+=(--exclude="./$p"); done
tar "${args[@]}" --no-anchored --exclude='*.tsbuildinfo' --exclude='.DS_Store' -cf - . | (mkdir -p "$WORK/$NAME" && cd "$WORK/$NAME" && tar xf -)

# 1) nenhum arquivo de código pode ter ficado para trás
missing=0
while IFS= read -r f; do
  [ -e "$WORK/$NAME/$f" ] || { echo "FALTANDO NO PACOTE: $f"; missing=1; }
done < <(find src config prisma scripts tests docs .github -type f 2>/dev/null | grep -vE '^src/generated/|\.tsbuildinfo$')
for f in package.json pnpm-lock.yaml tsconfig.json next.config.ts Dockerfile .dockerignore .gitignore .env.example; do
  [ -e "$WORK/$NAME/$f" ] || { echo "FALTANDO NO PACOTE: $f"; missing=1; }
done
[ "$missing" = 0 ] || { echo "exportação ABORTADA: arquivos de código ausentes"; exit 1; }

# 2) nada sensível ou regenerável pode ter entrado
leaks=$(cd "$WORK/$NAME" && find . \( -name node_modules -o -name .next -o -name .next-preview -o -name .next-e2e -o -path './.next-*' -o -name backups \) -prune -print; find "$WORK/$NAME" -name '.env' -o -name '.env.production' -o -name '.env.local' -o -name '*.chave-backup' -o -name '*.ibk' | sed "s|$WORK/$NAME/||")
[ -z "$leaks" ] || { echo "exportação ABORTADA: itens proibidos no pacote:"; echo "$leaks"; exit 1; }
if grep -rqE --exclude=export.sh 'APP_USR-[0-9]{6,}|re_[A-Za-z0-9]{24,}|sk_live_|-----BEGIN (RSA |EC )?PRIVATE KEY|"kind": "infinity-backup-private-key"' "$WORK/$NAME" 2>/dev/null; then
  echo "exportação ABORTADA: padrão de credencial encontrado"; exit 1
fi

rm -f "$OUT" "$OUT.tmp"
(cd "$WORK" && zip -qr "$OUT.tmp" "$NAME")
mv "$OUT.tmp" "$OUT"
echo "exportado: $OUT ($(du -h "$OUT" | cut -f1), $(unzip -l "$OUT" | tail -1 | awk '{print $2}') arquivos) — conferido: nenhum arquivo de código ausente, nenhum segredo"
