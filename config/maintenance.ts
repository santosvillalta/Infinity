/**
 * Manutenção guiada (Etapa 24A.4) — taxonomia ÚNICA de sintomas, painel e limites.
 * Persistimos os CÓDIGOS (estáveis); os rótulos em português são apresentação e podem mudar.
 * Nada aqui é diagnóstico: são sintomas OBSERVADOS pelo cliente. A causa só sai da avaliação técnica.
 * Futuro: esta lista pode ir para `settings`/admin — o formato já é dado, não JSX.
 */

export type IssueGroupCode = "dark" | "unstable" | "colors" | "lines" | "physical" | "power" | "water" | "component" | "other";
export type IssueIcon = "dark" | "flicker" | "colors" | "lines" | "damage" | "power" | "water" | "chip" | "question";

export type IssueGroup = {
  code: IssueGroupCode; label: string; hint: string; icon: IssueIcon;
  /** grupo "para quem entende": aparece depois, visualmente secundário */
  secondary?: boolean;
  issues: { code: string; label: string }[];
};

export const MAINTENANCE_GROUPS: readonly IssueGroup[] = [
  { code: "dark", label: "Parte apagada ou sem imagem", hint: "Tela toda, um pedaço ou uma faixa escura", icon: "dark", issues: [
    { code: "panel_all_dark", label: "Painel inteiro apagado" },
    { code: "panel_part_dark", label: "Parte do painel apagada" },
    { code: "module_one_dark", label: "Um módulo apagado" },
    { code: "modules_many_dark", label: "Vários módulos apagados" },
    { code: "strip_horizontal_dark", label: "Faixa horizontal apagada" },
    { code: "strip_vertical_dark", label: "Faixa vertical apagada" },
    { code: "pixels_some_dark", label: "Alguns pontos (pixels) apagados" },
    { code: "on_no_image", label: "Liga, mas não mostra imagem" },
  ] },
  { code: "unstable", label: "Imagem piscando ou instável", hint: "Pisca, trava ou falha de vez em quando", icon: "flicker", issues: [
    { code: "image_flickering", label: "Imagem piscando" },
    { code: "image_part_flickering", label: "Parte da imagem piscando" },
    { code: "image_intermittent", label: "Imagem falhando às vezes" },
    { code: "turns_off_on_by_itself", label: "Liga e desliga sozinho" },
    { code: "fails_after_running", label: "Funciona e depois apresenta falha" },
    { code: "image_frozen", label: "Imagem travando ou congelando" },
  ] },
  { code: "colors", label: "Cores erradas", hint: "Cor estranha, manchas ou brilho desigual", icon: "colors", issues: [
    { code: "colors_wrong", label: "Cores erradas" },
    { code: "color_missing", label: "Uma cor não funciona" },
    { code: "area_different_color", label: "Parte da tela com cor diferente" },
    { code: "tint_strange", label: "Imagem com tonalidade estranha" },
    { code: "color_stains", label: "Manchas de cor" },
    { code: "brightness_uneven", label: "Brilho desigual" },
  ] },
  { code: "lines", label: "Linhas ou áreas com defeito", hint: "Linha, bloco ou pedaço da imagem errado", icon: "lines", issues: [
    { code: "line_horizontal", label: "Linha horizontal com problema" },
    { code: "line_vertical", label: "Linha vertical com problema" },
    { code: "block_area_defect", label: "Bloco ou área específica com defeito" },
    { code: "points_clustered", label: "Vários pontos com falha no mesmo lugar" },
    { code: "image_shifted", label: "Parte da imagem deslocada ou incorreta" },
  ] },
  { code: "physical", label: "Dano físico", hint: "Batida, peça quebrada ou solta", icon: "damage", issues: [
    { code: "hole_in_panel", label: "Buraco no painel" },
    { code: "module_broken", label: "Módulo quebrado" },
    { code: "impact", label: "Sofreu impacto ou batida" },
    { code: "led_torn_off", label: "LED/pixel arrancado" },
    { code: "part_loose", label: "Peça solta" },
    { code: "connector_broken", label: "Conector quebrado" },
    { code: "cable_damaged", label: "Cabo danificado" },
    { code: "structure_damaged", label: "Estrutura danificada" },
  ] },
  { code: "power", label: "Não liga ou problema de energia", hint: "Não liga, desliga, desarma ou esquenta", icon: "power", issues: [
    { code: "does_not_turn_on", label: "Não liga" },
    { code: "power_cycles", label: "Liga e desliga" },
    { code: "trips_breaker", label: "Desarma o disjuntor" },
    { code: "power_supply_suspect", label: "A fonte parece ter problema" },
    { code: "overheating", label: "Esquenta demais" },
    { code: "after_power_outage", label: "Falhou depois de queda de energia" },
    { code: "burning_smell", label: "Cheiro de queimado" },
  ] },
  { code: "water", label: "Água, chuva ou umidade", hint: "Começou depois de chuva ou tempo ruim", icon: "water", issues: [
    { code: "after_rain", label: "Problema depois de chuva" },
    { code: "water_entered", label: "Entrou água" },
    { code: "humidity", label: "Umidade" },
    { code: "oxidation_visible", label: "Oxidação aparente" },
    { code: "weather_exposure", label: "Falhou depois de ficar exposto ao tempo" },
  ] },
  { code: "component", label: "Tenho um palpite da peça", hint: "Para quem já conhece o painel — não é obrigatório", icon: "chip", secondary: true, issues: [
    { code: "suspect_ic", label: "Acho que é CI" },
    { code: "suspect_power_supply", label: "Acho que é a fonte" },
    { code: "suspect_receiving_card", label: "Acho que é a placa receptora" },
    { code: "suspect_cable_connector", label: "Acho que é cabo ou conector" },
    { code: "suspect_module", label: "Acho que é o módulo" },
    { code: "suspect_led_pixel", label: "Acho que é pixel/LED" },
    { code: "suspect_unknown_part", label: "Não sei qual peça está com defeito" },
  ] },
  { code: "other", label: "Outro / não sei", hint: "Tudo bem não saber — a Infinity avalia", icon: "question", issues: [
    { code: "other_problem", label: "Outro problema" },
    { code: "unknown", label: "Não sei identificar o problema" },
  ] },
];

