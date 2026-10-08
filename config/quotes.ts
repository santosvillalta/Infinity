/**
 * Pedido de orçamento pela loja — limites ÚNICOS, usados pelo schema do service (`quoteRequestSchema`, autoridade)
 * e pela interface (orientação e validação antecipada). Mudar aqui muda os dois lados.
 */
export const quoteRequestLimits = {
  /** itens por pedido */
  maxItems: 50,
  /** descrição de item livre (sem produto do catálogo) */
  minDescriptionChars: 3,
  maxDescriptionChars: 200,
  maxQuantity: 1_000_000,
  maxMessageChars: 1000,
  maxNameChars: 120,
  maxCompanyChars: 120,
} as const;

/**
 * Condições do material de um item a ser arrumado (foco: módulos de painel de LED). É o ESTADO FÍSICO que o cliente vê
 * na peça — diferente dos sintomas de funcionamento da manutenção (`config/maintenance.ts`) e nunca um diagnóstico.
 * Não é persistido como código: vai em texto nas observações do orçamento (sem migration nesta etapa).
 */
export const MATERIAL_CONDITIONS = [
  { code: "pixels_dark", label: "Pixels/LEDs apagados ou queimados" },
  { code: "pixels_torn", label: "LED/pixel arrancado" },
  { code: "ic_damaged", label: "CI danificado" },
  { code: "trace_broken", label: "Trilha rompida ou danificada" },
  { code: "connector_broken", label: "Conector quebrado ou solto" },
  { code: "board_cracked", label: "Placa ou módulo quebrado/trincado" },
  { code: "oxidation", label: "Oxidação ou sinal de água" },
  { code: "burn_marks", label: "Marca de queimado" },
  { code: "no_visible_damage", label: "Sem dano aparente" },
  { code: "unknown", label: "Não sei avaliar" },
] as const;
export const quoteItemLimits = { maxProblemChars: 300 } as const;
