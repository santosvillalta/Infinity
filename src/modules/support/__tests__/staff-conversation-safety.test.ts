/**
 * M-3 da revisão do PR #62 ("golpe em nome da Infinity"): o texto da equipe aparece numa página legítima da loja, então toda
 * página de conversa com a loja mostra um aviso FIXO de segurança — o mesmo texto, de uma fonte só.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as model from "../support-model";

const PAGES = [
  "src/components/store/account/entity-conversation.tsx",            // bloco na página do pedido e na consulta do orçamento
  "src/app/(storefront)/minha-conta/suporte/[numero]/page.tsx",       // conversa pela conta (Atendimento)
];

describe("aviso fixo de segurança na conversa com a loja", () => {
  it("o texto diz que a Infinity nunca pede senha, código ou pagamento por aqui", () => {
    const note = (model as Record<string, unknown>).STAFF_CONVERSATION_SAFETY_NOTE;
    expect(typeof note).toBe("string");
    expect(note).toMatch(/nunca pede senha/i);
    expect(note).toMatch(/código/i);
    expect(note).toMatch(/pagamento/i);
  });

  it.each(PAGES)("%s mostra o aviso (fonte única, não um texto copiado)", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).toContain("STAFF_CONVERSATION_SAFETY_NOTE");
    expect(src).toContain('data-testid="conversa-seguranca"');
  });
});
