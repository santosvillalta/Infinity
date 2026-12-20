/**
 * Exibição do parceiro (Arq 51 — docs/03-funcionalidades/LINK_PARCEIRO.md §4 e §10): ONDE o desconto aparece. Fica na coluna `partners.display`
 * (JSONB). `{}` (ou campo ausente/inválido) = padrão do código: todas as posições ligadas. Puro (sem banco), para testar e reaproveitar.
 *
 * Só liga/desliga APARÊNCIA: o desconto em si é sempre o do motor de cupom (uma fonte de verdade). Desligar o "carrinho" esconde a faixa/linha
 * explicativa, nunca o valor — a linha do desconto e o total continuam aparecendo, porque o cliente precisa ver o que paga.
 * Textos e cor configuráveis (com prévia e verificação de contraste) chegam no PR 2 do Arq 51, nesta mesma coluna.
 */
import { z } from "zod";

export const PARTNER_POSITIONS = ["topo", "produto", "carrinho", "checkout", "email", "pedido"] as const;
export type PartnerPosition = (typeof PARTNER_POSITIONS)[number];
export type PartnerPositions = Record<PartnerPosition, boolean>;

export const POSITION_LABELS: Record<PartnerPosition, string> = {
  topo: "Faixa no topo do site",
  produto: "Linha na página do produto",
  carrinho: "Aviso no carrinho",
  checkout: "Aviso no checkout",
  email: "Linha no e-mail de confirmação do pedido",
  pedido: "Linha na página do pedido",
};

export const DEFAULT_POSITIONS: PartnerPositions = { topo: true, produto: true, carrinho: true, checkout: true, email: true, pedido: true };

const positionsSchema = z.object(Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, z.boolean()])) as Record<PartnerPosition, z.ZodBoolean>).strict();

/** Leitura do que está no banco: tolerante (campo que falta ou está estranho = padrão daquela posição). */
export function storedPositions(display: unknown): PartnerPositions {
  const raw = display && typeof display === "object" && !Array.isArray(display) ? (display as Record<string, unknown>).positions : undefined;
  const out = { ...DEFAULT_POSITIONS };
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const p of PARTNER_POSITIONS) { const v = (raw as Record<string, unknown>)[p]; if (typeof v === "boolean") out[p] = v; }
  }
  return out;
}

/** Gravação: estrita (vem do formulário do painel já convertido). */
export function parsePositions(input: unknown): PartnerPositions {
  return positionsSchema.parse(input);
}

/** Lê as caixas do formulário (`pos_<posição>` = "on"). */
export function positionsFromForm(get: (k: string) => unknown): PartnerPositions {
  return parsePositions(Object.fromEntries(PARTNER_POSITIONS.map((p) => [p, get(`pos_${p}`) === "on"])));
}

/** O JSON que vai para `partners.display`, mantendo chaves de versões futuras (PR 2) que já existirem. */
export function withPositions(display: unknown, positions: PartnerPositions): Record<string, unknown> {
  const base = display && typeof display === "object" && !Array.isArray(display) ? { ...(display as Record<string, unknown>) } : {};
  return { ...base, positions: parsePositions(positions) };
}
