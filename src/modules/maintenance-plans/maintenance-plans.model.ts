/**
 * PACOTES DA MANUTENÇÃO — validação PURA do que o dono salva no painel e do que a loja lê (sem banco; testável).
 *  - TEXTO PURO: recusa `<`, `>` e caracteres de controle (nada de HTML; a tela ainda escapa tudo); espaços e quebras viram um espaço;
 *  - limites de tamanho e de quantidade (`config/maintenance-plans.ts`); objetos ESTRITOS: campo de preço ou qualquer extra = recusado;
 *  - a loja nunca quebra: sem nada salvo, ou salvo estragado, valem os padrões (a prévia aprovada).
 */
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { DEFAULT_MAINTENANCE_PLANS, maintenancePlanLimits as L, type MaintenancePlansDoc } from "@config/maintenance-plans";

const PLAIN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/;
/** texto de uma linha: sem HTML nem controle; espaços/quebras viram um espaço */
const text = (max: number, min = 1) => z.string({ message: "texto inválido." })
  .refine((s) => !PLAIN.test(s), "use texto simples, sem os sinais < e >.")
  .transform((s) => s.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(min, "preencha este campo.").max(max, `use até ${max} caracteres.`));
/** lista de textos: linhas vazias somem antes de contar */
const list = (itemMax: number, max: number, min = 0, what = "itens") => z.array(text(itemMax, 0))
  .transform((a) => a.filter(Boolean))
  .pipe(z.array(z.string()).min(min, `tenha ao menos ${min} ${min === 1 ? what.replace(/s$/, "") : what}.`).max(max, `use até ${max} ${what}.`));

const plan = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/, "identificador inválido."),
  name: text(L.text.name), audience: text(L.text.audience), frequency: text(L.text.frequency),
  items: list(L.text.item, L.items.max), badge: text(L.text.badge, 0), active: z.boolean(),
}).strict();

const schema = z.object({
  plans: z.array(plan).min(L.plans.min, `tenha ao menos ${L.plans.min} pacote.`).max(L.plans.max, `use até ${L.plans.max} pacotes.`)
    .superRefine((ps, ctx) => { if (new Set(ps.map((p) => p.id)).size !== ps.length) ctx.addIssue({ code: "custom", message: "identificador repetido." }); }),
  includes: list(L.text.include, L.includes.max, L.includes.min),
  excludes: text(L.text.excludes),
  ways: z.array(z.object({ title: text(L.text.wayTitle), text: text(L.text.wayText) }).strict()).min(L.ways.min).max(L.ways.max, `use até ${L.ways.max} formas.`),
}).strict();

const FIELD: Record<string, string> = {
  name: "Nome", audience: "Para quem é", frequency: "Frequência", items: "Itens", badge: "Selo", id: "Identificador", active: "Ativo",
  includes: "Todos os pacotes incluem", excludes: "Não inclui", ways: "Formas de atendimento", title: "Título", text: "Texto", plans: "Pacotes",
};
/** "Pacote 2 — Frequência: use texto simples…" (a tela mostra ao dono) */
function where(path: (string | number)[]) {
  const parts: string[] = [];
  if (path[0] === "plans" && typeof path[1] === "number") parts.push(`Pacote ${path[1] + 1}`);
  if (path[0] === "ways" && typeof path[1] === "number") parts.push(`Forma de atendimento ${path[1] + 1}`);
  const leaf = [...path].reverse().find((p) => typeof p === "string") as string | undefined;
  parts.push(FIELD[leaf ?? ""] ?? "Campo");
  return parts.join(" — ");
}

/** Salvar: valida e normaliza; erro com o nome do campo. */
export function parseMaintenancePlans(input: unknown): MaintenancePlansDoc {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  throw new ValidationError(`${where(i.path as (string | number)[])}: ${i.message}`, String(i.path[0] ?? ""));
}

/** Ler (loja e painel): o salvo, se válido; senão os padrões. */
export function resolveMaintenancePlans(stored: unknown): { doc: MaintenancePlansDoc; isDefault: boolean } {
  if (stored === undefined || stored === null) return { doc: DEFAULT_MAINTENANCE_PLANS, isDefault: true };
  const r = schema.safeParse(stored);
  return r.success ? { doc: r.data, isDefault: false } : { doc: DEFAULT_MAINTENANCE_PLANS, isDefault: true };
}
