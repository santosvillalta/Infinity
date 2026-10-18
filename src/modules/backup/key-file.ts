/**
 * Onde o arquivo da chave PRIVADA do backup pode nascer (R-04, revisão A-2). Ele é o que abre todos os backups: nunca pode ir
 * para o GitHub (um `git add -A` na pasta do projeto), para a imagem Docker (`COPY . .`) nem para o servidor. Por isso:
 *  - extensão própria `.chave-backup` (ignorada no `.gitignore`/`.dockerignore` e barrada no `export.sh`, por precaução);
 *  - recusa gravar dentro de uma árvore git (qualquer pasta acima com `.git`) — o lugar é Documentos, um pendrive etc.
 */
import { existsSync } from "node:fs";
import path from "node:path";

export const KEY_FILE_EXT = ".chave-backup";

/** Acrescenta a extensão `.chave-backup` se faltar. */
export function normalizeKeyFilePath(p: string) {
  return p.toLowerCase().endsWith(KEY_FILE_EXT) ? p : `${p}${KEY_FILE_EXT}`;
}

/** Problema do lugar escolhido para o arquivo da chave (texto para o dono) ou null. */
export function keyFilePathProblem(p: string): string | null {
  let dir = path.dirname(path.resolve(p));
  for (;;) {
    if (existsSync(path.join(dir, ".git"))) return `esse lugar fica dentro de uma pasta de projeto (git: ${dir}) — um "git add" mandaria a chave para o GitHub. Grave em Documentos ou num pendrive, fora da pasta do projeto`;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}
