/** Medição das vendas dos anúncios do Google (R-220). Só o lado do servidor; o navegador importa direto de `google-ads-client`, `consent` e `config` (puros). */
export * from "./ads.service";
export * from "./consent";
export { ADS_SETTING_KEYS, parseConversionId, parseConversionLabel } from "./config";
