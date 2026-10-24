/**
 * Revisão do #117: num heredoc NÃO citado (`<<EOF`, e não `<<'EOF'`) o bash EXECUTA crase e `$(…)` ao gerar o arquivo — um
 * comentário do nginx com crases rodava como comando num script de root (05-proxy.sh). Guarda: em scripts/deploy/*.sh, dentro
 * de heredoc não citado, só é aceita substituição de comando da lista curta abaixo; crase só escapada (\`).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.resolve(__dirname, "../../scripts/deploy");
// substituições conferidas uma a uma (texto exato dentro do heredoc)
const PERMITIDAS = [
  "$(date -Iseconds)",                                                                     // 06-env.sh: data no cabeçalho do .env
  `$(sed -n "s#^NEXT_PUBLIC_SITE_URL='https://\\(.*\\)'\\$#\\1#p" .env.production)`,          // criar-admin.sh: domínio do painel
];

function heredocsNaoCitados(texto: string): { linha: number; conteudo: string }[] {
  const out: { linha: number; conteudo: string }[] = [];
  const linhas = texto.replace(/\r\n/g, "\n").split("\n");
  let fim: string | null = null;
  linhas.forEach((l, i) => {
    if (fim !== null) { if (l === fim) fim = null; else out.push({ linha: i + 1, conteudo: l }); return; }
    const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1\s*$/.exec(l);
    if (m && !m[1]) fim = m[2]!;              // só os NÃO citados (citados não expandem nada)
  });
  return out;
}

describe("scripts/deploy — heredoc não citado sem execução escondida", () => {
  it("nenhuma crase solta e nenhum $( fora da lista permitida", () => {
    const achados: string[] = [];
    for (const f of readdirSync(DIR).filter((n) => n.endsWith(".sh"))) {
      for (const { linha, conteudo } of heredocsNaoCitados(readFileSync(path.join(DIR, f), "utf8"))) {
        let resto = conteudo;
        for (const p of PERMITIDAS) resto = resto.split(p).join("");
        if (/(?<!\\)`/.test(resto) || resto.includes("$(")) achados.push(`${f}:${linha}: ${conteudo.trim().slice(0, 120)}`);
      }
    }
    expect(achados, `heredoc NÃO citado executaria isto ao gerar o arquivo:\n${achados.join("\n")}`).toEqual([]);
  });

  it("a guarda pega o caso real do #117 (crase em comentário do nginx)", () => {
    const amostra = "cat > /x <<EOF\n  # fim ancorado com `\\z` (nao `$`)\nEOF\n";
    expect(heredocsNaoCitados(amostra).some(({ conteudo }) => /(?<!\\)`/.test(conteudo))).toBe(true);
    expect(heredocsNaoCitados("cat > /x <<'EOF'\n`citado`\nEOF\n")).toEqual([]);
  });
});