/** Página pública da manutenção guiada e o ponto de início do fluxo (links da Home, catálogo, produto, menu). */
export const MAINTENANCE_PATH = "/manutencao";
export const MAINTENANCE_START_HREF = "/manutencao#solicitar";

/** Atalho "Não sei identificar" — caminho válido completo, sem escolher categoria. */
export const UNKNOWN_ISSUE_CODE = "unknown";

const byCode = new Map(MAINTENANCE_GROUPS.flatMap((g) => g.issues.map((i) => [i.code, { ...i, group: g.code }] as const)));
export const ISSUE_CODES: readonly string[] = [...byCode.keys()];
export const issueByCode = (code: string) => byCode.get(code) ?? null;
export const groupByCode = (code: string) => MAINTENANCE_GROUPS.find((g) => g.code === code) ?? null;

/** Dados do painel — todos opcionais, com "não sei". */
export const PANEL_ENVIRONMENTS = [{ code: "indoor", label: "Interno (indoor)" }, { code: "outdoor", label: "Externo (outdoor)" }, { code: "unknown", label: "Não sei" }] as const;
export const AFFECTED_MODULES = [{ code: "one", label: "1 módulo" }, { code: "few", label: "2 a 5 módulos" }, { code: "many", label: "Mais de 5" }, { code: "unknown", label: "Não sei" }] as const;

/** Limites do envio (servidor é a autoridade; o navegador só ajuda). */
export const maintenanceLimits = {
  maxIssues: 20,
  maxPhotos: 6,
  /** por foto, depois da compressão feita no navegador; o servidor recusa acima disso */
  maxPhotoBytes: 5 * 1024 * 1024,
  /** corpo inteiro da requisição (checado ANTES de ler o formulário) */
  maxRequestBytes: 26 * 1024 * 1024,
  maxDetailsChars: 1000,
  /** solicitações por IP por janela */
  rate: { max: 5, windowMs: 10 * 60_000 },
  /** item único do orçamento, sem preço — o admin precifica depois */
  quoteItemDescription: "Avaliação técnica de painel de LED (manutenção)",
} as const;

/** Tipos de foto aceitos (verificados pelo conteúdo, não pela extensão). Vídeo: previsto, NÃO habilitado. */
export const MAINTENANCE_PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
