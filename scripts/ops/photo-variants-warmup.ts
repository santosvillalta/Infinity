/**
 * `pnpm exec tsx scripts/ops/photo-variants-warmup.ts [--run] [--width 480]` — AQUECIMENTO OPCIONAL das fotos leves (Arq 42b).
 * A loja gera cada variante na 1ª visita; este comando adianta isso para as fotos que já existem, para o 1º cliente não pagar a conversão.
 * Sem banco, sem rede, sem alterar originais: percorre `<UPLOAD_DIR>/products/<pasta>/<arquivo>` e chama o MESMO serviço da rota (mesmas
 * travas, mesma fila). Sem `--run` só CONTA (ensaio). Seguro de repetir: o que já existe é pulado. Rodar só com autorização do dono (Arq 35).
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { photoVariants } from "@config/photo-variants";
import { createVariantService } from "@/modules/photo-variants/service";

const args = process.argv.slice(2);
const run = args.includes("--run");
const wi = args.indexOf("--width");
const only = wi >= 0 ? Number(args[wi + 1]) : null;
const widths = only ? (photoVariants.widths as readonly number[]).filter((w) => w === only) : [...photoVariants.widths];
if (only && widths.length === 0) { console.error(`Largura ${only} não está na lista (${photoVariants.widths.join(", ")}).`); process.exit(1); }
if (!process.env.UPLOAD_DIR) { console.error("Defina UPLOAD_DIR (em produção: /data/uploads, com o volume `uploads` montado). Sem isso o comando olharia a pasta errada e diria \"0 fotos\"."); process.exit(1); }
const root = path.resolve(process.env.UPLOAD_DIR);

async function main() {
  const products = await readdir(path.join(root, "products")).then(() => true, () => false);
  if (!products) { console.error(`Não existe ${path.join(root, "products")}: o volume de uploads não está montado em UPLOAD_DIR.`); process.exit(1); }
  const rels: string[] = [];
  for (const dir of await readdir(path.join(root, "products"), { withFileTypes: true }).catch(() => [])) {
    if (!dir.isDirectory()) continue;
    for (const f of await readdir(path.join(root, "products", dir.name), { withFileTypes: true })) if (f.isFile() && /\.(png|jpe?g|webp)$/i.test(f.name)) rels.push(`products/${dir.name}/${f.name}`);
  }
  console.log(`${rels.length} foto(s) × ${widths.length} largura(s) = ${rels.length * widths.length} variante(s) possíveis em ${root}`);
  if (!run) { console.log("Ensaio: nada foi gerado. Use --run para gerar."); return; }
  const svc = createVariantService({ root, timeoutMs: 60_000 });
  let made = 0, original = 0, missing = 0;
  for (const rel of rels) for (const w of widths) {
    const r = await svc.serve(rel.split("/"), w);
    if (r.kind === "variant") made++; else if (r.kind === "original") original++; else missing++;
  }
  console.log(`Pronto: ${made} variante(s) ok, ${original} caíram no original (conversão falhou ou foi lenta), ${missing} não encontradas.`);
  if (original > 0) process.exitCode = 2;
}
main().catch((e) => { console.error("Falhou:", (e as Error).name); process.exit(1); });
