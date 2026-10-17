/**
 * M-2 da revisão independente do #68 (17/10/2026): transportadora, serviço e código de rastreio são TEXTO LIVRE digitado na
 * Expedição (papel "atendimento", menor que o admin) e vão no corpo de um e-mail autenticado, junto da frase "digite o código no
 * site da transportadora". Só passa o que parece nome de transportadora/serviço e código de rastreio: nada de endereço de site,
 * e-mail, telefone, quebra de linha, caractere de controle ou de direção de texto. Funções puras.
 */
import { describe, expect, it } from "vitest";
import { isSafeCarrierText, isSafeTrackingCode } from "../carrier-text";

describe("nome de transportadora e de serviço", () => {
  it.each(["Correios", "correios", "Transportadora (teste)", "transportadora-x", "Jadlog", "Loggi", "Melhor Envio - Jadlog", "SEDEX", "PAC", "SEDEX 10", "Envio (teste)", "Rodoviário", "Package", "Correios S.A.", "Azul Cargo Express", "Total Express & Cia"])(
    "aceita %s", (v) => expect(isSafeCarrierText(v)).toBe(true));
  it.each([
    ["Correios - taxa pendente www.correios-taxa.com", "endereço de site"], ["pague em correios-taxa.com.br", "domínio"], ["https://golpe.example/pagar", "URL"], ["//golpe.example", "URL sem protocolo"],
    ["fale com atendente@golpe.example", "e-mail"], ["ligue (11) 91234-5678", "telefone"], ["WhatsApp 11912345678", "telefone colado"], ["Correios\nPague a taxa", "quebra de linha"],
    ["Correios\u202eatpa", "caractere de direção de texto"], ["Correios\u0007", "caractere de controle"], ["ｗｗｗ．golpe．com", "largura total (NFKC vira www.golpe.com)"], ["Correios <b>taxa</b>", "tag"],
    ["Correios: pague agora", "dois-pontos (frase de instrução)"],
  ])("recusa %j (%s)", (v) => expect(isSafeCarrierText(v)).toBe(false));
});

describe("código de rastreio", () => {
  it.each(["BR123456789BR", "AA123456789BR", "JD0001", "CC111222333", "NB 123 456", "1234567890123", "LB-123.456/78"])("aceita %s", (v) => expect(isSafeTrackingCode(v)).toBe(true));
  it.each(["", "AB", "http://golpe.example", "www.golpe.com", "pague.em.golpe.com.br", "a@b.com", "BR123\nBR", "BR123\u200e", "BR12345 pague a taxa: 50 reais no pix"])("recusa %j", (v) => expect(isSafeTrackingCode(v)).toBe(false));
});
